import { getActiveSatQuestions } from '../services/questionBankService.ts';
import type {
  BirdAmmoToken,
  BirdBattleRoom,
  BirdLaunchEvent,
  BuildingBlockSnapshot,
  SatParticipant,
  SatQuestion,
  SatRoomSubmission,
  SatTeamId,
} from '../types/game.ts';

export const BIRD_BATTLE_QUESTION_COUNT = 5;
export const BIRD_QUESTION_DURATION_SECONDS = 30;
export const BIRD_ATTACK_TIMEOUT_SECONDS = 45;
export const BIRD_POINTS_PER_CORRECT = 100;

/**
 * Preserves the exact first 5 verified questions from SAT_QUESTIONS in order.
 */
export function getBirdBattleQuestions(): readonly SatQuestion[] {
  const active = getActiveSatQuestions('bird_strike');
  return active.slice(0, BIRD_BATTLE_QUESTION_COUNT);
}

/**
 * Bird Unlock Manager: grants at most 1 BirdAmmoToken per player per correctly answered question.
 */
export function createUnlockedBirdIfEligible(
  existingBirds: BirdAmmoToken[],
  participant: SatParticipant,
  questionId: number,
  isCorrect: boolean,
  unlockedAt = Date.now()
): BirdAmmoToken | null {
  if (!isCorrect) return null;
  const alreadyUnlocked = existingBirds.some(
    (b) => b.playerId === participant.playerId && b.questionId === questionId
  );
  if (alreadyUnlocked) return null;

  return {
    id: `bird_${participant.playerId}_q${questionId}_${unlockedAt}`,
    playerId: participant.playerId,
    studentName: participant.studentName,
    teamId: participant.teamId,
    questionId,
    unlockedAt,
    used: false,
  };
}

export function getAvailableBirdsForPlayer(
  birds: BirdAmmoToken[],
  playerId: string
): BirdAmmoToken[] {
  return birds.filter((b) => b.playerId === playerId && !b.used);
}

export function getTeamBirdStats(
  birds: BirdAmmoToken[],
  teamId: SatTeamId
): { unlocked: number; launched: number; available: number } {
  const teamBirds = birds.filter((b) => b.teamId === teamId);
  const launched = teamBirds.filter((b) => b.used).length;
  return {
    unlocked: teamBirds.length,
    launched,
    available: teamBirds.length - launched,
  };
}

export function isTeamEliminated(room: BirdBattleRoom, teamId: SatTeamId): boolean {
  const health = teamId === 'BLUE' ? room.blueHealth : room.orangeHealth;
  return health <= 0 || room.eliminatedTeam === teamId || room.eliminatedTeam === 'BOTH';
}

/**
 * Authoritative launch permission validation (prevents reuse, unauthorized attacks, or eliminated shots).
 */
export function validateLaunchPermission(
  room: BirdBattleRoom,
  playerId: string,
  birdId: string
): {
  valid: boolean;
  reason?: string;
  bird?: BirdAmmoToken;
  targetTeam?: SatTeamId;
} {
  if (room.status !== 'attack_phase') {
    return { valid: false, reason: 'Slingshot attacks are only permitted during Attack Phase.' };
  }

  const participant = room.participants.find((p) => p.playerId === playerId);
  if (!participant) {
    return { valid: false, reason: 'Player is not a member of this battle room.' };
  }

  if (isTeamEliminated(room, participant.teamId)) {
    return { valid: false, reason: 'Your fortress has collapsed; your team is eliminated.' };
  }

  const bird = room.birds.find((b) => b.id === birdId);
  if (!bird) {
    return { valid: false, reason: 'Bird projectile not found.' };
  }

  if (bird.playerId !== playerId) {
    return { valid: false, reason: 'You can only launch birds you unlocked.' };
  }

  if (bird.used) {
    return { valid: false, reason: 'This bird has already been launched.' };
  }

  const verifiedSub = room.submissions.find(
    (s) => s.playerId === playerId && s.questionId === bird.questionId && s.isCorrect
  );
  if (!verifiedSub) {
    return { valid: false, reason: 'Bird requires a verified correct SAT answer.' };
  }

  const targetTeam: SatTeamId = participant.teamId === 'BLUE' ? 'ORANGE' : 'BLUE';
  if ((targetTeam === 'BLUE' ? room.blueHealth : room.orangeHealth) <= 0) {
    return { valid: false, reason: 'Target fortress is already destroyed.' };
  }

  return { valid: true, bird, targetTeam };
}

/**
 * Computes structural building health percentage (0..100) from actual rigid-body block state.
 */
export function computeBuildingHealthPercent(
  blocks: BuildingBlockSnapshot[],
  team: SatTeamId
): number {
  const teamBlocks = blocks.filter((b) => b.team === team);
  if (teamBlocks.length === 0) return 0;

  let totalMax = 0;
  let totalRemaining = 0;

  for (const b of teamBlocks) {
    totalMax += b.maxHp;
    if (!b.destroyed && b.hp > 0) {
      totalRemaining += b.hp;
    }
  }

  if (totalMax <= 0) return 0;
  const pct = Math.round((totalRemaining / totalMax) * 100);
  if (totalRemaining > 0 && pct === 0) return 1;
  return Math.max(0, Math.min(100, pct));
}

