import { getOrCreateOnlinePlayerId, supabase } from './roomService.ts';
import type {
  CharacterId,
  GameId,
  PlayerSession,
  SatAssessmentResult,
  SatQuestionResponse,
  SatTeamId,
} from '../types/game.ts';

const ACTIVE_SESSION_KEY = 'edugames_active_session';
const SESSION_HISTORY_KEY = 'edugames_session_history';
const SAT_RESULTS_KEY = 'edugames_sat_results';
const SAT_RESPONSES_KEY = 'edugames_sat_responses';

export interface NameValidationResult {
  valid: boolean;
  trimmed: string;
  error?: string;
}

export const GAME_META: Record<
  GameId,
  {
    title: string;
    subtitle: string;
    badge: string;
    accentBg: string;
    accentBorder: string;
    accentText: string;
    buttonBg: string;
    requiresCharacterSelection: boolean;
    instructions: string[];
  }
> = {
  tug_of_war: {
    title: 'Tug of War',
    subtitle: 'Academic Battle',
    badge: 'Multiplayer',
    accentBg: 'from-emerald-500 to-teal-600',
    accentBorder: 'border-emerald-200',
    accentText: 'text-emerald-600',
    buttonBg: 'bg-emerald-600 hover:bg-emerald-700',
    requiresCharacterSelection: false,
    instructions: [
      'Choose a curriculum (General or NERDC), subject, topics, and difficulty.',
      'Play against a classmate on the same screen or challenge the Computer AI.',
      'Each correct answer pulls the rope toward your side. Reach the Winning Lead or lead when time runs out!',
    ],
  },
  online_tug: {
    title: 'Online Tug',
    subtitle: 'Room Code Battle',
    badge: 'Online',
    accentBg: 'from-sky-500 to-blue-600',
    accentBorder: 'border-sky-200',
    accentText: 'text-sky-600',
    buttonBg: 'bg-sky-600 hover:bg-sky-700',
    requiresCharacterSelection: false,
    instructions: [
      'Create a 6-digit battle room or enter a friend’s room code to join.',
      'Your registered player name is carried automatically into the room.',
      'Solve questions faster than your opponent to pull the rope into your Victory Zone!',
    ],
  },
  memory_arena: {
    title: 'Memory Arena',
    subtitle: 'Brain Training',
    badge: 'Solo Focus',
    accentBg: 'from-purple-500 to-indigo-600',
    accentBorder: 'border-purple-200',
    accentText: 'text-purple-600',
    buttonBg: 'bg-purple-600 hover:bg-purple-700',
    requiresCharacterSelection: false,
    instructions: [
      'Memorize the positions of numbered tiles on the 4×4 grid before the timer runs out.',
      'Click "I’m Ready" early if you’ve locked the sequence in memory.',
      'Tap the hidden tiles in ascending numerical order (1, 2, 3...) to clear each mission!',
    ],
  },
  color_burst: {
    title: 'Color Burst',
    subtitle: 'Perception Test',
    badge: 'Rapid Response',
    accentBg: 'from-orange-500 to-amber-600',
    accentBorder: 'border-orange-200',
    accentText: 'text-orange-600',
    buttonBg: 'bg-orange-500 hover:bg-orange-600',
    requiresCharacterSelection: false,
    instructions: [
      'Spot the single tile with a subtly different shade in the color grid.',
      'Every correct hit awards +10 points and advances you to a tighter shade & larger grid (up to 8×8).',
      'Watch the countdown bar—one wrong tap or timeout ends the run!',
    ],
  },
  sat_challenge: {
    title: 'SAT Challenge Arena',
    subtitle: 'Think Fast. Solve Smart. Win the Arena.',
    badge: 'Skybound Arena',
    accentBg: 'from-indigo-600 via-blue-600 to-cyan-500',
    accentBorder: 'border-indigo-200',
    accentText: 'text-indigo-600',
    buttonBg: 'bg-indigo-600 hover:bg-indigo-700',
    requiresCharacterSelection: true,
    instructions: [
      'Select and inspect your 3D Adventure Avatar, accompanied by Pip, your friendly arena guide.',
      'Conquer all dynamic SAT challenge stages—from the Algebra Gate to the Championship Arena.',
      'Read each SAT challenge carefully, select one option (A–D), and submit to trigger the world action!',
    ],
  },
  bird_strike: {
    title: 'Bird Strike · SAT Battle',
    subtitle: 'Part 2 · Slingshot Fortress Siege',
    badge: 'SAT Part 2',
    accentBg: 'from-orange-500 via-amber-500 to-rose-600',
    accentBorder: 'border-orange-200',
    accentText: 'text-orange-600',
    buttonBg: 'bg-orange-500 hover:bg-orange-600',
    requiresCharacterSelection: false,
    instructions: [
      'Solve the first 5 SAT challenges correctly to unlock bird projectiles for your slingshot.',
      'During Attack Phase, drag back on your bird to aim the trajectory arc and release to smash the rival building!',
      'Demolish the opponent fortress completely (0% health) or survive Q5 with higher structural integrity to win.',
    ],
  },
  word_puzzle: {
    title: 'Word Puzzle Challenge',
    subtitle: 'System Design · Direct Letter Box Puzzle',
    badge: 'Timed Challenge',
    accentBg: 'from-indigo-600 via-violet-600 to-purple-700',
    accentBorder: 'border-indigo-200',
    accentText: 'text-indigo-600',
    buttonBg: 'bg-indigo-600 hover:bg-indigo-700',
    requiresCharacterSelection: false,
    instructions: [
      'Read each System Design definition or scenario carefully and inspect the empty letter boxes.',
      'Only one clue letter is randomly revealed in its exact position—type letters directly inside the empty boxes before the countdown timer ends.',
      'You can edit letters and retry while time remains; once time expires or you answer correctly, your result locks cleanly.',
    ],
  },
  open_world_racing: {
    title: 'Open World Racing',
    subtitle: 'System Design · 3D Multiplayer Challenge',
    badge: 'Multiplayer Simulator',
    accentBg: 'from-slate-900 via-cyan-700 to-emerald-600',
    accentBorder: 'border-cyan-200',
    accentText: 'text-cyan-600',
    buttonBg: 'bg-cyan-600 hover:bg-cyan-700',
    requiresCharacterSelection: false,
    instructions: [
      'Join or host a multiplayer city racing room (2+ players required) and choose from 5 distinct physics vehicles.',
      'Drive freely for 20 seconds, then answer each System Design checkpoint accurately. Wrong answers cause vehicle breakdown requiring interactive 3D repair and a 15-second recovery drive.',
      'Once every assigned question is answered correctly, race to the glowing coastal Finish Plaza endpoint to win!',
    ],
  },
};

