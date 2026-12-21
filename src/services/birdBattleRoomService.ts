import { evaluateAnswerLocally } from '../engine/satEvaluator.ts';
import {
  BIRD_BATTLE_QUESTION_COUNT,
  BIRD_POINTS_PER_CORRECT,
  BIRD_QUESTION_DURATION_SECONDS,
  computeBuildingHealthPercent,
  createUnlockedBirdIfEligible,
  evaluateBirdBattleOutcome,
  getBirdBattleQuestions,
  isTeamEliminated,
  validateLaunchPermission,
} from '../engine/birdBattleEngine.ts';
import { createInitialFortressBlocks } from '../three/birdPhysicsWorld.ts';
import type {
  BirdAmmoToken,
  BirdBattleRoom,
  BirdLaunchEvent,
  BuildingBlockSnapshot,
  CharacterId,
  SatOptionLetter,
  SatParticipant,
  SatRoomSubmission,
  SatTeamId,
} from '../types/game.ts';
import {
  generateUnusedLocalCode,
  isDuplicateRoomError,
  sanitizeRoomCode,
  supabase,
} from './roomService.ts';
import { apiService } from './apiService.ts';
import { balanceTeams, chooseBalancedTeam } from '../engine/satMultiplayerEngine.ts';

const BIRD_ROOM_PREFIX = 'edugames_bird_room_';
const BIRD_SUB_PREFIX = 'edugames_bird_sub_';
const BIRD_CHANNEL_NAME = 'edugames_bird_battle_sync';
const inFlightBirdAdvances = new Map<string, Promise<BirdBattleRoom | null>>();
const birdRealtimeHealthy = new Map<string, boolean>();

function collectLocalSubmissions(
  roomCode: string,
  baseSubmissions: SatRoomSubmission[]
): SatRoomSubmission[] {
  if (typeof window === 'undefined') return baseSubmissions;
  const map = new Map<string, SatRoomSubmission>();
  for (const s of baseSubmissions) {
    map.set(`${s.questionId}:${s.playerId}`, s);
  }
  const prefix = `${BIRD_SUB_PREFIX}${roomCode}_`;
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith(prefix)) {
      try {
        const sub = JSON.parse(localStorage.getItem(key) || '') as SatRoomSubmission;
        map.set(`${sub.questionId}:${sub.playerId}`, sub);
      } catch {
        // ignore corrupted cache entries
      }
    }
  }
  return Array.from(map.values()).sort((a, b) => a.submittedAt - b.submittedAt);
}

function hydrateLocalRoom(room: BirdBattleRoom): BirdBattleRoom {
  if (typeof window === 'undefined') return room;
  const mergedSubs = collectLocalSubmissions(room.roomCode, room.submissions);
  // Ensure every correct submission has a synced bird token if another tab submitted simultaneously
  const birdMap = new Map<string, BirdAmmoToken>();
  for (const b of room.birds) {
    birdMap.set(`${b.questionId}:${b.playerId}`, b);
  }
  for (const sub of mergedSubs) {
    if (sub.isCorrect && !birdMap.has(`${sub.questionId}:${sub.playerId}`)) {
      const p = room.participants.find((pt) => pt.playerId === sub.playerId);
      if (p) {
        const token = createUnlockedBirdIfEligible(
          Array.from(birdMap.values()),
          p,
          sub.questionId,
          true,
          sub.submittedAt
        );
        if (token) birdMap.set(`${token.questionId}:${token.playerId}`, token);
      }
    }
  }
  const birds = Array.from(birdMap.values()).sort((a, b) => a.unlockedAt - b.unlockedAt);
  const blueHealth = computeBuildingHealthPercent(room.blocks, 'BLUE');
  const orangeHealth = computeBuildingHealthPercent(room.blocks, 'ORANGE');
  return {
    ...room,
    submissions: mergedSubs,
    birds,
    blueHealth,
    orangeHealth,
  };
}

function saveLocalBirdRoom(room: BirdBattleRoom): BirdBattleRoom {
  if (typeof window === 'undefined') return room;
  const hydrated = hydrateLocalRoom(room);
  localStorage.setItem(`${BIRD_ROOM_PREFIX}${room.roomCode}`, JSON.stringify(hydrated));
  if (typeof BroadcastChannel !== 'undefined') {
    const bc = new BroadcastChannel(BIRD_CHANNEL_NAME);
    bc.postMessage(hydrated);
    bc.close();
  }
  return hydrated;
}

