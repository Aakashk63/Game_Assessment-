import { parseQuestionsFromDocxBuffer } from './docxParser.mjs';
import {
  normalizeDifficulty,
  normalizePuzzleQuestion,
  normalizeSystemDesignCategory,
  parseCsvText,
  parseXlsxBuffer,
} from './wordPuzzleFileParser.mjs';

const VALID_OPTIONS = new Set(['A', 'B', 'C', 'D']);

function normalizeHeaderName(raw) {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function validateAndTransformRacingRows(rawRows) {
  if (!Array.isArray(rawRows) || rawRows.length < 2) {
    return {
      ok: false,
      error:
        'Spreadsheet must include a header row (question,option_a,option_b,option_c,option_d,correct_answer,category,difficulty,points) and at least one question row.',
      validRows: [],
      failedRows: [],
      duplicateInFileCount: 0,
    };
  }

  const headers = rawRows[0].map(normalizeHeaderName);
  const colIdx = {
    question: headers.indexOf('question'),
    optionA: headers.findIndex((h) => h === 'option_a' || h === 'optiona'),
    optionB: headers.findIndex((h) => h === 'option_b' || h === 'optionb'),
    optionC: headers.findIndex((h) => h === 'option_c' || h === 'optionc'),
    optionD: headers.findIndex((h) => h === 'option_d' || h === 'optiond'),
    correctAnswer: headers.findIndex((h) => h === 'correct_answer' || h === 'correctanswer' || h === 'answer'),
    category: headers.indexOf('category'),
    difficulty: headers.indexOf('difficulty'),
    points: headers.indexOf('points'),
  };

  if (
    colIdx.question < 0 ||
    colIdx.optionA < 0 ||
    colIdx.optionB < 0 ||
    colIdx.optionC < 0 ||
    colIdx.optionD < 0 ||
    colIdx.correctAnswer < 0
  ) {
    return {
      ok: false,
      error:
        'Missing required columns. Expected headers: question, option_a, option_b, option_c, option_d, correct_answer, category, difficulty, points.',
      validRows: [],
      failedRows: [],
      duplicateInFileCount: 0,
    };
  }

  const validRows = [];
  const failedRows = [];
  const seen = new Set();
  let duplicateInFileCount = 0;

  for (let i = 1; i < rawRows.length; i += 1) {
    const cells = rawRows[i];
    const rowNumber = i + 1;
    const question = normalizePuzzleQuestion(cells[colIdx.question] ?? '');
    const optionA = String(cells[colIdx.optionA] ?? '').trim();
    const optionB = String(cells[colIdx.optionB] ?? '').trim();
    const optionC = String(cells[colIdx.optionC] ?? '').trim();
    const optionD = String(cells[colIdx.optionD] ?? '').trim();
    const rawAns = String(cells[colIdx.correctAnswer] ?? '').trim().toUpperCase();
    const rawCategory = colIdx.category >= 0 ? String(cells[colIdx.category] ?? '').trim() : 'Scalability';
    const rawDifficulty = colIdx.difficulty >= 0 ? String(cells[colIdx.difficulty] ?? 'Medium') : 'Medium';
    const rawPoints =
      colIdx.points >= 0 && String(cells[colIdx.points] ?? '').trim() !== ''
        ? String(cells[colIdx.points]).trim()
        : '10';

    if (question.length < 5) {
      failedRows.push({ rowNumber, question, error: 'Question must be at least 5 characters.' });
      continue;
    }
    if (!optionA || !optionB || !optionC || !optionD) {
      failedRows.push({ rowNumber, question, error: 'All four options (A, B, C, D) must be non-empty.' });
      continue;
    }
    if (!VALID_OPTIONS.has(rawAns)) {
      failedRows.push({ rowNumber, question, error: `Invalid correct_answer "${rawAns}" (expected A, B, C, or D).` });
      continue;
    }

    const category = normalizeSystemDesignCategory(rawCategory, '') || rawCategory;
    if (!category) {
      failedRows.push({ rowNumber, question, error: 'Category cannot be empty.' });
      continue;
    }

    const difficulty = normalizeDifficulty(rawDifficulty);
    if (!difficulty) {
      failedRows.push({ rowNumber, question, error: `Invalid difficulty "${rawDifficulty}".` });
      continue;
    }

    const points = Number(rawPoints);
    if (!Number.isInteger(points) || points <= 0 || points > 1000) {
      failedRows.push({ rowNumber, question, error: `Points must be an integer between 1 and 1000.` });
      continue;
    }

    const dedupeKey = `${question.toLowerCase()}::${rawAns}`;
    if (seen.has(dedupeKey)) {
      duplicateInFileCount += 1;
      failedRows.push({ rowNumber, question, error: 'Duplicate question row inside upload file.' });
      continue;
    }
    seen.add(dedupeKey);

    validRows.push({
      question,
      optionA,
      optionB,
      optionC,
      optionD,
      correctAnswer: rawAns,
      category,
      difficulty,
      points,
      isActive: true,
    });
  }

  return {
    ok: true,
    validRows,
    failedRows,
    duplicateInFileCount,
  };
}

export function parseRacingDocxBuffer(buffer) {
  let parsed;
  try {
    parsed = parseQuestionsFromDocxBuffer(buffer, { allowUnresolved: true });
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to parse .docx file.',
      validRows: [],
      failedRows: [],
      duplicateInFileCount: 0,
    };
  }

  const validRows = [];
  const failedRows = [];
  const seen = new Set();
  let duplicateInFileCount = 0;

  for (const q of parsed.questions) {
    const rowNumber = q.id;
    const question = normalizePuzzleQuestion(q.question ?? '');
    const key = parsed.answerKey?.[q.id];
    const val = parsed.validation?.[q.id];
    const opts = Array.isArray(q.options) ? q.options : [];
    const optionA = String(opts[0]?.text ?? '').trim();
    const optionB = String(opts[1]?.text ?? '').trim();
    const optionC = String(opts[2]?.text ?? '').trim();
    const optionD = String(opts[3]?.text ?? '').trim();

    if (question.length < 5) {
      failedRows.push({ rowNumber, question, error: 'Question must be at least 5 characters.' });
      continue;
    }
    if (!optionA || !optionB || !optionC || !optionD) {
      failedRows.push({ rowNumber, question, error: 'All four options (A, B, C, D) are required in .docx.' });
      continue;
    }
    if (val?.status !== 'valid' || !key?.letter || !VALID_OPTIONS.has(key.letter)) {
      failedRows.push({
        rowNumber,
        question,
        error: val?.error || 'Missing or invalid answer key in .docx (never defaulting to A).',
      });
      continue;
    }

    const category = normalizeSystemDesignCategory(q.topic || '', '') || 'Load Balancing';
    const difficulty = normalizeDifficulty(q.difficulty || 'Medium') || 'Medium';
    const pts = Number(q.points);
    const points = Number.isInteger(pts) && pts > 0 && pts <= 1000 && pts !== 100 ? pts : 10;

    const dedupeKey = `${question.toLowerCase()}::${key.letter}`;
    if (seen.has(dedupeKey)) {
      duplicateInFileCount += 1;
      failedRows.push({ rowNumber, question, error: 'Duplicate question inside uploaded .docx.' });
      continue;
    }
    seen.add(dedupeKey);

    validRows.push({
      question,
      optionA,
      optionB,
      optionC,
      optionD,
      correctAnswer: key.letter,
      category,
      difficulty,
      points,
      isActive: true,
    });
  }

  return {
    ok: true,
    validRows,
    failedRows,
    duplicateInFileCount,
  };
}

