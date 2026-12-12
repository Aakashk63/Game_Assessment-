import type { GameId, SatOptionLetter, SatQuestion, SatTeamId } from '../types/game.ts';
import {
  setStoredCustomQuestionBank,
  type QuestionBankGameId,
  type StoredQuestionBank,
} from './questionBankService.ts';
import { supabase } from './roomService.ts';

export interface ScoreRecordPayload {
  gameId: GameId;
  playerId: string;
  studentName: string;
  teamId?: SatTeamId;
  score: number;
  maxScore?: number;
  correctCount?: number;
  totalQuestions?: number;
  won?: boolean;
  details?: Record<string, unknown>;
  idempotencyKey?: string;
}

export interface AnswerRecordPayload {
  gameId: GameId;
  playerId: string;
  studentName: string;
  teamId?: SatTeamId;
  questionId: number | string;
  questionText: string;
  selectedOption: string;
  selectedText: string;
  correctOption: string;
  correctText?: string;
  isCorrect: boolean;
  pointsAwarded: number;
  idempotencyKey?: string;
}

export interface AdminMemberSummary {
  key: string;
  studentName: string;
  playerId: string;
  highestScore: number;
  totalPoints: number;
  gamesPlayed: number;
  correctAnswers: number;
  totalAnswers: number;
  byGame: Record<string, { highScore: number; plays: number; lastScore: number }>;
}

export interface AdminScoreEntry extends ScoreRecordPayload {
  id: string;
  recordedAt: number;
}

export interface AdminAnswerEntry extends AnswerRecordPayload {
  id: string;
  submittedAt: number;
}

export interface LiveAssessmentSession {
  key: string;
  roomCode: string;
  playerId: string;
  studentName: string;
  teamId: SatTeamId;
  assessmentName: string;
  status: string;
  startedAt: number | null;
  finishedAt: number | null;
  currentQuestionNumber: number;
  totalQuestions: number;
  answeredCount: number;
  remainingCount: number;
  currentScore: number;
  maxMarks: number;
  correctCount: number;
  incorrectCount: number;
  submissionStatus: 'Submitted Current' | 'Answering' | 'Completed' | 'Lobby';
  updatedAt: number;
}

export interface DocxAnswerValidation {
  status: 'valid' | 'missing' | 'invalid';
  error: string | null;
  rawAnswer?: string;
}

export interface DocxPreviewResponse {
  ok: boolean;
  fileName: string;
  count: number;
  questions: SatQuestion[];
  answerKey: Record<
    number,
    {
      letter: SatOptionLetter | null;
      correctText?: string;
      explanation: string;
      status?: 'valid' | 'missing' | 'invalid';
      error?: string | null;
      rawAnswer?: string;
    }
  >;
  validation: Record<number, DocxAnswerValidation>;
  unresolvedQuestionIds: number[];
  hasUnresolved: boolean;
}

export interface AdminOverviewData {
  storage?: 'supabase' | 'local';
  members: AdminMemberSummary[];
  scores: AdminScoreEntry[];
  answers: AdminAnswerEntry[];
  topByGame: Record<string, AdminScoreEntry | null>;
  liveAssessments?: LiveAssessmentSession[];
  customQuestions: {
    sat_challenge: (StoredQuestionBank & { count: number }) | null;
    bird_strike: (StoredQuestionBank & { count: number }) | null;
  };
}

const ADMIN_SYNC_CHANNEL = 'edugames_admin_realtime';
const OUTBOX_SCORES_KEY = 'edugames_outbox_scores_v1';
const OUTBOX_ANSWERS_KEY = 'edugames_outbox_answers_v1';
const SENT_KEYS_KEY = 'edugames_sent_idempotency_v1';
const BATCH_CHUNK_SIZE = 25;
const MAX_RETRY_ATTEMPTS = 5;

function notifyRealtimeSubscribers() {
  if (typeof BroadcastChannel !== 'undefined') {
    const bc = new BroadcastChannel(ADMIN_SYNC_CHANNEL);
    bc.postMessage({ type: 'refresh', at: Date.now() });
    bc.close();
  }
}

