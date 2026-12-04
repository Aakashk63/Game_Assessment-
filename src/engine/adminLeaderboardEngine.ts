import type { AdminAnswerEntry, AdminScoreEntry, LiveAssessmentSession } from '../services/apiService.ts';
import type { GameId } from '../types/game.ts';

export type LeaderboardDateMode = 'today' | 'date' | 'all';
export type LeaderboardExtraFilter = 'ALL' | 'WITH_EXTRA' | 'WITHIN_MAX';

export interface AdminGroupedStudentAnswers {
  key: string;
  studentName: string;
  initials: string;
  gameIds: GameId[];
  totalQuestions: number;
  correctCount: number;
  incorrectCount: number;
  totalPoints: number;
  latestSubmittedAt: number;
  answers: AdminAnswerEntry[];
}

export interface AdminLeaderboardEntry {
  key: string;
  studentName: string;
  initials: string;
  playerId: string;
  baseScore: number;
  extraScore: number;
  cumulativeScore: number;
  highestScore: number;
  gamesPlayed: number;
  correctAnswers: number;
  totalAnswers: number;
  percentage: number;
  lastRecordedAt: number;
}

export interface LeaderboardFilterOptions {
  dateMode: LeaderboardDateMode;
  selectedDate: string;
  gameFilter: string;
  maximumMarkOverride?: number | null;
  extraMarkMax: number;
  perStudentExtra?: Record<string, number>;
  extraFilter?: LeaderboardExtraFilter;
  defaultAutoBaseMax?: number;
}

export interface LeaderboardBuildResult {
  activeDateKey: string | null;
  baseMax: number;
  extraMarkMax: number;
  totalMax: number;
  filteredScores: AdminScoreEntry[];
  filteredAnswers: AdminAnswerEntry[];
  topByGame: Record<string, AdminScoreEntry | null>;
  leaderboard: AdminLeaderboardEntry[];
  podiumTop3: [
    AdminLeaderboardEntry | null,
    AdminLeaderboardEntry | null,
    AdminLeaderboardEntry | null,
  ];
}

const ALL_GAME_IDS: GameId[] = [
  'sat_challenge',
  'bird_strike',
  'tug_of_war',
  'online_tug',
  'memory_arena',
  'color_burst',
];

/**
 * Converts a UTC/epoch timestamp in milliseconds to the local calendar key YYYY-MM-DD.
 */
export function toLocalDateKey(timestampMs: number): string {
  const d = new Date(timestampMs);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getTodayLocalDateKey(nowMs = Date.now()): string {
  return toLocalDateKey(nowMs);
}

/**
 * Extracts clean 2-letter monogram initials for the Podium avatars:
 * e.g. "SAMYUKTHA P V" -> "SP", "GAUSHIK RAM.R" -> "GR", "A.K.Shahana" -> "AS".
 */
export function getStudentInitials(name: string): string {
  const clean = name.trim();
  if (!clean) return 'ST';
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    const a = words[0].replace(/[^a-zA-Z0-9]/g, '')[0] ?? words[0][0];
    const b = words[1].replace(/[^a-zA-Z0-9]/g, '')[0] ?? words[1][0];
    return `${a}${b}`.toUpperCase();
  }
  const dotParts = clean.split('.').filter(Boolean);
  if (dotParts.length >= 2) {
    const first = dotParts[0].replace(/[^a-zA-Z0-9]/g, '')[0] ?? '';
    const last = dotParts[dotParts.length - 1].replace(/[^a-zA-Z0-9]/g, '')[0] ?? '';
    if (first && last) return `${first}${last}`.toUpperCase();
  }
  const alnum = clean.replace(/[^a-zA-Z0-9]/g, '');
  return (alnum.slice(0, 2) || 'ST').toUpperCase();
}

/**
 * Formats raw .docx filenames like "SAT_Set_B_Reference_Format.docx" into clean readable titles.
 */
