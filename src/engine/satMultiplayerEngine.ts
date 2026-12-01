import { SAT_QUESTIONS } from '../data/satQuestions.ts';
import type {
  SatBattleRoom,
  SatParticipant,
  SatPlayerStanding,
  SatRoomSubmission,
  SatTeamId,
  SatTeamStanding,
} from '../types/game.ts';

export const TEAM_CONFIG: Record<
  SatTeamId,
  {
    name: string;
    shortName: string;
    primaryHex: string;
    accentHex: string;
    badgeBg: string;
  }
> = {
  BLUE: {
    name: 'TEAM BLUE – CYBER RANGERS',
    shortName: 'Cyber Rangers',
    primaryHex: '#2563eb',
    accentHex: '#06b6d4',
    badgeBg: 'bg-blue-600',
  },
  ORANGE: {
    name: 'TEAM ORANGE – NOVA GUARDIANS',
    shortName: 'Nova Guardians',
    primaryHex: '#f97316',
    accentHex: '#f59e0b',
    badgeBg: 'bg-orange-500',
  },
};

export const POINTS_PER_CORRECT_ANSWER = 100;
export const QUESTION_DURATION_SECONDS = 30;
export const TOTAL_SAT_QUESTIONS = SAT_QUESTIONS.length;

export function canStartMultiplayerBattle(participants: SatParticipant[]): {
  canStart: boolean;
  reason?: string;
} {
  const connected = participants.filter((p) => p.connected);
  if (connected.length < 2) {
    return { canStart: false, reason: 'At least 2 connected players are required to launch.' };
  }
  const blueCount = connected.filter((p) => p.teamId === 'BLUE').length;
  const orangeCount = connected.filter((p) => p.teamId === 'ORANGE').length;
  if (blueCount < 1 || orangeCount < 1) {
    return { canStart: false, reason: 'Both Team Blue and Team Orange must have at least 1 player.' };
  }
  const unready = connected.filter((p) => !p.isReady);
  if (unready.length > 0) {
    return {
      canStart: false,
      reason: `Waiting for ${unready.length} player${unready.length > 1 ? 's' : ''} to click Ready.`,
    };
  }
  return { canStart: true };
}

export function chooseBalancedTeam(participants: SatParticipant[]): SatTeamId {
  const blueCount = participants.filter((p) => p.teamId === 'BLUE').length;
  const orangeCount = participants.filter((p) => p.teamId === 'ORANGE').length;
  return blueCount <= orangeCount ? 'BLUE' : 'ORANGE';
}

export function balanceTeams(participants: SatParticipant[]): SatParticipant[] {
  return participants.map((p, idx) => ({
    ...p,
    teamId: idx % 2 === 0 ? 'BLUE' : 'ORANGE',
  }));
}

/**
 * Fair normalized team scoring:
 * Each team's energy & normalized score on a round = (teamCorrectCount / max(1, teamMemberCount)) * 100,
 * summed across all 10 questions (max 1000 normalized points, 100% energy) so uneven team sizes
 * never automatically decide the winner. Response time acts purely as a tie-breaker.
 */
export function computeTeamStanding(
  teamId: SatTeamId,
  participants: SatParticipant[],
  submissions: SatRoomSubmission[]
): SatTeamStanding {
  const members = participants.filter((p) => p.teamId === teamId);
  const memberCount = Math.max(1, members.length);
  const teamSubs = submissions.filter((s) => s.teamId === teamId);
  const correctCount = teamSubs.filter((s) => s.isCorrect).length;
  const incorrectCount = teamSubs.length - correctCount;
  const rawPoints = correctCount * POINTS_PER_CORRECT_ANSWER;

  // Normalized score per question: each member contributes (100 / memberCount) on a correct answer
  const normalizedScore = Math.round((correctCount / memberCount) * POINTS_PER_CORRECT_ANSWER);
  const maxNormalized = TOTAL_SAT_QUESTIONS * POINTS_PER_CORRECT_ANSWER;
  const energyPercent = Math.min(100, Math.round((normalizedScore / maxNormalized) * 100));

  const accuracyPercent =
    teamSubs.length > 0 ? Math.round((correctCount / teamSubs.length) * 100) : 0;
  const avgResponseMs =
    teamSubs.length > 0
      ? Math.round(teamSubs.reduce((sum, s) => sum + s.responseTimeMs, 0) / teamSubs.length)
      : 0;

  return {
    teamId,
    teamName: TEAM_CONFIG[teamId].name,
    normalizedScore,
    rawPoints,
    energyPercent,
    accuracyPercent,
    avgResponseMs,
    correctCount,
    incorrectCount,
    memberCount: members.length,
  };
}

