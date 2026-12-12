import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseQuestionsFromDocxBuffer } from './docxParser.mjs';
import { handleWordPuzzleRequest } from './wordPuzzleHandler.mjs';
import { handleRacingRequest } from './racingHandler.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const LOCAL_STORE_PATH = process.env.VERCEL
  ? '/tmp/edugames-admin-store.json'
  : resolve(__dirname, 'data', 'admin-store.json');

const VALID_GAMES = new Set([
  'tug_of_war',
  'online_tug',
  'memory_arena',
  'color_burst',
  'sat_challenge',
  'bird_strike',
]);

const DEFAULT_SUPABASE_URL = 'https://iridkxcusdcwqgtytspg.supabase.co';
const DEFAULT_SUPABASE_KEY = 'sb_publishable_E8QXnrStdwmwIAFtt_c2RQ_We3OAfRx';

function getSupabaseConfig() {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    '';
  if (!url || !key || url.includes('your-project') || key.includes('your-anon-key')) {
    return { url: DEFAULT_SUPABASE_URL, key: DEFAULT_SUPABASE_KEY };
  }
  return { url, key };
}

async function sbFetch(path, options = {}) {
  const cfg = getSupabaseConfig();
  if (!cfg) return null;
  const res = await fetch(`${cfg.url}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: cfg.key,
      Authorization: `Bearer ${cfg.key}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Supabase REST ${res.status}: ${txt || res.statusText}`);
  }
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

function createEmptyStore() {
  return {
    scores: [],
    answers: [],
    customQuestions: {
      sat_challenge: null,
      bird_strike: null,
    },
  };
}

function loadLocalStore() {
  try {
    if (!existsSync(LOCAL_STORE_PATH)) return createEmptyStore();
    const parsed = JSON.parse(readFileSync(LOCAL_STORE_PATH, 'utf8'));
    return {
      scores: Array.isArray(parsed.scores) ? parsed.scores : [],
      answers: Array.isArray(parsed.answers) ? parsed.answers : [],
      customQuestions: {
        sat_challenge: parsed.customQuestions?.sat_challenge ?? null,
        bird_strike: parsed.customQuestions?.bird_strike ?? null,
      },
    };
  } catch {
    return createEmptyStore();
  }
}

function saveLocalStore(store) {
  mkdirSync(dirname(LOCAL_STORE_PATH), { recursive: true });
  writeFileSync(LOCAL_STORE_PATH, JSON.stringify(store, null, 2), 'utf8');
}

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.end(JSON.stringify(payload));
}

function readJsonBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return Promise.resolve(req.body);
  }
  return new Promise((resolveBody, rejectBody) => {
    const chunks = [];
    let totalBytes = 0;
    req.on('data', (chunk) => {
      totalBytes += chunk.length;
      if (totalBytes > 15 * 1024 * 1024) {
        rejectBody(new Error('Request payload exceeds 15MB limit.'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolveBody(raw ? JSON.parse(raw) : {});
      } catch (err) {
        rejectBody(err);
      }
    });
    req.on('error', rejectBody);
  });
}

function mapDbScore(row) {
  return {
    id: row.id,
    gameId: row.game_id,
    playerId: row.player_id,
    studentName: row.student_name,
    teamId: row.team_id,
    score: Number(row.score || 0),
    maxScore: row.max_score,
    correctCount: row.correct_count,
    totalQuestions: row.total_questions,
    won: row.won,
    details: row.details,
    recordedAt: row.recorded_at ? new Date(row.recorded_at).getTime() : Date.now(),
  };
}

function mapDbAnswer(row) {
  return {
    id: row.id,
    gameId: row.game_id,
    playerId: row.player_id,
    studentName: row.student_name,
    teamId: row.team_id,
    questionId: row.question_id,
    questionText: row.question_text,
    selectedOption: row.selected_option,
    selectedText: row.selected_text,
    correctOption: row.correct_option,
    correctText: row.correct_text,
    isCorrect: Boolean(row.is_correct),
    pointsAwarded: Number(row.points_awarded || 0),
    submittedAt: row.submitted_at ? new Date(row.submitted_at).getTime() : Date.now(),
  };
}

async function loadUnifiedStore() {
  const sb = getSupabaseConfig();
  if (!sb) return loadLocalStore();

  const [scoreRows, ansRows, bankRows, roomRows] = await Promise.all([
    sbFetch('game_scores?select=*&order=recorded_at.desc&limit=2000'),
    sbFetch('game_question_answers?select=*&order=submitted_at.desc&limit=5000'),
    sbFetch('custom_question_banks?select=*'),
    sbFetch(
      'sat_battle_rooms?select=room_code,status,current_question_index,total_questions,assessment_name,participants,submissions,started_at,finished_at,updated_at&order=updated_at.desc&limit=60'
    ).catch(() => []),
  ]);

  const customQuestions = { sat_challenge: null, bird_strike: null };
  for (const row of bankRows || []) {
    if (row.game_id === 'sat_challenge' || row.game_id === 'bird_strike') {
      customQuestions[row.game_id] = {
        fileName: row.file_name,
        uploadedAt: row.uploaded_at ? new Date(row.uploaded_at).getTime() : Date.now(),
        questions: row.questions || [],
        answerKey: row.answer_key || {},
      };
    }
  }

  const defaultBank = customQuestions.sat_challenge;
  const liveAssessments = [];
  for (const r of roomRows || []) {
    const parts = Array.isArray(r.participants) ? r.participants : [];
    const subs = Array.isArray(r.submissions) ? r.submissions : [];
    const qIdx = Number(r.current_question_index ?? 0);
    const totalQ = Math.max(1, Number(r.total_questions ?? defaultBank?.questions?.length ?? 10));
    const maxMarks =
      Array.isArray(defaultBank?.questions) && defaultBank.questions.length > 0
        ? defaultBank.questions
            .slice(0, totalQ)
            .reduce((sum, item) => sum + Number(item?.points ?? 100), 0)
        : totalQ * 100;
    const activeQId = defaultBank?.questions?.[qIdx]?.id ?? qIdx + 1;
    const statusStr = String(r.status || 'lobby');
    const startedAt = r.started_at ? new Date(r.started_at).getTime() : null;
    const finishedAt = r.finished_at ? new Date(r.finished_at).getTime() : null;
    const updatedAt = r.updated_at ? new Date(r.updated_at).getTime() : Date.now();
    const roomCode = String(r.room_code);
    const assessmentName = String(r.assessment_name || defaultBank?.fileName || 'SAT Challenge Arena');

    for (const p of parts) {
      const pid = String(p.playerId || '');
      const pSubs = subs.filter((s) => String(s.playerId) === pid);
      const uniqueAnswered = new Set(pSubs.map((s) => String(s.questionId))).size;
      const correctCount = pSubs.filter((s) => Boolean(s.isCorrect)).length;
      const currentScore = pSubs.reduce(
        (acc, s) => acc + Number(s.pointsAwarded ?? (s.isCorrect ? 100 : 0)),
        0
      );
      const answeredCurrent = pSubs.some((s) => Number(s.questionId) === activeQId);
      liveAssessments.push({
        key: `${roomCode}:${pid}`,
        roomCode,
        playerId: pid,
        studentName: String(p.studentName || 'Student'),
        teamId: p.teamId || 'BLUE',
        assessmentName,
        status: statusStr,
        startedAt: startedAt ?? (p.joinedAt ? Number(p.joinedAt) : null),
        finishedAt,
        currentQuestionNumber: Math.min(totalQ, qIdx + 1),
        totalQuestions: totalQ,
        answeredCount: uniqueAnswered,
        remainingCount: Math.max(0, totalQ - uniqueAnswered),
        currentScore,
        maxMarks,
        correctCount,
        incorrectCount: Math.max(0, pSubs.length - correctCount),
        submissionStatus:
          statusStr === 'finished'
            ? 'Completed'
            : statusStr === 'lobby' || statusStr === 'instructions'
            ? 'Lobby'
            : answeredCurrent
            ? 'Submitted Current'
            : 'Answering',
        updatedAt,
      });
    }
  }

  return {
    scores: (scoreRows || []).map(mapDbScore),
    answers: (ansRows || []).map(mapDbAnswer),
    liveAssessments,
    customQuestions,
  };
}

function buildMemberSummaries(scores, answers) {
  const members = new Map();

  const ensureMember = (studentName, playerId) => {
    const cleanName = (studentName || 'Unknown').trim();
    const cleanPid = (playerId || '').trim();
    const key = cleanPid ? `${cleanName.toLowerCase()}::${cleanPid}` : cleanName.toLowerCase();
    if (!members.has(key)) {
      members.set(key, {
        key,
        studentName: cleanName,
        playerId: cleanPid || key,
        highestScore: 0,
        totalPoints: 0,
        gamesPlayed: 0,
        correctAnswers: 0,
        totalAnswers: 0,
        byGame: {},
      });
    }
    return members.get(key);
  };

  for (const s of scores) {
    const m = ensureMember(s.studentName, s.playerId);
    const pts = Number(s.score || 0);
    m.gamesPlayed += 1;
    m.totalPoints += pts;
    if (pts > m.highestScore) m.highestScore = pts;
    const g = m.byGame[s.gameId] || { highScore: 0, plays: 0, lastScore: 0 };
    g.plays += 1;
    g.lastScore = pts;
    if (pts > g.highScore) g.highScore = pts;
    m.byGame[s.gameId] = g;
  }

  for (const a of answers) {
    const m = ensureMember(a.studentName, a.playerId);
    m.totalAnswers += 1;
    if (a.isCorrect) m.correctAnswers += 1;
  }

  return Array.from(members.values()).sort(
    (a, b) => b.highestScore - a.highestScore || b.totalPoints - a.totalPoints || b.correctAnswers - a.correctAnswers
  );
}

/**
 * Handles `/api/...` HTTP requests across Vite dev/preview, standalone Node, and Vercel Serverless.
 */
export async function handleApiRequest(req, res) {
  const urlStr = req.url || '/';
  if (!urlStr.startsWith('/api')) return false;

  if (req.method === 'OPTIONS') {
    sendJson(res, 204, {});
    return true;
  }

  const parsedUrl = new URL(urlStr, 'http://localhost');
  const path = parsedUrl.pathname;
  const usingSupabase = Boolean(getSupabaseConfig());

  try {
    if (path.startsWith('/api/word-puzzle')) {
      return await handleWordPuzzleRequest(req, res, {
        path,
        readJsonBody,
        sendJson,
        getSupabaseConfig,
      });
    }

    if (path.startsWith('/api/racing')) {
      return await handleRacingRequest(req, res, {
        path,
        readJsonBody,
        sendJson,
        getSupabaseConfig,
      });
    }

    if (req.method === 'GET' && path === '/api/health') {
      sendJson(res, 200, {
        ok: true,
        service: 'edugames-arena-api',
        storage: usingSupabase ? 'supabase' : 'local',
        timestamp: Date.now(),
      });
      return true;
    }

    // GET /api/games -> summary across all 6 games
    if (req.method === 'GET' && path === '/api/games') {
      const store = await loadUnifiedStore();
      const summary = Array.from(VALID_GAMES).map((gameId) => {
        const gameScores = store.scores.filter((s) => s.gameId === gameId);
        const top = [...gameScores].sort((a, b) => b.score - a.score)[0] ?? null;
        return {
          gameId,
          totalPlays: gameScores.length,
          topScorer: top ? { studentName: top.studentName, score: top.score } : null,
          hasCustomDocxQuestions: Boolean(store.customQuestions[gameId]),
        };
      });
      sendJson(res, 200, { games: summary, storage: usingSupabase ? 'supabase' : 'local' });
      return true;
    }

    // POST /api/games/batch -> bulk-insert scores & answers with load-balanced single round-trip
    if (req.method === 'POST' && path === '/api/games/batch') {
      const body = await readJsonBody(req);
      const rawScores = Array.isArray(body.scores) ? body.scores : [];
      const rawAnswers = Array.isArray(body.answers) ? body.answers : [];

      const validScores = rawScores
        .filter((s) => s && VALID_GAMES.has(s.gameId))
        .map((s) => ({
          id: `score_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          gameId: s.gameId,
          playerId: String(s.playerId || 'anon'),
          studentName: String(s.studentName || 'Student').trim() || 'Student',
          teamId: s.teamId || null,
          score: Number(s.score || 0),
          maxScore: s.maxScore !== undefined ? Number(s.maxScore) : null,
          correctCount: s.correctCount !== undefined ? Number(s.correctCount) : null,
          totalQuestions: s.totalQuestions !== undefined ? Number(s.totalQuestions) : null,
          won: typeof s.won === 'boolean' ? s.won : null,
          details: s.details || null,
          recordedAt: Date.now(),
        }));

      const validAnswers = rawAnswers
        .filter((a) => a && VALID_GAMES.has(a.gameId))
        .map((a) => ({
          id: `ans_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          gameId: a.gameId,
          playerId: String(a.playerId || 'anon'),
          studentName: String(a.studentName || 'Student').trim() || 'Student',
          teamId: a.teamId || null,
          questionId: String(a.questionId ?? ''),
          questionText: String(a.questionText || ''),
          selectedOption: String(a.selectedOption || ''),
          selectedText: String(a.selectedText || ''),
          correctOption: String(a.correctOption || ''),
          correctText: String(a.correctText || ''),
          isCorrect: Boolean(a.isCorrect),
          pointsAwarded: Number(a.pointsAwarded || 0),
          submittedAt: Date.now(),
        }));

      if (usingSupabase) {
        const ops = [];
        if (validScores.length > 0) {
          ops.push(
            sbFetch('game_scores', {
              method: 'POST',
              headers: { Prefer: 'return=minimal' },
              body: JSON.stringify(
                validScores.map((entry) => ({
                  game_id: entry.gameId,
                  player_id: entry.playerId,
                  student_name: entry.studentName,
                  team_id: entry.teamId,
                  score: entry.score,
                  max_score: entry.maxScore,
                  correct_count: entry.correctCount,
                  total_questions: entry.totalQuestions,
                  won: entry.won,
                  details: entry.details,
                }))
              ),
            })
          );
        }
        if (validAnswers.length > 0) {
          ops.push(
            sbFetch('game_question_answers', {
              method: 'POST',
              headers: { Prefer: 'return=minimal' },
              body: JSON.stringify(
                validAnswers.map((entry) => ({
                  game_id: entry.gameId,
                  player_id: entry.playerId,
                  student_name: entry.studentName,
                  team_id: entry.teamId,
                  question_id: entry.questionId,
                  question_text: entry.questionText,
                  selected_option: entry.selectedOption,
                  selected_text: entry.selectedText,
                  correct_option: entry.correctOption,
                  correct_text: entry.correctText,
                  is_correct: entry.isCorrect,
                  points_awarded: entry.pointsAwarded,
                }))
              ),
            })
          );
        }
        await Promise.all(ops);
      } else if (validScores.length > 0 || validAnswers.length > 0) {
        const store = loadLocalStore();
        store.scores.push(...validScores);
        store.answers.push(...validAnswers);
        saveLocalStore(store);
      }

      sendJson(res, 201, {
        ok: true,
        scoresInserted: validScores.length,
        answersInserted: validAnswers.length,
      });
      return true;
    }

    const gameMatch = path.match(/^\/api\/games\/([a-z_]+)\/(scores|answers|questions|evaluate)$/);
    if (gameMatch) {
      const [, gameId, resource] = gameMatch;
      if (!VALID_GAMES.has(gameId)) {
        sendJson(res, 404, { error: `Unknown gameId: ${gameId}` });
        return true;
      }

      if (resource === 'scores' && req.method === 'GET') {
        const store = await loadUnifiedStore();
        const gameScores = store.scores
          .filter((s) => s.gameId === gameId)
          .sort((a, b) => b.score - a.score || b.recordedAt - a.recordedAt);
        sendJson(res, 200, { gameId, scores: gameScores, topScorer: gameScores[0] ?? null });
        return true;
      }

      if (resource === 'scores' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const entry = {
          id: `score_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          gameId,
          playerId: String(body.playerId || 'anon'),
          studentName: String(body.studentName || 'Student').trim() || 'Student',
          teamId: body.teamId || null,
          score: Number(body.score || 0),
          maxScore: body.maxScore !== undefined ? Number(body.maxScore) : null,
          correctCount: body.correctCount !== undefined ? Number(body.correctCount) : null,
          totalQuestions: body.totalQuestions !== undefined ? Number(body.totalQuestions) : null,
          won: typeof body.won === 'boolean' ? body.won : null,
          details: body.details || null,
          recordedAt: Date.now(),
        };

        if (usingSupabase) {
          await sbFetch('game_scores', {
            method: 'POST',
            headers: { Prefer: 'return=minimal' },
            body: JSON.stringify({
              game_id: entry.gameId,
              player_id: entry.playerId,
              student_name: entry.studentName,
              team_id: entry.teamId,
              score: entry.score,
              max_score: entry.maxScore,
              correct_count: entry.correctCount,
              total_questions: entry.totalQuestions,
              won: entry.won,
              details: entry.details,
            }),
          });
        } else {
          const store = loadLocalStore();
          store.scores.push(entry);
          saveLocalStore(store);
        }
        sendJson(res, 201, { ok: true, entry });
        return true;
      }

      if (resource === 'answers' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const entry = {
          id: `ans_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          gameId,
          playerId: String(body.playerId || 'anon'),
          studentName: String(body.studentName || 'Student').trim() || 'Student',
          teamId: body.teamId || null,
          questionId: String(body.questionId ?? ''),
          questionText: String(body.questionText || ''),
          selectedOption: String(body.selectedOption || ''),
          selectedText: String(body.selectedText || ''),
          correctOption: String(body.correctOption || ''),
          correctText: String(body.correctText || ''),
          isCorrect: Boolean(body.isCorrect),
          pointsAwarded: Number(body.pointsAwarded || 0),
          submittedAt: Date.now(),
        };

        if (usingSupabase) {
          await sbFetch('game_question_answers', {
            method: 'POST',
            headers: { Prefer: 'return=minimal' },
            body: JSON.stringify({
              game_id: entry.gameId,
              player_id: entry.playerId,
              student_name: entry.studentName,
              team_id: entry.teamId,
              question_id: entry.questionId,
              question_text: entry.questionText,
              selected_option: entry.selectedOption,
              selected_text: entry.selectedText,
              correct_option: entry.correctOption,
              correct_text: entry.correctText,
              is_correct: entry.isCorrect,
              points_awarded: entry.pointsAwarded,
            }),
          });
        } else {
          const store = loadLocalStore();
          store.answers.push(entry);
          saveLocalStore(store);
        }
        sendJson(res, 201, { ok: true, entry });
        return true;
      }

      if (resource === 'questions' && req.method === 'GET') {
        const store = await loadUnifiedStore();
        const custom = store.customQuestions[gameId];
        if (custom && Array.isArray(custom.questions) && custom.questions.length > 0) {
          sendJson(res, 200, {
            isCustom: true,
            fileName: custom.fileName,
            uploadedAt: custom.uploadedAt,
            questions: custom.questions,
          });
        } else {
          sendJson(res, 200, { isCustom: false, questions: null });
        }
        return true;
      }

      if (resource === 'evaluate' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const store = await loadUnifiedStore();
        const custom = store.customQuestions[gameId];
        if (!custom) {
          sendJson(res, 200, { isCustom: false });
          return true;
        }
        const qId = Number(body.questionId);
        const selectedOption = String(body.selectedOption || '').toUpperCase();
        const key = custom.answerKey?.[qId];
        const q = custom.questions?.find((item) => item.id === qId);
        if (!key || !q) {
          sendJson(res, 404, { error: `Question ${qId} not found in uploaded bank.` });
          return true;
        }
        const normalizeText = (val) =>
          String(val ?? '')
            .trim()
            .toLowerCase()
            .replace(/\s+/g, ' ');
        const correctOpt = q.options.find((o) => o.letter === key.letter);
        const correctText = key.correctText ?? correctOpt?.text ?? '';
        const selectedOpt = q.options.find((o) => o.letter === selectedOption);
        const submittedText = String(body.selectedText ?? selectedOpt?.text ?? '');
        const isCorrect = correctText
          ? normalizeText(submittedText) === normalizeText(correctText)
          : selectedOption === key.letter;
        sendJson(res, 200, {
          isCustom: true,
          isCorrect,
          correctOption: key.letter,
          correctText,
          explanation: key.explanation ?? '',
        });
        return true;
      }
    }

    // Cross-device multiplayer room relay: /api/rooms/(sat|bird|tug) & /api/rooms/(sat|bird|tug)/:roomCode
    const roomPostMatch = path.match(/^\/api\/rooms\/(sat|bird|tug)$/);
    if (roomPostMatch && req.method === 'POST') {
      const gameType = roomPostMatch[1];
      const isCreate = parsedUrl.searchParams.get('mode') === 'create';
      const body = await readJsonBody(req);
      const table =
        gameType === 'sat'
          ? 'sat_battle_rooms'
          : gameType === 'bird'
          ? 'bird_battle_rooms'
          : 'multiplayer_rooms';
      try {
        const rows = await sbFetch(isCreate ? table : `${table}?on_conflict=room_code`, {
          method: 'POST',
          headers: {
            Prefer: isCreate
              ? 'return=representation'
              : 'resolution=merge-duplicates,return=representation',
          },
          body: JSON.stringify(body),
        });
        const saved = Array.isArray(rows) ? rows[0] : rows;
        sendJson(res, 200, gameType === 'tug' ? { room: saved } : { row: saved });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/23505|duplicate|already exists|409/i.test(msg)) {
          sendJson(res, 409, { error: 'Room code already exists' });
          return true;
        }
        throw err;
      }
      return true;
    }

    const roomGetMatch = path.match(/^\/api\/rooms\/(sat|bird|tug)\/([0-9]{6})$/);
    if (roomGetMatch && req.method === 'GET') {
      const [, gameType, code] = roomGetMatch;
      const table =
        gameType === 'sat'
          ? 'sat_battle_rooms'
          : gameType === 'bird'
          ? 'bird_battle_rooms'
          : 'multiplayer_rooms';
      const rows = await sbFetch(`${table}?room_code=eq.${code}&select=*&limit=1`);
      const found = Array.isArray(rows) ? rows[0] ?? null : null;
      sendJson(res, 200, gameType === 'tug' ? { room: found } : { row: found });
      return true;
    }

    // GET /api/admin/overview
    if (req.method === 'GET' && path === '/api/admin/overview') {
      const store = await loadUnifiedStore();
      const members = buildMemberSummaries(store.scores, store.answers);
      const topByGame = {};
      for (const gameId of VALID_GAMES) {
        const best = store.scores
          .filter((s) => s.gameId === gameId)
          .sort((a, b) => b.score - a.score)[0];
        topByGame[gameId] = best ?? null;
      }

      sendJson(res, 200, {
        storage: usingSupabase ? 'supabase' : 'local',
        members,
        scores: [...store.scores].sort((a, b) => b.recordedAt - a.recordedAt),
        answers: [...store.answers].sort((a, b) => b.submittedAt - a.submittedAt),
        topByGame,
        liveAssessments: store.liveAssessments ?? [],
        customQuestions: {
          sat_challenge: store.customQuestions.sat_challenge
            ? {
                fileName: store.customQuestions.sat_challenge.fileName,
                uploadedAt: store.customQuestions.sat_challenge.uploadedAt,
                count: store.customQuestions.sat_challenge.questions.length,
                questions: store.customQuestions.sat_challenge.questions,
                answerKey: store.customQuestions.sat_challenge.answerKey,
              }
            : null,
          bird_strike: store.customQuestions.bird_strike
            ? {
                fileName: store.customQuestions.bird_strike.fileName,
                uploadedAt: store.customQuestions.bird_strike.uploadedAt,
                count: store.customQuestions.bird_strike.questions.length,
                questions: store.customQuestions.bird_strike.questions,
                answerKey: store.customQuestions.bird_strike.answerKey,
              }
            : null,
        },
      });
      return true;
    }

    // POST /api/admin/questions/preview-docx (non-destructive parse + answer key validation)
    if (req.method === 'POST' && path === '/api/admin/questions/preview-docx') {
      const body = await readJsonBody(req);
      const fileName = String(body.fileName || 'questions.docx');
      const dataBase64 = String(body.dataBase64 || '');
      if (!dataBase64) {
        sendJson(res, 400, { error: 'Missing .docx file content (dataBase64).' });
        return true;
      }

      const buf = Buffer.from(dataBase64, 'base64');
      const parsed = parseQuestionsFromDocxBuffer(buf, { allowUnresolved: true });
      sendJson(res, 200, {
        ok: true,
        fileName,
        count: parsed.questions.length,
        questions: parsed.questions,
        answerKey: parsed.answerKey,
        validation: parsed.validation,
        unresolvedQuestionIds: parsed.unresolvedQuestionIds,
        hasUnresolved: parsed.hasUnresolved,
      });
      return true;
    }

    // POST /api/admin/questions/upload-docx
    if (req.method === 'POST' && path === '/api/admin/questions/upload-docx') {
      const body = await readJsonBody(req);
      const targetGame = String(body.targetGame || 'both');
      const fileName = String(body.fileName || 'questions.docx');
      const dataBase64 = String(body.dataBase64 || '');
      const overrides = body.overrides && typeof body.overrides === 'object' ? body.overrides : null;

      let sourceQuestions = null;
      let sourceAnswerKey = null;

      if (Array.isArray(body.questions) && body.questions.length > 0 && body.answerKey && typeof body.answerKey === 'object') {
        sourceQuestions = body.questions;
        sourceAnswerKey = body.answerKey;
      } else {
        if (!dataBase64) {
          sendJson(res, 400, { error: 'Missing .docx file content (dataBase64).' });
          return true;
        }
        const buf = Buffer.from(dataBase64, 'base64');
        const parsed = parseQuestionsFromDocxBuffer(buf, { allowUnresolved: Boolean(overrides) });
        sourceQuestions = parsed.questions;
        sourceAnswerKey = parsed.answerKey;
      }

      // Normalize and strictly validate every question + answer key before persistence (never default to A)
      const validLetters = new Set(['A', 'B', 'C', 'D']);
      const sanitizedQuestions = [];
      const sanitizedAnswerKey = {};
      const unresolvedQuestionIds = [];

      for (let i = 0; i < sourceQuestions.length; i++) {
        const q = sourceQuestions[i];
        const qId = Number(q?.id ?? i + 1);
        const rawOpts = Array.isArray(q?.options) ? q.options : [];
        const normOpts = rawOpts.slice(0, 4).map((opt) => ({
          letter: String(opt?.letter || '').trim().toUpperCase(),
          text: String(opt?.text ?? '').trim(),
        }));

        const overrideLetter = overrides?.[qId] ?? overrides?.[String(qId)];
        const entry = sourceAnswerKey[qId] ?? sourceAnswerKey[String(qId)] ?? {};
        const rawLetter = String(overrideLetter ?? entry?.letter ?? '')
          .trim()
          .toUpperCase();

        const matchedOpt = validLetters.has(rawLetter)
          ? normOpts.find((o) => o.letter === rawLetter)
          : undefined;

        if (!matchedOpt) {
          unresolvedQuestionIds.push(qId);
          continue;
        }

        sanitizedQuestions.push({
          ...q,
          id: qId,
          options: normOpts,
        });
        sanitizedAnswerKey[qId] = {
          letter: matchedOpt.letter,
          correctText: matchedOpt.text,
          explanation: String(entry?.explanation || `Correct option is ${matchedOpt.letter}.`).trim(),
        };
      }

      if (sanitizedQuestions.length === 0 || unresolvedQuestionIds.length > 0) {
        sendJson(res, 400, {
          error:
            unresolvedQuestionIds.length > 0
              ? `Cannot publish: Question(s) ${unresolvedQuestionIds.join(', ')} are missing or have invalid answer keys.`
              : 'No valid questions found to publish.',
          unresolvedQuestionIds,
        });
        return true;
      }

      const payload = {
        fileName,
        uploadedAt: Date.now(),
        questions: sanitizedQuestions,
        answerKey: sanitizedAnswerKey,
      };

      const targets =
        targetGame === 'both' ? ['sat_challenge', 'bird_strike'] : [targetGame];

      if (usingSupabase) {
        for (const gid of targets) {
          await sbFetch('custom_question_banks', {
            method: 'POST',
            headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
            body: JSON.stringify({
              game_id: gid,
              file_name: fileName,
              questions: sanitizedQuestions,
              answer_key: sanitizedAnswerKey,
              uploaded_at: new Date().toISOString(),
            }),
          });
        }
      } else {
        const store = loadLocalStore();
        for (const gid of targets) {
          store.customQuestions[gid] = payload;
        }
        saveLocalStore(store);
      }

      sendJson(res, 200, {
        ok: true,
        targetGame,
        fileName,
        count: sanitizedQuestions.length,
        questions: sanitizedQuestions,
        answerKey: sanitizedAnswerKey,
      });
      return true;
    }

    // DELETE /api/admin/questions/:targetGame
    const delMatch = path.match(/^\/api\/admin\/questions\/(sat_challenge|bird_strike|both)$/);
    if (req.method === 'DELETE' && delMatch) {
      const targetGame = delMatch[1];
      const targets =
        targetGame === 'both' ? ['sat_challenge', 'bird_strike'] : [targetGame];

      if (usingSupabase) {
        for (const gid of targets) {
          await sbFetch(`custom_question_banks?game_id=eq.${gid}`, {
            method: 'DELETE',
            headers: { Prefer: 'return=minimal' },
          });
        }
      } else {
        const store = loadLocalStore();
        for (const gid of targets) {
          store.customQuestions[gid] = null;
        }
        saveLocalStore(store);
      }
      sendJson(res, 200, { ok: true, cleared: targetGame });
      return true;
    }

    sendJson(res, 404, { error: `API route not found: ${req.method} ${path}` });
    return true;
  } catch (err) {
    sendJson(res, 500, { error: err instanceof Error ? err.message : 'Internal server error' });
    return true;
  }
}
