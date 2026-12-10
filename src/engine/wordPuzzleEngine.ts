export const SYSTEM_DESIGN_CATEGORIES = [
  'Functional Requirements and Non-Functional Requirements',
  'Client-Server Architecture',
  'IP Address',
  'DNS',
  'Authentication',
  'Authorization',
  'Scalability',
  'Load Balancing',
  'Database',
  'API',
  'Rate Limiting',
  'CDN',
  'TCP vs UDP',
  'Caching',
  'Database Replication',
  'Database Sharding',
  'CAP Theorem',
  'Fault Tolerance',
] as const;

export type SystemDesignCategory = (typeof SYSTEM_DESIGN_CATEGORIES)[number];
export type WordPuzzleDifficulty = 'Easy' | 'Medium' | 'Hard';

export const MIN_WORD_PUZZLE_TIMER_SECONDS = 5;
export const MAX_WORD_PUZZLE_TIMER_SECONDS = 300;
export const WORD_PUZZLE_TIME_LIMIT_SECONDS = 20;

export function validateWordPuzzleTimer(raw: number | string): {
  valid: boolean;
  seconds?: number;
  error?: string;
} {
  const seconds = Number(raw);
  if (!Number.isInteger(seconds) || seconds < MIN_WORD_PUZZLE_TIMER_SECONDS || seconds > MAX_WORD_PUZZLE_TIMER_SECONDS) {
    return {
      valid: false,
      error: `Timer must be a whole number between ${MIN_WORD_PUZZLE_TIMER_SECONDS} and ${MAX_WORD_PUZZLE_TIMER_SECONDS} seconds.`,
    };
  }
  return { valid: true, seconds };
}

export interface WordPuzzleBox {
  index: number;
  isSpace: boolean;
  revealed: boolean;
  char: string | null;
}

export interface WordPuzzleQuestionPublic {
  id: number;
  question: string;
  category: SystemDesignCategory;
  difficulty: WordPuzzleDifficulty;
  points: number;
  revealedIndex: number;
  answerLength: number;
  boxes: WordPuzzleBox[];
}

