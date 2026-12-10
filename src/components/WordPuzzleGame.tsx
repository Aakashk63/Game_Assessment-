import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  CheckCircle2,
  Clock,
  HelpCircle,
  Loader2,
  Puzzle,
  RotateCcw,
  Sparkles,
  Target,
  XCircle,
} from 'lucide-react';
import {
  SYSTEM_DESIGN_CATEGORIES,
  WORD_PUZZLE_TIME_LIMIT_SECONDS,
  normalizePuzzleAnswer,
  type WordPuzzleQuestionPublic,
  type WordPuzzleSessionSummary,
} from '../engine/wordPuzzleEngine';
import type { PlayerSession } from '../types/game';
import { wordPuzzleService } from '../services/wordPuzzleService';

interface WordPuzzleGameProps {
  session: PlayerSession;
  onExit: () => void;
}

const SESSION_STORAGE_KEY = 'edugames_word_puzzle_active_session_v1';

function buildSessionKey(playerId: string, category: string): string {
  return `wp_${playerId}_${category}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export const WordPuzzleGame: React.FC<WordPuzzleGameProps> = ({ session, onExit }) => {
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [puzzleSessionId, setPuzzleSessionId] = useState<string>(() => {
    try {
      const saved = sessionStorage.getItem(`${SESSION_STORAGE_KEY}_${session.playerId}`);
      if (saved) return saved;
    } catch {
      // ignore storage unavailable
    }
    return buildSessionKey(session.playerId, 'ALL');
  });

  const [questions, setQuestions] = useState<WordPuzzleQuestionPublic[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [summary, setSummary] = useState<WordPuzzleSessionSummary>({
    totalQuestions: 0,
    questionsAttempted: 0,
    correctAnswers: 0,
    incorrectAnswers: 0,
    unansweredQuestions: 0,
    totalScore: 0,
    accuracy: 0,
    status: 'in_progress',
  });

  const [typedChars, setTypedChars] = useState<Record<number, string>>({});
  const [timeLimitSeconds, setTimeLimitSeconds] = useState<number>(WORD_PUZZLE_TIME_LIMIT_SECONDS);
  const [secondsLeft, setSecondsLeft] = useState<number>(WORD_PUZZLE_TIME_LIMIT_SECONDS);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [questionLocked, setQuestionLocked] = useState(false);
  const [revealedAnswerText, setRevealedAnswerText] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'warning' | 'timeout';
    message: string;
  } | null>(null);
  const [completedQuestionIds, setCompletedQuestionIds] = useState<Set<number>>(new Set());

  const boxInputRefs = useRef<Record<number, HTMLInputElement | null>>({});
  const timerIntervalRef = useRef<number | null>(null);
  const autoAdvanceTimeoutRef = useRef<number | null>(null);
  const submittingRef = useRef(false);
  const questionStartMsRef = useRef<number>(Date.now());
  const lockedQuestionRef = useRef<number | null>(null);

  const activeQuestion = questions[currentIdx] ?? null;
  const editableIndices = useMemo(
    () =>
      activeQuestion
        ? activeQuestion.boxes.filter((b) => !b.isSpace && !b.revealed).map((b) => b.index)
        : [],
    [activeQuestion],
  );
  const isCompletedView = summary.status === 'completed' || (questions.length > 0 && currentIdx >= questions.length);

  const clearTimers = useCallback(() => {
    if (timerIntervalRef.current !== null) {
      window.clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
    if (autoAdvanceTimeoutRef.current !== null) {
      window.clearTimeout(autoAdvanceTimeoutRef.current);
      autoAdvanceTimeoutRef.current = null;
    }
  }, []);

  const loadOrStartSession = useCallback(
    async (targetSessionId: string, categoryFilter: string) => {
      clearTimers();
      setIsLoading(true);
      setLoadError(null);
      setFeedback(null);
      setRevealedAnswerText(null);
      setTypedChars({});
      setQuestionLocked(false);
      lockedQuestionRef.current = null;

      try {
        sessionStorage.setItem(`${SESSION_STORAGE_KEY}_${session.playerId}`, targetSessionId);
      } catch {
        // ignore storage errors
      }

      try {
        const res = await wordPuzzleService.startSession({
          sessionId: targetSessionId,
          playerId: session.playerId,
          studentName: session.studentName,
          category: categoryFilter,
          limit: 10,
        });
        const configuredLimit = Math.max(5, Math.min(300, Number(res.timerSeconds || WORD_PUZZLE_TIME_LIMIT_SECONDS)));
        const doneSet = new Set<number>(res.completedQuestionIds ?? []);
        setTimeLimitSeconds(configuredLimit);
        setCompletedQuestionIds(doneSet);
        setQuestions(res.questions ?? []);
        setSummary({
          totalQuestions: res.totalQuestions,
          questionsAttempted: res.questionsAttempted,
          correctAnswers: res.correctAnswers,
          incorrectAnswers: res.incorrectAnswers,
          unansweredQuestions: res.unansweredQuestions,
          totalScore: res.totalScore,
          accuracy: res.accuracy,
          status: res.status,
        });

        const nextUnfinished = (res.questions ?? []).findIndex((q) => !doneSet.has(q.id));
        setCurrentIdx(nextUnfinished >= 0 ? nextUnfinished : Math.max(0, (res.questions ?? []).length));
        setSecondsLeft(configuredLimit);
        questionStartMsRef.current = Date.now();
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : 'Unable to load Word Puzzle questions.');
      } finally {
        setIsLoading(false);
      }
    },
    [clearTimers, session.playerId, session.studentName],
  );

  useEffect(() => {
    void loadOrStartSession(puzzleSessionId, selectedCategory);
    return () => clearTimers();
  }, [clearTimers, loadOrStartSession, puzzleSessionId, selectedCategory]);

  const advanceToNextQuestion = useCallback(() => {
    clearTimers();
    setFeedback(null);
    setRevealedAnswerText(null);
    setTypedChars({});
    setQuestionLocked(false);
    lockedQuestionRef.current = null;
    setSecondsLeft(timeLimitSeconds);
    questionStartMsRef.current = Date.now();
    setCurrentIdx((prev) => prev + 1);
  }, [clearTimers, timeLimitSeconds]);

  const handleTimeout = useCallback(async () => {
    if (!activeQuestion) return;
    if (lockedQuestionRef.current === activeQuestion.id || submittingRef.current) return;

    clearTimers();
    lockedQuestionRef.current = activeQuestion.id;
    submittingRef.current = true;
    setQuestionLocked(true);
    setIsSubmitting(true);

    try {
      const res = await wordPuzzleService.submitAnswer({
        sessionId: puzzleSessionId,
        userId: session.playerId,
        questionId: activeQuestion.id,
        submittedAnswer: '',
        timeTakenSeconds: timeLimitSeconds,
        mode: 'timeout',
      });
      setSummary(res.sessionSummary);
      setCompletedQuestionIds((prev) => new Set(prev).add(activeQuestion.id));
      if (res.correctAnswer) setRevealedAnswerText(res.correctAnswer);
      setFeedback({
        type: 'timeout',
        message: res.isUnanswered
          ? `Time expired (${timeLimitSeconds}s) — marked as unanswered. Advancing to next puzzle...`
          : `Time expired (${timeLimitSeconds}s) — question closed. Advancing to next puzzle...`,
      });
      autoAdvanceTimeoutRef.current = window.setTimeout(() => {
        advanceToNextQuestion();
      }, 1400);
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Timeout sync failed.',
      });
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  }, [activeQuestion, advanceToNextQuestion, clearTimers, puzzleSessionId, session.playerId, timeLimitSeconds]);

  // Single authoritative countdown timer per active unlocked question
  useEffect(() => {
    if (isLoading || isCompletedView || !activeQuestion || questionLocked) {
      if (timerIntervalRef.current !== null) {
        window.clearInterval(timerIntervalRef.current);
        timerIntervalRef.current = null;
      }
      return;
    }

    if (timerIntervalRef.current !== null) {
      window.clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }

    questionStartMsRef.current = Date.now();
    setSecondsLeft(timeLimitSeconds);

    timerIntervalRef.current = window.setInterval(() => {
      const elapsedSec = Math.floor((Date.now() - questionStartMsRef.current) / 1000);
      const remaining = Math.max(0, timeLimitSeconds - elapsedSec);
      setSecondsLeft(remaining);
      if (remaining <= 0) {
        if (timerIntervalRef.current !== null) {
          window.clearInterval(timerIntervalRef.current);
          timerIntervalRef.current = null;
        }
        void handleTimeout();
      }
    }, 200);

    const firstEditable = activeQuestion.boxes.find((b) => !b.isSpace && !b.revealed);
    if (firstEditable) {
      window.setTimeout(() => boxInputRefs.current[firstEditable.index]?.focus(), 60);
    }

    return () => {
      if (timerIntervalRef.current !== null) {
        window.clearInterval(timerIntervalRef.current);
        timerIntervalRef.current = null;
      }
    };
  }, [activeQuestion?.id, isCompletedView, isLoading, questionLocked, timeLimitSeconds, handleTimeout]);

  const handleBoxCharChange = (boxIdx: number, rawValue: string) => {
    if (questionLocked || secondsLeft <= 0 || isSubmitting) return;
    const stripped = rawValue.replace(/\s+/g, '').toUpperCase();
    if (!stripped) {
      setTypedChars((prev) => {
        const next = { ...prev };
        delete next[boxIdx];
        return next;
      });
      return;
    }

    const ch = stripped.slice(-1);
    setTypedChars((prev) => ({ ...prev, [boxIdx]: ch }));
    const pos = editableIndices.indexOf(boxIdx);
    if (pos >= 0 && pos + 1 < editableIndices.length) {
      boxInputRefs.current[editableIndices[pos + 1]]?.focus();
    }
  };

  const handleBoxKeyDown = (boxIdx: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (questionLocked || secondsLeft <= 0 || isSubmitting) return;
    const pos = editableIndices.indexOf(boxIdx);

    if (e.key === 'Backspace') {
      e.preventDefault();
      if (typedChars[boxIdx]) {
        setTypedChars((prev) => {
          const next = { ...prev };
          delete next[boxIdx];
          return next;
        });
      } else if (pos > 0) {
        const prevIdx = editableIndices[pos - 1];
        setTypedChars((prev) => {
          const next = { ...prev };
          delete next[prevIdx];
          return next;
        });
        boxInputRefs.current[prevIdx]?.focus();
      }
      return;
    }

    if (e.key === 'ArrowLeft' && pos > 0) {
      e.preventDefault();
      boxInputRefs.current[editableIndices[pos - 1]]?.focus();
      return;
    }

    if (e.key === 'ArrowRight' && pos >= 0 && pos + 1 < editableIndices.length) {
      e.preventDefault();
      boxInputRefs.current[editableIndices[pos + 1]]?.focus();
    }
  };

  const handleBoxPaste = (startBoxIdx: number, e: React.ClipboardEvent<HTMLInputElement>) => {
    if (questionLocked || secondsLeft <= 0 || isSubmitting) return;
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').replace(/\s+/g, '').toUpperCase();
    if (!pasted) return;
    const startPos = Math.max(0, editableIndices.indexOf(startBoxIdx));
    setTypedChars((prev) => {
      const next = { ...prev };
      let cursor = startPos;
      for (const ch of pasted) {
        if (cursor >= editableIndices.length) break;
        next[editableIndices[cursor]] = ch;
        cursor += 1;
      }
      const focusPos = Math.min(cursor, editableIndices.length - 1);
      window.setTimeout(() => boxInputRefs.current[editableIndices[focusPos]]?.focus(), 0);
      return next;
    });
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!activeQuestion || questionLocked || submittingRef.current || secondsLeft <= 0) return;

    const firstEmptyIdx = editableIndices.find((idx) => !(typedChars[idx] ?? '').trim());
    if (firstEmptyIdx !== undefined) {
      setFeedback({
        type: 'warning',
        message: 'Fill in all empty letter boxes before submitting.',
      });
      boxInputRefs.current[firstEmptyIdx]?.focus();
      return;
    }

    const assembled = activeQuestion.boxes
      .map((b) => {
        if (b.isSpace) return ' ';
        if (b.revealed) return b.char ?? '';
        return typedChars[b.index] ?? '';
      })
      .join('');

    const cleanAttempt = normalizePuzzleAnswer(assembled);
    if (!cleanAttempt) return;

    submittingRef.current = true;
    setIsSubmitting(true);

    const elapsedSec = Math.min(
      timeLimitSeconds,
      Math.max(0, Math.round((Date.now() - questionStartMsRef.current) / 1000)),
    );

    try {
      const res = await wordPuzzleService.submitAnswer({
        sessionId: puzzleSessionId,
        userId: session.playerId,
        questionId: activeQuestion.id,
        submittedAnswer: cleanAttempt,
        timeTakenSeconds: elapsedSec,
        mode: 'submit',
      });

      setSummary(res.sessionSummary);

      if (res.alreadyFinalized || res.locked) {
        clearTimers();
        lockedQuestionRef.current = activeQuestion.id;
        setQuestionLocked(true);
        setCompletedQuestionIds((prev) => new Set(prev).add(activeQuestion.id));
        if (res.correctAnswer) setRevealedAnswerText(res.correctAnswer);

        if (res.isCorrect) {
          setFeedback({
            type: 'success',
            message: `Correct! +${res.pointsEarned} pts earned.`,
          });
        } else {
          setFeedback({
            type: 'timeout',
            message: 'Time window closed for this puzzle.',
          });
        }

        autoAdvanceTimeoutRef.current = window.setTimeout(() => {
          advanceToNextQuestion();
        }, 1200);
        return;
      }

      // Incorrect answer while time remains: keep letter boxes editable for retry
      setFeedback({
        type: 'error',
        message: 'Incorrect answer — adjust the letters in the boxes and try again while time remains!',
      });
      if (editableIndices.length > 0) {
        boxInputRefs.current[editableIndices[0]]?.focus();
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Submission failed.',
      });
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleStartNewChallenge = (categoryOverride?: string) => {
    const nextCat = categoryOverride ?? selectedCategory;
    if (categoryOverride !== undefined) setSelectedCategory(nextCat);
    const nextSessionId = buildSessionKey(session.playerId, nextCat);
    setPuzzleSessionId(nextSessionId);
  };

  const totalQ = summary.totalQuestions || questions.length;
  const completedCount = completedQuestionIds.size;
  const progressPct = totalQ > 0 ? Math.min(100, Math.round((completedCount / totalQ) * 100)) : 0;
  const timerPct = timeLimitSeconds > 0 ? Math.max(0, Math.min(100, Math.round((secondsLeft / timeLimitSeconds) * 100))) : 0;

  const timerTheme = useMemo(() => {
    const ratio = timeLimitSeconds > 0 ? secondsLeft / timeLimitSeconds : 0;
    if (secondsLeft <= 5 || ratio <= 0.25) {
      return {
        text: 'text-rose-600',
        ring: 'border-rose-300 bg-rose-50',
        bar: 'bg-rose-500',
      };
    }
    if (ratio <= 0.5) {
      return {
        text: 'text-amber-600',
        ring: 'border-amber-300 bg-amber-50',
        bar: 'bg-amber-500',
      };
    }
    return {
      text: 'text-emerald-600',
      ring: 'border-emerald-300 bg-emerald-50',
      bar: 'bg-emerald-500',
    };
  }, [secondsLeft, timeLimitSeconds]);

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 py-6 px-4 sm:px-6 font-['Plus_Jakarta_Sans','Quicksand',system-ui,sans-serif] antialiased">
      <div className="max-w-4xl mx-auto space-y-5">
        {/* Top Game Header Card */}
        <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onExit}
                className="p-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors cursor-pointer"
                title="Back to Dashboard"
              >
                <ArrowLeft size={18} />
              </button>
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-sm">
                  <Puzzle size={20} />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h1 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight">
                      System Design Word Puzzle
                    </h1>
                    <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-black uppercase tracking-wider">
                      {timeLimitSeconds} Seconds Challenge
                    </span>
                  </div>
                  <p className="text-xs font-medium text-slate-500">
                    Student: <span className="font-bold text-slate-700">{session.studentName}</span>
                  </p>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              {/* Current Question Badge */}
              <div className="px-3.5 py-2 rounded-2xl bg-slate-100 border border-slate-200 text-center">
                <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">Question</p>
                <p className="text-sm font-black text-slate-900" data-testid="wp-question-counter">
                  {totalQ > 0 ? `${Math.min(currentIdx + 1, totalQ)} / ${totalQ}` : '0 / 0'}
                </p>
              </div>

              {/* Score Badge */}
              <div className="px-3.5 py-2 rounded-2xl bg-indigo-50 border border-indigo-200 text-center">
                <p className="text-[10px] font-black uppercase tracking-wider text-indigo-600">Score</p>
                <p className="text-sm font-black text-indigo-700" data-testid="wp-score-display">
                  {summary.totalScore} pts
                </p>
              </div>

              {/* 20s Countdown Timer */}
              {!isCompletedView && !isLoading && activeQuestion && (
                <div
                  className={`px-4 py-2 rounded-2xl border transition-colors min-w-[92px] text-center ${timerTheme.ring}`}
                  data-testid="wp-timer-badge"
                >
                  <p className="text-[10px] font-black uppercase tracking-wider text-slate-600 flex items-center justify-center gap-1">
                    <Clock size={11} /> Timer
                  </p>
                  <p className={`text-lg font-black tabular-nums leading-tight ${timerTheme.text}`} data-testid="wp-timer-seconds">
                    {secondsLeft}s
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Progress Bar & Topic Filter */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <div className="flex-1 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-bold text-slate-500">
                <span>Session Progress ({completedCount} of {totalQ} completed)</span>
                <span>{progressPct}%</span>
              </div>
              <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full bg-indigo-600 rounded-full transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <label htmlFor="wp-topic-filter" className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                Topic:
              </label>
              <select
                id="wp-topic-filter"
                value={selectedCategory}
                onChange={(e) => handleStartNewChallenge(e.target.value)}
                className="px-3 py-1.5 rounded-xl bg-slate-100 border border-slate-200 text-xs font-bold text-slate-700 focus:outline-none focus:border-indigo-400 max-w-[210px]"
              >
                <option value="ALL">All 18 System Design Topics</option>
                {SYSTEM_DESIGN_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Loading State */}
        {isLoading && (
          <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center space-y-3 shadow-sm">
            <Loader2 className="w-8 h-8 animate-spin text-indigo-600 mx-auto" />
            <p className="text-sm font-bold text-slate-700">Preparing System Design Word Puzzle...</p>
          </div>
        )}

        {/* Error State */}
        {!isLoading && loadError && (
          <div className="bg-white rounded-3xl border border-rose-200 p-8 text-center space-y-4 shadow-sm">
            <XCircle className="w-10 h-10 text-rose-500 mx-auto" />
            <div className="space-y-1">
              <h2 className="text-lg font-black text-slate-900">Unable to Start Challenge</h2>
              <p className="text-sm text-slate-600">{loadError}</p>
            </div>
            <div className="flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => handleStartNewChallenge('ALL')}
                className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black uppercase tracking-wider cursor-pointer"
              >
                Try All Topics
              </button>
              <button
                type="button"
                onClick={onExit}
                className="px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-black uppercase tracking-wider cursor-pointer"
              >
                Return to Arena
              </button>
            </div>
          </div>
        )}

        {/* Active Puzzle Gameplay */}
        {!isLoading && !loadError && !isCompletedView && activeQuestion && (
          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
            {/* Smooth Countdown Strip */}
            <div className="h-2 w-full bg-slate-100">
              <div
                className={`h-full transition-all duration-200 ${timerTheme.bar}`}
                style={{ width: `${timerPct}%` }}
              />
            </div>

            <div className="p-6 sm:p-8 space-y-7">
              {/* Category / Difficulty / Points Row */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-3 py-1 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-extrabold">
                    {activeQuestion.category}
                  </span>
                  <span
                    className={`px-2.5 py-1 rounded-full text-[11px] font-black uppercase tracking-wider border ${
                      activeQuestion.difficulty === 'Easy'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : activeQuestion.difficulty === 'Hard'
                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                          : 'bg-amber-50 text-amber-700 border-amber-200'
                    }`}
                  >
                    {activeQuestion.difficulty}
                  </span>
                </div>

                <span className="px-3 py-1 rounded-full bg-slate-100 text-slate-700 text-xs font-black">
                  +{activeQuestion.points} pts
                </span>
              </div>

              {/* Scenario Prompt */}
              <div className="space-y-2">
                <p className="text-[11px] font-black uppercase tracking-widest text-slate-400 flex items-center gap-1.5">
                  <HelpCircle size={13} /> Identify the System Design Concept
                </p>
                <h2 className="text-xl sm:text-2xl font-black text-slate-900 leading-snug" data-testid="wp-question-text">
                  {activeQuestion.question}
                </h2>
              </div>

              {/* Interactive Letter Boxes Form (Direct Entry Inside Boxes — NO big box below) */}
              <form onSubmit={handleSubmit} className="space-y-5">
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 sm:p-6">
                  <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-2.5" data-testid="wp-letter-boxes">
                    {activeQuestion.boxes.map((box) => {
                      if (box.isSpace) {
                        return (
                          <div
                            key={box.index}
                            className="w-5 sm:w-7 flex items-center justify-center text-slate-400 font-bold text-xs select-none"
                            data-testid="wp-space-box"
                            aria-label="Word space"
                          >
                            /
                          </div>
                        );
                      }

                      if (box.revealed) {
                        return (
                          <div
                            key={box.index}
                            data-testid="wp-revealed-box"
                            className="w-11 h-12 sm:w-12 sm:h-14 rounded-xl border-2 bg-indigo-600 border-indigo-600 text-white shadow-sm flex items-center justify-center text-lg sm:text-xl font-black select-none"
                            aria-label={`Revealed clue letter ${box.char}`}
                          >
                            {box.char}
                          </div>
                        );
                      }

                      const solvedChar = revealedAnswerText ? revealedAnswerText[box.index] : null;
                      const value = solvedChar ?? (typedChars[box.index] || '');

                      return (
                        <input
                          key={box.index}
                          ref={(el) => {
                            boxInputRefs.current[box.index] = el;
                          }}
                          type="text"
                          inputMode="text"
                          maxLength={1}
                          value={value}
                          placeholder="_"
                          disabled={questionLocked || secondsLeft <= 0 || isSubmitting}
                          autoComplete="off"
                          spellCheck={false}
                          data-testid="wp-empty-box"
                          data-box-index={box.index}
                          aria-label={`Letter slot ${box.index + 1}`}
                          onChange={(e) => handleBoxCharChange(box.index, e.target.value)}
                          onKeyDown={(e) => handleBoxKeyDown(box.index, e)}
                          onPaste={(e) => handleBoxPaste(box.index, e)}
                          onFocus={(e) => e.currentTarget.select()}
                          className={`w-11 h-12 sm:w-12 sm:h-14 rounded-xl border-2 text-center text-lg sm:text-xl font-black uppercase transition-all focus:outline-none ${
                            solvedChar
                              ? 'bg-emerald-50 border-emerald-400 text-emerald-700'
                              : value
                                ? 'bg-indigo-50/70 border-indigo-400 text-slate-900 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-200'
                                : 'bg-white border-slate-300 text-slate-900 placeholder:text-slate-300 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-200'
                          }`}
                        />
                      );
                    })}
                  </div>
                  <p className="text-center text-xs font-semibold text-slate-500 mt-4">
                    Type letters directly inside the empty boxes before the {timeLimitSeconds}s timer ends.
                  </p>
                </div>

                <div className="flex justify-center">
                  {!questionLocked ? (
                    <button
                      type="submit"
                      disabled={questionLocked || secondsLeft <= 0 || isSubmitting}
                      data-testid="wp-submit-btn"
                      className="px-8 py-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-black uppercase tracking-wider shadow-sm transition-all cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
                    >
                      {isSubmitting ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
                      Submit Answer
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={advanceToNextQuestion}
                      data-testid="wp-next-btn"
                      className="px-8 py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-black uppercase tracking-wider shadow-sm transition-all cursor-pointer flex items-center justify-center gap-2"
                    >
                      {currentIdx + 1 >= totalQ ? 'View Results' : 'Next Puzzle'} <ArrowRight size={16} />
                    </button>
                  )}
                </div>

                {/* Live Validation / Feedback Banner */}
                {feedback && (
                  <div
                    data-testid="wp-feedback-banner"
                    className={`rounded-2xl px-4 py-3 border text-sm font-bold flex items-center gap-2.5 ${
                      feedback.type === 'success'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : feedback.type === 'timeout'
                          ? 'bg-slate-100 border-slate-300 text-slate-800'
                          : feedback.type === 'warning'
                            ? 'bg-amber-50 border-amber-200 text-amber-800'
                            : 'bg-rose-50 border-rose-200 text-rose-800'
                    }`}
                  >
                    {feedback.type === 'success' ? (
                      <CheckCircle2 size={18} className="shrink-0 text-emerald-600" />
                    ) : feedback.type === 'timeout' ? (
                      <Clock size={18} className="shrink-0 text-slate-600" />
                    ) : (
                      <XCircle size={18} className="shrink-0 text-rose-600" />
                    )}
                    <span>{feedback.message}</span>
                  </div>
                )}
              </form>
            </div>
          </div>
        )}

        {/* Isolated Results View */}
        {!isLoading && !loadError && isCompletedView && (
          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 sm:p-8 space-y-6" data-testid="wp-results-card">
            <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
                  <Award size={26} />
                </div>
                <div>
                  <span className="text-[11px] font-black uppercase tracking-widest text-emerald-600">
                    Challenge Complete
                  </span>
                  <h2 className="text-2xl font-black text-slate-900">Word Puzzle Results</h2>
                </div>
              </div>

              <div className="text-right">
                <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">Final Score</p>
                <p className="text-3xl font-black text-indigo-600" data-testid="wp-final-score">
                  {summary.totalScore} pts
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4">
                <p className="text-[11px] font-bold text-slate-500 uppercase">Attempted</p>
                <p className="text-2xl font-black text-slate-900 mt-1" data-testid="wp-stat-attempted">
                  {summary.questionsAttempted}
                </p>
              </div>
              <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4">
                <p className="text-[11px] font-bold text-emerald-700 uppercase">Correct</p>
                <p className="text-2xl font-black text-emerald-700 mt-1" data-testid="wp-stat-correct">
                  {summary.correctAnswers}
                </p>
              </div>
              <div className="rounded-2xl bg-rose-50 border border-rose-200 p-4">
                <p className="text-[11px] font-bold text-rose-700 uppercase">Incorrect</p>
                <p className="text-2xl font-black text-rose-700 mt-1" data-testid="wp-stat-incorrect">
                  {summary.incorrectAnswers}
                </p>
              </div>
              <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4">
                <p className="text-[11px] font-bold text-amber-700 uppercase">Unanswered</p>
                <p className="text-2xl font-black text-amber-700 mt-1" data-testid="wp-stat-unanswered">
                  {summary.unansweredQuestions}
                </p>
              </div>
              <div className="rounded-2xl bg-indigo-50 border border-indigo-200 p-4">
                <p className="text-[11px] font-bold text-indigo-700 uppercase">Total Score</p>
                <p className="text-2xl font-black text-indigo-700 mt-1">{summary.totalScore}</p>
              </div>
              <div className="rounded-2xl bg-sky-50 border border-sky-200 p-4">
                <p className="text-[11px] font-bold text-sky-700 uppercase flex items-center gap-1">
                  <Target size={12} /> Accuracy
                </p>
                <p className="text-2xl font-black text-sky-700 mt-1" data-testid="wp-stat-accuracy">
                  {summary.accuracy}%
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={onExit}
                className="px-5 py-3 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-black uppercase tracking-wider flex items-center gap-2 cursor-pointer"
              >
                <ArrowLeft size={15} /> Back to Dashboard
              </button>

              <button
                type="button"
                onClick={() => handleStartNewChallenge()}
                data-testid="wp-play-again-btn"
                className="px-6 py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black uppercase tracking-wider flex items-center gap-2 cursor-pointer shadow-sm"
              >
                <RotateCcw size={15} /> Play New Challenge
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