export function formatAssessmentTitle(rawName: string): string {
  const clean = String(rawName ?? '').trim();
  if (!clean) return 'SAT Challenge Arena';
  return clean
    .replace(/\.docx?$/i, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Condenses long generated player IDs (e.g. "player-1796380842788-7x9k") into a short readable tag.
 */
export function formatShortPlayerId(playerId: string): string {
  const clean = String(playerId ?? '').trim();
  if (!clean) return 'ID —';
  const parts = clean.split('-').filter(Boolean);
  const tail = parts[parts.length - 1] ?? clean;
  if (tail.length >= 4 && tail.length <= 10 && parts.length > 1) {
    return `ID · ${tail.slice(0, 6).toUpperCase()}`;
  }
  return `ID · ${clean.slice(-6).toUpperCase()}`;
}

export function buildLeaderboardSummary(
  scores: AdminScoreEntry[],
  answers: AdminAnswerEntry[],
  options: LeaderboardFilterOptions,
  nowMs = Date.now()
): LeaderboardBuildResult {
  const todayKey = getTodayLocalDateKey(nowMs);
  const activeDateKey =
    options.dateMode === 'all'
      ? null
      : options.dateMode === 'today'
      ? todayKey
      : options.selectedDate || todayKey;

  const dateScores = activeDateKey
    ? scores.filter((s) => toLocalDateKey(s.recordedAt) === activeDateKey)
    : scores;
  const dateAnswers = activeDateKey
    ? answers.filter((a) => toLocalDateKey(a.submittedAt) === activeDateKey)
    : answers;

  const sortedScores = (
    options.gameFilter === 'ALL'
      ? dateScores
      : dateScores.filter((s) => s.gameId === options.gameFilter)
  ).sort((a, b) => b.score - a.score || b.recordedAt - a.recordedAt);

  // Deduplicate to one single top/latest score row per student name so All Game Scores never duplicates a person
  const scoreByStudent = new Map<string, AdminScoreEntry>();
  for (const s of sortedScores) {
    const key = (s.studentName.trim() || 'Student').toLowerCase();
    if (!scoreByStudent.has(key)) {
      scoreByStudent.set(key, s);
    }
  }
  const filteredScores = Array.from(scoreByStudent.values());

  const rawFilteredAnswers =
    options.gameFilter === 'ALL'
      ? dateAnswers
      : dateAnswers.filter((a) => a.gameId === options.gameFilter);

  // Keep latest answer per (studentName, gameId, questionId) so retakes do not stack multiple scores per question
  const dedupedAnsMap = new Map<string, AdminAnswerEntry>();
  for (const a of rawFilteredAnswers) {
    const sKey = (a.studentName.trim() || 'Student').toLowerCase();
    const ansKey = `${sKey}::${a.gameId}::${a.questionId}`;
    const prev = dedupedAnsMap.get(ansKey);
    if (!prev || a.submittedAt > prev.submittedAt) {
      dedupedAnsMap.set(ansKey, a);
    }
  }
  const filteredAnswers = Array.from(dedupedAnsMap.values()).sort(
    (a, b) => b.submittedAt - a.submittedAt
  );

  const topByGame: Record<string, AdminScoreEntry | null> = {};
  for (const gid of ALL_GAME_IDS) {
    topByGame[gid] =
      dateScores.filter((s) => s.gameId === gid).sort((a, b) => b.score - a.score || b.recordedAt - a.recordedAt)[0] ??
      null;
  }

  // Derive Base Max automatically from filtered scores' maxScore if no override provided
  const observedMax = filteredScores.reduce(
    (max, s) => (typeof s.maxScore === 'number' && s.maxScore > max ? s.maxScore : max),
    0
  );
  const autoBaseMax =
    observedMax > 0 ? observedMax : Math.max(1, options.defaultAutoBaseMax ?? 100);
  const baseMax =
    typeof options.maximumMarkOverride === 'number' && options.maximumMarkOverride > 0
      ? Math.round(options.maximumMarkOverride)
      : Math.round(autoBaseMax);
  const extraMarkMax = Math.max(0, Math.round(options.extraMarkMax || 0));
  const totalMax = Math.max(1, baseMax + extraMarkMax);

  const map = new Map<
    string,
    {
      key: string;
      studentName: string;
      playerId: string;
      baseScore: number;
      highestScore: number;
      gamesPlayed: number;
      correctAnswers: number;
      totalAnswers: number;
      lastRecordedAt: number;
    }
  >();

  const ensure = (studentName: string, playerId: string, recordedAt = 0) => {
    const cleanName = studentName.trim() || 'Student';
    const key = cleanName.toLowerCase();
    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        key,
        studentName: cleanName,
        playerId: playerId || key,
        baseScore: 0,
        highestScore: 0,
        gamesPlayed: 0,
        correctAnswers: 0,
        totalAnswers: 0,
        lastRecordedAt: recordedAt,
      });
    } else if (recordedAt > existing.lastRecordedAt) {
      existing.lastRecordedAt = recordedAt;
    }
    return map.get(key)!;
  };

  for (const s of sortedScores) {
    const m = ensure(s.studentName, s.playerId, s.recordedAt);
    m.gamesPlayed += 1;
    // Keep ONE consolidated top score per single student instead of stacking duplicate match/question scores
    if (s.score > m.baseScore) m.baseScore = s.score;
    if (s.score > m.highestScore) m.highestScore = s.score;
  }

  for (const a of filteredAnswers) {
    const m = ensure(a.studentName, a.playerId, a.submittedAt);
    m.totalAnswers += 1;
    if (a.isCorrect) m.correctAnswers += 1;
  }

  const perStudentExtra = options.perStudentExtra ?? {};
  const extraFilter = options.extraFilter ?? 'ALL';

  const entries: AdminLeaderboardEntry[] = Array.from(map.values())
    .map((m) => {
      const extraScore = Math.max(0, Math.round(perStudentExtra[m.key] ?? 0));
      const cumulativeScore = m.baseScore + extraScore;
      const percentage = Math.min(999.9, Math.round((cumulativeScore / totalMax) * 1000) / 10);
      return {
        key: m.key,
        studentName: m.studentName,
        initials: getStudentInitials(m.studentName),
        playerId: m.playerId,
        baseScore: m.baseScore,
        extraScore,
        cumulativeScore,
        highestScore: m.highestScore,
        gamesPlayed: m.gamesPlayed,
        correctAnswers: m.correctAnswers,
        totalAnswers: m.totalAnswers,
        percentage,
        lastRecordedAt: m.lastRecordedAt,
      };
    })
    .filter((entry) => {
      if (extraFilter === 'WITH_EXTRA') return entry.extraScore > 0;
      if (extraFilter === 'WITHIN_MAX') return entry.cumulativeScore <= baseMax;
      return true;
    })
    .sort(
      (a, b) =>
        b.cumulativeScore - a.cumulativeScore ||
        b.highestScore - a.highestScore ||
        b.correctAnswers - a.correctAnswers ||
        a.studentName.localeCompare(b.studentName)
    );

  return {
    activeDateKey,
    baseMax,
    extraMarkMax,
    totalMax,
    filteredScores,
    filteredAnswers,
    topByGame,
    leaderboard: entries,
    podiumTop3: [entries[0] ?? null, entries[1] ?? null, entries[2] ?? null],
  };
}

