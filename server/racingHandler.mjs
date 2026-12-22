import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SYSTEM_DESIGN_CATEGORIES, normalizeDifficulty, normalizePuzzleQuestion, normalizeSystemDesignCategory } from './wordPuzzleFileParser.mjs';
import { parseUploadedRacingFile } from './racingFileParser.mjs';
import { acquireIdempotencyLock, getCache, setCache } from './cacheUtils.mjs';
import {
  recordAnswerSubmission,
  recordDuplicateEventDropped,
  recordRoomActivity,
  recordRoomCreate,
  recordRoomJoinLatency,
  recordRoomStart,
  recordTransitionLatency,
} from './metrics.mjs';

const RACING_REDIS_TTL_SECONDS = 3600;
const COUNTDOWN_ROUNDING_TOLERANCE_MS = 50;

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const IS_VERCEL = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const RACING_STORE_PATH = IS_VERCEL
  ? '/tmp/edugames-racing-store.json'
  : join(__dirname, 'data', 'racing-store.json');

const VALID_ADMIN_PASSCODES = new Set(['ADMIN2026', 'DEMO2026']);
const VALID_CARS = new Set(['sports', 'supercar', 'muscle', 'suv', 'sedan', 'polycraft', 'amg_gt3']);
const VALID_OPTIONS = new Set(['A', 'B', 'C', 'D']);

const ENDPOINT_POS = { x: 735, z: 552, radius: 24 };
const NORMAL_DRIVE_SECONDS = 20;
const REPAIR_DRIVE_SECONDS = 15;
const MIN_PLAYERS = 2;
const MAX_PLAYERS = 50;

const DEFAULT_SEED_RACING_QUESTIONS = [
  {
    question: 'Which component distributes incoming network traffic across multiple backend servers?',
    optionA: 'Database',
    optionB: 'Load Balancer',
    optionC: 'CDN',
    optionD: 'API',
    correctAnswer: 'B',
    category: 'Load Balancing',
    difficulty: 'Medium',
    points: 10,
  },
  {
    question: 'Which internet system translates human-readable domain names into IP addresses?',
    optionA: 'DHCP',
    optionB: 'DNS',
    optionC: 'BGP',
    optionD: 'NAT',
    correctAnswer: 'B',
    category: 'DNS',
    difficulty: 'Easy',
    points: 10,
  },
  {
    question: 'Which layer stores frequently accessed read data in fast memory to lower latency?',
    optionA: 'Message Queue',
    optionB: 'Cache Layer',
    optionC: 'Object Storage',
    optionD: 'DNS Resolver',
    correctAnswer: 'B',
    category: 'Caching',
    difficulty: 'Easy',
    points: 10,
  },
  {
    question: 'According to the CAP Theorem, during a network partition a distributed system must choose between which two guarantees?',
    optionA: 'Consistency and Availability',
    optionB: 'Cost and Scalability',
    optionC: 'Throughput and Durability',
    optionD: 'Latency and Bandwidth',
    correctAnswer: 'A',
    category: 'CAP Theorem',
    difficulty: 'Hard',
    points: 20,
  },
  {
    question: 'Which horizontal scaling strategy partitions a large database across separate database servers?',
    optionA: 'Vertical Indexing',
    optionB: 'Database Sharding',
    optionC: 'Connection Pooling',
    optionD: 'Log Compaction',
    correctAnswer: 'B',
    category: 'Database Sharding',
    difficulty: 'Medium',
    points: 15,
  },
  {
    question: 'Which mechanism protects APIs from abuse by capping requests per client over a time window?',
    optionA: 'Rate Limiting',
    optionB: 'Replication',
    optionC: 'Read-Ahead',
    optionD: 'TLS Pinning',
    correctAnswer: 'A',
    category: 'Rate Limiting',
    difficulty: 'Medium',
    points: 15,
  },
  {
    question: 'Which globally distributed edge network serves static images, videos, and scripts closer to users?',
    optionA: 'Load Balancer',
    optionB: 'CDN',
    optionC: 'Primary Key Index',
    optionD: 'Reverse Shell',
    correctAnswer: 'B',
    category: 'CDN',
    difficulty: 'Easy',
    points: 10,
  },
  {
    question: 'Which security process verifies who a user is using credentials or cryptographic tokens?',
    optionA: 'Authorization',
    optionB: 'Sharding',
    optionC: 'Authentication',
    optionD: 'Hashing',
    correctAnswer: 'C',
    category: 'Authentication',
    difficulty: 'Medium',
    points: 15,
  },
  {
    question: 'Which security check determines what resources an already verified user is allowed to access?',
    optionA: 'Authentication',
    optionB: 'Authorization',
    optionC: 'Federation',
    optionD: 'Load Shedding',
    correctAnswer: 'B',
    category: 'Authorization',
    difficulty: 'Medium',
    points: 15,
  },
  {
    question: 'Which database architecture maintains read replicas synchronized from a primary writer node?',
    optionA: 'Database Sharding',
    optionB: 'Database Replication',
    optionC: 'Table Denormalization',
    optionD: 'Blob Chunking',
    correctAnswer: 'B',
    category: 'Database Replication',
    difficulty: 'Medium',
    points: 15,
  },
  {
    question: 'Which transport protocol guarantees ordered, reliable packet delivery with acknowledgements?',
    optionA: 'UDP',
    optionB: 'ICMP',
    optionC: 'TCP',
    optionD: 'ARP',
    correctAnswer: 'C',
    category: 'TCP vs UDP',
    difficulty: 'Easy',
    points: 10,
  },
  {
    question: 'Which quality ensures a distributed platform remains operational even when individual servers fail?',
    optionA: 'Fault Tolerance',
    optionB: 'Tight Coupling',
    optionC: 'Cold Start',
    optionD: 'Static Routing',
    correctAnswer: 'A',
    category: 'Fault Tolerance',
    difficulty: 'Hard',
    points: 20,
  },
  {
    question: 'What category does a 99.9% availability or sub-100ms p95 latency target belong to during system specification?',
    optionA: 'Functional Requirements',
    optionB: 'Non-Functional Requirements',
    optionC: 'Database Trigger',
    optionD: 'Client Cookie',
    correctAnswer: 'B',
    category: 'Functional Requirements and Non-Functional Requirements',
    difficulty: 'Medium',
    points: 10,
  },
  {
    question: 'Which architectural model has clients send requests across a network and wait for server responses?',
    optionA: 'Peer-Only Mesh',
    optionB: 'Client-Server Architecture',
    optionC: 'Monolithic Disk',
    optionD: 'Token Ring',
    correctAnswer: 'B',
    category: 'Client-Server Architecture',
    difficulty: 'Easy',
    points: 10,
  },
  {
    question: 'Which unique numerical identifier routes packets to a specific host on a network?',
    optionA: 'URL Path',
    optionB: 'IP Address',
    optionC: 'MIME Type',
    optionD: 'JWT Header',
    correctAnswer: 'B',
    category: 'IP Address',
    difficulty: 'Easy',
    points: 10,
  },
  {
    question: 'Which contract exposes structured HTTP endpoints and schemas so services can integrate cleanly?',
    optionA: 'RAID Controller',
    optionB: 'API',
    optionC: 'Swap Partition',
    optionD: 'ARP Table',
    correctAnswer: 'B',
    category: 'API',
    difficulty: 'Easy',
    points: 10,
  },
  {
    question: 'Which capacity attribute lets a platform handle growing user traffic without degraded latency?',
    optionA: 'Scalability',
    optionB: 'Immutability',
    optionC: 'Serialization',
    optionD: 'Obfuscation',
    correctAnswer: 'A',
    category: 'Scalability',
    difficulty: 'Easy',
    points: 10,
  },
  {
    question: 'Which storage engine enforces ACID transactions and indexed schemas for structured application data?',
    optionA: 'Load Generator',
    optionB: 'Relational Database',
    optionC: 'Packet Sniffer',
    optionD: 'DNS Root',
    correctAnswer: 'B',
    category: 'Database',
    difficulty: 'Easy',
    points: 10,
  },
];