function readOutbox<T>(key: string, memoryFallback: T[]): T[] {
  if (typeof localStorage === 'undefined') return [...memoryFallback];
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? (JSON.parse(raw) as T[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [...memoryFallback];
  }
}

function writeOutbox<T>(key: string, items: T[], memoryTarget: T[]) {
  memoryTarget.length = 0;
  memoryTarget.push(...items);
  if (typeof localStorage === 'undefined') return;
  try {
    if (items.length === 0) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(items.slice(-300)));
    }
  } catch {
    // ignore storage quota
  }
}

const memorySentKeys = new Set<string>();

function hasSentKey(idempotencyKey?: string): boolean {
  if (!idempotencyKey) return false;
  if (memorySentKeys.has(idempotencyKey)) return true;
  if (typeof localStorage === 'undefined') return false;
  try {
    const raw = localStorage.getItem(SENT_KEYS_KEY);
    if (!raw) return false;
    const list = JSON.parse(raw) as string[];
    return Array.isArray(list) && list.includes(idempotencyKey);
  } catch {
    return false;
  }
}

function markSentKeys(keys: (string | undefined)[]) {
  const valid = keys.filter((k): k is string => Boolean(k));
  if (valid.length === 0) return;
  for (const k of valid) {
    memorySentKeys.add(k);
  }
  if (typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(SENT_KEYS_KEY);
    const prev = raw ? (JSON.parse(raw) as string[]) : [];
    const merged = Array.from(new Set([...(Array.isArray(prev) ? prev : []), ...valid])).slice(-400);
    localStorage.setItem(SENT_KEYS_KEY, JSON.stringify(merged));
  } catch {
    // ignore storage quota
  }
}

const memoryScoreOutbox: ScoreRecordPayload[] = [];
const memoryAnswerOutbox: AnswerRecordPayload[] = [];
let flushPromise: Promise<void> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryAttempt = 0;

function mapScoreToDbRow(payload: ScoreRecordPayload) {
  return {
    game_id: payload.gameId,
    player_id: payload.playerId,
    student_name: payload.studentName,
    team_id: payload.teamId ?? null,
    score: payload.score,
    max_score: payload.maxScore ?? null,
    correct_count: payload.correctCount ?? null,
    total_questions: payload.totalQuestions ?? null,
    won: payload.won ?? null,
    details: payload.details ?? null,
  };
}

function mapAnswerToDbRow(payload: AnswerRecordPayload) {
  return {
    game_id: payload.gameId,
    player_id: payload.playerId,
    student_name: payload.studentName,
    team_id: payload.teamId ?? null,
    question_id: String(payload.questionId),
    question_text: payload.questionText,
    selected_option: payload.selectedOption,
    selected_text: payload.selectedText,
    correct_option: payload.correctOption,
    correct_text: payload.correctText ?? '',
    is_correct: payload.isCorrect,
    points_awarded: payload.pointsAwarded,
  };
}

async function flushChunk(scores: ScoreRecordPayload[], answers: AnswerRecordPayload[]): Promise<boolean> {
  if (scores.length === 0 && answers.length === 0) return true;

  if (supabase) {
    try {
      const ops: PromiseLike<{ error: unknown }>[] = [];
      if (scores.length > 0) {
        ops.push(supabase.from('game_scores').insert(scores.map(mapScoreToDbRow)));
      }
      if (answers.length > 0) {
        ops.push(supabase.from('game_question_answers').insert(answers.map(mapAnswerToDbRow)));
      }
      const results = await Promise.all(ops);
      if (results.every((r) => !r.error)) {
        return true;
      }
    } catch {
      // fall through to /api/games/batch relay
    }
  }

  if (typeof fetch !== 'undefined') {
    try {
      const res = await fetch('/api/games/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scores, answers }),
      });
      if (res.ok) return true;
    } catch {
      // retry later
    }
  }

  return false;
}

function scheduleRetry() {
  if (typeof window === 'undefined' || retryTimer !== null || retryAttempt >= MAX_RETRY_ATTEMPTS) {
    return;
  }
  const baseDelay = Math.min(7000, 450 * Math.pow(2, retryAttempt));
  const jitter = Math.floor(Math.random() * 250);
  retryAttempt += 1;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    void flushOutbox();
  }, baseDelay + jitter);
}

