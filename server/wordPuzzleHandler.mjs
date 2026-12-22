import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SYSTEM_DESIGN_CATEGORIES,
  normalizeDifficulty,
  normalizePuzzleAnswer,
  normalizePuzzleQuestion,
  normalizeSystemDesignCategory,
  parseUploadedWordPuzzleFile,
} from './wordPuzzleFileParser.mjs';
import { getCache, setCache } from './cacheUtils.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const IS_VERCEL = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const WORD_PUZZLE_STORE_PATH = IS_VERCEL
  ? '/tmp/edugames-word-puzzle-store.json'
  : join(__dirname, 'data', 'word-puzzle-store.json');

const VALID_ADMIN_PASSCODES = new Set(['ADMIN2026', 'DEMO2026']);

const DEFAULT_SEED_QUESTIONS = [
  {
    question: 'Which requirements describe what a system should do, such as features and user workflows?',
    answer: 'FUNCTIONAL',
    category: 'Functional Requirements and Non-Functional Requirements',
    difficulty: 'Easy',
    points: 10,
  },
  {
    question: 'Which architecture allows a client to send requests to a server and receive responses?',
    answer: 'CLIENT',
    category: 'Client-Server Architecture',
    difficulty: 'Easy',
    points: 10,
  },
  {
    question: 'Which numerical label uniquely identifies a device on a computer network?',
    answer: 'IP ADDRESS',
    category: 'IP Address',
    difficulty: 'Easy',
    points: 10,
  },
  {
    question: 'Which internet service translates human-readable domain names into IP addresses?',
    answer: 'DNS',
    category: 'DNS',
    difficulty: 'Easy',
    points: 10,
  },
  {
    question: 'Which security process verifies who a user is using credentials such as tokens or passwords?',
    answer: 'AUTHENTICATION',
    category: 'Authentication',
    difficulty: 'Medium',
    points: 15,
  },
  {
    question: 'Which security mechanism checks what actions or resources an authenticated user is permitted to access?',
    answer: 'AUTHORIZATION',
    category: 'Authorization',
    difficulty: 'Medium',
    points: 15,
  },
  {
    question: 'Which system property describes the ability to handle growing workloads smoothly by adding resources?',
    answer: 'SCALABILITY',
    category: 'Scalability',
    difficulty: 'Easy',
    points: 10,
  },
  {
    question: 'Which component distributes incoming network traffic evenly across multiple backend servers?',
    answer: 'LOAD BALANCING',
    category: 'Load Balancing',
    difficulty: 'Medium',
    points: 10,
  },
  {
    question: 'Which structured software system persistently stores, indexes, and queries application data?',
    answer: 'DATABASE',
    category: 'Database',
    difficulty: 'Easy',
    points: 10,
  },
  {
    question: 'Which contract defines endpoints, payloads, and methods for software applications to communicate?',
    answer: 'API',
    category: 'API',
    difficulty: 'Easy',
    points: 10,
  },
  {
    question: 'Which protection technique restricts how many requests a user or IP can make within a time window?',
    answer: 'RATE LIMITING',
    category: 'Rate Limiting',
    difficulty: 'Medium',
    points: 15,
  },
  {
    question: 'Which globally distributed network caches static assets close to users for low latency?',
    answer: 'CDN',
    category: 'CDN',
    difficulty: 'Easy',
    points: 10,
  },
  {
    question: 'Which transport protocol guarantees reliable, ordered delivery with handshakes rather than best-effort packets?',
    answer: 'TCP',
    category: 'TCP vs UDP',
    difficulty: 'Easy',
    points: 10,
  },
  {
    question: 'Which high-speed memory layer stores frequently accessed data temporarily to reduce database load?',
    answer: 'CACHING',
    category: 'Caching',
    difficulty: 'Easy',
    points: 10,
  },
  {
    question: 'Which database pattern continuously copies data from a primary node to read replicas?',
    answer: 'REPLICATION',
    category: 'Database Replication',
    difficulty: 'Medium',
    points: 15,
  },
  {
    question: 'Which horizontal partitioning technique splits large datasets across multiple database instances?',
    answer: 'SHARDING',
    category: 'Database Sharding',
    difficulty: 'Medium',
    points: 15,
  },
  {
    question: 'Which distributed systems theorem states you can guarantee at most two of Consistency, Availability, and Partition Tolerance?',
    answer: 'CAP THEOREM',
    category: 'CAP Theorem',
    difficulty: 'Hard',
    points: 20,
  },
  {
    question: 'Which architectural capability enables a system to keep operating seamlessly despite hardware or node failures?',
    answer: 'FAULT TOLERANCE',
    category: 'Fault Tolerance',
    difficulty: 'Hard',
    points: 20,
  },
];