function createSeedStore() {
  const now = new Date().toISOString();
  const questions = DEFAULT_SEED_RACING_QUESTIONS.map((q, idx) => ({
    id: idx + 1,
    question: q.question,
    optionA: q.optionA,
    optionB: q.optionB,
    optionC: q.optionC,
    optionD: q.optionD,
    correctAnswer: q.correctAnswer,
    category: q.category,
    difficulty: q.difficulty,
    points: q.points,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  }));
  return {
    nextQuestionId: questions.length + 1,
    questions,
    rooms: {},
    sessions: {},
    answers: {},
    vehicles: {},
  };
}

let cachedStore = null;

function loadStore() {
  if (cachedStore) return cachedStore;
  try {
    if (!existsSync(RACING_STORE_PATH)) {
      cachedStore = createSeedStore();
      saveStore(cachedStore);
      return cachedStore;
    }
    const parsed = JSON.parse(readFileSync(RACING_STORE_PATH, 'utf8'));
    if (!Array.isArray(parsed.questions) || parsed.questions.length === 0) {
      cachedStore = createSeedStore();
      saveStore(cachedStore);
      return cachedStore;
    }
    cachedStore = {
      nextQuestionId: Number(parsed.nextQuestionId || parsed.questions.length + 1),
      questions: parsed.questions,
      rooms: parsed.rooms && typeof parsed.rooms === 'object' ? parsed.rooms : {},
      sessions: parsed.sessions && typeof parsed.sessions === 'object' ? parsed.sessions : {},
      answers: parsed.answers && typeof parsed.answers === 'object' ? parsed.answers : {},
      vehicles: parsed.vehicles && typeof parsed.vehicles === 'object' ? parsed.vehicles : {},
    };
    return cachedStore;
  } catch {
    cachedStore = createSeedStore();
    return cachedStore;
  }
}

function saveStore(store, skipDiskFlush = false) {
  cachedStore = store;
  if (skipDiskFlush) return;
  try {
    mkdirSync(dirname(RACING_STORE_PATH), { recursive: true });
    const tmpPath = `${RACING_STORE_PATH}.${process.pid}.tmp`;
    writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
    renameSync(tmpPath, RACING_STORE_PATH);
  } catch {
    // Ignore transient Windows file lock contention while keeping authoritative in-memory state intact
  }
}

async function syncRoomSnapshotToRedis(store, roomCode, onlyPlayerId = null) {
  const room = store.rooms[roomCode];
  if (!room) return;
  const ops = [
    setCache(`owr:room:${roomCode}`, room, RACING_REDIS_TTL_SECONDS, 60),
  ];
  for (const p of room.players) {
    if (onlyPlayerId && p.playerId !== onlyPlayerId) continue;
    const key = `${roomCode}::${p.playerId}`;
    const sess = store.sessions[key];
    if (sess) {
      const answers = {};
      for (const [ak, av] of Object.entries(store.answers)) {
        if (ak.startsWith(`${sess.sessionId}::`)) answers[ak] = av;
      }
      ops.push(
        setCache(`owr:sess:${roomCode}:${p.playerId}`, { sess, answers }, RACING_REDIS_TTL_SECONDS, 60),
      );
    }
  }
  await Promise.all(ops);
}

async function hydrateRoomFromRedis(store, roomCode, targetPlayerId = null) {
  if (!roomCode || roomCode.length !== 6) return store.rooms[roomCode] || null;
  const remoteRoom = await getCache(`owr:room:${roomCode}`);
  if (remoteRoom && typeof remoteRoom === 'object' && remoteRoom.roomCode) {
    const localRoom = store.rooms[roomCode];
    const remoteVer = Number(remoteRoom.stateVersion || 0);
    const localVer = Number(localRoom?.stateVersion || 0);
    if (
      !localRoom ||
      remoteVer > localVer ||
      (remoteVer === localVer && Number(remoteRoom.updatedAtMs || 0) > Number(localRoom.updatedAtMs || 0))
    ) {
      store.rooms[roomCode] = remoteRoom;
    }
  }

  const room = store.rooms[roomCode];
  if (!room) return null;

  const playerIdsToLoad = targetPlayerId
    ? [targetPlayerId]
    : room.players.map((p) => p.playerId);

  const sessResults = await Promise.all(
    playerIdsToLoad.map(async (pid) => ({
      pid,
      data: await getCache(`owr:sess:${roomCode}:${pid}`),
    })),
  );

  for (const { pid, data } of sessResults) {
    if (!data || typeof data !== 'object' || !data.sess) continue;
    const sk = `${roomCode}::${pid}`;
    const rs = data.sess;
    const ls = store.sessions[sk];
    const rsv = Number(rs?.stateVersion || 0);
    const lsv = Number(ls?.stateVersion || 0);
    if (
      !ls ||
      rsv > lsv ||
      (rsv === lsv && Number(rs?.correctCount || 0) > Number(ls?.correctCount || 0))
    ) {
      const mergedCompleted = Array.from(
        new Set([
          ...(Array.isArray(ls?.completedQuestionIds) ? ls.completedQuestionIds : []),
          ...(Array.isArray(rs?.completedQuestionIds) ? rs.completedQuestionIds : []),
        ]),
      );
      store.sessions[sk] = { ...rs, completedQuestionIds: mergedCompleted };
    }
    if (data.answers && typeof data.answers === 'object') {
      for (const [ak, ra] of Object.entries(data.answers)) {
        if (!Array.isArray(ra)) continue;
        const la = Array.isArray(store.answers[ak]) ? store.answers[ak] : [];
        if (ra.length > la.length) store.answers[ak] = ra;
      }
    }
  }
  return store.rooms[roomCode] || null;
}

function checkAdminPasscode(req) {
  const code = String(req.headers['x-admin-passcode'] || '').trim().toUpperCase();
  return VALID_ADMIN_PASSCODES.has(code) ? code : null;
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
      if (res.status === 404 || code === 'PGRST202' || code === 'PGRST205' || code === '42P01' || code === '42883') {
        return { unavailable: true, error: msg };
      }
      return { unavailable: false, status: res.status, error: msg };
    }
    return { unavailable: false, ok: true, data: parsed };
  } catch {
    return { unavailable: true };
  }
}

function sanitizeQuestionPublic(q) {
  return {
    id: q.id,
    question: q.question,
    optionA: q.optionA,
    optionB: q.optionB,
    optionC: q.optionC,
    optionD: q.optionD,
    category: q.category,
    difficulty: q.difficulty,
    points: q.points,
  };
}

function validateQuestionPayload(body) {
  const question = normalizePuzzleQuestion(body.question ?? '');
  const optionA = String(body.optionA ?? '').trim();
  const optionB = String(body.optionB ?? '').trim();
  const optionC = String(body.optionC ?? '').trim();
  const optionD = String(body.optionD ?? '').trim();
  const correctAnswer = String(body.correctAnswer ?? '').trim().toUpperCase();
  const category = normalizeSystemDesignCategory(body.category ?? '', '') || String(body.category ?? '').trim();
  const difficulty = normalizeDifficulty(body.difficulty ?? 'Medium');
  const points = Number(body.points ?? 10);

  if (question.length < 5) return { ok: false, error: 'Question must be at least 5 characters.' };
  if (!optionA || !optionB || !optionC || !optionD) {
    return { ok: false, error: 'All four options (A, B, C, D) are required.' };
  }
  if (!VALID_OPTIONS.has(correctAnswer)) {
    return { ok: false, error: 'Correct answer must be A, B, C, or D.' };
  }
  if (!category) return { ok: false, error: 'Category is required.' };
  if (!difficulty) return { ok: false, error: 'Difficulty must be Easy, Medium, or Hard.' };
  if (!Number.isInteger(points) || points <= 0 || points > 1000) {
    return { ok: false, error: 'Points must be an integer between 1 and 1000.' };
  }

  return {
    ok: true,
    value: {
      question,
      optionA,
      optionB,
      optionC,
      optionD,
      correctAnswer,
      category,
      difficulty,
      points,
      isActive: body.isActive !== undefined ? Boolean(body.isActive) : true,
    },
  };
}

function getSpawnPosition(slotIdx) {
  const safe = Math.max(0, slotIdx);
  const col = safe % 2;
  const row = Math.floor(safe / 2);
  const xOffsets = [-503.0, -497.0];
  return { x: xOffsets[col], y: 1.25, z: -432 + row * 11.5, rotY: Math.PI };
}

