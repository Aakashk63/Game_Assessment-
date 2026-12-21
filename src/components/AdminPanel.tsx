import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  Calendar,
  Car,
  CheckCircle2,
  Crown,
  FileText,
  Filter,
  Lock,
  PlusCircle,
  Puzzle,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Trophy,
  Upload,
  Users,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  buildLeaderboardSummary,
  dedupeLiveAssessmentsByName,
  formatAssessmentTitle,
  formatShortPlayerId,
  getStudentInitials,
  getTodayLocalDateKey,
  groupAnswersByStudent,
  toLocalDateKey,
  type AdminLeaderboardEntry,
  type LeaderboardDateMode,
  type LeaderboardExtraFilter,
} from '../engine/adminLeaderboardEngine';
import { apiService, type AdminOverviewData, type DocxPreviewResponse } from '../services/apiService';
import type { QuestionBankGameId, StoredQuestionBank } from '../services/questionBankService';
import { WordPuzzleManager } from './WordPuzzleManager';
import { OpenWorldRacingManager } from './OpenWorldRacingManager';
import type { GameId, SatOptionLetter } from '../types/game';

interface AdminPanelProps {
  onBackToDashboard: () => void;
}

const GAME_LABELS: Record<GameId, string> = {
  tug_of_war: 'Tug of War',
  online_tug: 'Online Tug',
  memory_arena: 'Memory Arena',
  color_burst: 'Color Burst',
  sat_challenge: 'SAT Challenge',
  bird_strike: 'Bird Strike',
  word_puzzle: 'Word Puzzle',
  open_world_racing: 'Open World Racing',
};

const ALL_GAME_IDS: GameId[] = [
  'sat_challenge',
  'bird_strike',
  'tug_of_war',
  'online_tug',
  'memory_arena',
  'color_burst',
];

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read selected .docx file.'));
    reader.readAsDataURL(file);
  });
}

