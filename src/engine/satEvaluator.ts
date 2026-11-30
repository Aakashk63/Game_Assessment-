import { SAT_QUESTIONS } from '../data/satQuestions.ts';
import {
  getStoredCustomQuestionBank,
  type QuestionBankGameId,
} from '../services/questionBankService.ts';
import type { SatOptionLetter } from '../types/game.ts';

/**
 * Isolated answer evaluator module.
 * Kept separate from student-facing question definitions (`src/data/satQuestions.ts`).
 */
const ANSWER_KEY: Record<number, { letter: SatOptionLetter; explanation: string }> = {
  1: { letter: 'C', explanation: '2x - 5 = 7 → 2x = 12 → x = 6.' },
  2: { letter: 'D', explanation: '10% of 80 = 8; 80 + 8 = Rs 88.' },
  3: { letter: 'D', explanation: '50 + (12 × 6) = 50 + 72 = Rs 122.' },
  4: { letter: 'A', explanation: '5 + y = 10 → y = 5.' },
  5: { letter: 'C', explanation: 'Each term doubles: 24 × 2 = 48.' },
  6: { letter: 'C', explanation: 'Circle has no straight sides or vertices; the others are polygons.' },
  7: { letter: 'B', explanation: 'Sister starts at 24 (twice 12). After 3 years when Arun is 15, she is 24 + 3 = 27 years.' },
  8: { letter: 'A', explanation: 'Wake up (2) → Brush teeth (3) → Eat breakfast (1) → Get ready for school (4).' },
  9: { letter: 'B', explanation: '10 days = 1 week + 3 days. Wednesday + 3 days = Saturday.' },
  10: { letter: 'C', explanation: 'Pattern is a × (a + b): 5 × (5 + 6) = 5 × 11 = 55.' },
};

export function evaluateAnswerLocally(
  questionId: number,
  selectedOption: SatOptionLetter,
  gameId: QuestionBankGameId = 'sat_challenge'
): {
  isCorrect: boolean;
  correctOption: SatOptionLetter;
  correctText: string;
  explanation: string;
} {
  const customBank = getStoredCustomQuestionBank(gameId);
  if (customBank) {
    const customQ = customBank.questions.find((q) => q.id === questionId);
    const customKey = customBank.answerKey?.[questionId];
    if (customQ && customKey) {
      const correctOpt = customQ.options.find((o) => o.letter === customKey.letter);
      return {
        isCorrect: selectedOption === customKey.letter,
        correctOption: customKey.letter,
        correctText: correctOpt?.text ?? '',
        explanation: customKey.explanation ?? '',
      };
    }
  }

  const key = ANSWER_KEY[questionId];
  const question = SAT_QUESTIONS.find((q) => q.id === questionId);
  if (!key || !question) {
    throw new Error(`Unknown SAT question id: ${questionId}`);
  }
  const correctOpt = question.options.find((o) => o.letter === key.letter);
  return {
    isCorrect: selectedOption === key.letter,
    correctOption: key.letter,
    correctText: correctOpt?.text ?? '',
    explanation: key.explanation,
  };
}