export interface WordPuzzleQuestionAdmin {
  id: number;
  question: string;
  answer: string;
  category: SystemDesignCategory;
  difficulty: WordPuzzleDifficulty;
  points: number;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface WordPuzzleSessionSummary {
  totalQuestions: number;
  questionsAttempted: number;
  correctAnswers: number;
  incorrectAnswers: number;
  unansweredQuestions: number;
  totalScore: number;
  accuracy: number;
  status: 'in_progress' | 'completed';
  completedAt?: string;
}

export interface WordPuzzleImportRow {
  rowNumber: number;
  question: string;
  answer: string;
  category: SystemDesignCategory | string;
  difficulty: WordPuzzleDifficulty;
  points: number;
  valid: boolean;
  isDuplicateInFile?: boolean;
  error?: string;
}

const CATEGORY_ALIAS_MAP: Record<string, SystemDesignCategory> = {
  'functional requirements and non-functional requirements': 'Functional Requirements and Non-Functional Requirements',
  'functional and non-functional requirements': 'Functional Requirements and Non-Functional Requirements',
  'functional requirements': 'Functional Requirements and Non-Functional Requirements',
  'non-functional requirements': 'Functional Requirements and Non-Functional Requirements',
  'client-server architecture': 'Client-Server Architecture',
  'client server architecture': 'Client-Server Architecture',
  'client-server': 'Client-Server Architecture',
  'client server': 'Client-Server Architecture',
  'ip address': 'IP Address',
  'ip': 'IP Address',
  'dns': 'DNS',
  'domain name system': 'DNS',
  'networking': 'DNS',
  'authentication': 'Authentication',
  'authn': 'Authentication',
  'authorization': 'Authorization',
  'authz': 'Authorization',
  'scalability': 'Scalability',
  'load balancing': 'Load Balancing',
  'load balancer': 'Load Balancing',
  'database': 'Database',
  'databases': 'Database',
  'api': 'API',
  'apis': 'API',
  'rate limiting': 'Rate Limiting',
  'rate limiter': 'Rate Limiting',
  'cdn': 'CDN',
  'content delivery network': 'CDN',
  'tcp vs udp': 'TCP vs UDP',
  'tcp/udp': 'TCP vs UDP',
  'tcp': 'TCP vs UDP',
  'udp': 'TCP vs UDP',
  'caching': 'Caching',
  'cache': 'Caching',
  'database replication': 'Database Replication',
  'replication': 'Database Replication',
  'database sharding': 'Database Sharding',
  'sharding': 'Database Sharding',
  'cap theorem': 'CAP Theorem',
  'cap': 'CAP Theorem',
  'fault tolerance': 'Fault Tolerance',
};

export function normalizePuzzleAnswer(raw: string): string {
  return String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();
}

export function normalizePuzzleQuestion(raw: string): string {
  return String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ');
}

export function normalizeSystemDesignCategory(
  rawCategory: string,
  answerHint = '',
): SystemDesignCategory | null {
  const cleaned = String(rawCategory ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
  if (!cleaned) return null;

  if (cleaned === 'networking') {
    const hint = normalizePuzzleAnswer(answerHint);
    if (hint.includes('IP')) return 'IP Address';
    if (hint.includes('TCP') || hint.includes('UDP')) return 'TCP vs UDP';
    return 'DNS';
  }

  return CATEGORY_ALIAS_MAP[cleaned] ?? null;
}

export function normalizeDifficulty(raw: string): WordPuzzleDifficulty | null {
  const val = String(raw ?? 'Medium').trim().toLowerCase();
  if (!val) return 'Medium';
  if (val === 'easy') return 'Easy';
  if (val === 'medium') return 'Medium';
  if (val === 'hard') return 'Hard';
  return null;
}

/**
 * Selects exactly ONE non-space index from the normalized answer.
 */
export function pickSingleRevealedIndex(rawAnswer: string, randomFn: () => number = Math.random): number {
  const answer = normalizePuzzleAnswer(rawAnswer);
  const candidateIndices: number[] = [];
  for (let i = 0; i < answer.length; i += 1) {
    if (answer[i] !== ' ') {
      candidateIndices.push(i);
    }
  }
  if (candidateIndices.length === 0) return 0;
  const pick = Math.floor(Math.max(0, Math.min(0.999999, randomFn())) * candidateIndices.length);
  return candidateIndices[pick];
}

/**
 * Builds the student-visible box mask where AT MOST ONE non-space character is revealed.
 * Never reveals spaces or multiple characters.
 */
export function buildPuzzleBoxes(rawAnswer: string, revealedIndex: number): WordPuzzleBox[] {
  const answer = normalizePuzzleAnswer(rawAnswer);
  const nonSpaceIndices: number[] = [];
  for (let i = 0; i < answer.length; i += 1) {
    if (answer[i] !== ' ') nonSpaceIndices.push(i);
  }

  const safeRevealed =
    nonSpaceIndices.length === 0
      ? -1
      : answer[revealedIndex] && answer[revealedIndex] !== ' '
        ? revealedIndex
        : nonSpaceIndices[0];

  const boxes: WordPuzzleBox[] = [];
  for (let i = 0; i < answer.length; i += 1) {
    const ch = answer[i];
    if (ch === ' ') {
      boxes.push({ index: i, isSpace: true, revealed: false, char: null });
    } else if (i === safeRevealed) {
      boxes.push({ index: i, isSpace: false, revealed: true, char: ch });
    } else {
      boxes.push({ index: i, isSpace: false, revealed: false, char: null });
    }
  }
  return boxes;
}

export function isPuzzleAnswerMatch(submitted: string, authoritativeAnswer: string): boolean {
  const cleanSub = normalizePuzzleAnswer(submitted);
  const cleanAuth = normalizePuzzleAnswer(authoritativeAnswer);
  return cleanSub.length > 0 && cleanSub === cleanAuth;
}

export function validateWordPuzzleDraft(input: {
  question: string;
  answer: string;
  category: string;
  difficulty?: string;
  points?: number | string;
}): {
  valid: boolean;
  error?: string;
  normalized?: {
    question: string;
    answer: string;
    category: SystemDesignCategory;
    difficulty: WordPuzzleDifficulty;
    points: number;
  };
} {
  const question = normalizePuzzleQuestion(input.question);
  const answer = normalizePuzzleAnswer(input.answer);
  const nonSpaceLen = answer.replace(/\s+/g, '').length;

  if (question.length < 5) {
    return { valid: false, error: 'Question text must be at least 5 characters.' };
  }
  if (nonSpaceLen < 2) {
    return { valid: false, error: 'Answer must contain at least 2 non-space characters.' };
  }
  const category = normalizeSystemDesignCategory(input.category, answer);
  if (!category) {
    return { valid: false, error: `Unsupported System Design category: "${input.category}".` };
  }
  const difficulty = normalizeDifficulty(input.difficulty ?? 'Medium');
  if (!difficulty) {
    return { valid: false, error: `Difficulty must be Easy, Medium, or Hard (got "${input.difficulty}").` };
  }
  const points = Number(input.points ?? 10);
  if (!Number.isInteger(points) || points <= 0 || points > 1000) {
    return { valid: false, error: `Points must be an integer between 1 and 1000 (got "${input.points}").` };
  }

  return {
    valid: true,
    normalized: { question, answer, category, difficulty, points },
  };
}

export function parseCsvRecords(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      if (row.some((c) => c.trim().length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field);
  if (row.some((c) => c.trim().length > 0)) rows.push(row);
  return rows;
}

export function validateParsedTableRows(rawRows: string[][]): {
  valid: boolean;
  headerError?: string;
  previewRows: WordPuzzleImportRow[];
  validRows: Array<{
    question: string;
    answer: string;
    category: SystemDesignCategory;
    difficulty: WordPuzzleDifficulty;
    points: number;
    isActive: boolean;
  }>;
  failedRows: WordPuzzleImportRow[];
  duplicateInFileCount: number;
} {
  if (rawRows.length < 2) {
    return {
      valid: false,
      headerError: 'File must contain a header row (question,answer,category,difficulty,points) and at least one data row.',
      previewRows: [],
      validRows: [],
      failedRows: [],
      duplicateInFileCount: 0,
    };
  }

  const headers = rawRows[0].map((h) => h.trim().toLowerCase());
  const colIdx = {
    question: headers.indexOf('question'),
    answer: headers.indexOf('answer'),
    category: headers.indexOf('category'),
    difficulty: headers.indexOf('difficulty'),
    points: headers.indexOf('points'),
  };

  if (colIdx.question < 0 || colIdx.answer < 0 || colIdx.category < 0) {
    return {
      valid: false,
      headerError: 'Missing required CSV/Excel columns. Required: question, answer, category (optional: difficulty, points).',
      previewRows: [],
      validRows: [],
      failedRows: [],
      duplicateInFileCount: 0,
    };
  }

  const previewRows: WordPuzzleImportRow[] = [];
  const validRows: Array<{
    question: string;
    answer: string;
    category: SystemDesignCategory;
    difficulty: WordPuzzleDifficulty;
    points: number;
    isActive: boolean;
  }> = [];
  const failedRows: WordPuzzleImportRow[] = [];
  const seenKeys = new Set<string>();
  let duplicateInFileCount = 0;

  for (let i = 1; i < rawRows.length; i += 1) {
    const cells = rawRows[i];
    const rowNumber = i + 1;
    const rawQuestion = cells[colIdx.question] ?? '';
    const rawAnswer = cells[colIdx.answer] ?? '';
    const rawCategory = cells[colIdx.category] ?? '';
    const rawDifficulty = colIdx.difficulty >= 0 ? (cells[colIdx.difficulty] ?? 'Medium') : 'Medium';
    const rawPoints = colIdx.points >= 0 && String(cells[colIdx.points] ?? '').trim() !== ''
      ? cells[colIdx.points]
      : '10';

    const check = validateWordPuzzleDraft({
      question: rawQuestion,
      answer: rawAnswer,
      category: rawCategory,
      difficulty: rawDifficulty,
      points: rawPoints,
    });

    if (!check.valid || !check.normalized) {
      const item: WordPuzzleImportRow = {
        rowNumber,
        question: rawQuestion.trim(),
        answer: normalizePuzzleAnswer(rawAnswer),
        category: rawCategory.trim(),
        difficulty: normalizeDifficulty(rawDifficulty) ?? 'Medium',
        points: Number(rawPoints) || 10,
        valid: false,
        error: check.error ?? 'Invalid row',
      };
      previewRows.push(item);
      failedRows.push(item);
      continue;
    }

    const dedupeKey = `${check.normalized.question.toLowerCase()}::${check.normalized.answer}`;
    if (seenKeys.has(dedupeKey)) {
      duplicateInFileCount += 1;
      const dupItem: WordPuzzleImportRow = {
        rowNumber,
        question: check.normalized.question,
        answer: check.normalized.answer,
        category: check.normalized.category,
        difficulty: check.normalized.difficulty,
        points: check.normalized.points,
        valid: false,
        isDuplicateInFile: true,
        error: 'Duplicate row in upload file',
      };
      previewRows.push(dupItem);
      failedRows.push(dupItem);
      continue;
    }

    seenKeys.add(dedupeKey);
    validRows.push({
      ...check.normalized,
      isActive: true,
    });
    previewRows.push({
      rowNumber,
      question: check.normalized.question,
      answer: check.normalized.answer,
      category: check.normalized.category,
      difficulty: check.normalized.difficulty,
      points: check.normalized.points,
      valid: true,
    });
  }

  return {
    valid: validRows.length > 0,
    previewRows,
    validRows,
    failedRows,
    duplicateInFileCount,
  };
}
