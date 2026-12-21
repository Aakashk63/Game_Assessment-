import { evaluateAnswerLocally } from '../engine/satEvaluator.ts';
import { apiService } from './apiService.ts';
import {
  getActiveSatQuestions,
  getStoredCustomQuestionBank,
} from './questionBankService.ts';
import {
  balanceTeams,
  chooseBalancedTeam,
  computeTeamStanding,
  determineWinningTeam,
  POINTS_PER_CORRECT_ANSWER,
  QUESTION_DURATION_SECONDS,
  TOTAL_SAT_QUESTIONS,
} from '../engine/satMultiplayerEngine.ts';
import type {
  CharacterId,
  SatBattleRoom,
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

const SAT_ROOM_PREFIX = 'edugames_sat_room_';
const SAT_SUB_PREFIX = 'edugames_sat_sub_';
const SAT_CHANNEL_NAME = 'edugames_sat_battle_sync';
const inFlightSatAdvances = new Map<string, Promise<SatBattleRoom | null>>();

function collectLocalSubmissions(roomCode: string, baseSubmissions: SatRoomSubmission[]): SatRoomSubmission[] {
  if (typeof window === 'undefined') return baseSubmissions;
  const map = new Map<string, SatRoomSubmission>();
  for (const s of baseSubmissions) {
    map.set(`${s.questionId}:${s.playerId}`, s);
  }
  const prefix = `${SAT_SUB_PREFIX}${roomCode}_`;
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith(prefix)) {
      try {
        const sub = JSON.parse(localStorage.getItem(key) || '') as SatRoomSubmission;
        map.set(`${sub.questionId}:${sub.playerId}`, sub);
      } catch {
        // ignore malformed entry
      }
    }
  }
  return Array.from(map.values()).sort((a, b) => a.submittedAt - b.submittedAt);
}

function saveLocalSatRoom(room: SatBattleRoom, preserveAuthoritative = false) {
  if (typeof window === 'undefined') return;
  const totalCount = Math.max(1, room.totalQuestions ?? TOTAL_SAT_QUESTIONS);
  const mergedSubmissions = preserveAuthoritative
    ? room.submissions
    : collectLocalSubmissions(room.roomCode, room.submissions);
  const blue = computeTeamStanding('BLUE', room.participants, mergedSubmissions, totalCount);
  const orange = computeTeamStanding('ORANGE', room.participants, mergedSubmissions, totalCount);
  const hydrated: SatBattleRoom = {
    ...room,
    submissions: mergedSubmissions,
    blueEnergy: preserveAuthoritative && typeof room.blueEnergy === 'number' ? room.blueEnergy : blue.energyPercent,
    orangeEnergy:
      preserveAuthoritative && typeof room.orangeEnergy === 'number' ? room.orangeEnergy : orange.energyPercent,
    blueScore: preserveAuthoritative && typeof room.blueScore === 'number' ? room.blueScore : blue.normalizedScore,
    orangeScore:
      preserveAuthoritative && typeof room.orangeScore === 'number' ? room.orangeScore : orange.normalizedScore,
  };
  localStorage.setItem(`${SAT_ROOM_PREFIX}${room.roomCode}`, JSON.stringify(hydrated));
  if (typeof BroadcastChannel !== 'undefined') {
    const bc = new BroadcastChannel(SAT_CHANNEL_NAME);
    bc.postMessage(hydrated);
    bc.close();
  }
}

function loadLocalSatRoom(roomCode: string): SatBattleRoom | null {
  if (typeof window === 'undefined') return null;
  const raw = localStorage.getItem(`${SAT_ROOM_PREFIX}${roomCode}`);
  if (!raw) return null;
  const room = JSON.parse(raw) as SatBattleRoom;
  const totalCount = Math.max(1, room.totalQuestions ?? TOTAL_SAT_QUESTIONS);
  const mergedSubmissions = collectLocalSubmissions(roomCode, room.submissions);
  const blue = computeTeamStanding('BLUE', room.participants, mergedSubmissions, totalCount);
  const orange = computeTeamStanding('ORANGE', room.participants, mergedSubmissions, totalCount);
  return {
    ...room,
    submissions: mergedSubmissions,
    blueEnergy: blue.energyPercent,
    orangeEnergy: orange.energyPercent,
    blueScore: blue.normalizedScore,
    orangeScore: orange.normalizedScore,
  };
}