export function parseUploadedRacingFile({ fileName, base64Data, csvText }) {
  const lower = String(fileName ?? '').toLowerCase();
  if (lower.endsWith('.docx')) {
    if (!base64Data) {
      return { ok: false, error: 'Missing Word (.docx) file bytes.', validRows: [], failedRows: [], duplicateInFileCount: 0 };
    }
    return parseRacingDocxBuffer(Buffer.from(base64Data, 'base64'));
  }

  if (lower.endsWith('.xlsx')) {
    if (!base64Data) {
      return { ok: false, error: 'Missing Excel (.xlsx) file bytes.', validRows: [], failedRows: [], duplicateInFileCount: 0 };
    }
    const rawRows = parseXlsxBuffer(Buffer.from(base64Data, 'base64'));
    return validateAndTransformRacingRows(rawRows);
  }

  if (lower.endsWith('.csv') || csvText) {
    const content = csvText ?? Buffer.from(String(base64Data ?? ''), 'base64').toString('utf8');
    const rawRows = parseCsvText(content);
    return validateAndTransformRacingRows(rawRows);
  }

  return {
    ok: false,
    error: 'Unsupported file format. Please upload a .docx, .csv, or .xlsx file.',
    validRows: [],
    failedRows: [],
    duplicateInFileCount: 0,
  };
}
