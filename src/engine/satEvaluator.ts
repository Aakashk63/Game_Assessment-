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

function normalizeAnswerText(val?: string | null): string {
  return String(val ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function evaluateAnswerLocally(
  questionId: number,
  selectedOption: SatOptionLetter,
  gameId: QuestionBankGameId = 'sat_challenge',
  selectedText?: string
): {
  isCorrect: boolean;
  correctOption: SatOptionLetter;
  correctText: string;
  explanation: string;
} {
  const customBank = getStoredCustomQuestionBank(gameId);
  if (customBank && customBank.questions.length > 0) {
    const customQ = customBank.questions.find((q) => q.id === questionId);
    const customKey = customBank.answerKey?.[questionId];
    if (customQ && customKey) {
      const normalizedKeyLetter = String(customKey.letter || '')
        .trim()
        .toUpperCase() as SatOptionLetter;
      const normalizedSelected = String(selectedOption || '')
        .trim()
        .toUpperCase() as SatOptionLetter;
      const correctOpt = customQ.options.find(
        (o) => o.letter.toUpperCase() === normalizedKeyLetter
      );
      const correctText =
        customKey.correctText && customKey.correctText.trim()
          ? customKey.correctText
          : correctOpt?.text ?? '';
      const submittedText =
        selectedText ??
        customQ.options.find((o) => o.letter.toUpperCase() === normalizedSelected)?.text ??
        '';
      const isCorrect = correctText
        ? normalizeAnswerText(submittedText) === normalizeAnswerText(correctText)
        : normalizedSelected === normalizedKeyLetter;
      return {
        isCorrect,
        correctOption: (correctOpt?.letter || normalizedKeyLetter) as SatOptionLetter,
        correctText,
        explanation: customKey.explanation ?? '',
      };
    }
    // Custom bank is loaded: never fall back to the default hardcoded ANSWER_KEY
    return {
      isCorrect: false,
      correctOption: selectedOption,
      correctText: '',
      explanation: '',
    };
  }

  const key = ANSWER_KEY[questionId];
  const question = SAT_QUESTIONS.find((q) => q.id === questionId);
  if (!key || !question) {
    return {
      isCorrect: false,
      correctOption: selectedOption,
      correctText: '',
      explanation: '',
    };
  }
  const correctOpt = question.options.find((o) => o.letter === key.letter);
  const correctText = correctOpt?.text ?? '';
  const submittedText =
    selectedText ?? question.options.find((o) => o.letter === selectedOption)?.text ?? '';
  const isCorrect = correctText
    ? normalizeAnswerText(submittedText) === normalizeAnswerText(correctText)
    : selectedOption === key.letter;
  return {
    isCorrect,
    correctOption: key.letter,
    correctText,
    explanation: key.explanation,
  };
}