type SatRoomListener = (room: SatBattleRoom) => void;
interface SharedSatChannelEntry {
  channel: ReturnType<NonNullable<typeof supabase>['channel']>;
  listeners: Set<SatRoomListener>;
  subscribed: boolean;
  cleanupTimer?: ReturnType<typeof setTimeout>;
}
const sharedSatChannels = new Map<string, SharedSatChannelEntry>();

function broadcastSatRoomSync(room: SatBattleRoom) {
  const clean = sanitizeRoomCode(room.roomCode);
  const entry = sharedSatChannels.get(clean);
  if (entry && entry.subscribed) {
    void entry.channel.send({
      type: 'broadcast',
      event: 'room_sync',
      payload: room,
    });
  }
}

function toDbRow(room: SatBattleRoom) {
  return {
    room_code: room.roomCode,
    host_player_id: room.hostPlayerId,
    status: room.status,
    current_question_index: room.currentQuestionIndex,
    total_questions: room.totalQuestions ?? TOTAL_SAT_QUESTIONS,
    assessment_name: room.assessmentName ?? 'SAT Challenge Arena',
    state_version: room.stateVersion ?? 1,
    question_started_at: room.questionStartedAt,
    question_duration_seconds: room.questionDurationSeconds,
    countdown_ends_at: room.countdownEndsAt,
    participants: room.participants,
    submissions: room.submissions,
    blue_energy: room.blueEnergy,
    orange_energy: room.orangeEnergy,
    blue_score: room.blueScore,
    orange_score: room.orangeScore,
    winner_team: room.winnerTeam,
    started_at: room.startedAt ? new Date(room.startedAt).toISOString() : null,
    finished_at: room.finishedAt ? new Date(room.finishedAt).toISOString() : null,
    updated_at: new Date(room.updatedAt).toISOString(),
  };
}

function fromDbRow(row: Record<string, unknown>): SatBattleRoom {
  return {
    roomCode: String(row.room_code),
    hostPlayerId: String(row.host_player_id),
    status: row.status as SatBattleRoom['status'],
    currentQuestionIndex: Number(row.current_question_index ?? 0),
    totalQuestions: row.total_questions !== undefined && row.total_questions !== null
      ? Number(row.total_questions)
      : TOTAL_SAT_QUESTIONS,
    assessmentName: row.assessment_name ? String(row.assessment_name) : 'SAT Challenge Arena',
    stateVersion: row.state_version !== undefined && row.state_version !== null
      ? Number(row.state_version)
      : 1,
    questionStartedAt: row.question_started_at ? Number(row.question_started_at) : null,
    questionDurationSeconds: Number(row.question_duration_seconds ?? QUESTION_DURATION_SECONDS),
    countdownEndsAt: row.countdown_ends_at ? Number(row.countdown_ends_at) : null,
    participants: (row.participants as SatParticipant[]) ?? [],
    submissions: (row.submissions as SatRoomSubmission[]) ?? [],
    blueEnergy: Number(row.blue_energy ?? 0),
    orangeEnergy: Number(row.orange_energy ?? 0),
    blueScore: Number(row.blue_score ?? 0),
    orangeScore: Number(row.orange_score ?? 0),
    winnerTeam: (row.winner_team as SatBattleRoom['winnerTeam']) ?? null,
    startedAt: row.started_at ? new Date(String(row.started_at)).getTime() : null,
    finishedAt: row.finished_at ? new Date(String(row.finished_at)).getTime() : null,
    updatedAt: row.updated_at ? new Date(String(row.updated_at)).getTime() : Date.now(),
  };
}

