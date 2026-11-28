import { SAT_QUESTIONS } from '../data/satQuestions.ts';
import { supabase } from '../services/roomService.ts';
import type {
  CharacterId,
  SatAssessmentResult,
  SatOptionLetter,
  SatQuestionResponse,
} from '../types/game.ts';
import { evaluateAnswerLocally } from './satEvaluator.ts';

export const SAT_ASSESSMENT_NAME = 'SAT QUESTION – DAY 6 – 28.11.26';
export const SAT_POINTS_PER_QUESTION = 10;

export interface SatScoreSummary {
  totalQuestions: number;
  completedCount: number;
  correctCount: number;
  incorrectCount: number;
  totalScore: number;
  maxScore: number;
  accuracy: number;
  achievementTitle: string;
}

export function getAchievementTitle(accuracy: number): string {
  if (accuracy >= 90) return 'Grand Arena Champion';
  if (accuracy >= 70) return 'Master Strategist';
  if (accuracy >= 50) return 'Scholar Explorer';
  return 'Arena Challenger';
}

export function calculateSatSummary(responses: SatQuestionResponse[]): SatScoreSummary {
  const totalQuestions = SAT_QUESTIONS.length;
  const completedCount = responses.length;
  const correctCount = responses.filter((r) => r.isCorrect).length;
  const incorrectCount = completedCount - correctCount;
  const totalScore = correctCount * SAT_POINTS_PER_QUESTION;
  const maxScore = totalQuestions * SAT_POINTS_PER_QUESTION;
  const accuracy = totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0;

  return {
    totalQuestions,
    completedCount,
    correctCount,
    incorrectCount,
    totalScore,
    maxScore,
    accuracy,
    achievementTitle: getAchievementTitle(accuracy),
  };
}

export async function submitSatAnswer(
  questionId: number,
  selectedOption: SatOptionLetter,
  sessionId: string,
  timeSpentSeconds: number
): Promise<{
  response: SatQuestionResponse;
  explanation: string;
}> {
  const question = SAT_QUESTIONS.find((q) => q.id === questionId);
  if (!question) {
    throw new Error(`Question ${questionId} not found`);
  }
  const selectedObj = question.options.find((o) => o.letter === selectedOption);
  const selectedText = selectedObj?.text ?? '';

  // Prefer backend RPC answer validation when Supabase is configured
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
          explanation?: string;
        };
        return {
          response: {
            questionId,
            sessionId,
            selectedOption,
            selectedText,
            correctOption: payload.correct_option,
            correctText: payload.correct_text,
            isCorrect: payload.is_correct,
            submittedAt: Date.now(),
            timeSpentSeconds,
          },
          explanation: payload.explanation ?? '',
        };
      }
    } catch {
      // Fallback to local evaluator module if RPC is not deployed
    }
  }

  const evalRes = evaluateAnswerLocally(questionId, selectedOption);
  return {
    response: {
      questionId,
      sessionId,
      selectedOption,
      selectedText,
      correctOption: evalRes.correctOption,
      correctText: evalRes.correctText,
      isCorrect: evalRes.isCorrect,
      submittedAt: Date.now(),
      timeSpentSeconds,
    },
    explanation: evalRes.explanation,
  };
}

export function buildSatAssessmentResult(
  sessionId: string,
  studentName: string,
  characterId: CharacterId,
  responses: SatQuestionResponse[],
  completionTimeSeconds: number
): SatAssessmentResult {
  const summary = calculateSatSummary(responses);
  return {
    sessionId,
    studentName,
    characterId,
    assessmentName: SAT_ASSESSMENT_NAME,
    totalQuestions: summary.totalQuestions,
    correctAnswers: summary.correctCount,
    incorrectAnswers: summary.incorrectCount,
    totalScore: summary.totalScore,
    maxScore: summary.maxScore,
    accuracy: summary.accuracy,
    completionTimeSeconds,
    achievementTitle: summary.achievementTitle,
    submittedAt: Date.now(),
    responses,
  };
}