async function flushOutbox(): Promise<void> {
  if (flushPromise) return flushPromise;

  flushPromise = (async () => {
    // Load-balanced stagger (40..160ms) so 27+ concurrent finishes don't spike simultaneously
    if (typeof window !== 'undefined') {
      await new Promise((r) => setTimeout(r, 40 + Math.floor(Math.random() * 120)));
    }

    let anySuccess = false;
    while (true) {
      const currentScores = readOutbox<ScoreRecordPayload>(OUTBOX_SCORES_KEY, memoryScoreOutbox);
      const currentAnswers = readOutbox<AnswerRecordPayload>(OUTBOX_ANSWERS_KEY, memoryAnswerOutbox);
      if (currentScores.length === 0 && currentAnswers.length === 0) {
        retryAttempt = 0;
        break;
      }

      const scoreChunk = currentScores.slice(0, BATCH_CHUNK_SIZE);
      const answerChunk = currentAnswers.slice(0, BATCH_CHUNK_SIZE);
      const ok = await flushChunk(scoreChunk, answerChunk);
      if (!ok) {
        scheduleRetry();
        break;
      }
      anySuccess = true;
      retryAttempt = 0;
      markSentKeys([
        ...scoreChunk.map((s) => s.idempotencyKey),
        ...answerChunk.map((a) => a.idempotencyKey),
      ]);

      // Re-read latest outbox so items enqueued while flushChunk was in-flight are preserved
      const latestScores = readOutbox<ScoreRecordPayload>(OUTBOX_SCORES_KEY, memoryScoreOutbox);
      const latestAnswers = readOutbox<AnswerRecordPayload>(OUTBOX_ANSWERS_KEY, memoryAnswerOutbox);
      writeOutbox(OUTBOX_SCORES_KEY, latestScores.slice(scoreChunk.length), memoryScoreOutbox);
      writeOutbox(OUTBOX_ANSWERS_KEY, latestAnswers.slice(answerChunk.length), memoryAnswerOutbox);
    }

    if (anySuccess) {
      notifyRealtimeSubscribers();
    }
  })().finally(() => {
    flushPromise = null;
  });

  return flushPromise;
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    retryAttempt = 0;
    void flushOutbox();
  });
  window.addEventListener('pagehide', () => {
    const scores = readOutbox<ScoreRecordPayload>(OUTBOX_SCORES_KEY, memoryScoreOutbox);
    const answers = readOutbox<AnswerRecordPayload>(OUTBOX_ANSWERS_KEY, memoryAnswerOutbox);
    if ((scores.length > 0 || answers.length > 0) && typeof navigator !== 'undefined' && navigator.sendBeacon) {
      const blob = new Blob([JSON.stringify({ scores, answers })], { type: 'application/json' });
      navigator.sendBeacon('/api/games/batch', blob);
    }
  });
}

function enqueueScores(payloads: ScoreRecordPayload[]): void {
  const existing = readOutbox<ScoreRecordPayload>(OUTBOX_SCORES_KEY, memoryScoreOutbox);
  const existingKeys = new Set(existing.map((e) => e.idempotencyKey).filter(Boolean));
  const next = [...existing];
  for (const p of payloads) {
    if (p.idempotencyKey && (existingKeys.has(p.idempotencyKey) || hasSentKey(p.idempotencyKey))) {
      continue;
    }
    if (p.idempotencyKey) existingKeys.add(p.idempotencyKey);
    next.push(p);
  }
  writeOutbox(OUTBOX_SCORES_KEY, next, memoryScoreOutbox);
}

function enqueueAnswers(payloads: AnswerRecordPayload[]): void {
  const existing = readOutbox<AnswerRecordPayload>(OUTBOX_ANSWERS_KEY, memoryAnswerOutbox);
  const existingKeys = new Set(existing.map((e) => e.idempotencyKey).filter(Boolean));
  const next = [...existing];
  for (const p of payloads) {
    if (p.idempotencyKey && (existingKeys.has(p.idempotencyKey) || hasSentKey(p.idempotencyKey))) {
      continue;
    }
    if (p.idempotencyKey) existingKeys.add(p.idempotencyKey);
    next.push(p);
  }
  writeOutbox(OUTBOX_ANSWERS_KEY, next, memoryAnswerOutbox);
}