async function persistSatRoom(room: SatBattleRoom): Promise<SatBattleRoom> {
  const stamped: SatBattleRoom = { ...room, updatedAt: Date.now() };
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('sat_battle_rooms')
        .upsert(toDbRow(stamped), { onConflict: 'room_code' })
        .select()
        .single();
      if (!error && data) {
        const synced = fromDbRow(data as Record<string, unknown>);
        saveLocalSatRoom(synced, true);
        broadcastSatRoomSync(synced);
        return synced;
      }
    } catch {
      // fall through to API relay
    }
  }
  if (typeof fetch !== 'undefined') {
    try {
      const res = await fetch('/api/rooms/sat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(toDbRow(stamped)),
      });
      if (res.ok) {
        const json = (await res.json()) as { row?: Record<string, unknown> };
        if (json.row) {
          const synced = fromDbRow(json.row);
          saveLocalSatRoom(synced, true);
          broadcastSatRoomSync(synced);
          return synced;
        }
      }
    } catch {
      // fall through to localStorage
    }
  }
  saveLocalSatRoom(stamped);
  return stamped;
}

async function insertUniqueSatRoom(room: SatBattleRoom): Promise<{ room: SatBattleRoom | null; duplicate: boolean }> {
  const stamped: SatBattleRoom = { ...room, updatedAt: Date.now() };
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('sat_battle_rooms')
        .insert(toDbRow(stamped))
        .select()
        .single();
      if (!error && data) {
        const synced = fromDbRow(data as Record<string, unknown>);
        saveLocalSatRoom(synced);
        return { room: synced, duplicate: false };
      }
      if (isDuplicateRoomError(error)) {
        return { room: null, duplicate: true };
      }
    } catch {
      // fall through to API relay
    }
  }
  if (typeof fetch !== 'undefined') {
    try {
      const res = await fetch('/api/rooms/sat?mode=create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(toDbRow(stamped)),
      });
      if (res.status === 409) {
        return { room: null, duplicate: true };
      }
      if (res.ok) {
        const json = (await res.json()) as { row?: Record<string, unknown> };
        if (json.row) {
          const synced = fromDbRow(json.row);
          saveLocalSatRoom(synced);
          return { room: synced, duplicate: false };
        }
      }
    } catch {
      // fall through to localStorage
    }
  }
  saveLocalSatRoom(stamped);
  return { room: stamped, duplicate: false };
}