function loadLocalBirdRoom(roomCode: string): BirdBattleRoom | null {
  if (typeof window === 'undefined') return null;
  const raw = localStorage.getItem(`${BIRD_ROOM_PREFIX}${roomCode}`);
  if (!raw) return null;
  return hydrateLocalRoom(JSON.parse(raw) as BirdBattleRoom);
}

async function persistBirdRoom(room: BirdBattleRoom): Promise<BirdBattleRoom> {
  const stamped: BirdBattleRoom = { ...room, updatedAt: Date.now() };
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('bird_battle_rooms')
        .upsert(
          {
            room_code: stamped.roomCode,
            payload: stamped,
            updated_at: new Date(stamped.updatedAt).toISOString(),
          },
          { onConflict: 'room_code' }
        )
        .select('payload')
        .single();
      if (!error && data && (data as { payload?: BirdBattleRoom }).payload) {
        const synced = (data as { payload: BirdBattleRoom }).payload;
        saveLocalBirdRoom(synced);
        return synced;
      }
    } catch {
      // Fallback to API relay
    }
  }
  if (typeof fetch !== 'undefined') {
    try {
      const res = await fetch('/api/rooms/bird', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          room_code: stamped.roomCode,
          payload: stamped,
          updated_at: new Date(stamped.updatedAt).toISOString(),
        }),
      });
      if (res.ok) {
        const json = (await res.json()) as { row?: { payload?: BirdBattleRoom } };
        if (json.row?.payload) {
          saveLocalBirdRoom(json.row.payload);
          return json.row.payload;
        }
      }
    } catch {
      // fall through to local
    }
  }
  return saveLocalBirdRoom(stamped);
}

async function insertUniqueBirdRoom(
  room: BirdBattleRoom
): Promise<{ room: BirdBattleRoom | null; duplicate: boolean }> {
  const stamped: BirdBattleRoom = { ...room, updatedAt: Date.now() };
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('bird_battle_rooms')
        .insert({
          room_code: stamped.roomCode,
          payload: stamped,
          updated_at: new Date(stamped.updatedAt).toISOString(),
        })
        .select('payload')
        .single();
      if (!error && data && (data as { payload?: BirdBattleRoom }).payload) {
        const synced = (data as { payload: BirdBattleRoom }).payload;
        saveLocalBirdRoom(synced);
        return { room: synced, duplicate: false };
      }
      if (isDuplicateRoomError(error)) {
        return { room: null, duplicate: true };
      }
    } catch {
      // Fallback to API relay
    }
  }
  if (typeof fetch !== 'undefined') {
    try {
      const res = await fetch('/api/rooms/bird?mode=create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          room_code: stamped.roomCode,
          payload: stamped,
          updated_at: new Date(stamped.updatedAt).toISOString(),
        }),
      });
      if (res.status === 409) {
        return { room: null, duplicate: true };
      }
      if (res.ok) {
        const json = (await res.json()) as { row?: { payload?: BirdBattleRoom } };
        if (json.row?.payload) {
          saveLocalBirdRoom(json.row.payload);
          return { room: json.row.payload, duplicate: false };
        }
      }
    } catch {
      // fall through to local
    }
  }
  return { room: saveLocalBirdRoom(stamped), duplicate: false };
}