function generateRoomCode(existingRooms) {
  for (let i = 0; i < 30; i += 1) {
    const code = String(100000 + Math.floor(Math.random() * 900000));
    if (!existingRooms[code]) return code;
  }
  return String(100000 + Math.floor(Math.random() * 900000));
}

function buildProgressBoard(store, room) {
  const rows = room.players.map((p) => {
    const sessKey = `${room.roomCode}::${p.playerId}`;
    const sess = store.sessions[sessKey];
    return {
      playerId: p.playerId,
      studentName: p.studentName,
      carType: p.carType,
      currentQuestionIndex: sess?.currentQuestionIndex ?? 0,
      totalQuestions: sess?.assignedQuestionIds?.length ?? room.questionIds.length,
      correctCount: sess?.correctCount ?? 0,
      wrongAttempts: sess?.wrongAttempts ?? 0,
      repairCount: sess?.repairCount ?? 0,
      score: sess?.score ?? 0,
      phase: sess?.phase ?? 'driving',
      reachedEndpoint: sess?.phase === 'completed',
      finishPosition: sess?.finishPosition ?? null,
    };
  });

  return rows
    .sort((a, b) => {
      if (a.finishPosition && b.finishPosition) return a.finishPosition - b.finishPosition;
      if (a.finishPosition && !b.finishPosition) return -1;
      if (!a.finishPosition && b.finishPosition) return 1;
      if (b.correctCount !== a.correctCount) return b.correctCount - a.correctCount;
      if (b.score !== a.score) return b.score - a.score;
      return a.wrongAttempts - b.wrongAttempts;
    })
    .map((r, i) => ({ ...r, rank: i + 1 }));
}

function hydrateSessionForStudent(store, sess) {
  if (!sess) return null;
  const completedIds = Array.isArray(sess.completedQuestionIds) ? sess.completedQuestionIds : [];
  const qId = sess.assignedQuestionIds[sess.currentQuestionIndex] ?? null;
  const rawQ = qId && !completedIds.includes(qId) ? store.questions.find((q) => q.id === qId) : null;
  // Security: expose current question options ONLY during active question phase, NEVER expose correctAnswer!
  const exposeQuestion =
    rawQ && sess.phase === 'question' ? sanitizeQuestionPublic(rawQ) : null;

  return {
    sessionId: sess.sessionId,
    roomId: sess.roomId,
    roomCode: sess.roomCode,
    playerId: sess.playerId,
    assignedQuestionIds: sess.assignedQuestionIds,
    completedQuestionIds: completedIds,
    totalQuestions: sess.assignedQuestionIds.length,
    currentQuestionIndex: sess.currentQuestionIndex,
    phase: sess.phase,
    stateVersion: Number(sess.stateVersion || 1),
    driveDurationSeconds: sess.driveDurationSeconds,
    driveStartedAtMs: sess.driveStartedAtMs,
    driveDeadlineAtMs: sess.driveDeadlineAtMs,
    questionPhaseStartedAtMs: sess.questionPhaseStartedAtMs ?? null,
    score: sess.score,
    correctCount: sess.correctCount,
    wrongAttempts: sess.wrongAttempts,
    repairCount: sess.repairCount,
    totalDrivingSeconds: sess.totalDrivingSeconds,
    finishPosition: sess.finishPosition,
    startedAtMs: sess.startedAtMs,
    completedAtMs: sess.completedAtMs,
    currentQuestion: exposeQuestion,
  };
}

function hydrateRoomForClient(store, room) {
  return {
    roomId: room.roomId,
    roomCode: room.roomCode,
    creatorPlayerId: room.creatorPlayerId,
    status: room.status,
    stateVersion: Number(room.stateVersion || 1),
    questionCount: room.questionCount,
    questionIds: Array.isArray(room.questionIds) ? room.questionIds : [],
    questionSetName: room.questionSetName,
    weatherMode: room.weatherMode,
    countdownStartedAtMs: room.countdownStartedAtMs ?? null,
    countdownDeadlineAtMs: room.countdownDeadlineAtMs ?? null,
    players: room.players,
    progressBoard: buildProgressBoard(store, room),
    startedAtMs: room.startedAtMs,
    updatedAtMs: room.updatedAtMs,
  };
}

function pickSessionQuestions(allQuestions, count, categoryFilter) {
  let pool = allQuestions.filter(
    (q) => q.isActive && (!categoryFilter || categoryFilter === 'ALL' || q.category === categoryFilter),
  );
  if (pool.length === 0) {
    pool = allQuestions.filter((q) => q.isActive);
  }
  const shuffled = [...pool];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled.slice(0, Math.max(1, Math.min(shuffled.length, count)));
}