export const satRoomService = {
  async createRoom(
    hostPlayerId: string,
    studentName: string,
    characterId: CharacterId
  ): Promise<SatBattleRoom> {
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

    const customBank = getStoredCustomQuestionBank('sat_challenge');
    const activeQuestions = getActiveSatQuestions('sat_challenge');

    const triedCodes = new Set<string>();
    for (let attempt = 0; attempt < 12; attempt++) {
      const roomCode = generateUnusedLocalCode(SAT_ROOM_PREFIX, triedCodes);
      triedCodes.add(roomCode);

      const room: SatBattleRoom = {
        roomCode,
        hostPlayerId,
        status: 'lobby',
        currentQuestionIndex: 0,
        totalQuestions: Math.max(1, activeQuestions.length),
        assessmentName: customBank?.fileName ?? 'SAT Challenge Arena',
        stateVersion: 1,
        questionStartedAt: null,
        questionDurationSeconds: QUESTION_DURATION_SECONDS,
        countdownEndsAt: null,
        participants: [hostParticipant],
        submissions: [],
        blueEnergy: 0,
        orangeEnergy: 0,
        blueScore: 0,
        orangeScore: 0,
        winnerTeam: null,
        startedAt: null,
        finishedAt: null,
        updatedAt: now,
      };

      const result = await insertUniqueSatRoom(room);
      if (result.duplicate) continue;
      if (result.room) return result.room;
    }

    throw new Error('Could not allocate a unique battle room code. Please try again.');
  },

  async getRoom(roomCode: string): Promise<SatBattleRoom | null> {
    const clean = sanitizeRoomCode(roomCode);
    if (!clean) return null;
    if (supabase) {
      try {
        const { data, error } = await supabase
          .from('sat_battle_rooms')
          .select('*')
          .eq('room_code', clean)
          .maybeSingle();
        if (!error && data) return fromDbRow(data as Record<string, unknown>);
      } catch {
        // fall through to API relay
      }
    }
    if (typeof fetch !== 'undefined') {
      try {
        const res = await fetch(`/api/rooms/sat/${clean}`);
        if (res.ok) {
          const json = (await res.json()) as { row?: Record<string, unknown> | null };
          if (json.row) return fromDbRow(json.row);
        }
      } catch {
        // fall through to local
      }
    }
    return loadLocalSatRoom(clean);
  },

  async joinRoom(
    roomCode: string,
    playerId: string,
    studentName: string,
    characterId: CharacterId
  ): Promise<SatBattleRoom> {
    const clean = sanitizeRoomCode(roomCode);
    if (clean.length !== 6) {
      throw new Error('Please enter a valid 6-digit battle room code.');
    }
    const now = Date.now();
    if (supabase) {
      try {
        const { data, error } = await supabase.rpc('join_sat_battle_room', {
          p_room_code: clean,
          p_player_id: playerId,
          p_student_name: studentName,
          p_character_id: characterId,
        });
        if (!error && data) {
          const joined = fromDbRow(data as Record<string, unknown>);
          saveLocalSatRoom(joined, true);
          broadcastSatRoomSync(joined);
          return joined;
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
      throw new Error('This battle room has been closed.');
    }

    const alreadyIn = existing.participants.find((p) => p.playerId === playerId);
    let nextParticipants: SatParticipant[];

    if (alreadyIn) {
      // Reconnection / refresh preserves original teamId & stats
      nextParticipants = existing.participants.map((p) =>
        p.playerId === playerId
          ? { ...p, studentName, characterId, connected: true, lastSeenAt: now }
          : p
      );
    } else {
      if (existing.status !== 'lobby') {
        throw new Error('This battle has already started. Ask the host for a new room.');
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

    return persistSatRoom({ ...existing, participants: nextParticipants });
  },

  async toggleReady(roomCode: string, playerId: string): Promise<SatBattleRoom | null> {
    const clean = sanitizeRoomCode(roomCode);
    if (supabase && clean.length === 6) {
      try {
        const { data, error } = await supabase.rpc('toggle_sat_ready', {
          p_room_code: clean,
          p_player_id: playerId,
        });
        if (!error && data) {
          const synced = fromDbRow(data as Record<string, unknown>);
          saveLocalSatRoom(synced, true);
          broadcastSatRoomSync(synced);
          return synced;
        }
      } catch {
        // fall through to API/local fallback
      }
    }
    const room = await this.getRoom(roomCode);
    if (!room) return null;
    const participants = room.participants.map((p) =>
      p.playerId === playerId ? { ...p, isReady: !p.isReady, lastSeenAt: Date.now() } : p
    );
    return persistSatRoom({ ...room, participants });
  },

  async assignPlayerTeam(roomCode: string, targetPlayerId: string, teamId: SatTeamId): Promise<SatBattleRoom | null> {
    const clean = sanitizeRoomCode(roomCode);
    if (supabase && clean.length === 6) {
      try {
        const { data, error } = await supabase.rpc('assign_sat_team', {
          p_room_code: clean,
          p_target_player_id: targetPlayerId,
          p_team_id: teamId,
        });
        if (!error && data) {
          const synced = fromDbRow(data as Record<string, unknown>);
          saveLocalSatRoom(synced, true);
          broadcastSatRoomSync(synced);
          return synced;
        }
      } catch {
        // fall through to API/local fallback
      }
    }
    const room = await this.getRoom(roomCode);
    if (!room) return null;
    const participants = room.participants.map((p) =>
      p.playerId === targetPlayerId ? { ...p, teamId } : p
    );
    return persistSatRoom({ ...room, participants });
  },

  async autoBalanceRoom(roomCode: string): Promise<SatBattleRoom | null> {
    const clean = sanitizeRoomCode(roomCode);
    if (supabase && clean.length === 6) {
      try {
        const { data, error } = await supabase.rpc('balance_sat_teams', {
          p_room_code: clean,
        });
        if (!error && data) {
          const synced = fromDbRow(data as Record<string, unknown>);
          saveLocalSatRoom(synced, true);
          broadcastSatRoomSync(synced);
          return synced;
        }
      } catch {
        // fall through to API/local fallback
      }
    }
    const room = await this.getRoom(roomCode);
    if (!room) return null;
    return persistSatRoom({ ...room, participants: balanceTeams(room.participants) });
  },

  async startInstructionsOrCountdown(
    roomCode: string,
    targetStatus: 'instructions' | 'countdown' | 'playing'
  ): Promise<SatBattleRoom | null> {
    const clean = sanitizeRoomCode(roomCode);
    const fromStatus = targetStatus === 'instructions' ? 'lobby' : targetStatus === 'countdown' ? 'instructions' : 'countdown';
    if (supabase && clean.length === 6) {
      try {
        const { data, error } = await supabase.rpc('transition_sat_battle_phase', {
          p_room_code: clean,
          p_from_status: fromStatus,
          p_to_status: targetStatus,
          p_expected_index: null,
        });
        if (!error && data) {
          const synced = fromDbRow(data as Record<string, unknown>);
          saveLocalSatRoom(synced, true);
          broadcastSatRoomSync(synced);
          return synced;
        }
      } catch {
        // fallback to persistSatRoom
      }
    }
    const room = await this.getRoom(clean);
    if (!room) return null;
    const now = Date.now();
    return persistSatRoom({
      ...room,
      status: targetStatus,
      countdownEndsAt: targetStatus === 'countdown' ? now + 3500 : null,
      startedAt: targetStatus === 'playing' ? room.startedAt ?? now : room.startedAt,
      questionStartedAt: targetStatus === 'playing' ? now : room.questionStartedAt,
    });
  },

  async submitAnswer(
    roomCode: string,
    playerId: string,
    questionId: number,
    selectedOption: SatOptionLetter
  ): Promise<SatBattleRoom | null> {
    const clean = sanitizeRoomCode(roomCode);
    const activeQuestions = getActiveSatQuestions('sat_challenge');
    const q = activeQuestions.find((item) => item.id === questionId);
    const selectedText = q?.options.find((o) => o.letter === selectedOption)?.text ?? '';
    const questionPoints = q?.points ?? POINTS_PER_CORRECT_ANSWER;

    // Evaluate locally only as fallback metadata; PostgreSQL submit_sat_battle_answer validates authoritatively on server
    const local = evaluateAnswerLocally(questionId, selectedOption, 'sat_challenge', selectedText);

    if (supabase && clean.length === 6) {
      try {
        const { data, error } = await supabase.rpc('submit_sat_battle_answer', {
          p_room_code: clean,
          p_player_id: playerId,
          p_question_id: questionId,
          p_selected_option: selectedOption,
          p_selected_text: selectedText,
          p_is_correct: local.isCorrect,
          p_correct_option: local.correctOption,
          p_correct_text: local.correctText,
          p_points_awarded: local.isCorrect ? questionPoints : 0,
        });
        if (!error && data) {
          const synced = fromDbRow(data as Record<string, unknown>);
          saveLocalSatRoom(synced, true);
          broadcastSatRoomSync(synced);
          return synced;
        }
      } catch {
        // Fallback to direct read-write path
      }
    }

    const room = await this.getRoom(clean);
    if (!room || room.status !== 'playing') return room;

    const participant = room.participants.find((p) => p.playerId === playerId);
    if (!participant || !q) return room;

    if (room.submissions.some((s) => s.playerId === playerId && s.questionId === questionId)) {
      return room;
    }

    // Re-read latest room synchronously right before local write and merge submissions atomically
    const latestLocal = (!supabase ? loadLocalSatRoom(clean) : null) ?? room;
    if (latestLocal.submissions.some((s) => s.playerId === playerId && s.questionId === questionId)) {
      return latestLocal;
    }

    const now = Date.now();
    const responseTimeMs = Math.max(
      250,
      latestLocal.questionStartedAt ? now - latestLocal.questionStartedAt : 1500
    );

    const awarded = local.isCorrect ? questionPoints : 0;
    const newSub: SatRoomSubmission = {
      playerId,
      studentName: participant.studentName,
      teamId: participant.teamId,
      questionId,
      selectedOption,
      selectedText,
      isCorrect: local.isCorrect,
      correctOption: local.correctOption,
      correctText: local.correctText,
      pointsAwarded: awarded,
      submittedAt: now,
      responseTimeMs,
    };

    // Write per-player atomic submission key so concurrent tabs never overwrite each other
    if (typeof window !== 'undefined') {
      localStorage.setItem(
        `${SAT_SUB_PREFIX}${clean}_q${questionId}_p${playerId}`,
        JSON.stringify(newSub)
      );
    }

    const nextSubmissions = collectLocalSubmissions(clean, [...latestLocal.submissions, newSub]);
    const totalCount = latestLocal.totalQuestions ?? activeQuestions.length;
    const blue = computeTeamStanding('BLUE', latestLocal.participants, nextSubmissions, totalCount);
    const orange = computeTeamStanding('ORANGE', latestLocal.participants, nextSubmissions, totalCount);

    void apiService.recordQuestionAnswer({
      gameId: 'sat_challenge',
      playerId,
      studentName: participant.studentName,
      teamId: participant.teamId,
      questionId,
      questionText: q.question,
      selectedOption,
      selectedText,
      correctOption: local.correctOption,
      correctText: local.correctText,
      isCorrect: local.isCorrect,
      pointsAwarded: awarded,
      idempotencyKey: `sat_ans:${clean}:${questionId}:${playerId}`,
    });

    return persistSatRoom({
      ...latestLocal,
      submissions: nextSubmissions,
      blueEnergy: blue.energyPercent,
      orangeEnergy: orange.energyPercent,
      blueScore: blue.normalizedScore,
      orangeScore: orange.normalizedScore,
      stateVersion: (latestLocal.stateVersion ?? 1) + 1,
    });
  },

  async enterQuestionReview(
    roomCode: string,
    expectedQuestionIndex?: number
  ): Promise<SatBattleRoom | null> {
    const clean = sanitizeRoomCode(roomCode);
    if (supabase && clean.length === 6) {
      try {
        const { data, error } = await supabase.rpc('transition_sat_battle_phase', {
          p_room_code: clean,
          p_from_status: 'playing',
          p_to_status: 'question_review',
          p_expected_index: expectedQuestionIndex ?? null,
        });
        if (!error && data) {
          const synced = fromDbRow(data as Record<string, unknown>);
          saveLocalSatRoom(synced, true);
          broadcastSatRoomSync(synced);
          return synced;
        }
      } catch {
        // fallback to read-update
      }
    }
    const room = await this.getRoom(clean);
    if (!room || room.status !== 'playing') return room;
    if (expectedQuestionIndex !== undefined && room.currentQuestionIndex !== expectedQuestionIndex) {
      return room;
    }
    const effectiveTotal = Math.max(1, room.totalQuestions ?? TOTAL_SAT_QUESTIONS);
    const blue = computeTeamStanding('BLUE', room.participants, room.submissions, effectiveTotal);
    const orange = computeTeamStanding('ORANGE', room.participants, room.submissions, effectiveTotal);
    return persistSatRoom({
      ...room,
      status: 'question_review',
      blueEnergy: blue.energyPercent,
      orangeEnergy: orange.energyPercent,
      blueScore: blue.normalizedScore,
      orangeScore: orange.normalizedScore,
    });
  },

  async advanceNextQuestionOrFinish(
    roomCode: string,
    expectedQuestionIndex?: number
  ): Promise<SatBattleRoom | null> {
    const clean = sanitizeRoomCode(roomCode);
    const lockKey = `${clean}:${expectedQuestionIndex ?? 'current'}`;
    const existingPromise = inFlightSatAdvances.get(lockKey);
    if (existingPromise) return existingPromise;

    const run = (async (): Promise<SatBattleRoom | null> => {
      const activeQuestions = getActiveSatQuestions('sat_challenge');
      const totalCount = Math.max(1, activeQuestions.length);

      if (supabase && clean.length === 6 && expectedQuestionIndex !== undefined) {
        try {
          const { data, error } = await supabase.rpc('advance_sat_battle_question', {
            p_room_code: clean,
            p_expected_index: expectedQuestionIndex,
            p_total_questions: totalCount,
          });
          if (!error && data) {
            const synced = fromDbRow(data as Record<string, unknown>);
            saveLocalSatRoom(synced, true);
            broadcastSatRoomSync(synced);
            return synced;
          }
        } catch {
          // fallback to local / REST path
        }
      }

      const room = await this.getRoom(clean);
      if (!room) return null;
      if (room.status === 'finished' || room.status !== 'question_review') return room;
      if (expectedQuestionIndex !== undefined && room.currentQuestionIndex !== expectedQuestionIndex) {
        return room;
      }

      const effectiveTotal = totalCount;
      const blue = computeTeamStanding('BLUE', room.participants, room.submissions, effectiveTotal);
      const orange = computeTeamStanding('ORANGE', room.participants, room.submissions, effectiveTotal);

      if (room.currentQuestionIndex + 1 < effectiveTotal) {
        return persistSatRoom({
          ...room,
          totalQuestions: effectiveTotal,
          status: 'playing',
          currentQuestionIndex: room.currentQuestionIndex + 1,
          questionStartedAt: Date.now(),
          blueEnergy: blue.energyPercent,
          orangeEnergy: orange.energyPercent,
          blueScore: blue.normalizedScore,
          orangeScore: orange.normalizedScore,
          stateVersion: (room.stateVersion ?? 1) + 1,
        });
      }

      const winnerTeam = determineWinningTeam(blue, orange);

      const batchScores = room.participants.map((p) => {
        const pSubs = room.submissions.filter((s) => s.playerId === p.playerId);
        const pScore = pSubs.reduce((acc, s) => acc + s.pointsAwarded, 0);
        const pCorrect = pSubs.filter((s) => s.isCorrect).length;
        return {
          gameId: 'sat_challenge' as const,
          playerId: p.playerId,
          studentName: p.studentName,
          teamId: p.teamId,
          score: pScore,
          correctCount: pCorrect,
          totalQuestions: effectiveTotal,
          won: winnerTeam === p.teamId,
          details: { roomCode: clean },
          idempotencyKey: `sat_score:${clean}:${p.playerId}`,
        };
      });
      void apiService.recordGameScoresBatch(batchScores);

      return persistSatRoom({
        ...room,
        totalQuestions: effectiveTotal,
        status: 'finished',
        winnerTeam,
        blueEnergy: blue.energyPercent,
        orangeEnergy: orange.energyPercent,
        blueScore: blue.normalizedScore,
        orangeScore: orange.normalizedScore,
        finishedAt: Date.now(),
        stateVersion: (room.stateVersion ?? 1) + 1,
      });
    })().finally(() => {
      inFlightSatAdvances.delete(lockKey);
    });

    inFlightSatAdvances.set(lockKey, run);
    return run;
  },

  async previousQuestion(
    roomCode: string,
    playerId: string,
    expectedQuestionIndex: number
  ): Promise<SatBattleRoom | null> {
    const clean = sanitizeRoomCode(roomCode);
    if (supabase && clean.length === 6) {
      const { data, error } = await supabase.rpc('previous_sat_battle_question', {
        p_room_code: clean,
        p_player_id: playerId,
        p_expected_index: expectedQuestionIndex,
      });
      if (error) {
        throw new Error(error.message || 'Permission denied: only the room creator can go back.');
      }
      if (data) {
        const synced = fromDbRow(data as Record<string, unknown>);
        saveLocalSatRoom(synced, true);
        broadcastSatRoomSync(synced);
        return synced;
      }
    }

    const room = await this.getRoom(clean);
    if (!room) return null;
    if (room.hostPlayerId !== playerId) {
      throw new Error('Permission denied: only the room creator can navigate to the previous question.');
    }
    if (room.status === 'finished' || room.currentQuestionIndex !== expectedQuestionIndex || expectedQuestionIndex <= 0) {
      return room;
    }
    return persistSatRoom({
      ...room,
      status: 'playing',
      currentQuestionIndex: expectedQuestionIndex - 1,
      questionStartedAt: Date.now(),
      stateVersion: (room.stateVersion ?? 1) + 1,
    });
  },

  async markConnection(roomCode: string, playerId: string, connected: boolean): Promise<SatBattleRoom | null> {
    const room = await this.getRoom(roomCode);
    if (!room) return null;
    const participants = room.participants.map((p) =>
      p.playerId === playerId ? { ...p, connected, lastSeenAt: Date.now() } : p
    );
    return persistSatRoom({ ...room, participants });
  },

  isRealtimeSubscribed(roomCode: string): boolean {
    const clean = sanitizeRoomCode(roomCode);
    return sharedSatChannels.get(clean)?.subscribed === true;
  },

  subscribeRoom(roomCode: string, onUpdate: (room: SatBattleRoom) => void): () => void {
    const clean = sanitizeRoomCode(roomCode);
    let cleanRealtime: (() => void) | null = null;

    if (supabase && clean.length === 6) {
      const sb = supabase;
      let entry = sharedSatChannels.get(clean);
      if (entry?.cleanupTimer) {
        clearTimeout(entry.cleanupTimer);
        entry.cleanupTimer = undefined;
      }
      if (!entry) {
        const listeners = new Set<SatRoomListener>();
        const channel = sb
          .channel(`sat-battle-sync-${clean}`, {
            config: { broadcast: { self: false } },
          })
          .on('broadcast', { event: 'room_sync' }, ({ payload }) => {
            if (payload && typeof payload === 'object' && 'roomCode' in payload) {
              const incoming = payload as SatBattleRoom;
              saveLocalSatRoom(incoming, true);
              for (const listener of entry!.listeners) {
                listener(incoming);
              }
            }
          })
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'sat_battle_rooms', filter: `room_code=eq.${clean}` },
            (payload) => {
              if (payload.new) {
                const parsed = fromDbRow(payload.new as Record<string, unknown>);
                saveLocalSatRoom(parsed, true);
                for (const listener of entry!.listeners) {
                  listener(parsed);
                }
              }
            }
          );

        entry = { channel, listeners, subscribed: false };
        sharedSatChannels.set(clean, entry);
        channel.subscribe((status) => {
          if (entry) {
            entry.subscribed = status === 'SUBSCRIBED';
          }
        });
      }

      entry.listeners.add(onUpdate);
      cleanRealtime = () => {
        const current = sharedSatChannels.get(clean);
        if (!current) return;
        current.listeners.delete(onUpdate);
        if (current.listeners.size === 0 && !current.cleanupTimer) {
          current.cleanupTimer = setTimeout(() => {
            const latest = sharedSatChannels.get(clean);
            if (latest && latest.listeners.size === 0) {
              sharedSatChannels.delete(clean);
              void sb.removeChannel(latest.channel);
            }
          }, 2000);
        }
      };
    }

    const onStorage = (e: StorageEvent) => {
      if (e.key === `${SAT_ROOM_PREFIX}${clean}` && e.newValue) {
        onUpdate(JSON.parse(e.newValue) as SatBattleRoom);
      }
    };
    window.addEventListener('storage', onStorage);

    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel(SAT_CHANNEL_NAME);
      bc.onmessage = (e: MessageEvent<SatBattleRoom>) => {
        if (e.data?.roomCode === clean) onUpdate(e.data);
      };
    }

    return () => {
      cleanRealtime?.();
      window.removeEventListener('storage', onStorage);
      bc?.close();
    };
  },
};