export const apiService = {
  async recordGameScore(payload: ScoreRecordPayload): Promise<void> {
    enqueueScores([payload]);
    await flushOutbox();
  },

  async recordGameScoresBatch(payloads: ScoreRecordPayload[]): Promise<void> {
    if (payloads.length === 0) return;
    enqueueScores(payloads);
    await flushOutbox();
  },

  async recordQuestionAnswer(payload: AnswerRecordPayload): Promise<void> {
    enqueueAnswers([payload]);
    await flushOutbox();
  },

  async flushPendingTelemetry(): Promise<void> {
    await flushOutbox();
  },

  async fetchAdminOverview(): Promise<AdminOverviewData> {
    if (supabase) {
      try {
        const [scoresRes, ansRes, banksRes, roomsRes] = await Promise.all([
          supabase.from('game_scores').select('*').order('recorded_at', { ascending: false }).limit(2000),
          supabase.from('game_question_answers').select('*').order('submitted_at', { ascending: false }).limit(5000),
          supabase.from('custom_question_banks').select('*'),
          supabase
            .from('sat_battle_rooms')
            .select('room_code,status,current_question_index,total_questions,assessment_name,participants,submissions,started_at,finished_at,updated_at')
            .order('updated_at', { ascending: false })
            .limit(60),
        ]);
        if (!scoresRes.error && !ansRes.error && !banksRes.error) {
          const scores: AdminScoreEntry[] = (scoresRes.data ?? []).map((r) => ({
            id: String(r.id),
            gameId: r.game_id as GameId,
            playerId: String(r.player_id),
            studentName: String(r.student_name),
            teamId: (r.team_id as SatTeamId | null) ?? undefined,
            score: Number(r.score || 0),
            maxScore: r.max_score ?? undefined,
            correctCount: r.correct_count ?? undefined,
            totalQuestions: r.total_questions ?? undefined,
            won: typeof r.won === 'boolean' ? r.won : undefined,
            details: (r.details as Record<string, unknown>) ?? undefined,
            recordedAt: r.recorded_at ? new Date(String(r.recorded_at)).getTime() : Date.now(),
          }));

          const answers: AdminAnswerEntry[] = (ansRes.data ?? []).map((r) => ({
            id: String(r.id),
            gameId: r.game_id as GameId,
            playerId: String(r.player_id),
            studentName: String(r.student_name),
            teamId: (r.team_id as SatTeamId | null) ?? undefined,
            questionId: String(r.question_id),
            questionText: String(r.question_text ?? ''),
            selectedOption: String(r.selected_option ?? ''),
            selectedText: String(r.selected_text ?? ''),
            correctOption: String(r.correct_option ?? ''),
            correctText: String(r.correct_text ?? ''),
            isCorrect: Boolean(r.is_correct),
            pointsAwarded: Number(r.points_awarded || 0),
            submittedAt: r.submitted_at ? new Date(String(r.submitted_at)).getTime() : Date.now(),
          }));

          const membersMap = new Map<string, AdminMemberSummary>();
          const ensure = (studentName: string, playerId: string) => {
            const cleanName = studentName.trim() || 'Student';
            const cleanPid = playerId.trim();
            const key = cleanPid ? `${cleanName.toLowerCase()}::${cleanPid}` : cleanName.toLowerCase();
            if (!membersMap.has(key)) {
              membersMap.set(key, {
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
            return membersMap.get(key)!;
          };

          for (const s of scores) {
            const m = ensure(s.studentName, s.playerId);
            m.gamesPlayed += 1;
            m.totalPoints += s.score;
            if (s.score > m.highestScore) m.highestScore = s.score;
            const g = m.byGame[s.gameId] ?? { highScore: 0, plays: 0, lastScore: 0 };
            g.plays += 1;
            g.lastScore = s.score;
            if (s.score > g.highScore) g.highScore = s.score;
            m.byGame[s.gameId] = g;
          }
          for (const a of answers) {
            const m = ensure(a.studentName, a.playerId);
            m.totalAnswers += 1;
            if (a.isCorrect) m.correctAnswers += 1;
          }

          const topByGame: Record<string, AdminScoreEntry | null> = {};
          const gameIds: GameId[] = [
            'tug_of_war',
            'online_tug',
            'memory_arena',
            'color_burst',
            'sat_challenge',
            'bird_strike',
          ];
          for (const gid of gameIds) {
            topByGame[gid] =
              scores.filter((s) => s.gameId === gid).sort((a, b) => b.score - a.score)[0] ?? null;
          }

          const customQuestions: AdminOverviewData['customQuestions'] = {
            sat_challenge: null,
            bird_strike: null,
          };
          for (const row of banksRes.data ?? []) {
            if (row.game_id === 'sat_challenge' || row.game_id === 'bird_strike') {
              const gid = row.game_id as 'sat_challenge' | 'bird_strike';
              const qs = (row.questions as SatQuestion[]) ?? [];
              const rawKey = (row.answer_key as StoredQuestionBank['answerKey']) ?? {};
              const normalizedKey: StoredQuestionBank['answerKey'] = {};
              for (const q of qs) {
                const entry = rawKey[q.id];
                if (entry) {
                  const normLetter = String(entry.letter || '')
                    .trim()
                    .toUpperCase() as SatOptionLetter;
                  const matchedOpt = q.options.find(
                    (o) => o.letter.toUpperCase() === normLetter
                  );
                  if (matchedOpt || normLetter) {
                    normalizedKey[q.id] = {
                      ...entry,
                      letter: (matchedOpt?.letter || normLetter) as SatOptionLetter,
                      correctText: matchedOpt?.text || entry.correctText || '',
                    };
                  }
                }
              }
              const bank: StoredQuestionBank & { count: number } = {
                fileName: String(row.file_name),
                uploadedAt: row.uploaded_at ? new Date(String(row.uploaded_at)).getTime() : Date.now(),
                questions: qs,
                answerKey: normalizedKey,
                count: qs.length,
              };
              customQuestions[gid] = bank;
              setStoredCustomQuestionBank(gid, bank);
            }
          }

          const liveAssessments: LiveAssessmentSession[] = [];
          const defaultBank = customQuestions.sat_challenge;
          for (const r of roomsRes?.data ?? []) {
            const parts = Array.isArray(r.participants) ? (r.participants as Array<Record<string, unknown>>) : [];
            const subs = Array.isArray(r.submissions) ? (r.submissions as Array<Record<string, unknown>>) : [];
            const qIdx = Number(r.current_question_index ?? 0);
            const bankQuestions = defaultBank?.questions;
            const totalQ = Math.max(
              1,
              Number(r.total_questions ?? bankQuestions?.length ?? 10)
            );
            const activeQId = bankQuestions?.[qIdx]?.id ?? qIdx + 1;
            const maxMarks = totalQ * 100;
            const statusStr = String(r.status || 'lobby');
            const startedAt = r.started_at ? new Date(String(r.started_at)).getTime() : null;
            const finishedAt = r.finished_at ? new Date(String(r.finished_at)).getTime() : null;
            const updatedAt = r.updated_at ? new Date(String(r.updated_at)).getTime() : Date.now();
            const roomCode = String(r.room_code);
            const assessmentName = String(r.assessment_name || defaultBank?.fileName || 'SAT Challenge Arena');

            for (const p of parts) {
              const pid = String(p.playerId || '');
              const sName = String(p.studentName || 'Student');
              const teamId = (p.teamId as SatTeamId) || 'BLUE';
              const pSubs = subs.filter((s) => String(s.playerId) === pid);
              const uniqueAnswered = new Set(pSubs.map((s) => String(s.questionId))).size;
              const correctCount = pSubs.filter((s) => Boolean(s.isCorrect)).length;
              const currentScore = pSubs.reduce(
                (acc, s) => acc + Number(s.pointsAwarded ?? (s.isCorrect ? 100 : 0)),
                0
              );
              const answeredCurrent = pSubs.some((s) => Number(s.questionId) === activeQId);
              const subStatus: LiveAssessmentSession['submissionStatus'] =
                statusStr === 'finished'
                  ? 'Completed'
                  : statusStr === 'lobby' || statusStr === 'instructions'
                  ? 'Lobby'
                  : answeredCurrent
                  ? 'Submitted Current'
                  : 'Answering';

              liveAssessments.push({
                key: `${roomCode}:${pid}`,
                roomCode,
                playerId: pid,
                studentName: sName,
                teamId,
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
                submissionStatus: subStatus,
                updatedAt,
              });
            }
          }

          return {
            storage: 'supabase',
            members: Array.from(membersMap.values()).sort(
              (a, b) =>
                b.highestScore - a.highestScore ||
                b.totalPoints - a.totalPoints ||
                b.correctAnswers - a.correctAnswers
            ),
            scores,
            answers,
            topByGame,
            liveAssessments,
            customQuestions,
          };
        }
      } catch {
        // fallback to REST API
      }
    }

    const res = await fetch('/api/admin/overview');
    if (!res.ok) {
      throw new Error('Failed to load Admin Overview from server.');
    }
    const data = (await res.json()) as AdminOverviewData;

    if (data.customQuestions?.sat_challenge) {
      setStoredCustomQuestionBank('sat_challenge', data.customQuestions.sat_challenge);
    } else {
      setStoredCustomQuestionBank('sat_challenge', null);
    }
    if (data.customQuestions?.bird_strike) {
      setStoredCustomQuestionBank('bird_strike', data.customQuestions.bird_strike);
    } else {
      setStoredCustomQuestionBank('bird_strike', null);
    }
    return data;
  },

  subscribeAdminUpdates(onRefresh: () => void): () => void {
    const bc =
      typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(ADMIN_SYNC_CHANNEL) : null;
    if (bc) {
      bc.onmessage = () => onRefresh();
    }

    let sbUnsub: (() => void) | null = null;
    if (supabase) {
      const sb = supabase;
      const channel = sb
        .channel('admin-realtime-feed')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'game_scores' }, onRefresh)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'game_question_answers' },
          onRefresh
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'custom_question_banks' },
          onRefresh
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'sat_battle_rooms' },
          onRefresh
        )
        .subscribe();
      sbUnsub = () => {
        sb.removeChannel(channel);
      };
    }

    return () => {
      bc?.close();
      sbUnsub?.();
    };
  },

  async previewDocxQuestions(
    fileName: string,
    dataBase64: string
  ): Promise<DocxPreviewResponse> {
    const res = await fetch('/api/admin/questions/preview-docx', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileName, dataBase64 }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to parse .docx preview.');
    }
    return data as DocxPreviewResponse;
  },

  async uploadDocxQuestions(
    targetGame: QuestionBankGameId | 'both',
    fileName: string,
    payload:
      | string
      | {
          dataBase64?: string;
          questions?: SatQuestion[];
          answerKey?: StoredQuestionBank['answerKey'];
          overrides?: Record<number, SatOptionLetter>;
        }
  ): Promise<{
    fileName: string;
    count: number;
    questions: SatQuestion[];
    answerKey: StoredQuestionBank['answerKey'];
  }> {
    const bodyPayload =
      typeof payload === 'string'
        ? { targetGame, fileName, dataBase64: payload }
        : { targetGame, fileName, ...payload };

    const res = await fetch('/api/admin/questions/upload-docx', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bodyPayload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to parse uploaded .docx file.');
    }

    const bank: StoredQuestionBank = {
      fileName: data.fileName,
      uploadedAt: Date.now(),
      questions: data.questions,
      answerKey: data.answerKey,
    };
    const targets: QuestionBankGameId[] =
      targetGame === 'both' ? ['sat_challenge', 'bird_strike'] : [targetGame];

    for (const gid of targets) {
      setStoredCustomQuestionBank(gid, bank);
      if (supabase) {
        await supabase.from('custom_question_banks').upsert({
          game_id: gid,
          file_name: data.fileName,
          questions: data.questions,
          answer_key: data.answerKey,
          uploaded_at: new Date().toISOString(),
        });
      }
    }
    notifyRealtimeSubscribers();
    return data;
  },

  async clearDocxQuestions(targetGame: QuestionBankGameId | 'both'): Promise<void> {
    const res = await fetch(`/api/admin/questions/${targetGame}`, { method: 'DELETE' });
    if (!res.ok) {
      throw new Error('Failed to reset questions.');
    }
    const targets: QuestionBankGameId[] =
      targetGame === 'both' ? ['sat_challenge', 'bird_strike'] : [targetGame];

    for (const gid of targets) {
      setStoredCustomQuestionBank(gid, null);
      if (supabase) {
        await supabase.from('custom_question_banks').delete().eq('game_id', gid);
      }
    }
    notifyRealtimeSubscribers();
  },
};