/**
 * Deduplicates Live Assessment Monitoring rows to one entry per student name,
 * preferring active in-progress attempts or highest completed score/progress.
 */
export function dedupeLiveAssessmentsByName(
  sessions: LiveAssessmentSession[]
): LiveAssessmentSession[] {
  const byName = new Map<string, LiveAssessmentSession>();
  const rankScore = (s: LiveAssessmentSession) => {
    const isActiveWithProgress =
      (s.status === 'playing' || s.status === 'question_review') && s.answeredCount > 0 ? 1 : 0;
    return [isActiveWithProgress, s.answeredCount, s.currentScore, s.updatedAt];
  };
  for (const s of sessions) {
    const key = (s.studentName.trim() || s.playerId || s.key).toLowerCase();
    const cur = byName.get(key);
    if (!cur) {
      byName.set(key, s);
      continue;
    }
    const a = rankScore(s);
    const b = rankScore(cur);
    const better =
      a[0] !== b[0]
        ? a[0] > b[0]
        : a[1] !== b[1]
        ? a[1] > b[1]
        : a[2] !== b[2]
        ? a[2] > b[2]
        : a[3] > b[3];
    if (better) {
      byName.set(key, s);
    }
  }
  return Array.from(byName.values());
}

/**
 * Consolidates per-question answer logs into one summary entry per student name
 * so one person never receives multiple separate question-score rows.
 */
export function groupAnswersByStudent(
  answers: AdminAnswerEntry[]
): AdminGroupedStudentAnswers[] {
  const map = new Map<string, AdminGroupedStudentAnswers>();
  for (const a of answers) {
    const cleanName = a.studentName.trim() || 'Student';
    const key = cleanName.toLowerCase();
    let group = map.get(key);
    if (!group) {
      group = {
        key,
        studentName: cleanName,
        initials: getStudentInitials(cleanName),
        gameIds: [],
        totalQuestions: 0,
        correctCount: 0,
        incorrectCount: 0,
        totalPoints: 0,
        latestSubmittedAt: a.submittedAt,
        answers: [],
      };
      map.set(key, group);
    }
    if (!group.gameIds.includes(a.gameId)) {
      group.gameIds.push(a.gameId);
    }
    group.answers.push(a);
    group.totalQuestions += 1;
    if (a.isCorrect) group.correctCount += 1;
    else group.incorrectCount += 1;
    group.totalPoints += Number(a.pointsAwarded || 0);
    if (a.submittedAt > group.latestSubmittedAt) {
      group.latestSubmittedAt = a.submittedAt;
    }
  }
  return Array.from(map.values())
    .map((g) => ({
      ...g,
      answers: [...g.answers].sort((x, y) => Number(x.questionId) - Number(y.questionId)),
    }))
    .sort((a, b) => b.totalPoints - a.totalPoints || b.latestSubmittedAt - a.latestSubmittedAt);
}

