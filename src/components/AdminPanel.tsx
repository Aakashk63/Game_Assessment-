import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  FileText,
  Lock,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Trophy,
  Upload,
  Users,
  XCircle,
} from 'lucide-react';
import { apiService, type AdminOverviewData } from '../services/apiService';
import type { QuestionBankGameId } from '../services/questionBankService';
import type { GameId } from '../types/game';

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
  const [passcode, setPasscode] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<'scores' | 'answers' | 'questions'>('scores');
  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [gameFilter, setGameFilter] = useState<string>('ALL');
  const [answerFilter, setAnswerFilter] = useState<'ALL' | 'CORRECT' | 'WRONG'>('ALL');

  const [uploadTarget, setUploadTarget] = useState<QuestionBankGameId | 'both'>('both');
  const [uploading, setUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);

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
      void loadOverview();
    }, 5000);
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
      } catch {
        // ignore
      }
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
      const res = await apiService.uploadDocxQuestions(uploadTarget, file.name, base64);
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
      setUploading(false);
      e.target.value = '';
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

  const filteredScores = useMemo(() => {
    if (!overview) return [];
    const list =
      gameFilter === 'ALL'
        ? overview.scores
        : overview.scores.filter((s) => s.gameId === gameFilter);
    return [...list].sort((a, b) => b.score - a.score || b.recordedAt - a.recordedAt);
  }, [overview, gameFilter]);

  const filteredAnswers = useMemo(() => {
    if (!overview) return [];
    return overview.answers.filter((a) => {
      if (gameFilter !== 'ALL' && a.gameId !== gameFilter) return false;
      if (answerFilter === 'CORRECT' && !a.isCorrect) return false;
      if (answerFilter === 'WRONG' && a.isCorrect) return false;
      return true;
    });
  }, [overview, gameFilter, answerFilter]);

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
    <div className="flex-1 overflow-y-auto bg-slate-950 text-white p-4 sm:p-6">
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
        </div>

        {/* TAB 1: SCORES & HIGH POINT LEADERS */}
        {activeTab === 'scores' && (
          <div className="space-y-6">
            {/* Top Scorer Per Game */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {ALL_GAME_IDS.map((gid) => {
                const top = overview?.topByGame?.[gid];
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
            <div className="rounded-2xl bg-slate-900 border border-slate-800 p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-black uppercase tracking-wider flex items-center gap-2">
                  <Users size={16} className="text-emerald-400" /> Live Assessment Monitoring
                </h2>
                <span className="text-xs text-slate-400">
                  {(overview?.liveAssessments ?? []).length} Active / Recent Students
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400 uppercase text-[10px] tracking-wider">
                      <th className="py-2 pr-3">Student</th>
                      <th className="py-2 pr-3">Room / Team</th>
                      <th className="py-2 pr-3">Assessment</th>
                      <th className="py-2 pr-3">Progress</th>
                      <th className="py-2 pr-3">Correct / Wrong</th>
                      <th className="py-2 pr-3">Score / Marks</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2">Timestamps</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(overview?.liveAssessments ?? []).length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-6 text-center text-slate-500">
                          No active or completed multiplayer assessment sessions yet.
                        </td>
                      </tr>
                    ) : (
                      (overview?.liveAssessments ?? []).slice(0, 60).map((la) => (
                        <tr key={la.key} className="border-b border-slate-800/60 hover:bg-slate-800/30">
                          <td className="py-2 pr-3">
                            <p className="font-bold text-white">{la.studentName}</p>
                            <p className="text-[10px] text-slate-500 font-mono truncate max-w-[130px]">
                              {la.playerId}
                            </p>
                          </td>
                          <td className="py-2 pr-3">
                            <span className="font-mono text-cyan-300 font-bold">#{la.roomCode}</span>
                            <span
                              className={`ml-1.5 px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${
                                la.teamId === 'BLUE'
                                  ? 'bg-blue-500/20 text-blue-300'
                                  : 'bg-orange-500/20 text-orange-300'
                              }`}
                            >
                              {la.teamId}
                            </span>
                          </td>
                          <td className="py-2 pr-3 text-slate-300 max-w-[160px] truncate">
                            {la.assessmentName}
                          </td>
                          <td className="py-2 pr-3">
                            <span className="font-black text-white">
                              Q{la.currentQuestionNumber}/{la.totalQuestions}
                            </span>
                            <p className="text-[10px] text-slate-400">
                              {la.answeredCount} answered · {la.remainingCount} left
                            </p>
                          </td>
                          <td className="py-2 pr-3">
                            <span className="text-emerald-300 font-bold">{la.correctCount} ✓</span>
                            <span className="text-slate-500 mx-1">/</span>
                            <span className="text-rose-300 font-bold">{la.incorrectCount} ✗</span>
                          </td>
                          <td className="py-2 pr-3 font-black text-amber-300">
                            {la.currentScore} / {la.maxMarks}
                          </td>
                          <td className="py-2 pr-3">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${
                                la.status === 'finished'
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : la.submissionStatus === 'Submitted Current'
                                  ? 'bg-cyan-500/20 text-cyan-300'
                                  : 'bg-amber-500/20 text-amber-300'
                              }`}
                            >
                              {la.status === 'finished' ? 'Completed' : la.submissionStatus}
                            </span>
                          </td>
                          <td className="py-2 text-[10px] text-slate-400 whitespace-nowrap">
                            <div>Start: {la.startedAt ? new Date(la.startedAt).toLocaleTimeString() : '—'}</div>
                            {la.finishedAt && (
                              <div className="text-emerald-300">
                                Done: {new Date(la.finishedAt).toLocaleTimeString()}
                              </div>
                            )}
                          </td>
                        </tr>
                      ))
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
                  {overview?.members.length ?? 0} Members Recorded
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400 uppercase text-[10px] tracking-wider">
                      <th className="py-2.5 pr-4">Rank</th>
                      <th className="py-2.5 pr-4">Member</th>
                      <th className="py-2.5 pr-4">Highest Score</th>
                      <th className="py-2.5 pr-4">Total Points</th>
                      <th className="py-2.5 pr-4">Games Played</th>
                      <th className="py-2.5">Correct Answers</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(overview?.members ?? []).length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-6 text-center text-slate-500">
                          No member scores recorded yet. Play any game to populate live scores.
                        </td>
                      </tr>
                    ) : (
                      (overview?.members ?? []).map((m, i) => (
                        <tr key={m.key} className="border-b border-slate-800/60 hover:bg-slate-800/30">
                          <td className="py-2.5 pr-4 font-black text-amber-300">#{i + 1}</td>
                          <td className="py-2.5 pr-4 font-bold text-white">{m.studentName}</td>
                          <td className="py-2.5 pr-4 font-black text-emerald-300">{m.highestScore}</td>
                          <td className="py-2.5 pr-4 font-bold text-cyan-300">{m.totalPoints}</td>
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
                    <th className="py-2 pr-3">Student</th>
                    <th className="py-2 pr-3">Game</th>
                    <th className="py-2 pr-3">Question</th>
                    <th className="py-2 pr-3">Selected</th>
                    <th className="py-2 pr-3">Correct</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2">Points</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAnswers.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-slate-500">
                        No question responses match the selected filter yet.
                      </td>
                    </tr>
                  ) : (
                    filteredAnswers.map((a) => (
                      <tr key={a.id} className="border-b border-slate-800/60 hover:bg-slate-800/30">
                        <td className="py-2.5 pr-3 font-bold text-white">{a.studentName}</td>
                        <td className="py-2.5 pr-3 text-indigo-300 font-semibold">
                          {GAME_LABELS[a.gameId] || a.gameId}
                        </td>
                        <td className="py-2.5 pr-3 text-slate-300 max-w-[320px] truncate" title={a.questionText}>
                          Q{a.questionId}: {a.questionText}
                        </td>
                        <td className="py-2.5 pr-3 font-bold text-slate-200">
                          {a.selectedOption}
                          {a.selectedText ? ` (${a.selectedText})` : ''}
                        </td>
                        <td className="py-2.5 pr-3 font-bold text-emerald-300">
                          {a.correctOption}
                          {a.correctText ? ` (${a.correctText})` : ''}
                        </td>
                        <td className="py-2.5 pr-3">
                          {a.isCorrect ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-black uppercase">
                              <CheckCircle2 size={12} /> Correct
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px] font-black uppercase">
                              <XCircle size={12} /> Incorrect
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 font-black text-amber-300">+{a.pointsAwarded}</td>
                      </tr>
                    ))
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
                  Supports A/B/C/D options + Answer key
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
                        {custom.questions.map((q) => (
                          <div
                            key={q.id}
                            className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-1"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <p className="font-bold text-white">
                                Q{q.id}. {q.question}
                              </p>
                              <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-black shrink-0">
                                Ans: {custom.answerKey?.[q.id]?.letter ?? '?'}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-400">
                              {q.options.map((o) => `${o.letter}) ${o.text}`).join(' · ')}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