export function validatePlayerName(raw: string): NameValidationResult {
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (!trimmed) {
    return { valid: false, trimmed: '', error: 'Please enter your name before entering the arena.' };
  }
  if (trimmed.length < 2) {
    return { valid: false, trimmed, error: 'Player name must be at least 2 characters.' };
  }
  if (trimmed.length > 50) {
    return { valid: false, trimmed, error: 'Player name must be 50 characters or fewer.' };
  }
  return { valid: true, trimmed };
}

function getStorage(): Storage | null {
  return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
}

function getTabStorage(): Storage | null {
  return typeof window !== 'undefined' && window.sessionStorage ? window.sessionStorage : getStorage();
}

export function getActiveSession(): PlayerSession | null {
  const storage = getTabStorage();
  if (!storage) return null;
  const raw = storage.getItem(ACTIVE_SESSION_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as PlayerSession;
  } catch {
    return null;
  }
}

function saveSessionHistory(session: PlayerSession) {
  const storage = getStorage();
  if (!storage) return;
  try {
    const raw = storage.getItem(SESSION_HISTORY_KEY);
    const list: PlayerSession[] = raw ? (JSON.parse(raw) as PlayerSession[]) : [];
    const idx = list.findIndex((s) => s.sessionId === session.sessionId);
    if (idx >= 0) list[idx] = session;
    else list.unshift(session);
    storage.setItem(SESSION_HISTORY_KEY, JSON.stringify(list.slice(0, 100)));
  } catch {
    // Ignore storage quota issues
  }
}