export function AdminPanel({ onBackToDashboard }: AdminPanelProps) {
  const [unlocked, setUnlocked] = useState(() => {
    try {
      return sessionStorage.getItem('edugames_admin_unlocked') === '1';
    } catch {
      return false;
    }
  });
  const [passcode, setPasscode] = useState(() => {
    try {
      return sessionStorage.getItem('edugames_admin_code') || '';
    } catch {
      return '';
    }
  });
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<'scores' | 'answers' | 'questions' | 'word_puzzle' | 'open_world_racing'>('scores');
  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [gameFilter, setGameFilter] = useState<string>('ALL');
  const [answerFilter, setAnswerFilter] = useState<'ALL' | 'CORRECT' | 'WRONG'>('ALL');
  const [expandedAnswerStudent, setExpandedAnswerStudent] = useState<string | null>(null);

  const [dateMode, setDateMode] = useState<LeaderboardDateMode>('today');
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayLocalDateKey());
  const [maximumMarkInput, setMaximumMarkInput] = useState<string>('');
  const [extraMarkInput, setExtraMarkInput] = useState<string>('0');
  const [extraFilter, setExtraFilter] = useState<LeaderboardExtraFilter>('ALL');
  const [perStudentExtraMap, setPerStudentExtraMap] = useState<Record<string, number>>(() => {
    try {
      const raw = localStorage.getItem('edugames_admin_student_extra_v1');
      return raw ? (JSON.parse(raw) as Record<string, number>) : {};
    } catch {
      return {};
    }
  });

  const [uploadTarget, setUploadTarget] = useState<QuestionBankGameId | 'both'>('both');
  const [uploading, setUploading] = useState(false);
  const [publishingPreview, setPublishingPreview] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [docxPreview, setDocxPreview] = useState<DocxPreviewResponse | null>(null);

  const loadingRef = useRef(false);
  const queuedRefreshRef = useRef(false);
  const debounceTimerRef = useRef<number | null>(null);

  const loadOverview = useCallback(async () => {
    if (loadingRef.current) {
      queuedRefreshRef.current = true;
      return;
    }
    loadingRef.current = true;
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await apiService.fetchAdminOverview();
      setOverview(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to fetch admin overview.');
    } finally {
      loadingRef.current = false;
      setLoading(false);
      if (queuedRefreshRef.current) {
        queuedRefreshRef.current = false;
        void loadOverview();
      }
    }
  }, []);

  useEffect(() => {
    if (!unlocked) return;
    void loadOverview();
    const scheduleDebouncedRefresh = () => {
      if (debounceTimerRef.current !== null) return;
      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = null;
        void loadOverview();
      }, 600);
    };
    const unsub = apiService.subscribeAdminUpdates(scheduleDebouncedRefresh);
    const poll = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void loadOverview();
    }, 12000);
    return () => {
      unsub();
      window.clearInterval(poll);
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, [unlocked, loadOverview]);

  const handleUnlock = (code?: string) => {
    const val = (code ?? passcode).trim().toUpperCase();
    if (val === 'ADMIN2026' || val === 'DEMO2026') {
      try {
        sessionStorage.setItem('edugames_admin_unlocked', '1');
        sessionStorage.setItem('edugames_admin_code', val);
      } catch {
        // ignore
      }
      setPasscode(val);
      setUnlocked(true);
      setAuthError(null);
    } else {
      setAuthError('Invalid admin passcode. Try ADMIN2026.');
    }
  };

  const handleDocxUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setUploadStatus(null);
    setErrorMsg(null);
    try {
      const base64 = await fileToBase64(file);
      const preview = await apiService.previewDocxQuestions(file.name, base64);
      setDocxPreview(preview);
      if (preview.hasUnresolved) {
        setErrorMsg(
          `Parsed "${preview.fileName}" (${preview.count} questions), but Question(s) ${preview.unresolvedQuestionIds.join(', ')} have missing or invalid answer keys. Select A, B, C, or D in the preview below before publishing.`
        );
      } else {
        setUploadStatus(
          `Preview ready for "${preview.fileName}" (${preview.count} questions). Verify extracted answer keys below and click Publish Question Bank.`
        );
      }
    } catch (err) {
      setDocxPreview(null);
      setErrorMsg(err instanceof Error ? err.message : 'DOCX parsing failed.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handlePreviewAnswerSelect = (questionId: number, letter: SatOptionLetter) => {
    setDocxPreview((prev) => {
      if (!prev) return prev;
      const targetQuestion = prev.questions.find((q) => q.id === questionId);
      const matchedOpt = targetQuestion?.options.find(
        (o) => o.letter.toUpperCase() === letter.toUpperCase()
      );
      if (!matchedOpt) return prev;

      const nextAnswerKey = {
        ...prev.answerKey,
        [questionId]: {
          ...(prev.answerKey[questionId] ?? { explanation: '' }),
          letter: matchedOpt.letter,
          correctText: matchedOpt.text,
          explanation:
            prev.answerKey[questionId]?.explanation || `Correct option is ${matchedOpt.letter}.`,
          status: 'valid' as const,
          error: null,
        },
      };
      const nextValidation = {
        ...prev.validation,
        [questionId]: {
          status: 'valid' as const,
          error: null,
          rawAnswer: matchedOpt.letter,
        },
      };
      const nextUnresolved = prev.questions
        .filter((q) => {
          const k = nextAnswerKey[q.id];
          return !k?.letter || !q.options.some((o) => o.letter.toUpperCase() === k.letter);
        })
        .map((q) => q.id);

      if (nextUnresolved.length === 0) {
        setErrorMsg(null);
        setUploadStatus(
          `All ${prev.count} answer keys in "${prev.fileName}" are now resolved and ready to publish.`
        );
      }

      return {
        ...prev,
        answerKey: nextAnswerKey,
        validation: nextValidation,
        unresolvedQuestionIds: nextUnresolved,
        hasUnresolved: nextUnresolved.length > 0,
      };
    });
  };

  const handlePublishDocxPreview = async () => {
    if (!docxPreview || docxPreview.unresolvedQuestionIds.length > 0) return;
    setPublishingPreview(true);
    setErrorMsg(null);
    setUploadStatus(null);
    try {
      const verifiedAnswerKey: StoredQuestionBank['answerKey'] = {};
      for (const q of docxPreview.questions) {
        const entry = docxPreview.answerKey[q.id];
        if (!entry?.letter) {
          throw new Error(`Question ${q.id} does not have a valid answer key.`);
        }
        const matchedOpt = q.options.find(
          (o) => o.letter.toUpperCase() === entry.letter?.toUpperCase()
        );
        if (!matchedOpt) {
          throw new Error(`Question ${q.id} answer "${entry.letter}" does not match available options.`);
        }
        verifiedAnswerKey[q.id] = {
          letter: matchedOpt.letter,
          correctText: matchedOpt.text,
          explanation: entry.explanation || `Correct option is ${matchedOpt.letter}.`,
        };
      }

      const res = await apiService.uploadDocxQuestions(uploadTarget, docxPreview.fileName, {
        questions: docxPreview.questions,
        answerKey: verifiedAnswerKey,
      });
      setDocxPreview(null);
      setUploadStatus(
        `Uploaded "${res.fileName}" (${res.count} questions) to ${
          uploadTarget === 'both'
            ? 'SAT Challenge & Bird Strike'
            : GAME_LABELS[uploadTarget]
        }. Students now see these questions!`
      );
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'DOCX upload failed.');
    } finally {
      setPublishingPreview(false);
    }
  };

  const handleResetBank = async (target: QuestionBankGameId) => {
    setErrorMsg(null);
    setUploadStatus(null);
    try {
      await apiService.clearDocxQuestions(target);
      setUploadStatus(`Reset ${GAME_LABELS[target]} back to default SAT question bank.`);
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Reset failed.');
    }
  };

  const updateStudentExtraMark = (studentKey: string, value: string) => {
    const num = Math.max(0, Math.round(Number(value) || 0));
    const dateScope = dateMode === 'all' ? 'ALL' : dateMode === 'today' ? getTodayLocalDateKey() : selectedDate;
    const scopedKey = `${dateScope}::${studentKey}`;
    setPerStudentExtraMap((prev) => {
      const next = { ...prev, [scopedKey]: num };
      if (num === 0) delete next[scopedKey];
      try {
        localStorage.setItem('edugames_admin_student_extra_v1', JSON.stringify(next));
      } catch {
        // ignore quota
      }
      return next;
    });
  };

  const scopedExtraForLeaderboard = useMemo(() => {
    const dateScope = dateMode === 'all' ? 'ALL' : dateMode === 'today' ? getTodayLocalDateKey() : selectedDate;
    const prefix = `${dateScope}::`;
    const result: Record<string, number> = {};
    for (const [k, v] of Object.entries(perStudentExtraMap)) {
      if (k.startsWith(prefix)) {
        result[k.slice(prefix.length)] = v;
      }
    }
    return result;
  }, [perStudentExtraMap, dateMode, selectedDate]);

  const satDefaultAutoMax = useMemo(() => {
    const qs = overview?.customQuestions?.sat_challenge?.questions;
    if (Array.isArray(qs) && qs.length > 0) {
      return qs.reduce((acc, q) => acc + Number(q.points ?? 100), 0);
    }
    return 1000;
  }, [overview]);

  const leaderboardData = useMemo(() => {
    const parsedMax = Number(maximumMarkInput);
    const parsedExtra = Math.max(0, Number(extraMarkInput) || 0);
    return buildLeaderboardSummary(
      overview?.scores ?? [],
      overview?.answers ?? [],
      {
        dateMode,
        selectedDate,
        gameFilter,
        maximumMarkOverride: Number.isFinite(parsedMax) && parsedMax > 0 ? parsedMax : null,
        extraMarkMax: parsedExtra,
        perStudentExtra: scopedExtraForLeaderboard,
        extraFilter,
        defaultAutoBaseMax: satDefaultAutoMax,
      }
    );
  }, [
    overview,
    dateMode,
    selectedDate,
    gameFilter,
    maximumMarkInput,
    extraMarkInput,
    scopedExtraForLeaderboard,
    extraFilter,
    satDefaultAutoMax,
  ]);

  const filteredLiveAssessments = useMemo(() => {
    const all = overview?.liveAssessments ?? [];
    const dateFiltered =
      dateMode === 'all'
        ? all
        : all.filter((la) => {
            const targetKey = dateMode === 'today' ? getTodayLocalDateKey() : selectedDate;
            const ts = la.finishedAt ?? la.updatedAt ?? la.startedAt;
            if (!ts) return dateMode === 'today';
            return (
              toLocalDateKey(ts) === targetKey ||
              (dateMode === 'today' && la.status !== 'finished' && la.status !== 'abandoned')
            );
          });
    return dedupeLiveAssessmentsByName(dateFiltered);
  }, [overview, dateMode, selectedDate]);

  const filteredScores = leaderboardData.filteredScores;

  const filteredAnswers = useMemo(() => {
    return leaderboardData.filteredAnswers.filter((a) => {
      if (answerFilter === 'CORRECT' && !a.isCorrect) return false;
      if (answerFilter === 'WRONG' && a.isCorrect) return false;
      return true;
    });
  }, [leaderboardData.filteredAnswers, answerFilter]);

  const groupedStudentAnswers = useMemo(
    () => groupAnswersByStudent(filteredAnswers),
    [filteredAnswers]
  );

  if (!unlocked) {
    return (
      <div className="flex-1 flex items-center justify-center p-4 bg-slate-950 text-white">
        <div className="w-full max-w-md rounded-3xl bg-slate-900 border border-slate-800 p-7 shadow-2xl space-y-5">
          <div className="flex items-center justify-between">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/20 border border-indigo-400/35 text-indigo-300 text-[10px] font-black uppercase tracking-widest">
              <ShieldCheck size={14} /> Admin Panel
            </div>
            <button
              type="button"
              onClick={onBackToDashboard}
              className="text-xs font-bold text-slate-400 hover:text-white flex items-center gap-1 cursor-pointer"
            >
              <ArrowLeft size={14} /> Back
            </button>
          </div>

          <div>
            <h2 className="text-2xl font-black uppercase tracking-tight">Instructor Access</h2>
            <p className="text-xs text-slate-400 mt-1">
              View student scores across all 6 games, verify question answers, and upload `.docx` question banks for SAT &amp; Bird Strike.
            </p>
          </div>

          <div className="space-y-3">
            <label htmlFor="admin-passcode" className="block text-[11px] font-black uppercase tracking-wider text-slate-300">
              Admin Passcode
            </label>
            <div className="flex gap-2">
              <input
                id="admin-passcode"
                type="password"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleUnlock()}
                placeholder="Enter ADMIN2026"
                className="flex-1 px-4 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm font-bold text-white focus:outline-none focus:border-indigo-400"
              />
              <button
                type="button"
                onClick={() => handleUnlock()}
                className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 font-black text-xs uppercase tracking-wider cursor-pointer flex items-center gap-1.5"
              >
                <Lock size={14} /> Unlock
              </button>
            </div>
            {authError && <p className="text-xs font-bold text-rose-400">{authError}</p>}
          </div>

          <button
            type="button"
            onClick={() => handleUnlock('ADMIN2026')}
            className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-slate-200 cursor-pointer"
          >
            Quick Admin Sign-In
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto bg-slate-950 text-white p-4 sm:p-6 font-['Plus_Jakarta_Sans','Quicksand',system-ui,sans-serif] antialiased">
      <div className="max-w-[1380px] mx-auto space-y-6">
        {/* Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900/90 border border-slate-800 rounded-2xl p-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBackToDashboard}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft size={14} /> Dashboard
            </button>
            <div>
              <h1 className="text-xl font-black uppercase tracking-tight flex items-center gap-2">
                <ShieldCheck className="text-indigo-400" size={20} /> EduGames Admin Console
              </h1>
              <p className="text-xs text-slate-400">
                Real-Time Scores ({overview?.storage === 'supabase' ? 'Supabase Live' : 'Live Sync'}) · Question Accuracy · DOCX Manager
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={loadOverview}
            disabled={loading}
            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh Data
          </button>
        </div>

        {/* Error / Success Alerts */}
        {errorMsg && (
          <div className="p-3 rounded-xl bg-rose-500/20 border border-rose-500/40 text-rose-200 text-xs font-bold">
            {errorMsg}
          </div>
        )}
        {uploadStatus && (
          <div className="p-3 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-200 text-xs font-bold">
            {uploadStatus}
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('scores')}
            className={`px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 cursor-pointer ${
              activeTab === 'scores'
                ? 'bg-indigo-600 text-white shadow-lg'
                : 'bg-slate-900 border border-slate-800 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Trophy size={15} /> Scores &amp; Top Scorers
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('answers')}
            className={`px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 cursor-pointer ${
              activeTab === 'answers'
                ? 'bg-indigo-600 text-white shadow-lg'
                : 'bg-slate-900 border border-slate-800 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <CheckCircle2 size={15} /> Question Answers ({overview?.answers.length ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('questions')}
            className={`px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 cursor-pointer ${
              activeTab === 'questions'
                ? 'bg-indigo-600 text-white shadow-lg'
                : 'bg-slate-900 border border-slate-800 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Upload size={15} /> Upload Questions (.docx)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('word_puzzle')}
            data-testid="admin-tab-word-puzzle"
            className={`px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 cursor-pointer ${
              activeTab === 'word_puzzle'
                ? 'bg-indigo-600 text-white shadow-lg'
                : 'bg-slate-900 border border-slate-800 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Puzzle size={15} /> Word Puzzle Question Manager
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('open_world_racing')}
            data-testid="admin-tab-racing"
            className={`px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 cursor-pointer ${
              activeTab === 'open_world_racing'
                ? 'bg-cyan-600 text-white shadow-lg'
                : 'bg-slate-900 border border-slate-800 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Car size={15} /> Open World Racing – Question Manager
          </button>
        </div>

        {/* TAB 1: SCORES & HIGH POINT LEADERS */}
        {activeTab === 'scores' && (
          <div className="space-y-6">
            {/* Leaderboard Date View, Maximum Mark & Extra Mark Filters */}
            <div className="rounded-2xl bg-slate-900/95 border border-slate-800 p-4 flex flex-wrap items-end justify-between gap-4">
              <div className="flex flex-wrap items-end gap-3">
                {/* Date View Filter */}
                <div className="space-y-1.5">
                  <label className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-indigo-300">
                    <Calendar size={12} /> Date View
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setDateMode('today');
                        setSelectedDate(getTodayLocalDateKey());
                      }}
                      className={`px-3 py-1.5 rounded-xl text-xs font-black uppercase tracking-wider cursor-pointer transition-colors ${
                        dateMode === 'today'
                          ? 'bg-indigo-600 text-white shadow'
                          : 'bg-slate-950 border border-slate-700 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      Today
                    </button>
                    <button
                      type="button"
                      onClick={() => setDateMode('all')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-black uppercase tracking-wider cursor-pointer transition-colors ${
                        dateMode === 'all'
                          ? 'bg-indigo-600 text-white shadow'
                          : 'bg-slate-950 border border-slate-700 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      All Dates
                    </button>
                    <input
                      type="date"
                      aria-label="Filter leaderboard by date"
                      value={selectedDate}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (!val) return;
                        setSelectedDate(val);
                        setDateMode(val === getTodayLocalDateKey() ? 'today' : 'date');
                      }}
                      className="px-2.5 py-1 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-white focus:outline-none focus:border-indigo-400"
                    />
                  </div>
                </div>

                {/* Maximum Mark (Base Max) */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="admin-max-mark"
                    className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-cyan-300"
                  >
                    <Award size={12} /> Maximum Mark
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      id="admin-max-mark"
                      type="number"
                      min={1}
                      placeholder={`Auto (${leaderboardData.baseMax})`}
                      value={maximumMarkInput}
                      onChange={(e) => setMaximumMarkInput(e.target.value)}
                      aria-label="Filter or set maximum mark"
                      className="w-28 px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-white focus:outline-none focus:border-cyan-400"
                    />
                    {maximumMarkInput && (
                      <button
                        type="button"
                        onClick={() => setMaximumMarkInput('')}
                        className="px-2 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-[10px] font-black uppercase text-slate-300 cursor-pointer"
                      >
                        Auto
                      </button>
                    )}
                  </div>
                </div>

                {/* Extra Mark */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="admin-extra-mark"
                    className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-amber-300"
                  >
                    <PlusCircle size={12} /> Extra Mark
                  </label>
                  <input
                    id="admin-extra-mark"
                    type="number"
                    min={0}
                    value={extraMarkInput}
                    onChange={(e) => setExtraMarkInput(e.target.value)}
                    aria-label="Set extra mark ceiling"
                    className="w-24 px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-white focus:outline-none focus:border-amber-400"
                  />
                </div>

                {/* Extra / Score Range Filter */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="admin-extra-filter"
                    className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-emerald-300"
                  >
                    <Filter size={12} /> Extra Filter
                  </label>
                  <select
                    id="admin-extra-filter"
                    aria-label="Filter leaderboard by extra mark or maximum"
                    value={extraFilter}
                    onChange={(e) => setExtraFilter(e.target.value as LeaderboardExtraFilter)}
                    className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-white focus:outline-none focus:border-emerald-400"
                  >
                    <option value="ALL">All Students</option>
                    <option value="WITH_EXTRA">With Extra Marks Only</option>
                    <option value="WITHIN_MAX">Within Max (&le; Base Max)</option>
                  </select>
                </div>

                {/* Game Filter */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="admin-game-scope"
                    className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-slate-400"
                  >
                    Game Scope
                  </label>
                  <select
                    id="admin-game-scope"
                    aria-label="Filter podium and scores by game"
                    value={gameFilter}
                    onChange={(e) => setGameFilter(e.target.value)}
                    className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-white"
                  >
                    <option value="ALL">All Games</option>
                    {ALL_GAME_IDS.map((gid) => (
                      <option key={gid} value={gid}>
                        {GAME_LABELS[gid]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="text-right text-[11px] text-slate-400 font-semibold">
                <div className="text-white font-black uppercase tracking-wider text-[10px]">
                  {dateMode === 'today'
                    ? `Today (${selectedDate})`
                    : dateMode === 'date'
                    ? `Date: ${selectedDate}`
                    : 'All Dates Cumulative'}
                </div>
                <div>
                  Total Max: <span className="text-cyan-300 font-bold">{leaderboardData.totalMax} pts</span>
                  {leaderboardData.extraMarkMax > 0 && (
                    <span className="text-amber-300"> ({leaderboardData.baseMax} + {leaderboardData.extraMarkMax})</span>
                  )}
                </div>
              </div>
            </div>

            {/* TOP PERFORMERS PODIUM (Reference Design) */}
            <div className="rounded-3xl bg-[#0c0d1b] border border-slate-800/90 p-5 sm:p-8 shadow-2xl space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base sm:text-lg font-black tracking-tight text-white flex items-center gap-2.5">
                  <Trophy size={18} className="text-amber-400 shrink-0" />
                  <span>Top Performers Podium</span>
                </h2>
                <p className="text-xs font-semibold text-slate-400">
                  One Consolidated Score per Student • Base Max: {leaderboardData.baseMax} Points
                  {leaderboardData.extraMarkMax > 0 ? ` • Extra Max: +${leaderboardData.extraMarkMax}` : ''}
                </p>
              </div>

              {leaderboardData.leaderboard.length === 0 ? (
                <div className="py-10 rounded-2xl border border-dashed border-slate-800 text-center space-y-2">
                  <Sparkles size={22} className="mx-auto text-indigo-400" />
                  <p className="text-sm font-bold text-slate-300">
                    No completed leaderboard scores recorded for{' '}
                    {dateMode === 'today' ? `today (${selectedDate})` : dateMode === 'date' ? selectedDate : 'this filter'}.
                  </p>
                  <p className="text-xs text-slate-500">
                    Complete any game today or switch Date View to another date / All Dates.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-3 items-end gap-3 sm:gap-8 max-w-3xl mx-auto pt-4 pb-1">
                  {([
                    { rank: 2 as const, entry: leaderboardData.podiumTop3[1] as AdminLeaderboardEntry | null },
                    { rank: 1 as const, entry: leaderboardData.podiumTop3[0] as AdminLeaderboardEntry | null },
                    { rank: 3 as const, entry: leaderboardData.podiumTop3[2] as AdminLeaderboardEntry | null },
                  ]).map(({ rank, entry }) => {
                    const isFirst = rank === 1;
                    const isSecond = rank === 2;
                    const avatarStyle = isFirst
                      ? 'w-16 h-16 sm:w-20 sm:h-20 bg-gradient-to-br from-violet-500 to-purple-600 ring-2 ring-amber-400 shadow-[0_0_24px_rgba(251,191,36,0.45)] text-xl sm:text-2xl'
                      : isSecond
                      ? 'w-14 h-14 sm:w-16 sm:h-16 bg-gradient-to-br from-teal-500 to-emerald-600 ring-2 ring-slate-200 shadow-[0_0_18px_rgba(20,184,166,0.35)] text-lg sm:text-xl'
                      : 'w-14 h-14 sm:w-16 sm:h-16 bg-gradient-to-br from-orange-600 to-amber-700 ring-2 ring-orange-400 shadow-[0_0_18px_rgba(234,88,12,0.35)] text-lg sm:text-xl';
                    const medalStyle = isFirst
                      ? 'bg-amber-400 text-slate-950'
                      : isSecond
                      ? 'bg-slate-200 text-slate-950'
                      : 'bg-amber-600 text-white';
                    const pedestalHeight = isFirst
                      ? 'h-24 sm:h-28'
                      : isSecond
                      ? 'h-16 sm:h-20'
                      : 'h-12 sm:h-16';

                    return (
                      <div key={rank} className="flex flex-col items-center min-w-0">
                        {isFirst && (
                          <Crown
                            size={20}
                            className="text-amber-400 fill-amber-400/30 mb-1.5 drop-shadow-[0_0_8px_rgba(251,191,36,0.7)]"
                          />
                        )}

                        {entry ? (
                          <>
                            <div className="relative flex items-center justify-center mb-3">
                              <div
                                className={`rounded-full flex items-center justify-center font-black text-white select-none ${avatarStyle}`}
                              >
                                {entry.initials}
                              </div>
                              <span
                                className={`absolute -bottom-1.5 w-5 h-5 rounded-full text-[10px] font-black flex items-center justify-center ring-2 ring-[#0c0d1b] ${medalStyle}`}
                              >
                                {rank}
                              </span>
                            </div>

                            <p className="text-[11px] sm:text-sm font-black text-white text-center truncate max-w-full px-1">
                              {entry.studentName}
                            </p>

                            <div className="mt-1 inline-flex items-center gap-1 px-2.5 sm:px-3 py-0.5 sm:py-1 rounded-full bg-[#1a2210] border border-lime-500/40 text-lime-300 text-[10px] sm:text-xs font-black">
                              <Zap size={11} className="text-lime-400 fill-lime-400 shrink-0" />
                              <span>{entry.cumulativeScore} pts</span>
                            </div>

                            <p className="mt-1.5 text-[10px] sm:text-[11px] font-semibold text-slate-400 text-center">
                              Base: {entry.baseScore}/{leaderboardData.totalMax} ({entry.percentage.toFixed(1)}%)
                              {entry.extraScore > 0 ? ` +${entry.extraScore}` : ''}
                            </p>
                          </>
                        ) : (
                          <>
                            <div className="w-14 h-14 rounded-full border-2 border-dashed border-slate-700 flex items-center justify-center text-xs font-bold text-slate-600 mb-3">
                              #{rank}
                            </div>
                            <p className="text-xs font-bold text-slate-600 mb-4">—</p>
                          </>
                        )}

                        <div
                          className={`mt-2 w-full max-w-[210px] ${pedestalHeight} rounded-2xl bg-gradient-to-b from-[#665ff5] to-[#4e46e5] border border-indigo-400/30 shadow-[0_8px_24px_rgba(79,70,229,0.35)] px-3 pt-2 pb-2.5 flex flex-col items-center justify-between`}
                        >
                          <span className="text-2xl sm:text-4xl font-black text-white leading-none my-auto">
                            {rank}
                          </span>
                          <div className="w-full h-1 rounded-full bg-white/20 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-white transition-all duration-500"
                              style={{
                                width: `${entry ? Math.min(100, Math.max(6, entry.percentage)) : 0}%`,
                              }}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Top Scorer Per Game */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {ALL_GAME_IDS.map((gid) => {
                const top = leaderboardData.topByGame[gid];
                return (
                  <div
                    key={gid}
                    className="p-4 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-between gap-3"
                  >
                    <div>
                      <p className="text-[10px] font-black uppercase tracking-widest text-indigo-300">
                        {GAME_LABELS[gid]} · High Point
                      </p>
                      <p className="text-base font-black text-white mt-0.5">
                        {top ? top.studentName : 'No plays yet'}
                      </p>
                    </div>
                    <div className="px-3 py-1.5 rounded-xl bg-amber-400/15 border border-amber-400/35 text-amber-300 font-black text-sm flex items-center gap-1.5">
                      <Award size={15} /> {top ? top.score : 0}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Live Assessment Progress (Real-Time) */}
            <div className="rounded-3xl bg-[#0c0d1b] border border-slate-800/90 shadow-2xl overflow-hidden">
              <div className="p-5 sm:px-6 sm:py-4 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="relative flex h-2.5 w-2.5">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-400" />
                  </span>
                  <h2 className="text-sm sm:text-base font-bold tracking-tight text-white flex items-center gap-2">
                    <Users size={16} className="text-emerald-400" /> Live Assessment Monitoring
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-[11px] font-semibold tabular-nums">
                    {filteredLiveAssessments.filter((la) => la.status === 'finished').length} Completed
                  </span>
                  <span className="px-2.5 py-1 rounded-full bg-slate-800/80 border border-slate-700/70 text-slate-300 text-[11px] font-semibold tabular-nums">
                    {filteredLiveAssessments.length} Active / Recent Students
                  </span>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-950/60 border-b border-slate-800/80 text-slate-400 uppercase text-[10px] font-bold tracking-[0.08em]">
                      <th className="py-3 pl-6 pr-4">Student</th>
                      <th className="py-3 px-4">Room / Team</th>
                      <th className="py-3 px-4">Assessment</th>
                      <th className="py-3 px-4">Progress</th>
                      <th className="py-3 px-4">Correct / Wrong</th>
                      <th className="py-3 px-4">Score / Marks</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 pl-4 pr-6 text-right">Timestamps</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {filteredLiveAssessments.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-8 text-center text-xs text-slate-500 font-medium">
                          No active or completed multiplayer assessment sessions for this date yet.
                        </td>
                      </tr>
                    ) : (
                      filteredLiveAssessments.slice(0, 60).map((la) => {
                        const progressPct = Math.min(
                          100,
                          Math.round((la.answeredCount / Math.max(1, la.totalQuestions)) * 100)
                        );
                        const isBlue = la.teamId === 'BLUE';
                        const isDone = la.status === 'finished';
                        const prettyAssessment = formatAssessmentTitle(la.assessmentName);
                        return (
                          <tr
                            key={la.key}
                            className="hover:bg-slate-800/35 transition-colors group"
                          >
                            <td className="py-3.5 pl-6 pr-4">
                              <div className="flex items-center gap-3 min-w-[165px]">
                                <div
                                  className={`w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-extrabold text-white shrink-0 ring-1 ${
                                    isBlue
                                      ? 'bg-blue-600/35 ring-blue-400/50 text-blue-100'
                                      : 'bg-orange-600/35 ring-orange-400/50 text-orange-100'
                                  }`}
                                >
                                  {getStudentInitials(la.studentName)}
                                </div>
                                <div className="min-w-0">
                                  <p className="font-semibold text-[13px] tracking-tight text-white truncate max-w-[175px]">
                                    {la.studentName}
                                  </p>
                                  <p
                                    title={la.playerId}
                                    className="text-[11px] font-medium text-slate-500 tabular-nums tracking-wide"
                                  >
                                    {formatShortPlayerId(la.playerId)}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="py-3.5 px-4 whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <span className="font-mono text-xs font-bold text-cyan-300 tabular-nums">
                                  #{la.roomCode}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold tracking-wider uppercase ${
                                    isBlue
                                      ? 'bg-blue-500/15 text-blue-300 border border-blue-500/30'
                                      : 'bg-orange-500/15 text-orange-300 border border-orange-500/30'
                                  }`}
                                >
                                  {la.teamId}
                                </span>
                              </div>
                            </td>
                            <td className="py-3.5 px-4">
                              <p
                                title={la.assessmentName}
                                className="text-xs font-medium text-slate-200 max-w-[215px] truncate"
                              >
                                {prettyAssessment}
                              </p>
                            </td>
                            <td className="py-3.5 px-4 min-w-[140px]">
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="font-bold text-white tabular-nums">
                                  Q{la.currentQuestionNumber}/{la.totalQuestions}
                                </span>
                                <span className="text-[11px] text-slate-400 tabular-nums">
                                  {progressPct}%
                                </span>
                              </div>
                              <div className="mt-1 h-1.5 w-full rounded-full bg-slate-800/90 overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all duration-300 ${
                                    isDone ? 'bg-emerald-400' : 'bg-cyan-400'
                                  }`}
                                  style={{ width: `${Math.max(4, progressPct)}%` }}
                                />
                              </div>
                              <p className="mt-1 text-[11px] text-slate-400 tabular-nums">
                                {la.answeredCount} answered · {la.remainingCount} left
                              </p>
                            </td>
                            <td className="py-3.5 px-4 whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5 text-xs tabular-nums">
                                <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 font-bold">
                                  {la.correctCount} ✓
                                </span>
                                <span className="px-2 py-0.5 rounded-md bg-rose-500/15 text-rose-300 font-bold">
                                  {la.incorrectCount} ✗
                                </span>
                              </div>
                            </td>
                            <td className="py-3.5 px-4 whitespace-nowrap tabular-nums">
                              <span className="text-[13px] font-extrabold text-amber-300">
                                {la.currentScore}
                              </span>
                              <span className="text-xs font-medium text-slate-500">
                                {' '}
                                / {la.maxMarks}
                              </span>
                            </td>
                            <td className="py-3.5 px-4 whitespace-nowrap">
                              <span
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                                  isDone
                                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                    : la.submissionStatus === 'Submitted Current'
                                    ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30'
                                    : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                                }`}
                              >
                                <span
                                  className={`w-1.5 h-1.5 rounded-full ${
                                    isDone
                                      ? 'bg-emerald-400'
                                      : la.submissionStatus === 'Submitted Current'
                                      ? 'bg-cyan-400'
                                      : 'bg-amber-400'
                                  }`}
                                />
                                {isDone ? 'Completed' : la.submissionStatus}
                              </span>
                            </td>
                            <td className="py-3.5 pl-4 pr-6 text-right text-[11px] text-slate-400 whitespace-nowrap tabular-nums">
                              <div>
                                Start: {la.startedAt ? new Date(la.startedAt).toLocaleTimeString() : '—'}
                              </div>
                              {la.finishedAt && (
                                <div className="text-emerald-300 font-medium">
                                  Done: {new Date(la.finishedAt).toLocaleTimeString()}
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Member Overall Leaderboard */}
            <div className="rounded-2xl bg-slate-900 border border-slate-800 p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-black uppercase tracking-wider flex items-center gap-2">
                  <Users size={16} className="text-cyan-400" /> Member Leaderboard
                </h2>
                <span className="text-xs text-slate-400">
                  {leaderboardData.leaderboard.length} Members Recorded
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400 uppercase text-[10px] tracking-wider">
                      <th className="py-2.5 pr-4">Rank</th>
                      <th className="py-2.5 pr-4">Member</th>
                      <th className="py-2.5 pr-4">Base Score</th>
                      <th className="py-2.5 pr-4">Extra Mark</th>
                      <th className="py-2.5 pr-4">Total Score</th>
                      <th className="py-2.5 pr-4">Highest Score</th>
                      <th className="py-2.5 pr-4">Attempts</th>
                      <th className="py-2.5">Correct Answers</th>
                    </tr>
                  </thead>
                  <tbody>
                    {leaderboardData.leaderboard.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-6 text-center text-slate-500">
                          No member scores recorded for the selected date filter yet.
                        </td>
                      </tr>
                    ) : (
                      leaderboardData.leaderboard.map((m, i) => (
                        <tr key={m.key} className="border-b border-slate-800/60 hover:bg-slate-800/30">
                          <td className="py-2.5 pr-4 font-black text-amber-300">#{i + 1}</td>
                          <td className="py-2.5 pr-4 font-bold text-white flex items-center gap-2">
                            <span className="w-6 h-6 rounded-full bg-indigo-600/40 border border-indigo-400/40 text-[10px] font-black flex items-center justify-center shrink-0">
                              {m.initials}
                            </span>
                            <span>{m.studentName}</span>
                          </td>
                          <td className="py-2.5 pr-4 font-bold text-slate-200">{m.baseScore}</td>
                          <td className="py-2.5 pr-4">
                            <input
                              type="number"
                              min={0}
                              value={m.extraScore}
                              onChange={(e) => updateStudentExtraMark(m.key, e.target.value)}
                              aria-label={`Extra marks for ${m.studentName}`}
                              className="w-16 px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 text-xs font-bold text-amber-300 focus:outline-none focus:border-amber-400"
                            />
                          </td>
                          <td className="py-2.5 pr-4 font-black text-cyan-300">
                            {m.cumulativeScore}{' '}
                            <span className="text-[10px] text-slate-400 font-semibold">
                              ({m.percentage.toFixed(1)}%)
                            </span>
                          </td>
                          <td className="py-2.5 pr-4 font-black text-emerald-300">{m.highestScore}</td>
                          <td className="py-2.5 pr-4 text-slate-300">{m.gamesPlayed}</td>
                          <td className="py-2.5 text-slate-300">
                            {m.correctAnswers} / {m.totalAnswers}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Per-Game Match Scores */}
            <div className="rounded-2xl bg-slate-900 border border-slate-800 p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-sm font-black uppercase tracking-wider">All Game Scores</h2>
                <select
                  aria-label="Filter scores by game"
                  value={gameFilter}
                  onChange={(e) => setGameFilter(e.target.value)}
                  className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-white"
                >
                  <option value="ALL">All Games</option>
                  {ALL_GAME_IDS.map((gid) => (
                    <option key={gid} value={gid}>
                      {GAME_LABELS[gid]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400 uppercase text-[10px] tracking-wider">
                      <th className="py-2 pr-4">Member</th>
                      <th className="py-2 pr-4">Team / Room</th>
                      <th className="py-2 pr-4">Game</th>
                      <th className="py-2 pr-4">Score</th>
                      <th className="py-2 pr-4">Correct</th>
                      <th className="py-2">Result</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredScores.map((s) => {
                      const roomCode =
                        s.details && typeof s.details.roomCode === 'string'
                          ? s.details.roomCode
                          : null;
                      return (
                      <tr key={s.id} className="border-b border-slate-800/60">
                        <td className="py-2 pr-4 font-bold text-white">{s.studentName}</td>
                        <td className="py-2 pr-4 text-slate-300">
                          {s.teamId ? (
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-black uppercase mr-1.5 ${
                                s.teamId === 'BLUE'
                                  ? 'bg-blue-500/20 text-blue-300'
                                  : 'bg-orange-500/20 text-orange-300'
                              }`}
                            >
                              {s.teamId}
                            </span>
                          ) : null}
                          {roomCode ? (
                            <span className="text-[10px] font-mono text-slate-400">#{roomCode}</span>
                          ) : !s.teamId ? (
                            <span className="text-slate-500">—</span>
                          ) : null}
                        </td>
                        <td className="py-2 pr-4 text-indigo-300 font-semibold">
                          {GAME_LABELS[s.gameId] || s.gameId}
                        </td>
                        <td className="py-2 pr-4 font-black text-amber-300">{s.score}</td>
                        <td className="py-2 pr-4 text-slate-300">
                          {s.correctCount !== null && s.correctCount !== undefined
                            ? `${s.correctCount}${s.totalQuestions ? `/${s.totalQuestions}` : ''}`
                            : '—'}
                        </td>
                        <td className="py-2">
                          {s.won === true ? (
                            <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-black uppercase">
                              Winner
                            </span>
                          ) : s.won === false ? (
                            <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-400 text-[10px] font-bold uppercase">
                              Played
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: QUESTION ANSWERS */}
        {activeTab === 'answers' && (
          <div className="rounded-2xl bg-slate-900 border border-slate-800 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-black uppercase tracking-wider">
                Student Question Responses
              </h2>
              <div className="flex flex-wrap gap-2">
                <select
                  aria-label="Filter answers by game"
                  value={gameFilter}
                  onChange={(e) => setGameFilter(e.target.value)}
                  className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-white"
                >
                  <option value="ALL">All Games</option>
                  {ALL_GAME_IDS.map((gid) => (
                    <option key={gid} value={gid}>
                      {GAME_LABELS[gid]}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter by correctness"
                  value={answerFilter}
                  onChange={(e) => setAnswerFilter(e.target.value as 'ALL' | 'CORRECT' | 'WRONG')}
                  className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-white"
                >
                  <option value="ALL">All Answers</option>
                  <option value="CORRECT">Correct Only</option>
                  <option value="WRONG">Incorrect Only</option>
                </select>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400 uppercase text-[10px] tracking-wider">
                    <th className="py-2.5 pr-3">Student</th>
                    <th className="py-2.5 pr-3">Games</th>
                    <th className="py-2.5 pr-3">Questions</th>
                    <th className="py-2.5 pr-3">Correct / Wrong</th>
                    <th className="py-2.5 pr-3">Total Score</th>
                    <th className="py-2.5 text-right">Details</th>
                  </tr>
                </thead>
                <tbody>
                  {groupedStudentAnswers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-slate-500">
                        No question responses match the selected filter yet.
                      </td>
                    </tr>
                  ) : (
                    groupedStudentAnswers.map((g) => {
                      const isExpanded = expandedAnswerStudent === g.key;
                      return (
                        <Fragment key={g.key}>
                          <tr
                            className="border-b border-slate-800/60 hover:bg-slate-800/30 transition-colors"
                          >
                            <td className="py-3 pr-3 font-bold text-white">
                              <div className="flex items-center gap-2.5">
                                <span className="w-7 h-7 rounded-full bg-indigo-600/35 border border-indigo-400/40 text-[10px] font-black flex items-center justify-center shrink-0">
                                  {g.initials}
                                </span>
                                <span>{g.studentName}</span>
                              </div>
                            </td>
                            <td className="py-3 pr-3 text-indigo-300 font-semibold">
                              {g.gameIds.map((gid) => GAME_LABELS[gid] || gid).join(', ')}
                            </td>
                            <td className="py-3 pr-3 font-bold text-slate-200 tabular-nums">
                              {g.totalQuestions} questions
                            </td>
                            <td className="py-3 pr-3 tabular-nums">
                              <span className="text-emerald-300 font-bold">{g.correctCount} ✓</span>
                              <span className="text-slate-500 mx-1">/</span>
                              <span className="text-rose-300 font-bold">{g.incorrectCount} ✗</span>
                            </td>
                            <td className="py-3 pr-3 font-black text-amber-300 tabular-nums">
                              {g.totalPoints} pts
                            </td>
                            <td className="py-3 text-right">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedAnswerStudent(isExpanded ? null : g.key)
                                }
                                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-bold text-cyan-300 cursor-pointer"
                              >
                                {isExpanded ? 'Hide Q&A' : 'Inspect Q&A'}
                              </button>
                            </td>
                          </tr>
                          {isExpanded && (
                            <tr key={`${g.key}-detail`} className="bg-slate-950/75 border-b border-slate-800">
                              <td colSpan={6} className="p-3">
                                <div className="overflow-x-auto rounded-xl border border-slate-800/80">
                                  <table className="w-full text-left text-[11px]">
                                    <thead>
                                      <tr className="bg-slate-900/90 text-slate-400 uppercase text-[10px] tracking-wider border-b border-slate-800">
                                        <th className="py-2 px-3">Question</th>
                                        <th className="py-2 px-3">Selected</th>
                                        <th className="py-2 px-3">Verified Answer</th>
                                        <th className="py-2 px-3">Status</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-800/50">
                                      {g.answers.map((a) => (
                                        <tr key={a.id}>
                                          <td className="py-2 px-3 text-slate-200 max-w-[360px] truncate" title={a.questionText}>
                                            Q{a.questionId}: {a.questionText}
                                          </td>
                                          <td className="py-2 px-3 font-semibold text-slate-300">
                                            {a.selectedOption}
                                            {a.selectedText ? ` (${a.selectedText})` : ''}
                                          </td>
                                          <td className="py-2 px-3 font-semibold text-emerald-300">
                                            {a.correctOption}
                                            {a.correctText ? ` (${a.correctText})` : ''}
                                          </td>
                                          <td className="py-2 px-3">
                                            {a.isCorrect ? (
                                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold">
                                                <CheckCircle2 size={11} /> Correct
                                              </span>
                                            ) : (
                                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 font-bold">
                                                <XCircle size={11} /> Incorrect
                                              </span>
                                            )}
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: UPLOAD DOCX QUESTIONS */}
        {activeTab === 'questions' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-5 rounded-2xl bg-slate-900 border border-slate-800 p-5 space-y-4">
              <h2 className="text-sm font-black uppercase tracking-wider flex items-center gap-2">
                <FileText size={16} className="text-amber-400" /> Upload DOCX Question Bank
              </h2>
              <p className="text-xs text-slate-300 leading-relaxed">
                Upload a Microsoft Word (<code>.docx</code>) file with multiple-choice questions and answer keys. Once uploaded, students in the selected game(s) will see <strong>only your uploaded questions</strong>.
              </p>

              <div className="space-y-1.5">
                <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400">
                  Target Student Game
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ['both', 'Both Games'],
                      ['sat_challenge', 'SAT Exam'],
                      ['bird_strike', 'Bird Strike'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setUploadTarget(val)}
                      className={`py-2 px-2 rounded-xl border text-[11px] font-black uppercase cursor-pointer ${
                        uploadTarget === val
                          ? 'bg-indigo-600 border-indigo-400 text-white'
                          : 'bg-slate-950 border-slate-800 text-slate-300'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="block w-full p-5 rounded-2xl border-2 border-dashed border-indigo-500/50 bg-indigo-950/20 hover:bg-indigo-950/35 text-center cursor-pointer transition-colors">
                <Upload size={24} className="mx-auto text-indigo-400 mb-2" />
                <span className="block text-xs font-black uppercase tracking-wider text-white">
                  {uploading ? 'Parsing .docx file...' : 'Choose .docx File to Upload'}
                </span>
                <span className="block text-[11px] text-slate-400 mt-1">
                  Previews A/B/C/D options + Answer keys before saving
                </span>
                <input
                  type="file"
                  accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  onChange={handleDocxUpload}
                  disabled={uploading}
                  className="hidden"
                />
              </label>

              <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5 text-[11px] text-slate-300">
                <p className="font-black uppercase tracking-wider text-amber-300 text-[10px]">
                  Expected .docx Format Example:
                </p>
                <pre className="whitespace-pre-wrap font-mono text-[11px] text-slate-300">
{`1. Solve 3x + 2 = 14. What is x?
A) 3
B) 4
C) 5
D) 6
Answer: B`}
                </pre>
              </div>
            </div>

            <div className="lg:col-span-7 space-y-4">
              {docxPreview && (
                <div
                  data-testid="docx-preview-panel"
                  className={`rounded-2xl border p-5 space-y-4 ${
                    docxPreview.hasUnresolved
                      ? 'bg-slate-900 border-rose-500/60'
                      : 'bg-slate-900 border-emerald-500/50'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[10px] font-black uppercase tracking-widest text-amber-300">
                        Preview & Verify Answer Key Before Saving
                      </p>
                      <h3 className="text-sm font-black text-white">
                        {docxPreview.fileName} ({docxPreview.count} questions)
                      </h3>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase flex items-center gap-1.5 ${
                        docxPreview.hasUnresolved
                          ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                          : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      }`}
                    >
                      {docxPreview.hasUnresolved ? (
                        <>
                          <AlertTriangle size={12} />
                          {docxPreview.unresolvedQuestionIds.length} Unresolved Key(s)
                        </>
                      ) : (
                        <>
                          <CheckCircle2 size={12} />
                          All {docxPreview.count} Keys Valid
                        </>
                      )}
                    </span>
                  </div>

                  <div className="max-h-[320px] overflow-y-auto space-y-2.5 pr-1">
                    {docxPreview.questions.map((q) => {
                      const entry = docxPreview.answerKey?.[q.id];
                      const valInfo = docxPreview.validation?.[q.id];
                      const selectedLetter = entry?.letter ?? null;
                      const isUnresolved =
                        !selectedLetter ||
                        valInfo?.status === 'missing' ||
                        valInfo?.status === 'invalid';
                      return (
                        <div
                          key={q.id}
                          data-testid={`docx-preview-q-${q.id}`}
                          className={`p-3 rounded-xl border text-xs space-y-2 ${
                            isUnresolved
                              ? 'bg-rose-950/25 border-rose-500/60'
                              : 'bg-slate-950 border-slate-800'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-bold text-white">
                              Q{q.id}. {q.question}
                            </p>
                            <span
                              data-testid={`docx-preview-ans-${q.id}`}
                              className={`px-2 py-0.5 rounded text-[10px] font-black shrink-0 ${
                                isUnresolved
                                  ? 'bg-rose-500/25 text-rose-200 border border-rose-500/50'
                                  : 'bg-emerald-500/20 text-emerald-300'
                              }`}
                            >
                              Ans: {selectedLetter ?? 'MISSING'}
                            </span>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            {q.options.map((opt) => {
                              const isSelected = selectedLetter === opt.letter;
                              return (
                                <button
                                  key={opt.letter}
                                  type="button"
                                  onClick={() => handlePreviewAnswerSelect(q.id, opt.letter)}
                                  className={`text-left px-2.5 py-1.5 rounded-lg border text-[11px] transition-colors cursor-pointer ${
                                    isSelected
                                      ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200 font-bold'
                                      : 'bg-slate-900/70 border-slate-800 text-slate-300 hover:border-slate-600'
                                  }`}
                                >
                                  {opt.letter}) {opt.text}
                                </button>
                              );
                            })}
                          </div>

                          {isUnresolved && (
                            <p className="text-[11px] font-bold text-rose-300 flex items-center gap-1">
                              <AlertTriangle size={12} />
                              {valInfo?.error ||
                                `Question ${q.id}: missing or invalid answer key. Click option A, B, C, or D above to resolve.`}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-800">
                    <button
                      type="button"
                      onClick={() => {
                        setDocxPreview(null);
                        setErrorMsg(null);
                        setUploadStatus(null);
                      }}
                      disabled={publishingPreview}
                      className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-black uppercase cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      data-testid="publish-docx-btn"
                      onClick={handlePublishDocxPreview}
                      disabled={publishingPreview || docxPreview.hasUnresolved}
                      className={`px-4 py-2 rounded-xl text-xs font-black uppercase flex items-center gap-1.5 transition-colors ${
                        docxPreview.hasUnresolved || publishingPreview
                          ? 'bg-slate-700 text-slate-400 cursor-not-allowed'
                          : 'bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer'
                      }`}
                    >
                      <CheckCircle2 size={14} />
                      {publishingPreview
                        ? 'Publishing...'
                        : docxPreview.hasUnresolved
                        ? 'Resolve Missing Keys to Publish'
                        : `Publish to ${
                            uploadTarget === 'both'
                              ? 'Both Games'
                              : GAME_LABELS[uploadTarget]
                          }`}
                    </button>
                  </div>
                </div>
              )}

              {(['sat_challenge', 'bird_strike'] as const).map((gid) => {
                const custom = overview?.customQuestions?.[gid];
                return (
                  <div
                    key={gid}
                    className="rounded-2xl bg-slate-900 border border-slate-800 p-5 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-[10px] font-black uppercase tracking-widest text-indigo-300">
                          {GAME_LABELS[gid]} Active Bank
                        </p>
                        <h3 className="text-sm font-black text-white">
                          {custom
                            ? `Custom DOCX: ${custom.fileName} (${custom.count} questions)`
                            : 'Default Built-in SAT Questions'}
                        </h3>
                      </div>
                      {custom && (
                        <button
                          type="button"
                          onClick={() => handleResetBank(gid)}
                          className="px-3 py-1.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300 hover:bg-rose-500/25 text-[11px] font-black uppercase flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 size={13} /> Reset to Default
                        </button>
                      )}
                    </div>

                    {custom && custom.questions.length > 0 && (
                      <div className="max-h-[260px] overflow-y-auto space-y-2 pr-1">
                        {custom.questions.map((q) => {
                          const rawAnsLetter = custom.answerKey?.[q.id]?.letter;
                          const displayLetter = rawAnsLetter
                            ? String(rawAnsLetter).trim().toUpperCase()
                            : null;
                          return (
                            <div
                              key={q.id}
                              data-testid={`active-bank-${gid}-q-${q.id}`}
                              className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-1"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <p className="font-bold text-white">
                                  Q{q.id}. {q.question}
                                </p>
                                <span
                                  data-testid={`active-bank-${gid}-ans-${q.id}`}
                                  className={`px-2 py-0.5 rounded text-[10px] font-black shrink-0 ${
                                    displayLetter
                                      ? 'bg-emerald-500/20 text-emerald-300'
                                      : 'bg-rose-500/20 text-rose-300'
                                  }`}
                                >
                                  Ans: {displayLetter ?? 'MISSING'}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-400">
                                {q.options.map((o) => `${o.letter}) ${o.text}`).join(' · ')}
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 4: ISOLATED WORD PUZZLE QUESTION MANAGER */}
        {activeTab === 'word_puzzle' && (
          <WordPuzzleManager passcode={passcode || 'ADMIN2026'} />
        )}

        {/* TAB 5: ISOLATED OPEN WORLD RACING QUESTION MANAGER */}
        {activeTab === 'open_world_racing' && (
          <OpenWorldRacingManager passcode={passcode || 'ADMIN2026'} />
        )}
      </div>
    </div>
  );
}