export const birdBattleRoomService = {
  async createRoom(
    hostPlayerId: string,
    studentName: string,
    characterId: CharacterId = 'nova'
  ): Promise<BirdBattleRoom> {
    const now = Date.now();
    const hostParticipant: SatParticipant = {
      playerId: hostPlayerId,
      studentName,
      characterId,
      teamId: 'BLUE',
      isHost: true,
      isReady: true,
      connected: true,
      joinedAt: now,
      lastSeenAt: now,
    };

    const initialBlocks = createInitialFortressBlocks();
    const triedCodes = new Set<string>();

    for (let attempt = 0; attempt < 12; attempt++) {
      const roomCode = generateUnusedLocalCode(BIRD_ROOM_PREFIX, triedCodes);
      triedCodes.add(roomCode);

      const room: BirdBattleRoom = {
        roomCode,
        hostPlayerId,
        status: 'lobby',
        currentQuestionIndex: 0,
        questionStartedAt: null,
        attackStartedAt: null,
        questionDurationSeconds: BIRD_QUESTION_DURATION_SECONDS,
        participants: [hostParticipant],
        submissions: [],
        birds: [],
        launches: [],
        blocks: initialBlocks,
        blueHealth: 100,
        orangeHealth: 100,
        blueScore: 0,
        orangeScore: 0,
        winnerTeam: null,
        eliminatedTeam: null,
        endReason: null,
        startedAt: null,
        finishedAt: null,
        updatedAt: now,
      };

      const result = await insertUniqueBirdRoom(room);
      if (result.duplicate) continue;
      if (result.room) return result.room;
    }

    throw new Error('Could not allocate a unique siege room code. Please try again.');
  },

  async getRoom(roomCode: string): Promise<BirdBattleRoom | null> {
    const clean = sanitizeRoomCode(roomCode);
    if (!clean) return null;
    if (supabase) {
      try {
        const { data, error } = await supabase
          .from('bird_battle_rooms')
          .select('payload')
          .eq('room_code', clean)
          .maybeSingle();
        if (!error && data && (data as { payload?: BirdBattleRoom }).payload) {
          return (data as { payload: BirdBattleRoom }).payload;
        }
      } catch {
        // fallback to API relay
      }
    }
    if (typeof fetch !== 'undefined') {
      try {
        const res = await fetch(`/api/rooms/bird/${clean}`);
        if (res.ok) {
          const json = (await res.json()) as { row?: { payload?: BirdBattleRoom } | null };
          if (json.row?.payload) return json.row.payload;
        }
      } catch {
        // fallback to localStorage
      }
    }
    return loadLocalBirdRoom(clean);
  },

  async joinRoom(
    roomCode: string,
    playerId: string,
    studentName: string,
    characterId: CharacterId = 'nova'
  ): Promise<BirdBattleRoom> {
    const clean = sanitizeRoomCode(roomCode);
    if (clean.length !== 6) {
      throw new Error('Please enter a valid 6-digit Bird Strike room code.');
    }
    const now = Date.now();
    if (supabase) {
      try {
        const candidateParticipant: SatParticipant = {
          playerId,
          studentName,
          characterId,
          teamId: 'BLUE',
          isHost: false,
          isReady: false,
          connected: true,
          joinedAt: now,
          lastSeenAt: now,
        };
        const { data, error } = await supabase.rpc('join_bird_battle_room', {
          p_room_code: clean,
          p_participant: candidateParticipant,
        });
        if (!error && data) {
          const joinedRoom = data as BirdBattleRoom;
          saveLocalBirdRoom(joinedRoom);
          return joinedRoom;
        }
      } catch {
        // fallback if RPC is not deployed yet
      }
    }

    const existing = await this.getRoom(clean);
    if (!existing) {
      throw new Error('Battle room not found. Check the 6-digit room code.');
    }
    if (existing.status === 'abandoned') {
      throw new Error('This Bird Strike room has been closed.');
    }

    const alreadyIn = existing.participants.find((p) => p.playerId === playerId);
    let nextParticipants: SatParticipant[];

    if (alreadyIn) {
      nextParticipants = existing.participants.map((p) =>
        p.playerId === playerId
          ? { ...p, studentName, characterId, connected: true, lastSeenAt: now }
          : p
      );
    } else {
      if (existing.status !== 'lobby') {
        throw new Error('This siege battle has already started.');
      }
      const assignedTeam = chooseBalancedTeam(existing.participants);
      nextParticipants = [
        ...existing.participants,
        {
          playerId,
          studentName,
          characterId,
          teamId: assignedTeam,
          isHost: false,
          isReady: false,
          connected: true,
          joinedAt: now,
          lastSeenAt: now,
        },
      ];
    }

    return persistBirdRoom({ ...existing, participants: nextParticipants });
  },

  async toggleReady(roomCode: string, playerId: string): Promise<BirdBattleRoom | null> {
    const room = await this.getRoom(roomCode);
    if (!room) return null;
    const participants = room.participants.map((p) =>
      p.playerId === playerId ? { ...p, isReady: !p.isReady, lastSeenAt: Date.now() } : p
    );
    return persistBirdRoom({ ...room, participants });
  },

  async assignPlayerTeam(
    roomCode: string,
    targetPlayerId: string,
    teamId: SatTeamId
  ): Promise<BirdBattleRoom | null> {
    const room = await this.getRoom(roomCode);
    if (!room) return null;
    const participants = room.participants.map((p) =>
      p.playerId === targetPlayerId ? { ...p, teamId } : p
    );
    return persistBirdRoom({ ...room, participants });
  },

  async autoBalanceRoom(roomCode: string): Promise<BirdBattleRoom | null> {
    const room = await this.getRoom(roomCode);
    if (!room) return null;
    return persistBirdRoom({ ...room, participants: balanceTeams(room.participants) });
  },

  async startBattle(roomCode: string): Promise<BirdBattleRoom | null> {
    const room = await this.getRoom(roomCode);
    if (!room) return null;
    const now = Date.now();
    return persistBirdRoom({
      ...room,
      status: 'playing',
      currentQuestionIndex: 0,
      startedAt: now,
      questionStartedAt: now,
      attackStartedAt: null,
    });
  },

  async submitAnswer(
    roomCode: string,
    playerId: string,
    questionId: number,
    selectedOption: SatOptionLetter
  ): Promise<BirdBattleRoom | null> {
    const room = await this.getRoom(roomCode);
    if (!room || room.status !== 'playing') return room;

    const participant = room.participants.find((p) => p.playerId === playerId);
    if (!participant || isTeamEliminated(room, participant.teamId)) return room;

    const questions = getBirdBattleQuestions();
    const activeQ = questions[room.currentQuestionIndex];
    if (!activeQ || activeQ.id !== questionId) return room;

    // Duplicate answer prevention
    if (room.submissions.some((s) => s.playerId === playerId && s.questionId === questionId)) {
      return room;
    }

    const selectedText = activeQ.options.find((o) => o.letter === selectedOption)?.text ?? '';

    let isCorrect = false;
    let correctOption: SatOptionLetter = 'A';
    let correctText = '';

    if (supabase) {
      try {
        const { data, error } = await supabase.rpc('verify_sat_answer', {
          p_question_id: questionId,
          p_selected_option: selectedOption,
        });
        if (!error && data && typeof data === 'object') {
          const payload = data as {
            is_correct: boolean;
            correct_option: SatOptionLetter;
            correct_text: string;
          };
          isCorrect = payload.is_correct;
          correctOption = payload.correct_option;
          correctText = payload.correct_text;
        } else {
          const local = evaluateAnswerLocally(questionId, selectedOption, 'bird_strike');
          isCorrect = local.isCorrect;
          correctOption = local.correctOption;
          correctText = local.correctText;
        }
      } catch {
        const local = evaluateAnswerLocally(questionId, selectedOption, 'bird_strike');
        isCorrect = local.isCorrect;
        correctOption = local.correctOption;
        correctText = local.correctText;
      }
    } else {
      const local = evaluateAnswerLocally(questionId, selectedOption, 'bird_strike');
      isCorrect = local.isCorrect;
      correctOption = local.correctOption;
      correctText = local.correctText;
    }

    const latest = (loadLocalBirdRoom(roomCode) ?? room);
    if (latest.submissions.some((s) => s.playerId === playerId && s.questionId === questionId)) {
      return latest;
    }

    const now = Date.now();
    const responseTimeMs = Math.max(
      250,
      latest.questionStartedAt ? now - latest.questionStartedAt : 1200
    );

    const newSub: SatRoomSubmission = {
      playerId,
      studentName: participant.studentName,
      teamId: participant.teamId,
      questionId,
      selectedOption,
      selectedText,
      isCorrect,
      correctOption,
      correctText,
      pointsAwarded: isCorrect ? BIRD_POINTS_PER_CORRECT : 0,
      submittedAt: now,
      responseTimeMs,
    };

    if (typeof window !== 'undefined') {
      localStorage.setItem(
        `${BIRD_SUB_PREFIX}${roomCode}_q${questionId}_p${playerId}`,
        JSON.stringify(newSub)
      );
    }

    const unlockedBird = createUnlockedBirdIfEligible(
      latest.birds,
      participant,
      questionId,
      isCorrect,
      now
    );

    const nextSubmissions = collectLocalSubmissions(roomCode, [...latest.submissions, newSub]);
    const nextBirds = unlockedBird ? [...latest.birds, unlockedBird] : latest.birds;

    void apiService.recordQuestionAnswer({
      gameId: 'bird_strike',
      playerId,
      studentName: participant.studentName,
      teamId: participant.teamId,
      questionId,
      questionText: activeQ.question,
      selectedOption,
      selectedText,
      correctOption,
      correctText,
      isCorrect,
      pointsAwarded: newSub.pointsAwarded,
      idempotencyKey: `bird_ans:${roomCode}:${questionId}:${playerId}`,
    });

    if (supabase) {
      try {
        const { data, error } = await supabase.rpc('submit_bird_battle_answer', {
          p_room_code: roomCode,
          p_submission: newSub,
          p_bird: unlockedBird,
        });
        if (!error && data) {
          const synced = data as BirdBattleRoom;
          saveLocalBirdRoom(synced);
          return synced;
        }
      } catch {
        // fallback if RPC is not provisioned
      }
    }

    return persistBirdRoom({
      ...latest,
      submissions: nextSubmissions,
      birds: nextBirds,
    });
  },

  async enterAttackPhase(
    roomCode: string,
    expectedQuestionIndex?: number
  ): Promise<BirdBattleRoom | null> {
    const room = await this.getRoom(roomCode);
    if (!room || room.status !== 'playing') return room;
    if (expectedQuestionIndex !== undefined && room.currentQuestionIndex !== expectedQuestionIndex) {
      return room;
    }
    return persistBirdRoom({
      ...room,
      status: 'attack_phase',
      attackStartedAt: Date.now(),
    });
  },

  async launchBird(
    roomCode: string,
    playerId: string,
    birdId: string,
    origin: [number, number, number],
    velocity: [number, number, number]
  ): Promise<{ room: BirdBattleRoom | null; launch?: BirdLaunchEvent; error?: string }> {
    const room = await this.getRoom(roomCode);
    if (!room) return { room: null, error: 'Room not found.' };

    const check = validateLaunchPermission(room, playerId, birdId);
    if (!check.valid || !check.bird || !check.targetTeam) {
      return { room, error: check.reason };
    }

    const now = Date.now();
    const participant = room.participants.find((p) => p.playerId === playerId)!;

    const launch: BirdLaunchEvent = {
      launchId: `launch_${birdId}_${now}`,
      birdId,
      shooterId: playerId,
      shooterName: participant.studentName,
      shooterTeam: participant.teamId,
      targetTeam: check.targetTeam,
      questionId: check.bird.questionId,
      origin,
      velocity,
      launchedAt: now,
      resolved: false,
      damageDealt: 0,
    };

    const nextBirds = room.birds.map((b) =>
      b.id === birdId ? { ...b, used: true, launchedAt: now } : b
    );

    const updated = await persistBirdRoom({
      ...room,
      birds: nextBirds,
      launches: [...room.launches, launch],
    });

    return { room: updated, launch };
  },

  async resolveLaunchPhysics(
    roomCode: string,
    launchId: string,
    updatedBlocks: BuildingBlockSnapshot[]
  ): Promise<BirdBattleRoom | null> {
    const room = await this.getRoom(roomCode);
    if (!room) return null;

    const targetLaunch = room.launches.find((l) => l.launchId === launchId);
    if (!targetLaunch || targetLaunch.resolved) return room;

    const targetTeam = targetLaunch.targetTeam;
    const prevTargetHealth = targetTeam === 'BLUE' ? room.blueHealth : room.orangeHealth;
    const blueHealth = computeBuildingHealthPercent(updatedBlocks, 'BLUE');
    const orangeHealth = computeBuildingHealthPercent(updatedBlocks, 'ORANGE');
    const newTargetHealth = targetTeam === 'BLUE' ? blueHealth : orangeHealth;
    const damageDealt = Math.max(0, prevTargetHealth - newTargetHealth);

    const nextLaunches = room.launches.map((l) =>
      l.launchId === launchId
        ? { ...l, resolved: true, damageDealt, targetHealthAfter: newTargetHealth }
        : l
    );

    const nextBirds = room.birds.map((b) =>
      b.id === targetLaunch.birdId ? { ...b, damageDealt } : b
    );

    const nextBlueScore =
      targetLaunch.shooterTeam === 'BLUE'
        ? room.blueScore + damageDealt * 10
        : room.blueScore;
    const nextOrangeScore =
      targetLaunch.shooterTeam === 'ORANGE'
        ? room.orangeScore + damageDealt * 10
        : room.orangeScore;

    const earlyOutcome = evaluateBirdBattleOutcome(
      blueHealth,
      orangeHealth,
      room.currentQuestionIndex,
      false,
      BIRD_BATTLE_QUESTION_COUNT
    );

    if (earlyOutcome.finished && room.status !== 'finished') {
      const batchScores = room.participants.map((p) => {
        const pSubs = room.submissions.filter((s) => s.playerId === p.playerId);
        const pCorrect = pSubs.filter((s) => s.isCorrect).length;
        const teamScore = p.teamId === 'BLUE' ? nextBlueScore : nextOrangeScore;
        return {
          gameId: 'bird_strike' as const,
          playerId: p.playerId,
          studentName: p.studentName,
          teamId: p.teamId,
          score: teamScore + pCorrect * 100,
          correctCount: pCorrect,
          totalQuestions: BIRD_BATTLE_QUESTION_COUNT,
          won: earlyOutcome.winnerTeam === p.teamId,
          details: { roomCode },
          idempotencyKey: `bird_score:${roomCode}:${p.playerId}`,
        };
      });
      void apiService.recordGameScoresBatch(batchScores);
    }

    return persistBirdRoom({
      ...room,
      blocks: updatedBlocks,
      blueHealth,
      orangeHealth,
      blueScore: nextBlueScore,
      orangeScore: nextOrangeScore,
      launches: nextLaunches,
      birds: nextBirds,
      status: earlyOutcome.finished ? 'finished' : room.status,
      winnerTeam: earlyOutcome.finished ? earlyOutcome.winnerTeam : room.winnerTeam,
      eliminatedTeam: earlyOutcome.finished ? earlyOutcome.eliminatedTeam : room.eliminatedTeam,
      endReason: earlyOutcome.finished ? earlyOutcome.endReason : room.endReason,
      finishedAt: earlyOutcome.finished ? Date.now() : room.finishedAt,
    });
  },

  async advanceNextQuestionOrFinish(
    roomCode: string,
    expectedQuestionIndex?: number
  ): Promise<BirdBattleRoom | null> {
    const clean = sanitizeRoomCode(roomCode);
    const lockKey = `${clean}:${expectedQuestionIndex ?? 'current'}`;
    const existingPromise = inFlightBirdAdvances.get(lockKey);
    if (existingPromise) return existingPromise;

    const run = (async (): Promise<BirdBattleRoom | null> => {
      if (supabase && clean.length === 6 && expectedQuestionIndex !== undefined) {
        try {
          const { data, error } = await supabase.rpc('advance_bird_battle_question', {
            p_room_code: clean,
            p_expected_index: expectedQuestionIndex,
            p_total_questions: BIRD_BATTLE_QUESTION_COUNT,
          });
          if (!error && data) {
            const synced = data as BirdBattleRoom;
            if (synced.status === 'finished') {
              const batchScores = synced.participants.map((p) => {
                const pSubs = synced.submissions.filter((s) => s.playerId === p.playerId);
                const pCorrect = pSubs.filter((s) => s.isCorrect).length;
                const teamScore = p.teamId === 'BLUE' ? synced.blueScore : synced.orangeScore;
                return {
                  gameId: 'bird_strike' as const,
                  playerId: p.playerId,
                  studentName: p.studentName,
                  teamId: p.teamId,
                  score: teamScore + pCorrect * 100,
                  correctCount: pCorrect,
                  totalQuestions: BIRD_BATTLE_QUESTION_COUNT,
                  won: synced.winnerTeam === p.teamId,
                  details: { roomCode: clean },
                  idempotencyKey: `bird_score:${clean}:${p.playerId}`,
                };
              });
              void apiService.recordGameScoresBatch(batchScores);
            }
            saveLocalBirdRoom(synced);
            return synced;
          }
        } catch {
          // fall through to getRoom + persistBirdRoom
        }
      }

      const room = await this.getRoom(clean);
      if (!room) return null;
      if (room.status === 'finished' || room.status !== 'attack_phase') return room;
      if (expectedQuestionIndex !== undefined && room.currentQuestionIndex !== expectedQuestionIndex) {
        return room;
      }

      // Never advance while any projectile physics shot is unresolved
      if (room.launches.some((l) => !l.resolved)) {
        return room;
      }

      // Expire any unlaunched birds after timeout/advance only when moving cleanly to next round or finish
      const outcome = evaluateBirdBattleOutcome(
        room.blueHealth,
        room.orangeHealth,
        room.currentQuestionIndex,
        true,
        BIRD_BATTLE_QUESTION_COUNT
      );

      if (outcome.finished) {
        const batchScores = room.participants.map((p) => {
          const pSubs = room.submissions.filter((s) => s.playerId === p.playerId);
          const pCorrect = pSubs.filter((s) => s.isCorrect).length;
          const teamScore = p.teamId === 'BLUE' ? room.blueScore : room.orangeScore;
          return {
            gameId: 'bird_strike' as const,
            playerId: p.playerId,
            studentName: p.studentName,
            teamId: p.teamId,
            score: teamScore + pCorrect * 100,
            correctCount: pCorrect,
            totalQuestions: BIRD_BATTLE_QUESTION_COUNT,
            won: outcome.winnerTeam === p.teamId,
            details: { roomCode: clean },
            idempotencyKey: `bird_score:${clean}:${p.playerId}`,
          };
        });
        void apiService.recordGameScoresBatch(batchScores);
        return persistBirdRoom({
          ...room,
          status: 'finished',
          winnerTeam: outcome.winnerTeam,
          eliminatedTeam: outcome.eliminatedTeam,
          endReason: outcome.endReason,
          finishedAt: Date.now(),
        });
      }

      return persistBirdRoom({
        ...room,
        status: 'playing',
        currentQuestionIndex: room.currentQuestionIndex + 1,
        questionStartedAt: Date.now(),
        attackStartedAt: null,
      });
    })().finally(() => {
      inFlightBirdAdvances.delete(lockKey);
    });

    inFlightBirdAdvances.set(lockKey, run);
    return run;
  },

  async markConnection(
    roomCode: string,
    playerId: string,
    connected: boolean
  ): Promise<BirdBattleRoom | null> {
    const room = await this.getRoom(roomCode);
    if (!room) return null;
    const participants = room.participants.map((p) =>
      p.playerId === playerId ? { ...p, connected, lastSeenAt: Date.now() } : p
    );
    return persistBirdRoom({ ...room, participants });
  },

  isRealtimeSubscribed(roomCode: string): boolean {
    const clean = sanitizeRoomCode(roomCode);
    return birdRealtimeHealthy.get(clean) === true;
  },

  subscribeRoom(roomCode: string, onUpdate: (room: BirdBattleRoom) => void): () => void {
    const clean = sanitizeRoomCode(roomCode);
    const onStorage = (e: StorageEvent) => {
      if (e.key === `${BIRD_ROOM_PREFIX}${roomCode}` && e.newValue) {
        onUpdate(hydrateLocalRoom(JSON.parse(e.newValue) as BirdBattleRoom));
      }
    };
    window.addEventListener('storage', onStorage);

    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel(BIRD_CHANNEL_NAME);
      bc.onmessage = (e: MessageEvent<BirdBattleRoom>) => {
        if (e.data?.roomCode === roomCode) onUpdate(hydrateLocalRoom(e.data));
      };
    }

    let sbUnsub: (() => void) | null = null;
    if (supabase) {
      try {
        const sb = supabase;
        birdRealtimeHealthy.set(clean, false);
        const channel = sb
          .channel(`bird-battle-${roomCode}`)
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'bird_battle_rooms', filter: `room_code=eq.${roomCode}` },
            (payload) => {
              const rec = payload.new as { payload?: BirdBattleRoom } | undefined;
              if (rec?.payload) {
                onUpdate(hydrateLocalRoom(rec.payload));
              }
            }
          )
          .subscribe((status) => {
            birdRealtimeHealthy.set(clean, status === 'SUBSCRIBED');
          });
        sbUnsub = () => {
          birdRealtimeHealthy.delete(clean);
          sb.removeChannel(channel);
        };
      } catch {
        birdRealtimeHealthy.set(clean, false);
        sbUnsub = null;
      }
    }

    return () => {
      window.removeEventListener('storage', onStorage);
      bc?.close();
      sbUnsub?.();
    };
  },
};
