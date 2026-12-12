import { inflateRawSync } from 'node:zlib';

const ACCENT_PALETTE = [
  'from-cyan-500 to-blue-600',
  'from-blue-500 to-indigo-600',
  'from-sky-500 to-cyan-600',
  'from-violet-600 to-indigo-700',
  'from-purple-600 to-blue-700',
  'from-indigo-600 to-cyan-600',
  'from-cyan-600 to-violet-700',
  'from-blue-600 to-teal-600',
  'from-indigo-600 to-purple-700',
  'from-amber-500 to-orange-600',
];

const BIOMES = ['floating_islands', 'neon_city', 'sky_bridge', 'championship_arena'];

function decodeXmlEntities(str) {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/[\u00A0\u2007\u202F]/g, ' ')
    .replace(/[\u200B-\u200D\uFEFF]/g, '');
}

/**
 * Extracts `word/document.xml` from a `.docx` (PKZIP) buffer without external dependencies.
 */
export function extractDocxDocumentXml(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  if (buf.length < 30 || buf.readUInt32LE(0) !== 0x04034b50) {
    throw new Error('Invalid .docx file: expected a valid ZIP-based Word document.');
  }

  // Locate End of Central Directory (EOCD) to read accurate compressed sizes even with data descriptors
  let eocdOffset = -1;
  for (let i = Math.max(0, buf.length - 65557); i <= buf.length - 22; i++) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
    }
  }

  if (eocdOffset !== -1) {
    const totalEntries = buf.readUInt16LE(eocdOffset + 10);
    let cdOffset = buf.readUInt32LE(eocdOffset + 16);
    for (let idx = 0; idx < totalEntries && cdOffset + 46 <= buf.length; idx++) {
      if (buf.readUInt32LE(cdOffset) !== 0x02014b50) break;
      const compressionMethod = buf.readUInt16LE(cdOffset + 10);
      const compressedSize = buf.readUInt32LE(cdOffset + 20);
      const fileNameLen = buf.readUInt16LE(cdOffset + 28);
      const extraLen = buf.readUInt16LE(cdOffset + 30);
      const commentLen = buf.readUInt16LE(cdOffset + 32);
      const localHeaderOffset = buf.readUInt32LE(cdOffset + 42);
      const fileName = buf.toString('utf8', cdOffset + 46, cdOffset + 46 + fileNameLen);

      if (fileName === 'word/document.xml') {
        const lhNameLen = buf.readUInt16LE(localHeaderOffset + 26);
        const lhExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
        const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
        const rawSlice = buf.subarray(dataStart, dataStart + compressedSize);
        if (compressionMethod === 0) return rawSlice.toString('utf8');
        if (compressionMethod === 8) return inflateRawSync(rawSlice).toString('utf8');
        throw new Error(`Unsupported ZIP compression method (${compressionMethod}) in .docx.`);
      }
      cdOffset += 46 + fileNameLen + extraLen + commentLen;
    }
  }

  // Fallback: scan local file headers sequentially
  let offset = 0;
  while (offset + 30 <= buf.length && buf.readUInt32LE(offset) === 0x04034b50) {
    const compressionMethod = buf.readUInt16LE(offset + 8);
    const compressedSize = buf.readUInt32LE(offset + 18);
    const nameLen = buf.readUInt16LE(offset + 26);
    const extraLen = buf.readUInt16LE(offset + 28);
    const name = buf.toString('utf8', offset + 30, offset + 30 + nameLen);
    const dataStart = offset + 30 + nameLen + extraLen;
    if (name === 'word/document.xml' && compressedSize > 0) {
      const rawSlice = buf.subarray(dataStart, dataStart + compressedSize);
      return compressionMethod === 0 ? rawSlice.toString('utf8') : inflateRawSync(rawSlice).toString('utf8');
    }
    if (compressedSize === 0) break;
    offset = dataStart + compressedSize;
  }

  throw new Error('Could not find word/document.xml inside the uploaded .docx file.');
}

/**
 * Extracts clean text lines from `word/document.xml`.
 */
