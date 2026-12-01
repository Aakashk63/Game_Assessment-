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
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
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
    const withBreaks = p
      .replace(/<w:br[^>]*\/>/g, '\n')
      .replace(/<w:tab[^>]*\/>/g, ' ')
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
      const clean = sub.replace(/\s+/g, ' ').trim();
      if (clean) lines.push(clean);
    }
  }
  return lines;
}

/**
 * Parses MCQ questions (A-D options + Answer key) from extracted DOCX lines.
 */
export function parseQuestionsFromDocxBuffer(buffer) {
  const xml = extractDocxDocumentXml(buffer);
  const rawLines = extractParagraphLinesFromXml(xml);

  // Split inline options like "A) 8 B) 5 C) 6 D) 9" onto separate lines
  const lines = [];
  for (const line of rawLines) {
    const expanded = line.replace(/\s+(?=\(?[A-Da-d][\).:\-]\s+)/g, '\n');
    for (const part of expanded.split('\n')) {
      const t = part.trim();
      if (t) lines.push(t);
    }
  }

  const parsed = [];
  let current = null;

  const normalizeTxt = (val) => String(val ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

  const flushCurrent = () => {
    if (!current) return;
    if (current.question && current.options.length >= 2) {
      // Ensure A..D letters exist cleanly and preserve both letter + full answer text
      const idx = parsed.length;
      const slicedOptions = current.options.slice(0, 4);
      let answerLetter = current.answerLetter;
      let correctText = current.answerText || '';

      if (!answerLetter && correctText) {
        const matched = slicedOptions.find((o) => normalizeTxt(o.text) === normalizeTxt(correctText));
        if (matched) {
          answerLetter = matched.letter;
          correctText = matched.text;
        }
      }

      if (answerLetter) {
        const matchedByLetter = slicedOptions.find((o) => o.letter === answerLetter);
        if (matchedByLetter && !correctText) {
          correctText = matchedByLetter.text;
        } else if (correctText && (!matchedByLetter || normalizeTxt(matchedByLetter.text) !== normalizeTxt(correctText))) {
          const matchedByText = slicedOptions.find((o) => normalizeTxt(o.text) === normalizeTxt(correctText));
          if (matchedByText) {
            answerLetter = matchedByText.letter;
            correctText = matchedByText.text;
          }
        }
      }

      answerLetter = answerLetter || slicedOptions[0].letter;
      if (!correctText) {
        correctText = slicedOptions.find((o) => o.letter === answerLetter)?.text || '';
      }

      parsed.push({
        id: idx + 1,
        levelCode: `LEVEL ${String(idx + 1).padStart(2, '0')}`,
        levelTitle: current.topic ? current.topic.toUpperCase().slice(0, 24) : `STAGE ${idx + 1}`,
        topicName: current.topic || 'Uploaded Assessment',
        biome: BIOMES[Math.min(BIOMES.length - 1, Math.floor(idx / 3))],
        environmentTitle: `Sector ${idx + 1} · ${current.topic || 'SAT Challenge'}`,
        mechanicDescription: 'Solve the uploaded question to power your team forward!',
        storyPrompt: `Uploaded Assessment Question ${idx + 1}`,
        question: current.question,
        options: slicedOptions,
        themeAccent: ACCENT_PALETTE[idx % ACCENT_PALETTE.length],
        points: current.points || 100,
        answerLetter,
        correctText,
        explanation: current.explanation || `Correct option is ${answerLetter}.`,
      });
    }
    current = null;
  };

  const optRe = /^\(?([A-Da-d])\)?[\).:\-]\s*(.+)$/;
  const ansRe = /^(?:answer|ans|correct(?:\s+answer)?|key)\s*[:\-]\s*(?:\(([A-Da-d])\)\s*(.*)|([A-Da-d])(?:\s*[\).:\-]\s*(.*)|\s*$)|(.+))$/i;
  const marksRe = /^(?:marks?|points?|pts|score)\s*[:\-]\s*(\d+)\b/i;
  const expRe = /^(?:explanation|reason|hint)\s*[:\-]\s*(.+)$/i;
  const topicRe = /^(?:topic|subject|category)\s*[:\-]\s*(.+)$/i;
  const qStartRe = /^(?:q(?:uestion)?\s*\d+[\).:\-\s]+|\d+[\).:\-]\s+)(.+)$/i;

  for (const line of lines) {
    const optMatch = line.match(optRe);
    if (optMatch && current) {
      const letter = optMatch[1].toUpperCase();
      const text = optMatch[2].trim();
      if (!current.options.some((o) => o.letter === letter)) {
        current.options.push({ letter, text });
      }
      continue;
    }

    const ansMatch = line.match(ansRe);
    if (ansMatch && current) {
      const letter = (ansMatch[1] || ansMatch[3] || '').toUpperCase();
      const text = String(ansMatch[2] || ansMatch[4] || ansMatch[5] || '').trim();
      if (letter) current.answerLetter = letter;
      if (text) current.answerText = text;
      continue;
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
      if (current && current.options.length === 0) {
        current.topic = topicMatch[1].trim();
      } else if (current) {
        current.topic = topicMatch[1].trim();
      }
      continue;
    }

    const qMatch = line.match(qStartRe);
    if (qMatch) {
      flushCurrent();
      current = {
        question: qMatch[1].trim(),
        options: [],
        answerLetter: null,
        answerText: '',
        explanation: '',
        topic: '',
        points: 100,
      };
      continue;
    }

    // Continuation or unnumbered question line
    if (!current || (current.options.length > 0 && (current.answerLetter || current.answerText))) {
      flushCurrent();
      current = {
        question: line,
        options: [],
        answerLetter: null,
        answerText: '',
        explanation: '',
        topic: '',
        points: 100,
      };
    } else if (current.options.length === 0) {
      current.question = `${current.question} ${line}`.trim();
    }
  }
  flushCurrent();

  if (parsed.length === 0) {
    throw new Error(
      'No valid multiple-choice questions found in .docx. Use format: "1. Question text", options "A) ... B) ... C) ... D) ...", and "Answer: C".'
    );
  }

  const questions = parsed.map(({ answerLetter: _a, answerText: _t, explanation: _e, ...q }) => q);
  const answerKey = {};
  for (const item of parsed) {
    answerKey[item.id] = {
      letter: item.answerLetter,
      correctText: item.correctText,
      explanation: item.explanation,
    };
  }

  return { questions, answerKey };
}