export function isBirdQuestionPhaseComplete(room: BirdBattleRoom, nowMs: number): boolean {
  if (room.status !== 'playing') return false;
  const questions = getBirdBattleQuestions();
  const q = questions[room.currentQuestionIndex];
  if (!q) return false;

  const connected = room.participants.filter((p) => p.connected);
  const subs = room.submissions.filter((s) => s.questionId === q.id);
  const allSubmitted =
    connected.length > 0 && connected.every((p) => subs.some((s) => s.playerId === p.playerId));
  const timedOut =
    room.questionStartedAt !== null &&
    nowMs - room.questionStartedAt >= room.questionDurationSeconds * 1000;

  return allSubmitted || timedOut;
}

export function hasPendingAttackLaunchesOrFlights(room: BirdBattleRoom): boolean {
  const hasUnresolvedLaunch = room.launches.some((l) => !l.resolved);
  if (hasUnresolvedLaunch) return true;

  const hasUnusedEligibleBird = room.birds.some(
    (b) => !b.used && !isTeamEliminated(room, b.teamId)
  );
  return hasUnusedEligibleBird;
}

/**
 * Evaluates early destruction elimination OR end-of-5-question winner calculation.
 */
export function evaluateBirdBattleOutcome(
  blueHealth: number,
  orangeHealth: number,
  currentQuestionIndex: number,
  attackPhaseComplete: boolean,
  totalQuestions = BIRD_BATTLE_QUESTION_COUNT
): {
  finished: boolean;
  winnerTeam: SatTeamId | 'TIE' | null;
  eliminatedTeam: SatTeamId | 'BOTH' | null;
  endReason: 'destruction' | 'five_questions' | null;
} {
  if (blueHealth <= 0 && orangeHealth <= 0) {
    return {
      finished: true,
      winnerTeam: 'TIE',
      eliminatedTeam: 'BOTH',
      endReason: 'destruction',
    };
  }
  if (blueHealth <= 0) {
    return {
      finished: true,
      winnerTeam: 'ORANGE',
      eliminatedTeam: 'BLUE',
      endReason: 'destruction',
    };
  }
  if (orangeHealth <= 0) {
    return {
      finished: true,
      winnerTeam: 'BLUE',
      eliminatedTeam: 'ORANGE',
      endReason: 'destruction',
    };
  }

  if (attackPhaseComplete && currentQuestionIndex + 1 >= totalQuestions) {
    if (blueHealth > orangeHealth) {
      return {
        finished: true,
        winnerTeam: 'BLUE',
        eliminatedTeam: null,
        endReason: 'five_questions',
      };
    }
    if (orangeHealth > blueHealth) {
      return {
        finished: true,
        winnerTeam: 'ORANGE',
        eliminatedTeam: null,
        endReason: 'five_questions',
      };
    }
    return {
      finished: true,
      winnerTeam: 'TIE',
      eliminatedTeam: null,
      endReason: 'five_questions',
    };
  }

  return {
    finished: false,
    winnerTeam: null,
    eliminatedTeam: null,
    endReason: null,
  };
}

export interface BirdPlayerStats {
  playerId: string;
  studentName: string;
  teamId: SatTeamId;
  satScore: number;
  correctCount: number;
  incorrectCount: number;
  accuracyPercent: number;
  birdsUnlocked: number;
  birdsLaunched: number;
  damageDealt: number;
}

export function computeBirdPlayerStats(
  participants: SatParticipant[],
  submissions: SatRoomSubmission[],
  birds: BirdAmmoToken[],
  launches: BirdLaunchEvent[]
): BirdPlayerStats[] {
  return participants
    .map((p) => {
      const pSubs = submissions.filter((s) => s.playerId === p.playerId);
      const correctCount = pSubs.filter((s) => s.isCorrect).length;
      const incorrectCount = pSubs.filter((s) => !s.isCorrect).length;
      const pBirds = birds.filter((b) => b.playerId === p.playerId);
      const launched = pBirds.filter((b) => b.used).length;
      const damageDealt = launches
        .filter((l) => l.shooterId === p.playerId)
        .reduce((acc, l) => acc + l.damageDealt, 0);

      return {
        playerId: p.playerId,
        studentName: p.studentName,
        teamId: p.teamId,
        satScore: correctCount * BIRD_POINTS_PER_CORRECT,
        correctCount,
        incorrectCount,
        accuracyPercent:
          pSubs.length > 0 ? Math.round((correctCount / pSubs.length) * 100) : 0,
        birdsUnlocked: pBirds.length,
        birdsLaunched: launched,
        damageDealt,
      };
    })
    .sort((a, b) => b.damageDealt - a.damageDealt || b.satScore - a.satScore);
}
