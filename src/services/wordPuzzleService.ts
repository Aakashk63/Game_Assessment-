import type {
  SystemDesignCategory,
  WordPuzzleDifficulty,
  WordPuzzleQuestionAdmin,
  WordPuzzleQuestionPublic,
  WordPuzzleSessionSummary,
} from '../engine/wordPuzzleEngine';

export interface StartWordPuzzleSessionResponse {
  sessionId: string;
  playerId: string;
  studentName: string;
  timerSeconds?: number;
  totalQuestions: number;
  questionsAttempted: number;
  correctAnswers: number;
  incorrectAnswers: number;
  unansweredQuestions: number;
  totalScore: number;
  accuracy: number;
  status: 'in_progress' | 'completed';
  questions: WordPuzzleQuestionPublic[];
  completedQuestionIds?: number[];
  storage?: 'supabase' | 'local';
}

export interface SubmitWordPuzzleAnswerResponse {
  alreadyFinalized: boolean;
  isCorrect: boolean;
  isUnanswered: boolean;
  locked: boolean;
  pointsEarned: number;
  correctAnswer: string | null;
  sessionSummary: WordPuzzleSessionSummary;
  storage?: 'supabase' | 'local';
}

export interface AdminWordPuzzleListResponse {
  questions: WordPuzzleQuestionAdmin[];
  timerSeconds?: number;
  summary: {
    total: number;
    active: number;
    inactive: number;
  };
  categories: SystemDesignCategory[];
  storage?: 'supabase' | 'local';
}

export interface ParsedFilePreviewResponse {
  ok: boolean;
  validRows: Array<{
    question: string;
    answer: string;
    category: SystemDesignCategory;
    difficulty: WordPuzzleDifficulty;
    points: number;
    isActive: boolean;
  }>;
  failedRows: Array<{
    rowNumber: number;
    question: string;
    error: string;
  }>;
  duplicateInFileCount: number;
}

export interface ImportWordPuzzleResponse {
  inserted: number;
  duplicates: number;
  failed: number;
  errors?: Array<{ row?: number; rowNumber?: number; question?: string; error: string }>;
  fileErrors?: Array<{ rowNumber: number; question: string; error: string }>;
  storage?: 'supabase' | 'local';
}

function getApiBaseUrl(): string {
  const configured = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');
  return configured;
}

function apiUrl(path: string): string {
  return `${getApiBaseUrl()}${path}`;
}

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

function adminHeaders(passcode: string): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    'x-admin-passcode': passcode.trim().toUpperCase(),
  };
}

export const wordPuzzleService = {
  async getSettings(): Promise<{ timerSeconds: number }> {
    const res = await fetch(apiUrl('/api/word-puzzle/settings'), { method: 'GET' });
    return parseJsonOrThrow<{ timerSeconds: number }>(res);
  },

  async startSession(params: {
    sessionId: string;
    playerId: string;
    studentName: string;
    category?: string;
    limit?: number;
  }): Promise<StartWordPuzzleSessionResponse> {
    const res = await fetch(apiUrl('/api/word-puzzle/session/start'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    return parseJsonOrThrow<StartWordPuzzleSessionResponse>(res);
  },

  async submitAnswer(params: {
    sessionId: string;
    userId: string;
    questionId: number;
    submittedAnswer: string;
    timeTakenSeconds: number;
    mode: 'submit' | 'timeout';
  }): Promise<SubmitWordPuzzleAnswerResponse> {
    const res = await fetch(apiUrl('/api/word-puzzle/answer'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    return parseJsonOrThrow<SubmitWordPuzzleAnswerResponse>(res);
  },

  async adminListQuestions(passcode: string): Promise<AdminWordPuzzleListResponse> {
    const res = await fetch(apiUrl('/api/word-puzzle/admin/questions'), {
      method: 'GET',
      headers: adminHeaders(passcode),
    });
    return parseJsonOrThrow<AdminWordPuzzleListResponse>(res);
  },

  async adminCreateQuestion(
    passcode: string,
    payload: {
      question: string;
      answer: string;
      category: SystemDesignCategory;
      difficulty: WordPuzzleDifficulty;
      points: number;
      isActive: boolean;
    },
  ): Promise<{ question: WordPuzzleQuestionAdmin }> {
    const res = await fetch(apiUrl('/api/word-puzzle/admin/questions'), {
      method: 'POST',
      headers: adminHeaders(passcode),
      body: JSON.stringify(payload),
    });
    return parseJsonOrThrow<{ question: WordPuzzleQuestionAdmin }>(res);
  },

  async adminUpdateQuestion(
    passcode: string,
    id: number,
    payload: {
      question: string;
      answer: string;
      category: SystemDesignCategory;
      difficulty: WordPuzzleDifficulty;
      points: number;
      isActive: boolean;
    },
  ): Promise<{ question: WordPuzzleQuestionAdmin }> {
    const res = await fetch(apiUrl(`/api/word-puzzle/admin/questions/${id}`), {
      method: 'PUT',
      headers: adminHeaders(passcode),
      body: JSON.stringify(payload),
    });
    return parseJsonOrThrow<{ question: WordPuzzleQuestionAdmin }>(res);
  },

  async adminToggleQuestion(
    passcode: string,
    id: number,
    isActive: boolean,
  ): Promise<{ question: WordPuzzleQuestionAdmin }> {
    const res = await fetch(apiUrl(`/api/word-puzzle/admin/questions/${id}`), {
      method: 'PATCH',
      headers: adminHeaders(passcode),
      body: JSON.stringify({ isActive }),
    });
    return parseJsonOrThrow<{ question: WordPuzzleQuestionAdmin }>(res);
  },

  async adminDeleteQuestion(passcode: string, id: number): Promise<{ deleted: boolean; id: number }> {
    const res = await fetch(apiUrl(`/api/word-puzzle/admin/questions/${id}`), {
      method: 'DELETE',
      headers: adminHeaders(passcode),
    });
    return parseJsonOrThrow<{ deleted: boolean; id: number }>(res);
  },

  async adminParseImportFile(
    passcode: string,
    payload: { fileName: string; base64Data?: string; csvText?: string },
  ): Promise<ParsedFilePreviewResponse> {
    const res = await fetch(apiUrl('/api/word-puzzle/admin/parse-file'), {
      method: 'POST',
      headers: adminHeaders(passcode),
      body: JSON.stringify(payload),
    });
    return parseJsonOrThrow<ParsedFilePreviewResponse>(res);
  },

  async adminImportQuestions(
    passcode: string,
    rows: ParsedFilePreviewResponse['validRows'],
  ): Promise<ImportWordPuzzleResponse> {
    const res = await fetch(apiUrl('/api/word-puzzle/admin/import'), {
      method: 'POST',
      headers: adminHeaders(passcode),
      body: JSON.stringify({ rows }),
    });
    return parseJsonOrThrow<ImportWordPuzzleResponse>(res);
  },

  async adminUpdateTimer(passcode: string, timerSeconds: number): Promise<{ timerSeconds: number }> {
    const res = await fetch(apiUrl('/api/word-puzzle/admin/settings'), {
      method: 'PUT',
      headers: adminHeaders(passcode),
      body: JSON.stringify({ timerSeconds }),
    });
    return parseJsonOrThrow<{ timerSeconds: number }>(res);
  },
};
