import { inflateRawSync } from 'node:zlib';
import { extractDocxDocumentXml, extractParagraphLinesFromXml } from './docxParser.mjs';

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
];

const CATEGORY_ALIAS_MAP = new Map([
  ['functional requirements and non-functional requirements', 'Functional Requirements and Non-Functional Requirements'],
  ['functional and non-functional requirements', 'Functional Requirements and Non-Functional Requirements'],
  ['functional requirements', 'Functional Requirements and Non-Functional Requirements'],
  ['non-functional requirements', 'Functional Requirements and Non-Functional Requirements'],
  ['client-server architecture', 'Client-Server Architecture'],
  ['client server architecture', 'Client-Server Architecture'],
  ['client-server', 'Client-Server Architecture'],
  ['client server', 'Client-Server Architecture'],
  ['ip address', 'IP Address'],
  ['ip', 'IP Address'],
  ['dns', 'DNS'],
  ['domain name system', 'DNS'],
  ['authentication', 'Authentication'],
  ['authn', 'Authentication'],
  ['authorization', 'Authorization'],
  ['authz', 'Authorization'],
  ['scalability', 'Scalability'],
  ['load balancing', 'Load Balancing'],
  ['load balancer', 'Load Balancing'],
  ['database', 'Database'],
  ['databases', 'Database'],
  ['api', 'API'],
  ['apis', 'API'],
  ['rate limiting', 'Rate Limiting'],
  ['rate limiter', 'Rate Limiting'],
  ['cdn', 'CDN'],
  ['content delivery network', 'CDN'],
  ['tcp vs udp', 'TCP vs UDP'],
  ['tcp/udp', 'TCP vs UDP'],
  ['tcp', 'TCP vs UDP'],
  ['udp', 'TCP vs UDP'],
  ['caching', 'Caching'],
  ['cache', 'Caching'],
  ['database replication', 'Database Replication'],
  ['replication', 'Database Replication'],
  ['database sharding', 'Database Sharding'],
  ['sharding', 'Database Sharding'],
  ['cap theorem', 'CAP Theorem'],
  ['cap', 'CAP Theorem'],
  ['fault tolerance', 'Fault Tolerance'],
]);

export function normalizePuzzleQuestion(raw) {
  return String(raw ?? '').trim().replace(/\s+/g, ' ');
}

export function normalizePuzzleAnswer(raw) {
  return String(raw ?? '').trim().replace(/\s+/g, ' ').toUpperCase();
}

export function normalizeSystemDesignCategory(rawCategory, answerHint = '') {
  const cleaned = String(rawCategory ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  if (!cleaned) return null;
  if (cleaned === 'networking') {
    const ans = normalizePuzzleAnswer(answerHint);
    if (ans.includes('IP')) return 'IP Address';
    if (ans.includes('TCP') || ans.includes('UDP')) return 'TCP vs UDP';
    return 'DNS';
  }
  return CATEGORY_ALIAS_MAP.get(cleaned) ?? null;
}

export function normalizeDifficulty(raw) {
  const val = String(raw ?? 'Medium').trim().toLowerCase();
  if (!val) return 'Medium';
  if (val === 'easy') return 'Easy';
  if (val === 'medium') return 'Medium';
  if (val === 'hard') return 'Hard';
  return null;
}

function decodeXmlEntities(text) {
  return String(text ?? '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)));
}

function extractZipEntries(buffer) {
  const eocdSig = 0x06054b50;
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i -= 1) {
    if (buffer.readUInt32LE(i) === eocdSig) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Invalid Excel (.xlsx) file: missing ZIP directory.');
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  let ptr = buffer.readUInt32LE(eocdOffset + 16);
  const files = new Map();

  for (let i = 0; i < totalEntries; i += 1) {
    if (ptr + 46 > buffer.length || buffer.readUInt32LE(ptr) !== 0x02014b50) break;
    const compression = buffer.readUInt16LE(ptr + 10);
    const compSize = buffer.readUInt32LE(ptr + 20);
    const nameLen = buffer.readUInt16LE(ptr + 28);
    const extraLen = buffer.readUInt16LE(ptr + 30);
    const commentLen = buffer.readUInt16LE(ptr + 32);
    const localHeaderOffset = buffer.readUInt32LE(ptr + 42);
    const entryName = buffer.toString('utf8', ptr + 46, ptr + 46 + nameLen);

    const lfhNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
    const lfhExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;
    const compressedSlice = buffer.subarray(dataStart, dataStart + compSize);

    if (compression === 0) {
      files.set(entryName, compressedSlice.toString('utf8'));
    } else if (compression === 8) {
      files.set(entryName, inflateRawSync(compressedSlice).toString('utf8'));
    }

    ptr += 46 + nameLen + extraLen + commentLen;
  }

  return files;
}

function colLettersToIndex(ref) {
  const letters = String(ref || '').replace(/[0-9]/g, '').toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i += 1) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, col - 1);
}

