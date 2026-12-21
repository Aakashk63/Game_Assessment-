import { SAT_QUESTIONS } from '../data/satQuestions.ts';
import { supabase } from './roomService.ts';
import type { SatOptionLetter, SatQuestion } from '../types/game.ts';

export type QuestionBankGameId = 'sat_challenge' | 'bird_strike';

export interface StoredQuestionBank {
  fileName: string;
  uploadedAt: number;
  questions: SatQuestion[];
  answerKey: Record<number, { letter: SatOptionLetter; correctText?: string; explanation: string }>;
}

const Q_STORAGE_PREFIX = 'edugames_custom_qbank_';
const Q_CHANNEL_NAME = 'edugames_question_bank_sync';
const QUESTION_BANK_TTL_MS = 30_000;
const inFlightRefresh = new Map<QuestionBankGameId, Promise<readonly SatQuestion[]>>();
const lastRefreshedAt = new Map<QuestionBankGameId, number>();

export function getStoredCustomQuestionBank(gameId: QuestionBankGameId): StoredQuestionBank | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`${Q_STORAGE_PREFIX}${gameId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredQuestionBank;
    if (!Array.isArray(parsed.questions) || parsed.questions.length === 0) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function setStoredCustomQuestionBank(
  gameId: QuestionBankGameId,
  bank: StoredQuestionBank | null
) {
  if (typeof window === 'undefined') return;
  lastRefreshedAt.set(gameId, Date.now());
  if (bank && bank.questions.length > 0) {
    localStorage.setItem(`${Q_STORAGE_PREFIX}${gameId}`, JSON.stringify(bank));
  } else {
    localStorage.removeItem(`${Q_STORAGE_PREFIX}${gameId}`);
  }
  if (typeof BroadcastChannel !== 'undefined') {
    const bc = new BroadcastChannel(Q_CHANNEL_NAME);
    bc.postMessage({ gameId, bank });
    bc.close();
  }
}

/**
 * Returns the student-visible questions for SAT Exam or Bird Strike.
 * Uses Admin-uploaded .docx questions when present; otherwise preserves the default SAT_QUESTIONS.
 */
export function getActiveSatQuestions(gameId: QuestionBankGameId = 'sat_challenge'): readonly SatQuestion[] {
  const custom = getStoredCustomQuestionBank(gameId);
  if (custom && custom.questions.length > 0) {
    return custom.questions;
  }
  return SAT_QUESTIONS;
}

export async function refreshQuestionBankFromServer(
  gameId: QuestionBankGameId,
  force = false
): Promise<readonly SatQuestion[]> {
  if (!force) {
    const last = lastRefreshedAt.get(gameId) ?? 0;
    if (last > 0 && Date.now() - last < QUESTION_BANK_TTL_MS) {
      return getActiveSatQuestions(gameId);
    }
    if (inFlightRefresh.has(gameId)) {
      return inFlightRefresh.get(gameId)!;
    }
  }

  const run = (async (): Promise<readonly SatQuestion[]> => {
    if (supabase) {
      try {
        const { data, error } = await supabase
          .from('custom_question_banks')
          .select('*')
          .eq('game_id', gameId)
          .maybeSingle();
        if (!error) {
          if (data && Array.isArray(data.questions) && data.questions.length > 0) {
            const questions = data.questions as SatQuestion[];
            const rawKey = (data.answer_key as StoredQuestionBank['answerKey']) ?? {};
            const hydratedKey: StoredQuestionBank['answerKey'] = {};
            for (const q of questions) {
              const entry = rawKey[q.id];
              if (entry) {
                const normLetter = String(entry.letter || '')
                  .trim()
                  .toUpperCase() as SatOptionLetter;
                const matchedOpt = q.options.find(
                  (o) => o.letter.toUpperCase() === normLetter
                );
                if (matchedOpt || normLetter) {
                  hydratedKey[q.id] = {
                    ...entry,
                    letter: (matchedOpt?.letter || normLetter) as SatOptionLetter,
                    correctText: matchedOpt?.text || entry.correctText || '',
                  };
                }
              }
            }
            const bank: StoredQuestionBank = {
              fileName: String(data.file_name || 'uploaded.docx'),
              uploadedAt: data.uploaded_at ? new Date(String(data.uploaded_at)).getTime() : Date.now(),
              questions,
              answerKey: hydratedKey,
            };
            setStoredCustomQuestionBank(gameId, bank);
            return bank.questions;
          }
          setStoredCustomQuestionBank(gameId, null);
          return SAT_QUESTIONS;
        }
      } catch {
        // fall through to /api
      }
    }

    if (typeof fetch === 'undefined') return getActiveSatQuestions(gameId);
    try {
      const res = await fetch(`/api/games/${gameId}/questions`);
      if (!res.ok) return getActiveSatQuestions(gameId);
      const data = (await res.json()) as {
        isCustom: boolean;
        fileName?: string;
        uploadedAt?: number;
        questions?: SatQuestion[] | null;
      };
      if (data.isCustom && Array.isArray(data.questions) && data.questions.length > 0) {
        const existing = getStoredCustomQuestionBank(gameId);
        setStoredCustomQuestionBank(gameId, {
          fileName: data.fileName || 'uploaded.docx',
          uploadedAt: data.uploadedAt || Date.now(),
          questions: data.questions,
          answerKey: existing?.answerKey ?? {},
        });
        return data.questions;
      }
      setStoredCustomQuestionBank(gameId, null);
      return SAT_QUESTIONS;
    } catch {
      return getActiveSatQuestions(gameId);
    }
  })();

  inFlightRefresh.set(gameId, run);
  try {
    return await run;
  } finally {
    inFlightRefresh.delete(gameId);
  }
}