export function createPlayerSession(
  rawName: string,
  selectedGame: GameId,
  characterId?: CharacterId
): PlayerSession {
  const validation = validatePlayerName(rawName);
  if (!validation.valid) {
    throw new Error(validation.error || 'Invalid player name');
  }

  const playerId = typeof window !== 'undefined' ? getOrCreateOnlinePlayerId() : `player-${Date.now()}`;

  const session: PlayerSession = {
    sessionId: `sess-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    playerId,
    studentName: validation.trimmed,
    selectedGame,
    characterId,
    startTime: Date.now(),
    status: 'active',
  };

  const tabStorage = getTabStorage();
  if (tabStorage) {
    tabStorage.setItem(ACTIVE_SESSION_KEY, JSON.stringify(session));
  }
  saveSessionHistory(session);

  if (supabase) {
    supabase
      .from('player_sessions')
      .insert({
        session_id: session.sessionId,
        student_name: session.studentName,
        selected_game: session.selectedGame,
        character_id: session.characterId ?? null,
        started_at: new Date(session.startTime).toISOString(),
        status: session.status,
      })
      .then(() => {}, () => {});
  }

  return session;
}

export function updateSessionCharacter(session: PlayerSession, characterId: CharacterId): PlayerSession {
  const updated: PlayerSession = { ...session, characterId };
  const tabStorage = getTabStorage();
  if (tabStorage) {
    tabStorage.setItem(ACTIVE_SESSION_KEY, JSON.stringify(updated));
  }
  saveSessionHistory(updated);
  if (supabase) {
    supabase
      .from('player_sessions')
      .update({ character_id: characterId })
      .eq('session_id', updated.sessionId)
      .then(() => {}, () => {});
  }
  return updated;
}

export function updateSessionRoomTeam(
  session: PlayerSession,
  roomId: string,
  teamId?: SatTeamId
): PlayerSession {
  const updated: PlayerSession = { ...session, roomId, teamId };
  const tabStorage = getTabStorage();
  if (tabStorage) {
    tabStorage.setItem(ACTIVE_SESSION_KEY, JSON.stringify(updated));
  }
  saveSessionHistory(updated);
  return updated;
}

export function finishPlayerSession(
  session: PlayerSession,
  status: 'completed' | 'abandoned' = 'completed'
): PlayerSession {
  const updated: PlayerSession = {
    ...session,
    endTime: Date.now(),
    status,
  };
  const tabStorage = getTabStorage();
  if (tabStorage) {
    if (status === 'completed' && updated.roomId) {
      tabStorage.setItem(ACTIVE_SESSION_KEY, JSON.stringify(updated));
    } else {
      tabStorage.removeItem(ACTIVE_SESSION_KEY);
    }
  }
  saveSessionHistory(updated);
  if (supabase) {
    supabase
      .from('player_sessions')
      .update({
        ended_at: new Date(updated.endTime!).toISOString(),
        status: updated.status,
      })
      .eq('session_id', updated.sessionId)
      .then(() => {}, () => {});
  }
  return updated;
}

export function recordQuestionResponse(response: SatQuestionResponse) {
  const storage = getStorage();
  let duplicate = false;
  if (storage) {
    try {
      const raw = storage.getItem(SAT_RESPONSES_KEY);
      const list: SatQuestionResponse[] = raw ? (JSON.parse(raw) as SatQuestionResponse[]) : [];
      duplicate = list.some(
        (r) => r.sessionId === response.sessionId && r.questionId === response.questionId
      );
      if (!duplicate) {
        list.push(response);
        storage.setItem(SAT_RESPONSES_KEY, JSON.stringify(list.slice(-500)));
      }
    } catch {
      // ignore
    }
  }

  if (supabase && !duplicate) {
    supabase
      .from('question_responses')
      .insert({
        question_id: response.questionId,
        session_id: response.sessionId,
        selected_answer: response.selectedOption,
        is_correct: response.isCorrect,
        submitted_at: new Date(response.submittedAt).toISOString(),
      })
      .then(() => {}, () => {});
  }
}

export function recordAssessmentResult(result: SatAssessmentResult) {
  const storage = getStorage();
  let exists = false;
  if (storage) {
    try {
      const raw = storage.getItem(SAT_RESULTS_KEY);
      const list: SatAssessmentResult[] = raw ? (JSON.parse(raw) as SatAssessmentResult[]) : [];
      exists = list.some((r) => r.sessionId === result.sessionId);
      if (!exists) {
        list.unshift(result);
        storage.setItem(SAT_RESULTS_KEY, JSON.stringify(list.slice(0, 100)));
      }
    } catch {
      // ignore
    }
  }

  if (supabase && !exists) {
    supabase
      .from('assessment_results')
      .insert({
        session_id: result.sessionId,
        student_name: result.studentName,
        assessment_name: result.assessmentName,
        total_questions: result.totalQuestions,
        correct_answers: result.correctAnswers,
        incorrect_answers: result.incorrectAnswers,
        total_score: result.totalScore,
        accuracy: result.accuracy,
        completion_time_seconds: result.completionTimeSeconds,
        submitted_at: new Date(result.submittedAt).toISOString(),
      })
      .then(() => {}, () => {});
  }
}