function createSeedStore() {
  const now = new Date().toISOString();
  const questions = DEFAULT_SEED_QUESTIONS.map((item, idx) => ({
    id: idx + 1,
    question: item.question,
    answer: normalizePuzzleAnswer(item.answer),
    category: item.category,
    difficulty: item.difficulty,
    points: item.points,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  }));
  return {
    nextQuestionId: questions.length + 1,
    questions,
    settings: {
      timerSeconds: 20,
    },
    sessions: {},
    responses: {},
  };
}

function clampTimerSeconds(val) {
  const n = Math.round(Number(val));
  if (!Number.isFinite(n)) return 20;
  return Math.max(5, Math.min(300, n));
}

function loadStore() {
  try {
    if (!existsSync(WORD_PUZZLE_STORE_PATH)) {
      const seeded = createSeedStore();
      saveStore(seeded);
      return seeded;
    }
    const parsed = JSON.parse(readFileSync(WORD_PUZZLE_STORE_PATH, 'utf8'));
    if (!Array.isArray(parsed.questions) || parsed.questions.length === 0) {
      const seeded = createSeedStore();
      saveStore(seeded);
      return seeded;
    }
    return {
      nextQuestionId: Number(parsed.nextQuestionId || parsed.questions.length + 1),
      questions: parsed.questions,
      settings: {
        timerSeconds: clampTimerSeconds(parsed.settings?.timerSeconds ?? 20),
      },
      sessions: parsed.sessions && typeof parsed.sessions === 'object' ? parsed.sessions : {},
      responses: parsed.responses && typeof parsed.responses === 'object' ? parsed.responses : {},
    };
  } catch {
    return createSeedStore();
  }
}

function saveStore(store) {
  mkdirSync(dirname(WORD_PUZZLE_STORE_PATH), { recursive: true });
  writeFileSync(WORD_PUZZLE_STORE_PATH, JSON.stringify(store, null, 2), 'utf8');
}

function pickSingleRevealedIndex(answer) {
  const clean = normalizePuzzleAnswer(answer);
  const candidates = [];
  for (let i = 0; i < clean.length; i += 1) {
    if (clean[i] !== ' ') candidates.push(i);
  }
  if (candidates.length === 0) return 0;
  return candidates[Math.floor(Math.random() * candidates.length)];
}

function buildPublicBoxes(answer, revealedIndex) {
  const clean = normalizePuzzleAnswer(answer);
  const nonSpace = [];
  for (let i = 0; i < clean.length; i += 1) {
    if (clean[i] !== ' ') nonSpace.push(i);
  }
  const safeIdx =
    nonSpace.length === 0
      ? -1
      : clean[revealedIndex] && clean[revealedIndex] !== ' '
        ? revealedIndex
        : nonSpace[0];

  const boxes = [];
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (ch === ' ') {
      boxes.push({ index: i, isSpace: true, revealed: false, char: null });
    } else if (i === safeIdx) {
      boxes.push({ index: i, isSpace: false, revealed: true, char: ch });
    } else {
      boxes.push({ index: i, isSpace: false, revealed: false, char: null });
    }
  }
  return { revealedIndex: safeIdx, boxes };
}

function sanitizeQuestionForStudent(q, revealedIdx) {
  const { revealedIndex, boxes } = buildPublicBoxes(q.answer, revealedIdx);
  return {
    id: q.id,
    question: q.question,
    category: q.category,
    difficulty: q.difficulty,
    points: q.points,
    revealedIndex,
    answerLength: normalizePuzzleAnswer(q.answer).length,
    boxes,
  };
}