export function extractParagraphLinesFromXml(xml) {
  const paragraphs = xml.match(/<w:p[\s>][\s\S]*?<\/w:p>/g) || [];
  const lines = [];
  for (const p of paragraphs) {
    // Strip Word Track-Changes deletions so old deleted answers do not pollute parsing
    const withoutDeleted = p.replace(/<w:del[\s>][\s\S]*?<\/w:del>/g, '');
    const withBreaks = withoutDeleted
      .replace(/<w:(?:br|cr)(?:\s+[^>]*)?(?:\/>|><\/w:(?:br|cr)>)/g, '\n')
      .replace(/<w:tab(?:\s+[^>]*)?(?:\/>|><\/w:tab>)/g, ' ')
      .replace(/<\/w:tc>/g, '\n');
    const textChunks = [];
    const tokenRe = /<w:t[^>]*>([\s\S]*?)<\/w:t>|\n/g;
    let m;
    while ((m = tokenRe.exec(withBreaks)) !== null) {
      if (m[0] === '\n') {
        textChunks.push('\n');
      } else {
        textChunks.push(decodeXmlEntities(m[1]));
      }
    }
    const combined = textChunks.join('');
    for (const sub of combined.split(/\r?\n/)) {
      const clean = sub
        .replace(/[\u00A0\u2007\u202F]/g, ' ')
        .replace(/[\u200B-\u200D\uFEFF]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (clean) lines.push(clean);
    }
  }
  return lines;
}

function normalizeTxt(val) {
  return String(val ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function normalizeSourcePunctuation(line) {
  return String(line ?? '')
    .replace(/[\u2010-\u2015]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripLeadingDecorations(line) {
  let out = normalizeSourcePunctuation(line)
    .replace(/^[•●▪▫◦‣✓✔☑→\-*]+\s*/, '')
    .trim();
  if ((out.startsWith('**') && out.endsWith('**')) || (out.startsWith('__') && out.endsWith('__'))) {
    out = out.slice(2, -2).trim();
  }
  return out;
}

/**
 * Splits inline options and inline answer markers (e.g. `A) 3 B) 4 C) 5 D) 6 Answer: B`)
 * onto separate lines without splitting standalone answer lines or ordinary English prose.
 */
function expandInlineSegments(rawLines) {
  const lines = [];
  const standaloneAnsLineRe =
    /^(?:answer\s*key|ans\s*key|correct\s+(?:answer|ans|option)|right\s+(?:answer|option)|answer|ans|key)\s*(?:[:.\-=]|\s+is\b|\s+(?:option|opt)\.?\s*[\(\[]?[A-Za-z]|\s+[\(\[]?[A-Da-d][\)\]]?(?:\s|$))/i;
  const inlineAnsRe =
    /(?<!\b(?:correct|right|answer|ans))\s+(?=(?:answer\s*key|ans\s*key|correct\s+(?:answer|ans|option)|right\s+(?:answer|option)|answer|ans)\s*[:.\-=]\s*(?:option\s+|opt\s+)?[\(\[]?[A-Za-z0-9])/gi;

  for (const rawLine of rawLines) {
    let working = normalizeSourcePunctuation(rawLine);
    if (!working) continue;

    // Preserve standalone answer lines intact (e.g. "Correct Answer: C", "Answer Key: D")
    if (standaloneAnsLineRe.test(stripLeadingDecorations(working))) {
      lines.push(working);
      continue;
    }

    // 1. Separate any trailing inline answer marker from options on the same line
    working = working.replace(inlineAnsRe, '\n');

    const segments = [];
    for (const seg of working.split('\n')) {
      const s = seg.trim();
      if (!s) continue;

      if (standaloneAnsLineRe.test(stripLeadingDecorations(s))) {
        segments.push(s);
        continue;
      }

      // 2. Split multiple answer-key pairs on one line: e.g. "1. B 2. C 3. D" or "Q1: B, Q2: C"
      const multiKeyPairRe =
        /^(?:(?:q(?:uestion)?\s*\.?\s*)?\d+\s*[\).:\-\s]+(?:option\s+|opt\s+)?[\(\[]?[A-Da-d][\)\]]?[\s,;]+){2,}/i;
      if (multiKeyPairRe.test(s)) {
        const splitKeys = s
          .replace(/[,;]+\s*(?=(?:q(?:uestion)?\s*\.?\s*)?\d+\s*[\).:\-\s])/gi, '\n')
          .replace(/\s+(?=(?:q(?:uestion)?\s*\.?\s*)?\d+\s*[\).:\-\s]+(?:option\s+|opt\s+)?[\(\[]?[A-Da-d][\)\]]?(?:\s|$|,|;))/gi, '\n');
        segments.push(...splitKeys.split('\n'));
        continue;
      }

      // 3. Split inline options: always split `A) ... B) ...` or `(A) ... (B) ...`,
      // and split dotted/colon options (`A. ... B. ...`) only when at least A and B appear inline.
      let optExpanded = s.replace(/\s+(?=(?:\([A-Da-d]\)|[A-Da-d]\))\s*\S)/g, '\n');
      if (/\b[Aa][.:\-]\s+\S.*\s+[Bb][.:\-]\s+\S/.test(optExpanded)) {
        optExpanded = optExpanded.replace(/\s+(?=[A-Da-d][.:\-]\s+\S)/g, '\n');
      }
      segments.push(...optExpanded.split('\n'));
    }

    for (const part of segments) {
      const t = part.trim();
      if (t) lines.push(t);
    }
  }
  return lines;
}

/**
 * Parses the value portion of an answer declaration (e.g. `B`, `Option B`, `(B) 4`, `DNS`, `E`).
 * Returns normalized uppercase A-D letter when present; never assumes 'A'.
 */
function parseAnswerValue(rawValue) {
  const cleaned = stripLeadingDecorations(rawValue).replace(/[.;]+$/, '').trim();
  if (!cleaned) {
    return { letter: null, invalidLetter: null, text: '' };
  }

  // Matches "Option B", "Opt. C", "Option (D)", "Option B) Text", "Option B - Text"
  const optionWordMatch = cleaned.match(
    /^(?:option|opt)\.?\s*[\(\[]?\s*([A-Da-d])\s*[\)\]]?(?:\s*[\).:\-]\s*(.*)|\s+\((.*)\)|\s+(.*)|\s*$)/i
  );
  if (optionWordMatch) {
    const trailing = String(optionWordMatch[2] || optionWordMatch[3] || optionWordMatch[4] || '').trim();
    return {
      letter: optionWordMatch[1].toUpperCase(),
      invalidLetter: null,
      text: trailing,
    };
  }

  // Matches "Option E" / unsupported option letter outside A-D
  const badOptionWordMatch = cleaned.match(/^(?:option|opt)\.?\s*[\(\[]?\s*([A-Za-z0-9]+)\s*[\)\]]?(?:\s*$|[\).:\-\s])/i);
  if (badOptionWordMatch) {
    return {
      letter: null,
      invalidLetter: badOptionWordMatch[1].toUpperCase(),
      text: cleaned,
    };
  }

  // Matches "(B)", "[C]", "(B) DNS", "[D]: 6"
  const bracketMatch = cleaned.match(/^[\(\[]\s*([A-Da-d])\s*[\)\]](?:\s*[\).:\-]\s*(.*)|\s+(.*)|\s*$)/);
  if (bracketMatch) {
    const trailing = String(bracketMatch[2] || bracketMatch[3] || '').trim();
    return {
      letter: bracketMatch[1].toUpperCase(),
      invalidLetter: null,
      text: trailing,
    };
  }

  // Matches "B", "B)", "B.", "B: 4", "B - 4", "B (4)"
  const letterPrefixMatch = cleaned.match(
    /^([A-Da-d])(?:\s*[\).:\-]\s*(.*)|\s+[\(\[](.*)[\)\]]|\s*$)/
  );
  if (letterPrefixMatch) {
    const trailing = String(letterPrefixMatch[2] || letterPrefixMatch[3] || '').trim();
    return {
      letter: letterPrefixMatch[1].toUpperCase(),
      invalidLetter: null,
      text: trailing,
    };
  }

  // Fallback for "B something" where second token might be commentary or option text
  const bareLetterSpace = cleaned.match(/^([A-Da-d])\s+(.+)$/);
  if (bareLetterSpace) {
    return {
      letter: bareLetterSpace[1].toUpperCase(),
      invalidLetter: null,
      text: bareLetterSpace[2].trim(),
      fromBareSpace: true,
    };
  }

  // Single unsupported letter like "E" or "Z"
  const singleInvalidLetter = cleaned.match(/^[\(\[]?([E-Ze-z])[\)\]]?\.?$/);
  if (singleInvalidLetter) {
    return {
      letter: null,
      invalidLetter: singleInvalidLetter[1].toUpperCase(),
      text: cleaned,
    };
  }

  // Text-only answer (e.g. "DNS" or "4")
  return { letter: null, invalidLetter: null, text: cleaned };
}

function resolveQuestionBlock(block, idx, keySectionMap) {
  const displayNumber = idx + 1;
  const slicedOptions = block.options.slice(0, 4).map((opt) => ({
    letter: String(opt.letter || '').toUpperCase(),
    text: String(opt.text || '').trim(),
  }));

  let candidateLetter = block.answerLetter;
  let candidateInvalidLetter = block.invalidAnswerLetter || null;
  let candidateText = block.answerText || '';
  let rawAnswer = block.rawAnswer || '';
  let fromBareSpace = Boolean(block.answerFromBareSpace);

  // Fall back to bottom Answer Key section match by source question number or sequential order
  if (!candidateLetter && !candidateText && !candidateInvalidLetter && keySectionMap.size > 0) {
    const mappedKey =
      (block.sourceNumber != null ? keySectionMap.get(block.sourceNumber) : null) ||
      keySectionMap.get(displayNumber) ||
      null;
    if (mappedKey) {
      candidateLetter = mappedKey.letter;
      candidateInvalidLetter = mappedKey.invalidLetter;
      candidateText = mappedKey.text;
      rawAnswer = mappedKey.rawAnswer;
      fromBareSpace = Boolean(mappedKey.fromBareSpace);
    }
  }

  // Guard against bare-article answers like "Answer: A diamond" when an option literally equals "A diamond"
  if (fromBareSpace && rawAnswer) {
    const exactFullOpt = slicedOptions.find((o) => normalizeTxt(o.text) === normalizeTxt(rawAnswer));
    if (exactFullOpt) {
      candidateLetter = exactFullOpt.letter;
      candidateText = exactFullOpt.text;
    }
  }

  let answerLetter = null;
  let correctText = '';
  let answerStatus = 'missing';
  let answerError = null;
  let extraExplanation = '';

  if (candidateLetter) {
    const matchedByLetter = slicedOptions.find((o) => o.letter === candidateLetter);
    if (matchedByLetter) {
      answerLetter = matchedByLetter.letter;
      correctText = matchedByLetter.text;
      answerStatus = 'valid';
      if (candidateText && normalizeTxt(candidateText) !== normalizeTxt(matchedByLetter.text)) {
        // Keep trailing explanation note separately without corrupting correctText validation
        extraExplanation = candidateText;
      }
    } else {
      answerStatus = 'invalid';
      answerError = `Question ${displayNumber}: answer "${candidateLetter}" does not match available options (${slicedOptions.map((o) => o.letter).join(', ')}).`;
    }
  } else if (candidateInvalidLetter) {
    // Allow matching literal single-character option text (unlikely, but safe if an option text literally equals that char)
    const matchedByLiteral = slicedOptions.find((o) => normalizeTxt(o.text) === normalizeTxt(candidateText));
    if (matchedByLiteral) {
      answerLetter = matchedByLiteral.letter;
      correctText = matchedByLiteral.text;
      answerStatus = 'valid';
    } else {
      answerStatus = 'invalid';
      answerError = `Question ${displayNumber}: invalid answer key "${rawAnswer || candidateInvalidLetter}". Expected A, B, C, or D.`;
    }
  } else if (candidateText) {
    const matchedByText = slicedOptions.find((o) => normalizeTxt(o.text) === normalizeTxt(candidateText));
    if (matchedByText) {
      answerLetter = matchedByText.letter;
      correctText = matchedByText.text;
      answerStatus = 'valid';
    } else {
      answerStatus = 'invalid';
      answerError = `Question ${displayNumber}: answer "${rawAnswer || candidateText}" does not match any option (A–D).`;
    }
  } else {
    answerStatus = 'missing';
    answerError = `Question ${displayNumber}: missing answer key in .docx. Select A, B, C, or D before publishing.`;
  }

  const finalExplanation =
    block.explanation ||
    extraExplanation ||
    (answerLetter ? `Correct option is ${answerLetter}.` : '');

  return {
    id: displayNumber,
    levelCode: `LEVEL ${String(displayNumber).padStart(2, '0')}`,
    levelTitle: block.topic ? block.topic.toUpperCase().slice(0, 24) : `STAGE ${displayNumber}`,
    topicName: block.topic || 'Uploaded Assessment',
    biome: BIOMES[Math.min(BIOMES.length - 1, Math.floor(idx / 3))],
    environmentTitle: `Sector ${displayNumber} · ${block.topic || 'SAT Challenge'}`,
    mechanicDescription: 'Solve the uploaded question to power your team forward!',
    storyPrompt: `Uploaded Assessment Question ${displayNumber}`,
    question: block.question,
    options: slicedOptions,
    themeAccent: ACCENT_PALETTE[idx % ACCENT_PALETTE.length],
    points: block.points || 100,
    answerLetter,
    correctText,
    explanation: finalExplanation,
    answerStatus,
    answerError,
    rawAnswer,
  };
}

/**
 * Parses MCQ questions (A-D options + Answer key) from extracted DOCX lines.
 * Never defaults missing/invalid answer keys to 'A'.
 */
export function parseQuestionsFromDocxBuffer(buffer, options = {}) {
  const { allowUnresolved = false } = options;
  const xml = extractDocxDocumentXml(buffer);
  const rawLines = extractParagraphLinesFromXml(xml);
  const lines = expandInlineSegments(rawLines);

  const blocks = [];
  const keySectionMap = new Map();
  let current = null;
  let inAnswerKeySection = false;

  const flushCurrent = () => {
    if (!current) return;
    if (current.question && current.options.length >= 2) {
      blocks.push(current);
    }
    current = null;
  };

  const optBracketOrParenRe = /^\(?([A-Da-d])\)[\).:\-]?\s*(.+)$/;
  const optDelimRe = /^([A-Da-d])[\).:\-]\s+(.+)$/;
  const optCorrectTagRe = /\s*(?:\((?:correct|ans(?:wer)?)\)|\[(?:correct|ans(?:wer)?)\])\s*$/i;
  const ansRe =
    /^(?:answer\s*key|ans\s*key|correct\s+(?:answer|ans|option)|right\s+(?:answer|option)|answer|ans|key)\s*(?:[:.\-=]\s*|\s+is\s+|\s+(?=(?:option|opt)\.?\s*[\(\[]?[A-Za-z]|[\(\[]?[A-Da-d][\)\]]?(?:\s|$)))(.+)$/i;
  const standaloneLetterRe = /^[\(\[]?\s*([A-Da-d])\s*[\)\]]?\.?$/;
  const answerKeyHeaderRe = /^(?:answer\s*key|correct\s*answers?|answers?|key|solutions?)\s*[:.\-]*$/i;
  const keySectionItemRe =
    /^(?:q(?:uestion)?\s*\.?\s*)?(\d+)\s*[\).:\-\s]+\s*(?:(?:answer|ans|correct\s*(?:answer|option)|key)\s*[:.\-]\s*)?(.+)$/i;
  const marksRe = /^(?:marks?|points?|pts|score)\s*[:\-]\s*(\d+)\b/i;
  const expRe = /^(?:explanation|reason|hint|rationale)\s*[:\-]\s*(.+)$/i;
  const topicRe = /^(?:topic|subject|category)\s*[:\-]\s*(.+)$/i;
  const qStartRe =
    /^(?:(?:question|q)\s*\.?\s*(\d+)(?:\s*[\).:\-]\s*(.*)|\s+(.*)|\s*$)|(\d+)\s*[\).:\-]\s*(.*))$/i;

  for (const rawLine of lines) {
    const line = stripLeadingDecorations(rawLine);
    if (!line) continue;

    // Enter end-of-document Answer Key section if we already collected questions
    if (answerKeyHeaderRe.test(line) && (blocks.length > 0 || (current && current.options.length >= 2))) {
      flushCurrent();
      inAnswerKeySection = true;
      continue;
    }

    if (inAnswerKeySection) {
      const km = line.match(keySectionItemRe);
      if (km) {
        const qNum = Number(km[1]);
        const val = parseAnswerValue(km[2]);
        if (qNum > 0 && (val.letter || val.invalidLetter || val.text)) {
          keySectionMap.set(qNum, { ...val, rawAnswer: km[2].trim() });
          continue;
        }
      }
      // If something clearly starts a new full question later, exit answer-key section
      const maybeQ = line.match(qStartRe);
      if (!maybeQ || String(maybeQ[2] || maybeQ[3] || maybeQ[5] || '').trim().length <= 4) {
        continue;
      }
      inAnswerKeySection = false;
    }

    const optMatch = line.match(optBracketOrParenRe) || line.match(optDelimRe);
    if (optMatch && current) {
      const letter = optMatch[1].toUpperCase();
      let text = optMatch[2].trim();
      const hasInlineCorrectTag = optCorrectTagRe.test(text);
      if (hasInlineCorrectTag) {
        text = text.replace(optCorrectTagRe, '').trim();
        if (!current.answerLetter && !current.answerText) {
          current.answerLetter = letter;
          current.rawAnswer = `${letter} (marked in option)`;
        }
      }
      if (!current.options.some((o) => o.letter === letter)) {
        current.options.push({ letter, text });
      }
      continue;
    }

    const ansMatch = line.match(ansRe);
    if (ansMatch && current) {
      const rawAnsValue = ansMatch[1].trim();
      const parsedVal = parseAnswerValue(rawAnsValue);
      current.answerLetter = parsedVal.letter;
      current.invalidAnswerLetter = parsedVal.invalidLetter;
      current.answerText = parsedVal.text;
      current.answerFromBareSpace = Boolean(parsedVal.fromBareSpace);
      current.rawAnswer = rawAnsValue;
      current.answerLineSeen = true;
      continue;
    }

    // Handle table/column standalone single option letter immediately after options (e.g. "B")
    if (
      current &&
      current.options.length >= 2 &&
      !current.answerLineSeen &&
      !current.answerLetter &&
      !current.answerText &&
      standaloneLetterRe.test(line)
    ) {
      const m = line.match(standaloneLetterRe);
      if (m) {
        current.answerLetter = m[1].toUpperCase();
        current.rawAnswer = line;
        current.answerLineSeen = true;
        continue;
      }
    }

    const marksMatch = line.match(marksRe);
    if (marksMatch && current) {
      current.points = Math.max(1, Number(marksMatch[1]) || 100);
      continue;
    }

    const expMatch = line.match(expRe);
    if (expMatch && current) {
      current.explanation = expMatch[1].trim();
      continue;
    }

    const topicMatch = line.match(topicRe);
    if (topicMatch) {
      if (current) {
        current.topic = topicMatch[1].trim();
      }
      continue;
    }

    // Standalone end-of-doc key pair even without an explicit "Answer Key" heading (e.g. "Q1: B")
    if ((blocks.length > 0 || (current && current.options.length >= 2)) && /^q(?:uestion)?\s*\.?\s*\d+\s*[\).:\-\s]+(?:option\s+|opt\s+)?[\(\[]?[A-Da-d][\)\]]?\.?$/i.test(line)) {
      flushCurrent();
      inAnswerKeySection = true;
      const km = line.match(keySectionItemRe);
      if (km) {
        const val = parseAnswerValue(km[2]);
        keySectionMap.set(Number(km[1]), { ...val, rawAnswer: km[2].trim() });
      }
      continue;
    }

    const qMatch = line.match(qStartRe);
    if (qMatch) {
      flushCurrent();
      const srcNum = Number(qMatch[1] || qMatch[4] || 0) || null;
      const qBody = String(qMatch[2] || qMatch[3] || qMatch[5] || '').trim();
      current = {
        sourceNumber: srcNum,
        question: qBody,
        options: [],
        answerLetter: null,
        invalidAnswerLetter: null,
        answerText: '',
        rawAnswer: '',
        answerLineSeen: false,
        explanation: '',
        topic: '',
        points: 100,
      };
      continue;
    }

    // Continuation line or unnumbered question
    if (!current) {
      // Skip document header/instruction lines before Question 1 unless options follow
      current = {
        sourceNumber: null,
        question: line,
        options: [],
        answerLetter: null,
        invalidAnswerLetter: null,
        answerText: '',
        rawAnswer: '',
        answerLineSeen: false,
        explanation: '',
        topic: '',
        points: 100,
      };
    } else if (current.options.length === 0) {
      current.question = `${current.question} ${line}`.trim();
    } else if (current.options.length >= 4 || current.answerLineSeen || /\?\s*$/.test(line)) {
      flushCurrent();
      current = {
        sourceNumber: null,
        question: line,
        options: [],
        answerLetter: null,
        invalidAnswerLetter: null,
        answerText: '',
        rawAnswer: '',
        answerLineSeen: false,
        explanation: '',
        topic: '',
        points: 100,
      };
    } else {
      // Multi-line option continuation
      const lastOpt = current.options[current.options.length - 1];
      if (lastOpt) {
        lastOpt.text = `${lastOpt.text} ${line}`.trim();
      }
    }
  }
  flushCurrent();

  if (blocks.length === 0) {
    throw new Error(
      'No valid multiple-choice questions found in .docx. Use format: "1. Question text", options "A) ... B) ... C) ... D) ...", and "Answer: B".'
    );
  }

  const resolved = blocks.map((block, idx) => resolveQuestionBlock(block, idx, keySectionMap));
  const unresolvedQuestionIds = resolved
    .filter((item) => item.answerStatus !== 'valid' || !item.answerLetter)
    .map((item) => item.id);

  if (!allowUnresolved && unresolvedQuestionIds.length > 0) {
    const firstIssue = resolved.find((item) => item.answerStatus !== 'valid');
    throw new Error(
      unresolvedQuestionIds.length === 1
        ? firstIssue?.answerError ||
            `Question ${unresolvedQuestionIds[0]} has a missing or invalid answer key. Never defaulting to A.`
        : `Missing or invalid answer keys for Question(s) ${unresolvedQuestionIds.join(', ')}. Every question must specify A, B, C, or D.`
    );
  }

  const questions = resolved.map(
    ({
      answerLetter: _a,
      correctText: _c,
      explanation: _e,
      answerStatus: _s,
      answerError: _err,
      rawAnswer: _r,
      ...q
    }) => q
  );

  const answerKey = {};
  const validation = {};
  for (const item of resolved) {
    answerKey[item.id] = {
      letter: item.answerLetter,
      correctText: item.correctText,
      explanation: item.explanation,
      status: item.answerStatus,
      error: item.answerError,
      rawAnswer: item.rawAnswer,
    };
    validation[item.id] = {
      status: item.answerStatus,
      error: item.answerError,
      rawAnswer: item.rawAnswer,
    };
  }

  return {
    questions,
    answerKey,
    validation,
    unresolvedQuestionIds,
    hasUnresolved: unresolvedQuestionIds.length > 0,
  };
}