export async function handleRacingRequest(req, res, helpers) {
  const { path, readJsonBody, sendJson, getSupabaseConfig } = helpers;
  const cfg = getSupabaseConfig();
  const parsedUrl = new URL(req.url || path, 'http://localhost');

  // Public category / pool summary (no questions or answers exposed)
  if (req.method === 'GET' && path === '/api/racing/question-sets') {
    const store = loadStore();
    const active = store.questions.filter((q) => q.isActive);
    const byCategory = {};
    for (const q of active) {
      byCategory[q.category] = (byCategory[q.category] || 0) + 1;
    }
    sendJson(res, 200, {
      totalActive: active.length,
      categories: SYSTEM_DESIGN_CATEGORIES,
      countsByCategory: byCategory,
    });
    return true;
  }

  // -------------------- ADMIN QUESTION MANAGER ROUTES --------------------
  if (path.startsWith('/api/racing/admin/')) {
    const adminCode = checkAdminPasscode(req);
    if (!adminCode) {
      sendJson(res, 401, { error: 'Unauthorized: valid admin passcode required.' });
      return true;
    }

    if (req.method === 'GET' && path === '/api/racing/admin/questions') {
      const rpc = await trySupabaseRpc(cfg, 'admin_list_racing_questions', { p_admin_code: adminCode });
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

    if (req.method === 'POST' && path === '/api/racing/admin/questions') {
      const body = await readJsonBody(req);
      const check = validateQuestionPayload(body);
      if (!check.ok) {
        sendJson(res, 400, { error: check.error });
        return true;
      }

      const v = check.value;
      const rpc = await trySupabaseRpc(cfg, 'admin_save_racing_question', {
        p_admin_code: adminCode,
        p_id: null,
        p_question: v.question,
        p_option_a: v.optionA,
        p_option_b: v.optionB,
        p_option_c: v.optionC,
        p_option_d: v.optionD,
        p_correct_answer: v.correctAnswer,
        p_category: v.category,
        p_difficulty: v.difficulty,
        p_points: v.points,
        p_is_active: v.isActive,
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
      const dup = store.questions.some(
        (q) => q.question.toLowerCase() === v.question.toLowerCase() && q.correctAnswer === v.correctAnswer,
      );
      if (dup) {
        sendJson(res, 409, { error: 'A question with the same prompt and correct answer already exists.' });
        return true;
      }

      const now = new Date().toISOString();
      const created = { id: store.nextQuestionId, ...v, createdAt: now, updatedAt: now };
      store.nextQuestionId += 1;
      store.questions.push(created);
      saveStore(store);
      sendJson(res, 201, { question: created, storage: 'local' });
      return true;
    }

    const idMatch = path.match(/^\/api\/racing\/admin\/questions\/(\d+)$/);
    if (idMatch && (req.method === 'PUT' || req.method === 'PATCH')) {
      const id = Number(idMatch[1]);
      const body = await readJsonBody(req);

      if (req.method === 'PATCH' && body.isActive !== undefined && body.question === undefined) {
        const rpc = await trySupabaseRpc(cfg, 'admin_toggle_racing_question', {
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
        sendJson(res, 200, { question: found, storage: 'local' });
        return true;
      }

      const check = validateQuestionPayload(body);
      if (!check.ok) {
        sendJson(res, 400, { error: check.error });
        return true;
      }

      const v = check.value;
      const rpc = await trySupabaseRpc(cfg, 'admin_save_racing_question', {
        p_admin_code: adminCode,
        p_id: id,
        p_question: v.question,
        p_option_a: v.optionA,
        p_option_b: v.optionB,
        p_option_c: v.optionC,
        p_option_d: v.optionD,
        p_correct_answer: v.correctAnswer,
        p_category: v.category,
        p_difficulty: v.difficulty,
        p_points: v.points,
        p_is_active: v.isActive,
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
      store.questions[idx] = { ...store.questions[idx], ...v, updatedAt: new Date().toISOString() };
      saveStore(store);
      sendJson(res, 200, { question: store.questions[idx], storage: 'local' });
      return true;
    }

    if (idMatch && req.method === 'DELETE') {
      const id = Number(idMatch[1]);
      const rpc = await trySupabaseRpc(cfg, 'admin_delete_racing_question', {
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
      sendJson(res, 200, { deleted: true, id });
      return true;
    }

    if (req.method === 'POST' && path === '/api/racing/admin/parse-file') {
      const body = await readJsonBody(req);
      const parsed = parseUploadedRacingFile({
        fileName: body.fileName,
        base64Data: body.base64Data,
        csvText: body.csvText,
      });
      if (!parsed.ok) {
        sendJson(res, 400, { error: parsed.error, failedRows: parsed.failedRows || [] });
        return true;
      }
      sendJson(res, 200, parsed);
      return true;
    }

    if (req.method === 'POST' && path === '/api/racing/admin/import') {
      const body = await readJsonBody(req);
      let candidateRows = Array.isArray(body.rows) ? body.rows : null;
      let fileFailures = [];
      let fileDups = 0;

      if (!candidateRows) {
        const parsed = parseUploadedRacingFile({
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
        fileDups = parsed.duplicateInFileCount;
      }

      const rpc = await trySupabaseRpc(cfg, 'admin_import_racing_questions', {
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
          duplicates: Number(rpc.data?.duplicates || 0) + fileDups,
          failed: Number(rpc.data?.failed || 0) + Math.max(0, fileFailures.length - fileDups),
          storage: 'supabase',
        });
        return true;
      }

      const store = loadStore();
      const existingKeys = new Set(
        store.questions.map((q) => `${q.question.toLowerCase()}::${q.correctAnswer}`),
      );
      let inserted = 0;
      let duplicates = fileDups;
      let failed = Math.max(0, fileFailures.length - fileDups);
      const errors = [...fileFailures];
      const now = new Date().toISOString();

      for (const raw of candidateRows) {
        const check = validateQuestionPayload(raw);
        if (!check.ok) {
          failed += 1;
          errors.push({ question: raw.question, error: check.error });
          continue;
        }
        const key = `${check.value.question.toLowerCase()}::${check.value.correctAnswer}`;
        if (existingKeys.has(key)) {
          duplicates += 1;
          continue;
        }
        existingKeys.add(key);
        store.questions.push({ id: store.nextQuestionId, ...check.value, createdAt: now, updatedAt: now });
        store.nextQuestionId += 1;
        inserted += 1;
      }

      saveStore(store);
      sendJson(res, 200, { inserted, duplicates, failed, errors, storage: 'local' });
      return true;
    }

    sendJson(res, 404, { error: `Unknown racing admin route: ${path}` });
    return true;
  }

  // -------------------- MULTIPLAYER ROOM & GAMEPLAY ROUTES --------------------
  if (req.method === 'POST' && path === '/api/racing/room/create') {
    const body = await readJsonBody(req);
    const playerId = String(body.playerId || `p_${Date.now()}`).trim();
    const studentName = String(body.studentName || 'Driver 1').trim() || 'Driver 1';
    const carType = VALID_CARS.has(body.carType) ? body.carType : 'sports';
    const carColor = String(body.carColor || '#2563eb').trim();
    const questionCount = Math.max(1, Math.min(20, Number(body.questionCount || 5) || 5));
    const categoryFilter = String(body.category || 'ALL').trim();
    const weatherMode = ['day', 'sunset', 'night', 'clear', 'rain', 'dynamic'].includes(body.weatherMode)
      ? body.weatherMode
      : 'dynamic';

    const store = loadStore();
    const roomCode = generateRoomCode(store.rooms);
    const now = Date.now();
    const picked = pickSessionQuestions(store.questions, questionCount, categoryFilter);
    if (picked.length === 0) {
      sendJson(res, 400, { error: 'No active racing System Design questions available.' });
      return true;
    }

    const spawn = getSpawnPosition(0);
    const room = {
      roomId: `owr_${roomCode}_${now}`,
      roomCode,
      creatorPlayerId: playerId,
      status: 'lobby',
      stateVersion: 1,
      questionCount: picked.length,
      questionSetName: categoryFilter === 'ALL' ? 'All Active System Design Topics' : categoryFilter,
      categoryFilter,
      weatherMode,
      questionIds: picked.map((q) => q.id),
      countdownStartedAtMs: null,
      countdownDeadlineAtMs: null,
      players: [
        {
          playerId,
          studentName,
          carType,
          carColor,
          isCreator: true,
          isReady: true,
          connected: true,
          spawnIndex: 0,
        },
      ],
      startedAtMs: null,
      updatedAtMs: now,
    };

    store.rooms[roomCode] = room;
    store.vehicles[roomCode] = {
      [playerId]: {
        playerId,
        studentName,
        carType,
        carColor,
        posX: spawn.x,
        posY: spawn.y,
        posZ: spawn.z,
        rotY: spawn.rotY,
        speedKmh: 0,
        gear: 1,
        steeringAngle: 0,
        isBraking: false,
        isDamaged: false,
        repairProgress: 100,
        updatedAt: now,
      },
    };
    saveStore(store);
    await syncRoomSnapshotToRedis(store, roomCode);
    recordRoomActivity(roomCode);
    recordRoomCreate();

    sendJson(res, 201, { room: hydrateRoomForClient(store, room) });
    return true;
  }

  if (req.method === 'POST' && path === '/api/racing/room/join') {
    const joinStartMs = performance.now();
    const body = await readJsonBody(req);
    const roomCode = String(body.roomCode || '').replace(/\D/g, '').slice(0, 6);
    const playerId = String(body.playerId || '').trim();
    const studentName = String(body.studentName || 'Driver').trim() || 'Driver';
    const carType = VALID_CARS.has(body.carType) ? body.carType : 'supercar';
    const carColor = String(body.carColor || '#e11d48').trim();

    if (roomCode.length !== 6 || !playerId) {
      sendJson(res, 400, { error: 'Valid 6-digit room code and playerId are required.' });
      return true;
    }

    const store = loadStore();
    await hydrateRoomFromRedis(store, roomCode);
    const room = store.rooms[roomCode];
    if (!room) {
      sendJson(res, 404, { error: `Open World Racing room ${roomCode} not found.` });
      return true;
    }
    if (room.status === 'abandoned') {
      sendJson(res, 400, { error: 'This racing room has ended.' });
      return true;
    }

    const now = Date.now();
    let existing = room.players.find((p) => p.playerId === playerId);
    if (!existing) {
      if (room.players.length >= MAX_PLAYERS) {
        sendJson(res, 400, { error: `Room is full (max ${MAX_PLAYERS} players).` });
        return true;
      }
      const slot = room.players.length;
      existing = {
        playerId,
        studentName,
        carType,
        carColor,
        isCreator: false,
        isReady: false,
        connected: true,
        spawnIndex: slot,
      };
      room.players.push(existing);

      const spawn = getSpawnPosition(slot);
      store.vehicles[roomCode] = store.vehicles[roomCode] || {};
      store.vehicles[roomCode][playerId] = {
        playerId,
        studentName,
        carType,
        carColor,
        posX: spawn.x,
        posY: spawn.y,
        posZ: spawn.z,
        rotY: spawn.rotY,
        speedKmh: 0,
        gear: 1,
        steeringAngle: 0,
        isBraking: false,
        isDamaged: false,
        repairProgress: 100,
        updatedAt: now,
      };

      // If match already racing and player joins live or reconnects, create an active session cleanly
      if (room.status === 'racing') {
        const sessKey = `${roomCode}::${playerId}`;
        const joinDeadline = room.countdownDeadlineAtMs && room.countdownDeadlineAtMs > now
          ? room.countdownDeadlineAtMs
          : now + NORMAL_DRIVE_SECONDS * 1000;
        const joinStart = room.countdownDeadlineAtMs && room.countdownDeadlineAtMs > now
          ? (room.countdownStartedAtMs ?? now)
          : now;
        store.sessions[sessKey] = {
          sessionId: `r_sess_${roomCode}_${playerId}`,
          roomId: room.roomId,
          roomCode,
          playerId,
          assignedQuestionIds: [...room.questionIds],
          completedQuestionIds: [],
          currentQuestionIndex: 0,
          phase: 'driving',
          stateVersion: 1,
          driveDurationSeconds: NORMAL_DRIVE_SECONDS,
          driveStartedAtMs: joinStart,
          driveDeadlineAtMs: joinDeadline,
          questionPhaseStartedAtMs: null,
          score: 0,
          correctCount: 0,
          wrongAttempts: 0,
          repairCount: 0,
          totalDrivingSeconds: 0,
          finishPosition: null,
          startedAtMs: now,
          completedAtMs: null,
        };
      }
    } else {
      existing.connected = true;
      existing.studentName = studentName;
      if (room.status === 'lobby') {
        existing.carType = carType;
        existing.carColor = carColor;
      }
    }

    room.stateVersion = Number(room.stateVersion || 1) + 1;
    room.updatedAtMs = now;
    saveStore(store);
    await syncRoomSnapshotToRedis(store, roomCode);
    recordRoomActivity(roomCode);
    recordRoomJoinLatency(performance.now() - joinStartMs);
    const sess = store.sessions[`${roomCode}::${playerId}`] || null;
    sendJson(res, 200, {
      room: hydrateRoomForClient(store, room),
      session: hydrateSessionForStudent(store, sess),
      vehicles: Object.values(store.vehicles[roomCode] || {}),
    });
    return true;
  }

  if (req.method === 'POST' && path === '/api/racing/room/ready') {
    const body = await readJsonBody(req);
    const roomCode = String(body.roomCode || '').trim();
    const playerId = String(body.playerId || '').trim();
    const store = loadStore();
    await hydrateRoomFromRedis(store, roomCode, playerId);
    const room = store.rooms[roomCode];
    if (!room) {
      sendJson(res, 404, { error: 'Room not found.' });
      return true;
    }

    const player = room.players.find((p) => p.playerId === playerId);
    if (!player) {
      sendJson(res, 404, { error: 'Player not found in room.' });
      return true;
    }

    if (VALID_CARS.has(body.carType)) player.carType = body.carType;
    if (body.carColor) player.carColor = String(body.carColor);
    if (body.isReady !== undefined) player.isReady = Boolean(body.isReady);

    const v = store.vehicles[roomCode]?.[playerId];
    if (v) {
      v.carType = player.carType;
      v.carColor = player.carColor;
    }

    room.stateVersion = Number(room.stateVersion || 1) + 1;
    room.updatedAtMs = Date.now();
    saveStore(store);
    await syncRoomSnapshotToRedis(store, roomCode);
    sendJson(res, 200, { room: hydrateRoomForClient(store, room) });
    return true;
  }

  if (req.method === 'POST' && path === '/api/racing/room/configure') {
    const body = await readJsonBody(req);
    const roomCode = String(body.roomCode || '').trim();
    const playerId = String(body.playerId || '').trim();
    const store = loadStore();
    await hydrateRoomFromRedis(store, roomCode, playerId);
    const room = store.rooms[roomCode];
    if (!room) {
      sendJson(res, 404, { error: 'Room not found.' });
      return true;
    }
    if (room.creatorPlayerId !== playerId) {
      sendJson(res, 403, { error: 'Only the room creator can configure session settings.' });
      return true;
    }
    if (room.status !== 'lobby') {
      sendJson(res, 400, { error: 'Cannot reconfigure room after match starts.' });
      return true;
    }

    const count = Math.max(1, Math.min(20, Number(body.questionCount || room.questionCount) || 5));
    const category = body.category !== undefined ? String(body.category) : room.categoryFilter || 'ALL';
    const picked = pickSessionQuestions(store.questions, count, category);
    if (picked.length === 0) {
      sendJson(res, 400, { error: 'No active questions match this category.' });
      return true;
    }

    room.questionCount = picked.length;
    room.categoryFilter = category;
    room.questionSetName = category === 'ALL' ? 'All Active System Design Topics' : category;
    room.questionIds = picked.map((q) => q.id);
    if (['day', 'sunset', 'night', 'clear', 'rain', 'dynamic'].includes(body.weatherMode)) {
      room.weatherMode = body.weatherMode;
    }
    room.stateVersion = Number(room.stateVersion || 1) + 1;
    room.updatedAtMs = Date.now();
    saveStore(store);
    await syncRoomSnapshotToRedis(store, roomCode);
    sendJson(res, 200, { room: hydrateRoomForClient(store, room) });
    return true;
  }

  if (req.method === 'POST' && path === '/api/racing/room/start') {
    const body = await readJsonBody(req);
    const roomCode = String(body.roomCode || '').trim();
    const playerId = String(body.playerId || '').trim();
    const store = loadStore();
    await hydrateRoomFromRedis(store, roomCode);
    const room = store.rooms[roomCode];
    if (!room) {
      sendJson(res, 404, { error: 'Room not found.' });
      return true;
    }
    if (room.creatorPlayerId !== playerId) {
      sendJson(res, 403, { error: 'Only the room creator can start the race.' });
      return true;
    }

    const connected = room.players.filter((p) => p.connected);
    if (connected.length < MIN_PLAYERS) {
      sendJson(res, 400, {
        error: `Mandatory multiplayer: at least ${MIN_PLAYERS} players must be connected before starting.`,
      });
      return true;
    }

    const unready = connected.filter((p) => !p.isCreator && !p.isReady);
    if (unready.length > 0) {
      sendJson(res, 400, {
        error: `All joined players must be ready (${unready.map((u) => u.studentName).join(', ')} not ready).`,
      });
      return true;
    }

    const now = Date.now();
    if (room.status === 'lobby') {
      const countdownDeadline = now + NORMAL_DRIVE_SECONDS * 1000;
      room.status = 'racing';
      room.stateVersion = Number(room.stateVersion || 1) + 1;
      room.startedAtMs = now;
      room.countdownStartedAtMs = now;
      room.countdownDeadlineAtMs = countdownDeadline;
      room.updatedAtMs = now;
      store.vehicles[roomCode] = store.vehicles[roomCode] || {};

      room.players.forEach((p, idx) => {
        const spawn = getSpawnPosition(p.spawnIndex ?? idx);
        store.vehicles[roomCode][p.playerId] = {
          playerId: p.playerId,
          studentName: p.studentName,
          carType: p.carType,
          carColor: p.carColor,
          posX: spawn.x,
          posY: spawn.y,
          posZ: spawn.z,
          rotY: spawn.rotY,
          speedKmh: 0,
          gear: 1,
          steeringAngle: 0,
          isBraking: false,
          isDamaged: false,
          repairProgress: 100,
          updatedAt: now,
        };

        store.sessions[`${roomCode}::${p.playerId}`] = {
          sessionId: `r_sess_${roomCode}_${p.playerId}`,
          roomId: room.roomId,
          roomCode,
          playerId: p.playerId,
          assignedQuestionIds: [...room.questionIds],
          completedQuestionIds: [],
          currentQuestionIndex: 0,
          phase: 'driving',
          stateVersion: 1,
          driveDurationSeconds: NORMAL_DRIVE_SECONDS,
          driveStartedAtMs: now,
          driveDeadlineAtMs: countdownDeadline,
          questionPhaseStartedAtMs: null,
          score: 0,
          correctCount: 0,
          wrongAttempts: 0,
          repairCount: 0,
          totalDrivingSeconds: 0,
          finishPosition: null,
          startedAtMs: now,
          completedAtMs: null,
        };
      });
      saveStore(store);
      await syncRoomSnapshotToRedis(store, roomCode);
      recordRoomActivity(roomCode);
      recordRoomStart();
    }

    const mySession = store.sessions[`${roomCode}::${playerId}`] || null;
    sendJson(res, 200, {
      room: hydrateRoomForClient(store, room),
      session: hydrateSessionForStudent(store, mySession),
      vehicles: Object.values(store.vehicles[roomCode] || {}),
    });
    return true;
  }

  const stateMatch = path.match(/^\/api\/racing\/room\/(\d{6})\/state$/);
  if (req.method === 'GET' && stateMatch) {
    const roomCode = stateMatch[1];
    const playerId = String(parsedUrl.searchParams.get('playerId') || '').trim();
    const store = loadStore();
    await hydrateRoomFromRedis(store, roomCode);
    const room = store.rooms[roomCode];
    if (!room) {
      sendJson(res, 404, { error: 'Room not found.' });
      return true;
    }

    const sess = playerId ? store.sessions[`${roomCode}::${playerId}`] || null : null;
    sendJson(res, 200, {
      serverTimeMs: Date.now(),
      room: hydrateRoomForClient(store, room),
      session: hydrateSessionForStudent(store, sess),
      vehicles: Object.values(store.vehicles[roomCode] || {}),
    });
    return true;
  }

  // Idempotent Vercel cold-lambda room & session recovery (prevents "session expired" across serverless instances)
  if (req.method === 'POST' && path === '/api/racing/room/recover') {
    const body = await readJsonBody(req);
    const clientRoom = body.room;
    const clientSess = body.session;
    const clientVehicle = body.vehicle;
    const roomCode = String(clientRoom?.roomCode || '').replace(/\D/g, '').slice(0, 6);
    const playerId = String(body.playerId || clientSess?.playerId || '').trim();
    if (roomCode.length !== 6 || !playerId) {
      sendJson(res, 400, { error: 'Valid roomCode and playerId required.' });
      return true;
    }

    const store = loadStore();
    await hydrateRoomFromRedis(store, roomCode);
    const now = Date.now();
    if (!store.rooms[roomCode]) {
      const hasClientIds = Array.isArray(clientRoom?.questionIds) && clientRoom.questionIds.length > 0;
      const hasSessIds = Array.isArray(clientSess?.assignedQuestionIds) && clientSess.assignedQuestionIds.length > 0;
      const picked = hasClientIds || hasSessIds
        ? []
        : pickSessionQuestions(store.questions, Number(clientRoom?.questionCount || 5), clientRoom?.categoryFilter || 'ALL');
      const restoredIds = hasClientIds
        ? clientRoom.questionIds
        : hasSessIds
          ? clientSess.assignedQuestionIds
          : picked.map((q) => q.id);
      store.rooms[roomCode] = {
        roomId: clientRoom?.roomId || `owr_${roomCode}_${now}`,
        roomCode,
        creatorPlayerId: clientRoom?.creatorPlayerId || playerId,
        status: clientRoom?.status || 'racing',
        stateVersion: Math.max(1, Number(clientRoom?.stateVersion || 1)),
        questionCount: Number(clientRoom?.questionCount || restoredIds.length || 5),
        questionSetName: clientRoom?.questionSetName || 'All Active System Design Topics',
        categoryFilter: clientRoom?.categoryFilter || 'ALL',
        weatherMode: clientRoom?.weatherMode || 'dynamic',
        questionIds: restoredIds,
        countdownStartedAtMs: clientRoom?.countdownStartedAtMs ?? null,
        countdownDeadlineAtMs: clientRoom?.countdownDeadlineAtMs ?? null,
        players: Array.isArray(clientRoom?.players) ? clientRoom.players : [],
        startedAtMs: clientRoom?.startedAtMs || now,
        updatedAtMs: now,
      };
    }

    const room = store.rooms[roomCode];
    if (!room.players.some((p) => p.playerId === playerId)) {
      const cp = Array.isArray(clientRoom?.players) ? clientRoom.players.find((p) => p.playerId === playerId) : null;
      room.players.push({
        playerId,
        studentName: cp?.studentName || clientVehicle?.studentName || 'Driver',
        carType: VALID_CARS.has(cp?.carType) ? cp.carType : 'sports',
        carColor: cp?.carColor || '#2563eb',
        isCreator: Boolean(cp?.isCreator),
        isReady: true,
        connected: true,
        spawnIndex: Number(cp?.spawnIndex ?? room.players.length),
      });
    }

    const sessKey = `${roomCode}::${playerId}`;
    if (!store.sessions[sessKey] && room.status === 'racing') {
      const assignedIds = Array.isArray(clientSess?.assignedQuestionIds) && clientSess.assignedQuestionIds.length > 0
        ? clientSess.assignedQuestionIds
        : room.questionIds;
      const completedIds = Array.isArray(clientSess?.completedQuestionIds)
        ? clientSess.completedQuestionIds
        : [];
      store.sessions[sessKey] = {
        sessionId: clientSess?.sessionId || `r_sess_${roomCode}_${playerId}`,
        roomId: room.roomId,
        roomCode,
        playerId,
        assignedQuestionIds: assignedIds,
        completedQuestionIds: completedIds,
        currentQuestionIndex: Math.max(0, Number(clientSess?.currentQuestionIndex || 0)),
        phase: clientSess?.phase || 'driving',
        stateVersion: Math.max(1, Number(clientSess?.stateVersion || 1)),
        driveDurationSeconds: Number(clientSess?.driveDurationSeconds || NORMAL_DRIVE_SECONDS),
        driveStartedAtMs: Number(clientSess?.driveStartedAtMs || room.countdownStartedAtMs || now),
        driveDeadlineAtMs: Number(clientSess?.driveDeadlineAtMs || room.countdownDeadlineAtMs || (now + NORMAL_DRIVE_SECONDS * 1000)),
        questionPhaseStartedAtMs: clientSess?.questionPhaseStartedAtMs ?? null,
        score: Math.max(0, Number(clientSess?.score || 0)),
        correctCount: Math.max(0, Number(clientSess?.correctCount || 0)),
        wrongAttempts: Math.max(0, Number(clientSess?.wrongAttempts || 0)),
        repairCount: Math.max(0, Number(clientSess?.repairCount || 0)),
        totalDrivingSeconds: Math.max(0, Number(clientSess?.totalDrivingSeconds || 0)),
        finishPosition: clientSess?.finishPosition ?? null,
        startedAtMs: Number(clientSess?.startedAtMs || now),
        completedAtMs: clientSess?.completedAtMs ?? null,
      };
    }

    if (clientVehicle && typeof clientVehicle.posX === 'number') {
      store.vehicles[roomCode] = store.vehicles[roomCode] || {};
      store.vehicles[roomCode][playerId] = {
        ...clientVehicle,
        playerId,
        updatedAt: now,
      };
    }

    saveStore(store);
    await syncRoomSnapshotToRedis(store, roomCode);
    sendJson(res, 200, {
      recovered: true,
      serverTimeMs: now,
      room: hydrateRoomForClient(store, room),
      session: hydrateSessionForStudent(store, store.sessions[sessKey] || null),
      vehicles: Object.values(store.vehicles[roomCode] || {}),
    });
    return true;
  }

  if (req.method === 'POST' && path === '/api/racing/telemetry') {
    const body = await readJsonBody(req);
    const roomCode = String(body.roomCode || '').trim();
    const playerId = String(body.playerId || '').trim();
    const store = loadStore();
    if (!store.rooms[roomCode]) {
      await hydrateRoomFromRedis(store, roomCode, playerId);
    }
    const room = store.rooms[roomCode];
    if (!room) {
      sendJson(res, 404, { error: 'Room not found.' });
      return true;
    }

    const p = room.players.find((pl) => pl.playerId === playerId);
    if (!p) {
      sendJson(res, 403, { error: 'Player does not belong to room.' });
      return true;
    }
    const sess = store.sessions[`${roomCode}::${playerId}`];
    const isDamaged = sess ? sess.phase === 'breakdown' || sess.phase === 'repair' : false;

    store.vehicles[roomCode] = store.vehicles[roomCode] || {};
    store.vehicles[roomCode][playerId] = {
      playerId,
      studentName: p.studentName,
      carType: p.carType,
      carColor: p.carColor,
      posX: Number(body.posX ?? 0),
      posY: Number(body.posY ?? 0.9),
      posZ: Number(body.posZ ?? 0),
      rotY: Number(body.rotY ?? 0),
      velX: Number(body.velX ?? 0),
      velZ: Number(body.velZ ?? 0),
      yawRate: Number(body.yawRate ?? 0),
      speedKmh: isDamaged ? 0 : Math.max(0, Math.min(290, Number(body.speedKmh ?? 0))),
      gear: Number(body.gear ?? 1),
      rpmRatio: Math.max(0, Math.min(1, Number(body.rpmRatio ?? 0.2))),
      steeringAngle: Number(body.steeringAngle ?? 0),
      isBraking: Boolean(body.isBraking),
      isDrifting: Boolean(body.isDrifting),
      collisionDamage: Math.max(0, Math.min(100, Number(body.collisionDamage ?? 0))),
      frontDamage: Math.max(0, Math.min(1, Number(body.frontDamage ?? 0))),
      rearDamage: Math.max(0, Math.min(1, Number(body.rearDamage ?? 0))),
      isDamaged,
      repairProgress: isDamaged ? 0 : 100,
      updatedAt: Date.now(),
    };
    saveStore(store, true);

    sendJson(res, 200, {
      ok: true,
      vehicles: Object.values(store.vehicles[roomCode]),
    });
    return true;
  }

  // Advance driving timer -> question OR final_drive -> endpoint_approach (Authoritative countdown deadline enforced!)
  if (req.method === 'POST' && path === '/api/racing/phase-advance') {
    const transitionStartMs = performance.now();
    const body = await readJsonBody(req);
    const roomCode = String(body.roomCode || '').trim();
    const playerId = String(body.playerId || '').trim();
    const store = loadStore();
    await hydrateRoomFromRedis(store, roomCode);
    const room = store.rooms[roomCode];
    const sessKey = `${roomCode}::${playerId}`;
    const sess = store.sessions[sessKey];
    if (!room || !sess) {
      sendJson(res, 404, { error: 'Active racing session not found.' });
      return true;
    }

    // Idempotent: if already transitioned out of driving/final_drive, return current authoritative state
    if (sess.phase === 'question' || sess.phase === 'endpoint_approach' || sess.phase === 'completed') {
      recordDuplicateEventDropped();
      sendJson(res, 200, {
        room: hydrateRoomForClient(store, room),
        session: hydrateSessionForStudent(store, sess),
      });
      return true;
    }

    const now = Date.now();
    // Strict authoritative deadline check: never reveal question while countdown is still above 00:00
    if ((sess.phase === 'driving' || sess.phase === 'final_drive') && now < sess.driveDeadlineAtMs - COUNTDOWN_ROUNDING_TOLERANCE_MS) {
      sendJson(res, 409, {
        error: 'Drive timer has not expired yet.',
        remainingMs: Math.max(0, sess.driveDeadlineAtMs - now),
        session: hydrateSessionForStudent(store, sess),
      });
      return true;
    }

    // Prevent duplicate concurrent transitions via short-lived atomic lock
    const lock = await acquireIdempotencyLock(`owr:phase:${roomCode}:${playerId}:${sess.currentQuestionIndex}:${sess.phase}`, 3);
    if (!lock.acquired) {
      sendJson(res, 200, {
        room: hydrateRoomForClient(store, room),
        session: hydrateSessionForStudent(store, sess),
      });
      return true;
    }

    // Never reopen a question that is already completed
    const completedIds = Array.isArray(sess.completedQuestionIds) ? sess.completedQuestionIds : [];
    sess.completedQuestionIds = completedIds;
    while (
      sess.currentQuestionIndex < sess.assignedQuestionIds.length &&
      completedIds.includes(sess.assignedQuestionIds[sess.currentQuestionIndex])
    ) {
      sess.currentQuestionIndex += 1;
    }

    if (sess.phase === 'driving') {
      sess.totalDrivingSeconds += sess.driveDurationSeconds;
      if (sess.currentQuestionIndex >= sess.assignedQuestionIds.length) {
        sess.phase = 'final_drive';
        sess.driveDurationSeconds = NORMAL_DRIVE_SECONDS;
        sess.driveStartedAtMs = now;
        sess.driveDeadlineAtMs = now + NORMAL_DRIVE_SECONDS * 1000;
      } else {
        sess.phase = 'question';
        sess.questionPhaseStartedAtMs = now;
      }
    } else if (sess.phase === 'final_drive') {
      sess.totalDrivingSeconds += sess.driveDurationSeconds;
      sess.phase = 'endpoint_approach';
    }

    const transitionKey = `${sess.phase}:${sess.currentQuestionIndex}`;
    const isNewRoomTransition = room.lastTransitionKey !== transitionKey;
    if (isNewRoomTransition) {
      room.lastTransitionKey = transitionKey;
    }

    sess.stateVersion = Number(sess.stateVersion || 1) + 1;
    room.stateVersion = Number(room.stateVersion || 1) + 1;
    room.updatedAtMs = now;
    saveStore(store);
    await syncRoomSnapshotToRedis(store, roomCode, playerId);
    recordRoomActivity(roomCode);
    if (isNewRoomTransition) {
      recordTransitionLatency(performance.now() - transitionStartMs);
    }
    sendJson(res, 200, {
      room: hydrateRoomForClient(store, room),
      session: hydrateSessionForStudent(store, sess),
    });
    return true;
  }

  // Server-Authoritative Answer Validation
  if (req.method === 'POST' && path === '/api/racing/answer') {
    const body = await readJsonBody(req);
    const roomCode = String(body.roomCode || '').trim();
    const playerId = String(body.playerId || '').trim();
    const questionId = Number(body.questionId);
    const selectedOption = String(body.selectedOption || '').trim().toUpperCase();
    const selectedText = typeof body.selectedText === 'string' ? body.selectedText.trim() : '';

    if (!VALID_OPTIONS.has(selectedOption)) {
      sendJson(res, 400, { error: 'Selected option must be A, B, C, or D.' });
      return true;
    }

    const store = loadStore();
    await hydrateRoomFromRedis(store, roomCode);
    const room = store.rooms[roomCode];
    const sess = store.sessions[`${roomCode}::${playerId}`];
    if (!room || !sess) {
      sendJson(res, 404, { error: 'Racing session not found.' });
      return true;
    }

    // Atomic duplicate-click guard
    const lock = await acquireIdempotencyLock(`owr:ans:${roomCode}:${playerId}:${questionId}:${selectedOption}`, 3);
    if (!lock.acquired) {
      sendJson(res, 200, {
        alreadySolved: true,
        isCorrect: false,
        pointsAwarded: 0,
        session: hydrateSessionForStudent(store, sess),
        room: hydrateRoomForClient(store, room),
      });
      return true;
    }

    const completedIds = Array.isArray(sess.completedQuestionIds) ? sess.completedQuestionIds : [];
    sess.completedQuestionIds = completedIds;

    // Idempotent check BEFORE phase check: duplicate retries for an already solved question never error out
    const ansKey = `${sess.sessionId}::${questionId}`;
    const priorAttempts = store.answers[ansKey] || [];
    if (completedIds.includes(questionId) || priorAttempts.some((a) => a.isCorrect)) {
      sendJson(res, 200, {
        alreadySolved: true,
        isCorrect: true,
        pointsAwarded: 0,
        session: hydrateSessionForStudent(store, sess),
        room: hydrateRoomForClient(store, room),
      });
      return true;
    }

    if (sess.phase !== 'question') {
      sendJson(res, 409, {
        error: 'Cannot submit an answer outside question phase.',
        session: hydrateSessionForStudent(store, sess),
        room: hydrateRoomForClient(store, room),
      });
      return true;
    }

    const expectedQId = sess.assignedQuestionIds[sess.currentQuestionIndex];
    if (expectedQId !== questionId) {
      sendJson(res, 400, {
        error: 'Question mismatch — skipping questions is not permitted.',
        session: hydrateSessionForStudent(store, sess),
      });
      return true;
    }

    const q = store.questions.find((item) => item.id === expectedQId);
    if (!q) {
      sendJson(res, 404, { error: 'Assigned question not found.' });
      return true;
    }

    // Strict validation against the authoritative question record's correct option & text
    const optionTextMap = {
      A: String(q.optionA || '').trim(),
      B: String(q.optionB || '').trim(),
      C: String(q.optionC || '').trim(),
      D: String(q.optionD || '').trim(),
    };
    const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const expectedCorrectOption = String(q.correctAnswer || '').trim().toUpperCase();
    const expectedCorrectText = optionTextMap[expectedCorrectOption] || '';
    const letterMatches = selectedOption === expectedCorrectOption;
    const textMatches = selectedText
      ? norm(selectedText) === norm(expectedCorrectText)
      : true;
    const isCorrect = letterMatches && textMatches;

    const now = Date.now();
    const pointsAwarded = isCorrect ? q.points : 0;

    priorAttempts.push({
      attemptNumber: priorAttempts.length + 1,
      selectedOption,
      isCorrect,
      pointsAwarded,
      answeredAt: now,
    });
    store.answers[ansKey] = priorAttempts;

    if (isCorrect) {
      if (!completedIds.includes(expectedQId)) {
        completedIds.push(expectedQId);
      }
      sess.correctCount = completedIds.length;
      sess.score += pointsAwarded;
      sess.currentQuestionIndex += 1;
      sess.driveDurationSeconds = NORMAL_DRIVE_SECONDS;
      sess.driveStartedAtMs = now;
      sess.driveDeadlineAtMs = now + NORMAL_DRIVE_SECONDS * 1000;
      sess.questionPhaseStartedAtMs = null;
      sess.phase =
        sess.currentQuestionIndex >= sess.assignedQuestionIds.length
          ? 'final_drive'
          : 'driving';
    } else {
      // Wrong answer -> Vehicle Breakdown, and advance past this question so the next question comes after repair!
      if (!completedIds.includes(expectedQId)) {
        completedIds.push(expectedQId);
      }
      sess.wrongAttempts += 1;
      sess.currentQuestionIndex += 1;
      sess.phase = 'breakdown';
      sess.questionPhaseStartedAtMs = null;
      if (store.vehicles[roomCode]?.[playerId]) {
        store.vehicles[roomCode][playerId].isDamaged = true;
        store.vehicles[roomCode][playerId].speedKmh = 0;
        store.vehicles[roomCode][playerId].repairProgress = 0;
      }
    }

    sess.stateVersion = Number(sess.stateVersion || 1) + 1;
    room.stateVersion = Number(room.stateVersion || 1) + 1;
    room.updatedAtMs = now;
    saveStore(store);
    await syncRoomSnapshotToRedis(store, roomCode, playerId);
    recordRoomActivity(roomCode);
    recordAnswerSubmission(isCorrect);

    sendJson(res, 200, {
      alreadySolved: false,
      isCorrect,
      correctOption: expectedCorrectOption,
      pointsAwarded,
      session: hydrateSessionForStudent(store, sess),
      room: hydrateRoomForClient(store, room),
    });
    return true;
  }

  // Interactive Vehicle Repair Completion -> Unlocks 15s Recovery Drive!
  if (req.method === 'POST' && path === '/api/racing/repair') {
    const body = await readJsonBody(req);
    const roomCode = String(body.roomCode || '').trim();
    const playerId = String(body.playerId || '').trim();
    const store = loadStore();
    await hydrateRoomFromRedis(store, roomCode, playerId);
    const room = store.rooms[roomCode];
    const sess = store.sessions[`${roomCode}::${playerId}`];
    if (!room || !sess) {
      sendJson(res, 404, { error: 'Racing session not found.' });
      return true;
    }

    if (sess.phase !== 'breakdown' && sess.phase !== 'repair') {
      sendJson(res, 409, {
        error: 'Vehicle does not need repair right now.',
        session: hydrateSessionForStudent(store, sess),
      });
      return true;
    }

    const now = Date.now();
    sess.repairCount += 1;
    sess.phase =
      sess.currentQuestionIndex >= sess.assignedQuestionIds.length
        ? 'final_drive'
        : 'driving';
    sess.driveDurationSeconds = REPAIR_DRIVE_SECONDS;
    sess.driveStartedAtMs = now;
    sess.driveDeadlineAtMs = now + REPAIR_DRIVE_SECONDS * 1000;
    sess.stateVersion = Number(sess.stateVersion || 1) + 1;

    if (store.vehicles[roomCode]?.[playerId]) {
      store.vehicles[roomCode][playerId].isDamaged = false;
      store.vehicles[roomCode][playerId].repairProgress = 100;
    }

    room.stateVersion = Number(room.stateVersion || 1) + 1;
    room.updatedAtMs = now;
    saveStore(store);
    await syncRoomSnapshotToRedis(store, roomCode, playerId);
    recordRoomActivity(roomCode);
    sendJson(res, 200, {
      repaired: true,
      nextDriveSeconds: REPAIR_DRIVE_SECONDS,
      session: hydrateSessionForStudent(store, sess),
      room: hydrateRoomForClient(store, room),
    });
    return true;
  }

  // Endpoint Arrival Verification & Individual Victory Completion
  if (req.method === 'POST' && path === '/api/racing/complete') {
    const body = await readJsonBody(req);
    const roomCode = String(body.roomCode || '').trim();
    const playerId = String(body.playerId || '').trim();
    const posX = Number(body.posX ?? NaN);
    const posZ = Number(body.posZ ?? NaN);

    const store = loadStore();
    await hydrateRoomFromRedis(store, roomCode, playerId);
    const room = store.rooms[roomCode];
    const sess = store.sessions[`${roomCode}::${playerId}`];
    if (!room || !sess) {
      sendJson(res, 404, { error: 'Racing session not found.' });
      return true;
    }

    if (sess.phase === 'completed') {
      sendJson(res, 200, {
        alreadyCompleted: true,
        session: hydrateSessionForStudent(store, sess),
        room: hydrateRoomForClient(store, room),
      });
      return true;
    }

    if (sess.currentQuestionIndex < sess.assignedQuestionIds.length) {
      sendJson(res, 400, {
        error: `Answer all ${sess.assignedQuestionIds.length} System Design questions before finishing (${sess.currentQuestionIndex}/${sess.assignedQuestionIds.length}).`,
      });
      return true;
    }

    const now = Date.now();
    if (sess.phase === 'final_drive' && now < sess.driveDeadlineAtMs - 800) {
      sendJson(res, 400, {
        error: 'Complete your final driving countdown before crossing the Finish Line!',
      });
      return true;
    }

    if (sess.phase !== 'endpoint_approach' && sess.phase !== 'final_drive') {
      sendJson(res, 400, { error: 'Cannot finish race during current phase.' });
      return true;
    }

    const dx = posX - ENDPOINT_POS.x;
    const dz = posZ - ENDPOINT_POS.z;
    if (!Number.isFinite(posX) || !Number.isFinite(posZ) || dx * dx + dz * dz > (ENDPOINT_POS.radius + 6) ** 2) {
      sendJson(res, 400, { error: 'Drive inside the Finish Plaza endpoint marker to complete the race.' });
      return true;
    }

    // Determine next finish position among players in this room without forcing others to end
    const finishedCount = Object.values(store.sessions).filter(
      (s) => s.roomCode === roomCode && s.phase === 'completed',
    ).length;

    if (sess.phase === 'final_drive') {
      sess.totalDrivingSeconds += sess.driveDurationSeconds;
    } else {
      const extraSec = Math.max(1, Math.round((now - sess.driveDeadlineAtMs) / 1000));
      sess.totalDrivingSeconds += extraSec;
    }
    sess.finishPosition = finishedCount + 1;
    sess.phase = 'completed';
    sess.completedAtMs = now;
    sess.stateVersion = Number(sess.stateVersion || 1) + 1;

    const totalPlayers = room.players.length;
    const newFinished = finishedCount + 1;
    if (newFinished >= totalPlayers) {
      room.status = 'completed';
    }
    room.stateVersion = Number(room.stateVersion || 1) + 1;
    room.updatedAtMs = now;
    saveStore(store);
    await syncRoomSnapshotToRedis(store, roomCode, playerId);
    recordRoomActivity(roomCode);

    sendJson(res, 200, {
      completed: true,
      finishPosition: sess.finishPosition,
      session: hydrateSessionForStudent(store, sess),
      room: hydrateRoomForClient(store, room),
    });
    return true;
  }

  sendJson(res, 404, { error: `Unknown Open World Racing API route: ${req.method} ${path}` });
  return true;
}