export function parseXlsxBuffer(buffer) {
  const files = extractZipEntries(buffer);
  const sharedStringsXml = files.get('xl/sharedStrings.xml') ?? '';
  const sharedStrings = [];
  if (sharedStringsXml) {
    const siMatches = sharedStringsXml.match(/<si\b[^>]*>[\s\S]*?<\/si>/g) ?? [];
    for (const si of siMatches) {
      const tMatches = [...si.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => decodeXmlEntities(m[1]));
      sharedStrings.push(tMatches.join(''));
    }
  }

  const sheetXml = files.get('xl/worksheets/sheet1.xml')
    ?? [...files.entries()].find(([name]) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name))?.[1];

  if (!sheetXml) {
    throw new Error('Invalid Excel (.xlsx) file: worksheet data not found.');
  }

  const rows = [];
  const rowMatches = sheetXml.match(/<row\b[^>]*>[\s\S]*?<\/row>/g) ?? [];
  for (const rowXml of rowMatches) {
    const rowCells = [];
    const cellRegex = /<c\b([^>]*)>([\s\S]*?)<\/c>/g;
    let cMatch;
    let sequentialCol = 0;
    while ((cMatch = cellRegex.exec(rowXml)) !== null) {
      const attrs = cMatch[1] ?? '';
      const body = cMatch[2] ?? '';
      const refMatch = attrs.match(/\br="([A-Z]+\d+)"/i);
      const typeMatch = attrs.match(/\bt="([^"]+)"/i);
      const colIdx = refMatch ? colLettersToIndex(refMatch[1]) : sequentialCol;
      sequentialCol = colIdx + 1;

      const cellType = typeMatch ? typeMatch[1] : 'n';
      let value = '';
      if (cellType === 'inlineStr') {
        value = [...body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)]
          .map((m) => decodeXmlEntities(m[1]))
          .join('');
      } else {
        const vMatch = body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/);
        const rawV = vMatch ? decodeXmlEntities(vMatch[1]) : '';
        if (cellType === 's') {
          value = sharedStrings[Number(rawV)] ?? '';
        } else {
          value = rawV;
        }
      }
      rowCells[colIdx] = value;
    }

    for (let j = 0; j < rowCells.length; j += 1) {
      if (rowCells[j] === undefined) rowCells[j] = '';
    }
    if (rowCells.some((cell) => String(cell).trim().length > 0)) {
      rows.push(rowCells);
    }
  }

  return rows;
}