export function computeAllPlayerStandings(
  participants: SatParticipant[],
  submissions: SatRoomSubmission[]
): SatPlayerStanding[] {
  return participants
    .map((p) => {
      const playerSubs = submissions.filter((s) => s.playerId === p.playerId);
      const correctCount = playerSubs.filter((s) => s.isCorrect).length;
      const incorrectCount = playerSubs.length - correctCount;
      const totalScore = correctCount * POINTS_PER_CORRECT_ANSWER;
      const accuracyPercent =
        playerSubs.length > 0 ? Math.round((correctCount / playerSubs.length) * 100) : 0;
      const avgResponseMs =
        playerSubs.length > 0
          ? Math.round(playerSubs.reduce((sum, s) => sum + s.responseTimeMs, 0) / playerSubs.length)
          : 0;

      return {
        playerId: p.playerId,
        studentName: p.studentName,
        characterId: p.characterId,
        teamId: p.teamId,
        totalScore,
        correctCount,
        incorrectCount,
        accuracyPercent,
        avgResponseMs,
      };
    })
    .sort((a, b) => b.totalScore - a.totalScore || a.avgResponseMs - b.avgResponseMs);
}

export function determineWinningTeam(
  blue: SatTeamStanding,
  orange: SatTeamStanding
): SatTeamId | 'TIE' {
  if (blue.normalizedScore > orange.normalizedScore) return 'BLUE';
  if (orange.normalizedScore > blue.normalizedScore) return 'ORANGE';
  if (blue.accuracyPercent > orange.accuracyPercent) return 'BLUE';
  if (orange.accuracyPercent > blue.accuracyPercent) return 'ORANGE';
  if (blue.avgResponseMs > 0 && orange.avgResponseMs > 0 && blue.avgResponseMs !== orange.avgResponseMs) {
    return blue.avgResponseMs < orange.avgResponseMs ? 'BLUE' : 'ORANGE';
  }
  return 'TIE';
}

const STATUS_ORDER: Record<SatBattleRoom['status'], number> = {
  lobby: 0,
  instructions: 1,
  countdown: 2,
  playing: 3,
  question_review: 4,
  finished: 5,
  abandoned: 6,
};

/**
 * Monotonic state reconciliation across Supabase Realtime and fallback polls.
 * Guarantees completed matches and higher question indices never roll back due to out-of-order events.
 */
export function reconcileSatRoom(current: SatBattleRoom, incoming: SatBattleRoom): SatBattleRoom {
  const safeIncoming: SatBattleRoom = {
    ...incoming,
    currentQuestionIndex: Math.max(0, Math.min(TOTAL_SAT_QUESTIONS - 1, incoming.currentQuestionIndex)),
  };

  if (current.roomCode !== safeIncoming.roomCode) return safeIncoming;

  // Durability: a committed finished match is immutable and never reverts to an active question
  if (current.status === 'finished' && safeIncoming.status !== 'finished') {
    return current;
  }
  if (safeIncoming.status === 'finished') {
    return safeIncoming;
  }

  // Never allow question index to regress after match start
  if (safeIncoming.currentQuestionIndex < current.currentQuestionIndex) {
    return current;
  }
  if (safeIncoming.currentQuestionIndex > current.currentQuestionIndex) {
    return safeIncoming;
  }

  // At the same question index, preserve monotonic phase order (e.g., playing -> question_review)
  const curOrder = STATUS_ORDER[current.status] ?? 0;
  const incOrder = STATUS_ORDER[safeIncoming.status] ?? 0;
  if (
    (current.status === 'playing' || current.status === 'question_review') &&
    (safeIncoming.status === 'playing' || safeIncoming.status === 'question_review') &&
    incOrder < curOrder
  ) {
    return current;
  }

  // At same index & phase, prefer the snapshot with more committed submissions or newer updatedAt
  if (safeIncoming.submissions.length < current.submissions.length) {
    return current;
  }
  if (
    safeIncoming.submissions.length === current.submissions.length &&
    safeIncoming.updatedAt < current.updatedAt
  ) {
    return current;
  }

  return safeIncoming;
}

export function isQuestionRoundComplete(
  room: SatBattleRoom,
  nowMs = Date.now(),
  activeQuestionId?: number
): boolean {
  const qId = activeQuestionId ?? SAT_QUESTIONS[room.currentQuestionIndex]?.id;
  if (qId === undefined) return false;
  const connectedIds = room.participants.filter((p) => p.connected).map((p) => p.playerId);
  if (connectedIds.length > 0) {
    const allSubmitted = connectedIds.every((pid) =>
      room.submissions.some((s) => s.playerId === pid && s.questionId === qId)
    );
    if (allSubmitted) return true;
  }
  if (room.questionStartedAt) {
    const elapsedSec = (nowMs - room.questionStartedAt) / 1000;
    if (elapsedSec >= room.questionDurationSeconds) return true;
  }
  return false;
}

