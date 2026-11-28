import { CURRICULA, QUESTION_BANK } from '../data/curricula.ts';
import { Team } from '../types/game.ts';
import type { Difficulty, Question, TugSettings } from '../types/game.ts';

export const DEFAULT_TUG_SETTINGS: TugSettings = {
  curriculumId: 'general',
  subject: 'math',
  actions: ['addition'],
  difficulty: 'easy',
  opponent: 'human',
  targetScore: 5,
  pullDistance: 5,
  teamAName: 'Team 1',
  teamBName: 'Team 2',
};

const ARITHMETIC_ACTIONS = new Set(['addition', 'subtraction', 'multiplication', 'division', 'nerdc_operations']);

const AI_CONFIG: Record<Difficulty, { accuracy: number; minDelayMs: number; delayRangeMs: number }> = {
  easy: { accuracy: 0.65, minDelayMs: 3200, delayRangeMs: 2200 },
  medium: { accuracy: 0.8, minDelayMs: 2200, delayRangeMs: 1600 },
  difficult: { accuracy: 0.92, minDelayMs: 1400, delayRangeMs: 1100 },
};

export function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function getTopicLabel(topicId: string, settings: TugSettings): string {
  const curriculum = CURRICULA.find((c) => c.id === settings.curriculumId) ?? CURRICULA[0];
  const subject = curriculum.subjects.find((s) => s.id === settings.subject);
  const topic = subject?.topics.find((t) => t.id === topicId);
  return topic?.label ?? topicId;
}

export function generateArithmeticQuestion(
  difficulty: Difficulty,
  action: string,
  topicLabel: string
): Question {
  const [min, max] = difficulty === 'easy' ? [1, 10] : difficulty === 'medium' ? [10, 50] : [25, 150];
  const randInt = (lo: number, hi: number) => Math.floor(Math.random() * (hi - lo + 1)) + lo;

  const op =
    action === 'nerdc_operations'
      ? (['addition', 'subtraction', 'multiplication', 'division'] as const)[randInt(0, 3)]
      : action;

  let num1 = randInt(min, max);
  let num2 = randInt(min, max);
  let operator = '+';
  let answer = num1 + num2;

  if (op === 'subtraction') {
    if (num1 < num2) [num1, num2] = [num2, num1];
    operator = '-';
    answer = num1 - num2;
  } else if (op === 'multiplication') {
    const cap = difficulty === 'easy' ? 9 : difficulty === 'medium' ? 15 : 25;
    num1 = randInt(1, cap);
    num2 = randInt(1, cap);
    operator = '×';
    answer = num1 * num2;
  } else if (op === 'division') {
    const divisor = randInt(2, difficulty === 'easy' ? 9 : 12);
    const quotient = randInt(1, difficulty === 'easy' ? 10 : 15);
    num1 = divisor * quotient;
    num2 = divisor;
    operator = '÷';
    answer = quotient;
  }

  return {
    num1,
    num2,
    operator,
    prompt: `${num1} ${operator} ${num2} = ?`,
    answer: String(answer),
    topicId: action,
    topicLabel,
  };
}

export function buildQuestionDeck(settings: TugSettings, size = 120): Question[] {
  const actions = settings.actions.length > 0 ? settings.actions : ['addition'];
  const pool: Question[] = [];

  for (const action of actions) {
    const label = getTopicLabel(action, settings);
    if (settings.subject === 'math' && ARITHMETIC_ACTIONS.has(action)) {
      const perAction = Math.max(20, Math.ceil(size / actions.length));
      for (let i = 0; i < perAction; i += 1) {
        pool.push(generateArithmeticQuestion(settings.difficulty, action, label));
      }
    } else {
      const bank = QUESTION_BANK[settings.subject]?.[settings.difficulty]?.[action] ?? [];
      for (const q of bank) {
        pool.push({
          ...q,
          options: q.options ? shuffleArray(q.options) : undefined,
          topicId: action,
          topicLabel: label,
        });
      }
    }
  }

  if (pool.length === 0) {
    for (let i = 0; i < size; i += 1) {
      pool.push(generateArithmeticQuestion(settings.difficulty, 'addition', 'Addition'));
    }
  }

  return shuffleArray(pool);
}

export function validateAnswer(question: Question, submitted: string): boolean {
  return submitted.trim().toLowerCase() === String(question.answer).trim().toLowerCase();
}

export function evaluateTugOutcome(
  scoreA: number,
  scoreB: number,
  targetScore: number,
  timeRemaining: number
): { finished: boolean; winner: Team | null; isDraw: boolean } {
  if (scoreA - scoreB >= targetScore) {
    return { finished: true, winner: Team.TEAM_A, isDraw: false };
  }
  if (scoreB - scoreA >= targetScore) {
    return { finished: true, winner: Team.TEAM_B, isDraw: false };
  }
  if (timeRemaining <= 0) {
    if (scoreA > scoreB) return { finished: true, winner: Team.TEAM_A, isDraw: false };
    if (scoreB > scoreA) return { finished: true, winner: Team.TEAM_B, isDraw: false };
    return { finished: true, winner: null, isDraw: true };
  }
  return { finished: false, winner: null, isDraw: false };
}

export function computeRopeOffsetPercent(scoreA: number, scoreB: number, targetScore: number): number {
  const diff = scoreB - scoreA;
  const clamped = Math.max(-targetScore, Math.min(targetScore, diff));
  return (clamped / Math.max(1, targetScore)) * 26;
}

export function getAiDelayMs(difficulty: Difficulty): number {
  const cfg = AI_CONFIG[difficulty];
  return cfg.minDelayMs + Math.random() * cfg.delayRangeMs;
}

export function pickAiAnswer(question: Question, difficulty: Difficulty): string {
  const cfg = AI_CONFIG[difficulty];
  const isCorrect = Math.random() < cfg.accuracy;
  if (isCorrect) {
    return String(question.answer);
  }
  if (question.options && question.options.length > 1) {
    const wrong = question.options.filter((opt) => opt !== String(question.answer));
    if (wrong.length > 0) {
      return wrong[Math.floor(Math.random() * wrong.length)];
    }
  }
  const numeric = Number(question.answer);
  if (!Number.isNaN(numeric)) {
    return String(numeric + (Math.random() < 0.5 ? 1 : -1));
  }
  return 'Incorrect';
}

export function formatTimer(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