export function parseCsvText(text) {
  const clean = String(text ?? '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rows = [];
  let row = [];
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

export function validateAndTransformWordPuzzleRows(rawRows) {
  if (!Array.isArray(rawRows) || rawRows.length < 2) {
    return {
      ok: false,
      error: 'Spreadsheet must include a header row (question,answer,category,difficulty,points) and at least one question row.',
      validRows: [],
      failedRows: [],
      duplicateInFileCount: 0,
    };
  }

  const headers = rawRows[0].map((h) => String(h ?? '').trim().toLowerCase());
  const colIdx = {
    question: headers.indexOf('question'),
    answer: headers.indexOf('answer'),
    category: headers.indexOf('category'),
    difficulty: headers.indexOf('difficulty'),
    points: headers.indexOf('points'),
  };

  if (colIdx.question < 0 || colIdx.answer < 0 || colIdx.category < 0) {
    return {
      ok: false,
      error: 'Missing required columns. Expected headers: question, answer, category, difficulty, points.',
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
    const answer = normalizePuzzleAnswer(cells[colIdx.answer] ?? '');
    const rawCategory = String(cells[colIdx.category] ?? '').trim();
    const rawDifficulty = colIdx.difficulty >= 0 ? String(cells[colIdx.difficulty] ?? 'Medium') : 'Medium';
    const rawPoints = colIdx.points >= 0 && String(cells[colIdx.points] ?? '').trim() !== ''
      ? String(cells[colIdx.points]).trim()
      : '10';

    if (question.length < 5) {
      failedRows.push({ rowNumber, question, error: 'Question must be at least 5 characters.' });
      continue;
    }
    if (answer.replace(/\s+/g, '').length < 2) {
      failedRows.push({ rowNumber, question, error: 'Answer must contain at least 2 non-space characters.' });
      continue;
    }
    const category = normalizeSystemDesignCategory(rawCategory, answer);
    if (!category) {
      failedRows.push({ rowNumber, question, error: `Unsupported category "${rawCategory}".` });
      continue;
    }
    const difficulty = normalizeDifficulty(rawDifficulty);
    if (!difficulty) {
      failedRows.push({ rowNumber, question, error: `Invalid difficulty "${rawDifficulty}" (expected Easy, Medium, or Hard).` });
      continue;
    }
    const points = Number(rawPoints);
    if (!Number.isInteger(points) || points <= 0 || points > 1000) {
      failedRows.push({ rowNumber, question, error: `Points must be an integer between 1 and 1000 (got "${rawPoints}").` });
      continue;
    }

    const dedupeKey = `${question.toLowerCase()}::${answer}`;
    if (seen.has(dedupeKey)) {
      duplicateInFileCount += 1;
      failedRows.push({ rowNumber, question, error: 'Duplicate question/answer row inside uploaded file.' });
      continue;
    }
    seen.add(dedupeKey);

    validRows.push({
      question,
      answer,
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

export function parseWordPuzzleDocxBuffer(buffer) {
  let lines;
  try {
    const xml = extractDocxDocumentXml(buffer);
    lines = extractParagraphLinesFromXml(xml);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to read .docx document.',
      validRows: [],
      failedRows: [],
      duplicateInFileCount: 0,
    };
  }

  const blocks = [];
  const keySectionMap = new Map();
  let inKeySection = false;
  let current = null;

  const flush = () => {
    if (!current) return;
    if (current.question.trim()) blocks.push(current);
    current = null;
  };

  for (const rawLine of lines) {
    const line = String(rawLine ?? '').trim();
    if (!line) continue;

    if (/^(?:answer\s*keys?|solutions?|answers?\s*list)\s*:?$/i.test(line)) {
      flush();
      inKeySection = true;
      continue;
    }

    if (inKeySection) {
      const km = line.match(/^(?:q(?:uestion)?\s*)?(\d+)\s*[\).:\-]\s*(.+)$/i);
      if (km) {
        keySectionMap.set(Number(km[1]), km[2].trim());
      }
      continue;
    }

    const ansMatch = line.match(/^(?:correct\s*answer|answer\s*key|answer|solution|ans)\s*[:\-]\s*(.+)$/i);
    if (ansMatch && current) {
      current.answer = ansMatch[1].trim();
      continue;
    }

    const catMatch = line.match(/^(?:category|topic)\s*[:\-]\s*(.+)$/i);
    if (catMatch && current) {
      current.category = catMatch[1].trim();
      continue;
    }

    const diffMatch = line.match(/^difficulty\s*[:\-]\s*(.+)$/i);
    if (diffMatch && current) {
      current.difficulty = diffMatch[1].trim();
      continue;
    }

    const ptsMatch = line.match(/^points?\s*[:\-]\s*(\d+)$/i);
    if (ptsMatch && current) {
      current.points = ptsMatch[1].trim();
      continue;
    }

    const qStart = line.match(/^(?:question\s*#?\s*\d+|q\s*\d+|\d+\s*[\).:\-])\s*(.+)$/i);
    if (qStart) {
      flush();
      const numMatch = line.match(/^(?:question\s*#?\s*|q\s*)?(\d+)/i);
      current = {
        sourceNumber: numMatch ? Number(numMatch[1]) : blocks.length + 1,
        question: qStart[1].trim(),
        answer: '',
        category: '',
        difficulty: 'Medium',
        points: '10',
      };
      continue;
    }

    if (!current) {
      current = {
        sourceNumber: blocks.length + 1,
        question: line,
        answer: '',
        category: '',
        difficulty: 'Medium',
        points: '10',
      };
    } else if (!current.answer) {
      current.question = `${current.question} ${line}`.trim();
    } else {
      flush();
      current = {
        sourceNumber: blocks.length + 1,
        question: line,
        answer: '',
        category: '',
        difficulty: 'Medium',
        points: '10',
      };
    }
  }
  flush();

  if (blocks.length === 0) {
    return {
      ok: false,
      error: 'No questions found in .docx. Use format: "1. Question text" followed by "Answer: LOAD BALANCING".',
      validRows: [],
      failedRows: [],
      duplicateInFileCount: 0,
    };
  }

  const rows = [['question', 'answer', 'category', 'difficulty', 'points']];
  for (let i = 0; i < blocks.length; i += 1) {
    const b = blocks[i];
    const resolvedAns = b.answer || keySectionMap.get(b.sourceNumber) || keySectionMap.get(i + 1) || '';
    const autoCat = b.category || normalizeSystemDesignCategory('', b.question) || 'Load Balancing';
    rows.push([b.question, resolvedAns, autoCat, b.difficulty || 'Medium', b.points || '10']);
  }

  return validateAndTransformWordPuzzleRows(rows);
}

export function parseUploadedWordPuzzleFile({ fileName, base64Data, csvText }) {
  const lower = String(fileName ?? '').toLowerCase();
  if (lower.endsWith('.docx')) {
    if (!base64Data) {
      return { ok: false, error: 'Missing Word (.docx) file bytes.', validRows: [], failedRows: [], duplicateInFileCount: 0 };
    }
    return parseWordPuzzleDocxBuffer(Buffer.from(base64Data, 'base64'));
  }

  if (lower.endsWith('.xlsx')) {
    if (!base64Data) {
      return { ok: false, error: 'Missing Excel file bytes.', validRows: [], failedRows: [], duplicateInFileCount: 0 };
    }
    const buffer = Buffer.from(base64Data, 'base64');
    const rawRows = parseXlsxBuffer(buffer);
    return validateAndTransformWordPuzzleRows(rawRows);
  }

  if (lower.endsWith('.csv') || csvText) {
    const content = csvText ?? Buffer.from(String(base64Data ?? ''), 'base64').toString('utf8');
    const rawRows = parseCsvText(content);
    return validateAndTransformWordPuzzleRows(rawRows);
  }

  return {
    ok: false,
    error: 'Unsupported file format. Please upload a .docx, .csv, or .xlsx file.',
    validRows: [],
    failedRows: [],
    duplicateInFileCount: 0,
  };
}