function buildSummaryFromResponses(totalQuestions, responsesList, completedAt = null) {
  const locked = responsesList.filter((r) => r.isLocked);
  const correctAnswers = locked.filter((r) => r.isCorrect).length;
  const unansweredQuestions = locked.filter((r) => r.isUnanswered).length;
  const incorrectAnswers = locked.filter((r) => !r.isCorrect && !r.isUnanswered).length;
  const questionsAttempted = locked.filter((r) => !r.isUnanswered).length;
  const totalScore = locked.reduce((acc, r) => acc + Number(r.pointsEarned || 0), 0);
  const accuracy = totalQuestions > 0 ? Number(((correctAnswers / totalQuestions) * 100).toFixed(2)) : 0;
  const status = totalQuestions > 0 && locked.length >= totalQuestions ? 'completed' : 'in_progress';
  return {
    totalQuestions,
    questionsAttempted,
    correctAnswers,
    incorrectAnswers,
    unansweredQuestions,
    totalScore,
    accuracy,
    status,
    completedAt: status === 'completed' ? (completedAt || new Date().toISOString()) : undefined,
  };
}

async function trySupabaseRpc(cfg, fnName, params) {
  if (!cfg || !cfg.url || !cfg.key) return { unavailable: true };
  try {
    const res = await fetch(`${cfg.url}/rest/v1/rpc/${fnName}`, {
      method: 'POST',
      headers: {
        apikey: cfg.key,
        Authorization: `Bearer ${cfg.key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(params),
    });
    const text = await res.text();
    let parsed = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    if (!res.ok) {
      const code = parsed?.code || '';
      const msg = parsed?.message || text || res.statusText;
      if (
        res.status === 404 ||
        code === 'PGRST202' ||
        code === 'PGRST205' ||
        code === '42P01' ||
        code === '42883'
      ) {
        return { unavailable: true, error: msg };
      }
      return { unavailable: false, status: res.status, error: msg };
    }
    return { unavailable: false, ok: true, data: parsed };
  } catch {
    return { unavailable: true };
  }
}

function checkAdminPasscode(req) {
  const code = String(req.headers['x-admin-passcode'] || '').trim().toUpperCase();
  return VALID_ADMIN_PASSCODES.has(code) ? code : null;
}

function validateQuestionPayload(body) {
  const question = normalizePuzzleQuestion(body.question ?? '');
  const answer = normalizePuzzleAnswer(body.answer ?? '');
  const category = normalizeSystemDesignCategory(body.category ?? '', answer);
  const difficulty = normalizeDifficulty(body.difficulty ?? 'Medium');
  const points = Number(body.points ?? 10);

  if (question.length < 5) {
    return { ok: false, error: 'Question text must be at least 5 characters.' };
  }
  if (answer.replace(/\s+/g, '').length < 2) {
    return { ok: false, error: 'Answer must contain at least 2 non-space characters.' };
  }
  if (!category) {
    return { ok: false, error: `Invalid category "${body.category ?? ''}".` };
  }
  if (!difficulty) {
    return { ok: false, error: `Invalid difficulty "${body.difficulty ?? ''}". Use Easy, Medium, or Hard.` };
  }
  if (!Number.isInteger(points) || points <= 0 || points > 1000) {
    return { ok: false, error: 'Points must be a whole number between 1 and 1000.' };
  }
  return {
    ok: true,
    value: {
      question,
      answer,
      category,
      difficulty,
      points,
      isActive: body.isActive !== undefined ? Boolean(body.isActive) : true,
    },
  };
}

export async function handleWordPuzzleRequest(req, res, helpers) {
  const { path, readJsonBody, sendJson, getSupabaseConfig } = helpers;
  const cfg = getSupabaseConfig();

  // Public metadata endpoint (categories only; NEVER returns questions or answers)
  if (req.method === 'GET' && path === '/api/word-puzzle/categories') {
    sendJson(res, 200, { categories: SYSTEM_DESIGN_CATEGORIES });
    return true;
  }

  if (req.method === 'GET' && path === '/api/word-puzzle/settings') {
    const rpc = await trySupabaseRpc(cfg, 'get_word_puzzle_settings', {});
    if (!rpc.unavailable && rpc.ok) {
      sendJson(res, 200, { timerSeconds: clampTimerSeconds(rpc.data?.timerSeconds ?? 20), storage: 'supabase' });
      return true;
    }
    const store = loadStore();
    sendJson(res, 200, { timerSeconds: store.settings.timerSeconds, storage: 'local' });
    return true;
  }

  // -------------------- ADMIN ROUTES --------------------
  if (path.startsWith('/api/word-puzzle/admin/')) {
    const adminCode = checkAdminPasscode(req);
    if (!adminCode) {
      sendJson(res, 401, { error: 'Unauthorized: valid admin passcode required.' });
      return true;
    }

    if (req.method === 'GET' && path === '/api/word-puzzle/admin/questions') {
      const rpc = await trySupabaseRpc(cfg, 'admin_list_word_puzzle_questions', { p_admin_code: adminCode });
      if (!rpc.unavailable) {
        if (!rpc.ok) {
          sendJson(res, rpc.status || 400, { error: rpc.error });
          return true;
        }
        sendJson(res, 200, { ...rpc.data, storage: 'supabase', categories: SYSTEM_DESIGN_CATEGORIES });
        return true;
      }

      const store = loadStore();
      const sorted = [...store.questions].sort((a, b) => b.id - a.id);
      const activeCount = sorted.filter((q) => q.isActive).length;
      sendJson(res, 200, {
        questions: sorted,
        timerSeconds: store.settings.timerSeconds,
        summary: {
          total: sorted.length,
          active: activeCount,
          inactive: sorted.length - activeCount,
        },
        storage: 'local',
        categories: SYSTEM_DESIGN_CATEGORIES,
      });
      return true;
    }

    if ((req.method === 'PUT' || req.method === 'POST') && path === '/api/word-puzzle/admin/settings') {
      const body = await readJsonBody(req);
      const rawTimer = Number(body.timerSeconds);
      if (!Number.isInteger(rawTimer) || rawTimer < 5 || rawTimer > 300) {
        sendJson(res, 400, { error: 'Timer seconds must be a whole number between 5 and 300 seconds.' });
        return true;
      }

      const rpc = await trySupabaseRpc(cfg, 'admin_set_word_puzzle_timer', {
        p_admin_code: adminCode,
        p_timer_seconds: rawTimer,
      });
      if (!rpc.unavailable) {
        if (!rpc.ok) {
          sendJson(res, rpc.status || 400, { error: rpc.error });
          return true;
        }
        sendJson(res, 200, { timerSeconds: clampTimerSeconds(rpc.data?.timerSeconds ?? rawTimer), storage: 'supabase' });
        return true;
      }

      const store = loadStore();
      store.settings.timerSeconds = rawTimer;
      saveStore(store);
    await setCache(`wp:sess:${sessionId}`, {
      session,
      responses: store.responses[sessionId] || {},
    }, 3600, 60);
      sendJson(res, 200, { timerSeconds: rawTimer, storage: 'local' });
      return true;
    }

    if (req.method === 'POST' && path === '/api/word-puzzle/admin/questions') {
      const body = await readJsonBody(req);
      const check = validateQuestionPayload(body);
      if (!check.ok) {
        sendJson(res, 400, { error: check.error });
        return true;
      }
      const { question, answer, category, difficulty, points, isActive } = check.value;

      const rpc = await trySupabaseRpc(cfg, 'admin_save_word_puzzle_question', {
        p_admin_code: adminCode,
        p_id: null,
        p_question: question,
        p_answer: answer,
        p_category: category,
        p_difficulty: difficulty,
        p_points: points,
        p_is_active: isActive,
      });
      if (!rpc.unavailable) {
        if (!rpc.ok) {
          sendJson(res, rpc.status || 400, { error: rpc.error });
          return true;
        }
        sendJson(res, 201, { question: rpc.data, storage: 'supabase' });
        return true;
      }

      const store = loadStore();
      const duplicate = store.questions.some(
        (q) => q.question.toLowerCase() === question.toLowerCase() && q.answer === answer,
      );
      if (duplicate) {
        sendJson(res, 409, { error: 'A Word Puzzle question with the same prompt and answer already exists.' });
        return true;
      }
      const now = new Date().toISOString();
      const created = {
        id: store.nextQuestionId,
        question,
        answer,
        category,
        difficulty,
        points,
        isActive,
        createdAt: now,
        updatedAt: now,
      };
      store.nextQuestionId += 1;
      store.questions.push(created);
      saveStore(store);
    await setCache(`wp:sess:${sessionId}`, {
      session,
      responses: store.responses[sessionId] || {},
    }, 3600, 60);
      sendJson(res, 201, { question: created, storage: 'local' });
      return true;
    }

    const itemMatch = path.match(/^\/api\/word-puzzle\/admin\/questions\/(\d+)$/);
    if (itemMatch && (req.method === 'PUT' || req.method === 'PATCH')) {
      const id = Number(itemMatch[1]);
      const body = await readJsonBody(req);

      if (req.method === 'PATCH' && body.isActive !== undefined && body.question === undefined) {
        const rpc = await trySupabaseRpc(cfg, 'admin_toggle_word_puzzle_question', {
          p_admin_code: adminCode,
          p_id: id,
          p_is_active: Boolean(body.isActive),
        });
        if (!rpc.unavailable) {
          if (!rpc.ok) {
            sendJson(res, rpc.status || 400, { error: rpc.error });
            return true;
          }
          sendJson(res, 200, { question: rpc.data, storage: 'supabase' });
          return true;
        }

        const store = loadStore();
        const found = store.questions.find((q) => q.id === id);
        if (!found) {
          sendJson(res, 404, { error: `Question ${id} not found.` });
          return true;
        }
        found.isActive = Boolean(body.isActive);
        found.updatedAt = new Date().toISOString();
        saveStore(store);
    await setCache(`wp:sess:${sessionId}`, {
      session,
      responses: store.responses[sessionId] || {},
    }, 3600, 60);
        sendJson(res, 200, { question: found, storage: 'local' });
        return true;
      }

      const check = validateQuestionPayload(body);
      if (!check.ok) {
        sendJson(res, 400, { error: check.error });
        return true;
      }
      const { question, answer, category, difficulty, points, isActive } = check.value;

      const rpc = await trySupabaseRpc(cfg, 'admin_save_word_puzzle_question', {
        p_admin_code: adminCode,
        p_id: id,
        p_question: question,
        p_answer: answer,
        p_category: category,
        p_difficulty: difficulty,
        p_points: points,
        p_is_active: isActive,
      });
      if (!rpc.unavailable) {
        if (!rpc.ok) {
          sendJson(res, rpc.status || 400, { error: rpc.error });
          return true;
        }
        sendJson(res, 200, { question: rpc.data, storage: 'supabase' });
        return true;
      }

      const store = loadStore();
      const idx = store.questions.findIndex((q) => q.id === id);
      if (idx < 0) {
        sendJson(res, 404, { error: `Question ${id} not found.` });
        return true;
      }
      store.questions[idx] = {
        ...store.questions[idx],
        question,
        answer,
        category,
        difficulty,
        points,
        isActive,
        updatedAt: new Date().toISOString(),
      };
      saveStore(store);
    await setCache(`wp:sess:${sessionId}`, {
      session,
      responses: store.responses[sessionId] || {},
    }, 3600, 60);
      sendJson(res, 200, { question: store.questions[idx], storage: 'local' });
      return true;
    }

    if (itemMatch && req.method === 'DELETE') {
      const id = Number(itemMatch[1]);
      const rpc = await trySupabaseRpc(cfg, 'admin_delete_word_puzzle_question', {
        p_admin_code: adminCode,
        p_id: id,
      });
      if (!rpc.unavailable) {
        if (!rpc.ok) {
          sendJson(res, rpc.status || 400, { error: rpc.error });
          return true;
        }
        sendJson(res, 200, rpc.data);
        return true;
      }

      const store = loadStore();
      const before = store.questions.length;
      store.questions = store.questions.filter((q) => q.id !== id);
      if (store.questions.length === before) {
        sendJson(res, 404, { error: `Question ${id} not found.` });
        return true;
      }
      saveStore(store);
    await setCache(`wp:sess:${sessionId}`, {
      session,
      responses: store.responses[sessionId] || {},
    }, 3600, 60);
      sendJson(res, 200, { deleted: true, id });
      return true;
    }

    // Parse CSV or Excel (.xlsx) and return preview rows without saving yet
    if (req.method === 'POST' && path === '/api/word-puzzle/admin/parse-file') {
      const body = await readJsonBody(req);
      const result = parseUploadedWordPuzzleFile({
        fileName: body.fileName,
        base64Data: body.base64Data,
        csvText: body.csvText,
      });
      if (!result.ok) {
        sendJson(res, 400, { error: result.error, failedRows: result.failedRows || [] });
        return true;
      }
      sendJson(res, 200, result);
      return true;
    }

    // Import validated rows atomically (deduplicated against existing questions)
    if (req.method === 'POST' && path === '/api/word-puzzle/admin/import') {
      const body = await readJsonBody(req);
      let candidateRows = Array.isArray(body.rows) ? body.rows : null;
      let fileFailures = [];
      let fileDupCount = 0;

      if (!candidateRows) {
        const parsed = parseUploadedWordPuzzleFile({
          fileName: body.fileName,
          base64Data: body.base64Data,
          csvText: body.csvText,
        });
        if (!parsed.ok) {
          sendJson(res, 400, { error: parsed.error, failedRows: parsed.failedRows || [] });
          return true;
        }
        candidateRows = parsed.validRows;
        fileFailures = parsed.failedRows;
        fileDupCount = parsed.duplicateInFileCount;
      }

      const rpc = await trySupabaseRpc(cfg, 'admin_import_word_puzzle_questions', {
        p_admin_code: adminCode,
        p_rows: candidateRows,
      });
      if (!rpc.unavailable) {
        if (!rpc.ok) {
          sendJson(res, rpc.status || 400, { error: rpc.error });
          return true;
        }
        sendJson(res, 200, {
          ...rpc.data,
          duplicates: Number(rpc.data?.duplicates || 0) + fileDupCount,
          failed: Number(rpc.data?.failed || 0) + Math.max(0, fileFailures.length - fileDupCount),
          fileErrors: fileFailures,
          storage: 'supabase',
        });
        return true;
      }

      const store = loadStore();
      const existingKeys = new Set(
        store.questions.map((q) => `${q.question.toLowerCase()}::${normalizePuzzleAnswer(q.answer)}`),
      );
      let inserted = 0;
      let duplicates = fileDupCount;
      let failed = Math.max(0, fileFailures.length - fileDupCount);
      const errors = [...fileFailures];
      const now = new Date().toISOString();

      for (const raw of candidateRows) {
        const check = validateQuestionPayload(raw);
        if (!check.ok) {
          failed += 1;
          errors.push({ question: raw.question, error: check.error });
          continue;
        }
        const key = `${check.value.question.toLowerCase()}::${check.value.answer}`;
        if (existingKeys.has(key)) {
          duplicates += 1;
          continue;
        }
        existingKeys.add(key);
        store.questions.push({
          id: store.nextQuestionId,
          ...check.value,
          createdAt: now,
          updatedAt: now,
        });
        store.nextQuestionId += 1;
        inserted += 1;
      }

      saveStore(store);
    await setCache(`wp:sess:${sessionId}`, {
      session,
      responses: store.responses[sessionId] || {},
    }, 3600, 60);
      sendJson(res, 200, {
        inserted,
        duplicates,
        failed,
        errors,
        storage: 'local',
      });
      return true;
    }

    sendJson(res, 404, { error: `Unknown Word Puzzle admin route: ${path}` });
    return true;
  }

  // -------------------- STUDENT GAMEPLAY ROUTES --------------------
  if (req.method === 'POST' && path === '/api/word-puzzle/session/start') {
    const body = await readJsonBody(req);
    const sessionId = String(body.sessionId || `wp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`).trim();
    const playerId = String(body.playerId || sessionId).trim();
    const studentName = String(body.studentName || 'Student').trim() || 'Student';
    const category = body.category && body.category !== 'ALL' ? String(body.category).trim() : null;
    const limit = Math.max(1, Math.min(50, Number(body.limit || 10) || 10));

    const rpc = await trySupabaseRpc(cfg, 'start_word_puzzle_session', {
      p_session_id: sessionId,
      p_player_id: playerId,
      p_student_name: studentName,
      p_category: category,
      p_limit: limit,
    });
    if (!rpc.unavailable) {
      if (!rpc.ok) {
        sendJson(res, rpc.status || 400, { error: rpc.error });
        return true;
      }
      sendJson(res, 200, { ...rpc.data, storage: 'supabase' });
      return true;
    }

    const store = loadStore();
    let session = store.sessions[sessionId];
    if (!session) {
      let active = store.questions.filter(
        (q) => q.isActive && (!category || q.category === category),
      );
      if (active.length === 0) {
        sendJson(res, 400, { error: 'No active System Design Word Puzzle questions are available yet.' });
        return true;
      }
      // Fisher-Yates shuffle
      active = [...active];
      for (let i = active.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [active[i], active[j]] = [active[j], active[i]];
      }
      const picked = active.slice(0, limit);
      const revealedIndices = {};
      for (const q of picked) {
        revealedIndices[String(q.id)] = pickSingleRevealedIndex(q.answer);
      }
      session = {
        sessionId,
        playerId,
        studentName,
        questionIds: picked.map((q) => q.id),
        revealedIndices,
        timerSeconds: store.settings.timerSeconds,
        totalQuestions: picked.length,
        startedAt: new Date().toISOString(),
        completedAt: null,
      };
      store.sessions[sessionId] = session;
      store.responses[sessionId] = store.responses[sessionId] || {};
      saveStore(store);
    await setCache(`wp:sess:${sessionId}`, {
      session,
      responses: store.responses[sessionId] || {},
    }, 3600, 60);
    }

    const sessionResponses = Object.values(store.responses[sessionId] || {});
    const summary = buildSummaryFromResponses(session.totalQuestions, sessionResponses, session.completedAt);
    const questions = session.questionIds
      .map((qid) => store.questions.find((q) => q.id === qid))
      .filter(Boolean)
      .map((q) => sanitizeQuestionForStudent(q, session.revealedIndices[String(q.id)] ?? 0));

    await setCache(`wp:sess:${session.sessionId}`, {
      session,
      responses: store.responses[session.sessionId] || {},
    }, 3600, 60);

    sendJson(res, 200, {
      sessionId: session.sessionId,
      playerId: session.playerId,
      studentName: session.studentName,
      timerSeconds: clampTimerSeconds(session.timerSeconds ?? store.settings.timerSeconds),
      ...summary,
      questions,
      completedQuestionIds: sessionResponses.filter((r) => r.isLocked).map((r) => r.questionId),
      storage: 'local',
    });
    return true;
  }

  if (req.method === 'POST' && path === '/api/word-puzzle/answer') {
    const body = await readJsonBody(req);
    const sessionId = String(body.sessionId || '').trim();
    const userId = String(body.userId || '').trim();
    const questionId = Number(body.questionId);
    const submittedAnswer = String(body.submittedAnswer ?? '');
    const timeTakenSeconds = Number(body.timeTakenSeconds ?? 0);
    const mode = body.mode === 'timeout' ? 'timeout' : 'submit';

    if (!sessionId || !Number.isFinite(questionId)) {
      sendJson(res, 400, { error: 'sessionId and valid questionId are required.' });
      return true;
    }

    const rpc = await trySupabaseRpc(cfg, 'submit_word_puzzle_answer', {
      p_session_id: sessionId,
      p_user_id: userId,
      p_question_id: questionId,
      p_submitted_answer: submittedAnswer,
      p_time_taken_seconds: Math.round(timeTakenSeconds),
      p_mode: mode,
    });
    if (!rpc.unavailable) {
      if (!rpc.ok) {
        sendJson(res, rpc.status || 400, { error: rpc.error });
        return true;
      }
      sendJson(res, 200, { ...rpc.data, storage: 'supabase' });
      return true;
    }

    const store = loadStore();
    if (!store.sessions[sessionId]) {
      const cached = await getCache(`wp:sess:${sessionId}`);
      if (cached && typeof cached === 'object' && cached.session) {
        store.sessions[sessionId] = cached.session;
        if (cached.responses && typeof cached.responses === 'object') {
          store.responses[sessionId] = cached.responses;
        }
      }
    }
    const session = store.sessions[sessionId];
    if (!session || !session.questionIds.includes(questionId)) {
      sendJson(res, 404, { error: 'Session or question not found.' });
      return true;
    }
    const q = store.questions.find((item) => item.id === questionId);
    if (!q) {
      sendJson(res, 404, { error: 'Question not found.' });
      return true;
    }

    const map = (store.responses[sessionId] = store.responses[sessionId] || {});
    const existing = map[String(questionId)];

    // Duplicate / post-expiry protection: reject extra mutations once locked
    if (existing && existing.isLocked) {
      const summary = buildSummaryFromResponses(session.totalQuestions, Object.values(map), session.completedAt);
      sendJson(res, 200, {
        alreadyFinalized: true,
        isCorrect: existing.isCorrect,
        isUnanswered: existing.isUnanswered,
        locked: true,
        pointsEarned: existing.pointsEarned,
        correctAnswer: normalizePuzzleAnswer(q.answer),
        sessionSummary: summary,
        storage: 'local',
      });
      return true;
    }

    const limitSec = clampTimerSeconds(session.timerSeconds ?? store.settings.timerSeconds);
    const forcedTimeout = mode === 'timeout' || timeTakenSeconds > limitSec;
    const cleanSub = normalizePuzzleAnswer(submittedAnswer);
    const clampedTime = Math.max(0, Math.min(limitSec, Math.round(Number.isFinite(timeTakenSeconds) ? timeTakenSeconds : 0)));
    const authAnswer = normalizePuzzleAnswer(q.answer);
    let isCorrect = false;
    let isUnanswered = false;

    if (!forcedTimeout) {
      isCorrect = cleanSub.length > 0 && cleanSub === authAnswer;
      map[String(questionId)] = {
        questionId,
        userId: userId || session.playerId,
        submittedAnswer: cleanSub,
        isCorrect,
        isUnanswered: false,
        isLocked: isCorrect,
        attemptCount: (existing?.attemptCount || 0) + 1,
        timeTakenSeconds: clampedTime,
        pointsEarned: isCorrect ? q.points : 0,
        completedAt: new Date().toISOString(),
      };
    } else {
      const hadPriorAttempt = existing && existing.submittedAnswer && existing.submittedAnswer.trim().length > 0;
      isUnanswered = !hadPriorAttempt;
      map[String(questionId)] = {
        questionId,
        userId: userId || session.playerId,
        submittedAnswer: hadPriorAttempt ? existing.submittedAnswer : '',
        isCorrect: false,
        isUnanswered,
        isLocked: true,
        attemptCount: existing?.attemptCount || 1,
        timeTakenSeconds: limitSec,
        pointsEarned: 0,
        completedAt: new Date().toISOString(),
      };
    }

    const summary = buildSummaryFromResponses(session.totalQuestions, Object.values(map), session.completedAt);
    if (summary.status === 'completed' && !session.completedAt) {
      session.completedAt = summary.completedAt;
    }
    saveStore(store);
    await setCache(`wp:sess:${sessionId}`, {
      session,
      responses: store.responses[sessionId] || {},
    }, 3600, 60);

    sendJson(res, 200, {
      alreadyFinalized: false,
      isCorrect,
      isUnanswered,
      locked: isCorrect || forcedTimeout,
      pointsEarned: isCorrect ? q.points : 0,
      correctAnswer: isCorrect || forcedTimeout ? authAnswer : null,
      sessionSummary: summary,
      storage: 'local',
    });
    return true;
  }

  sendJson(res, 404, { error: `Unknown Word Puzzle API route: ${req.method} ${path}` });
  return true;
}
