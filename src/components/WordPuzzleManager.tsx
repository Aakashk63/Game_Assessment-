import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  Filter,
  Loader2,
  Plus,
  Puzzle,
  RefreshCw,
  Search,
  Shuffle,
  ToggleLeft,
  ToggleRight,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  SYSTEM_DESIGN_CATEGORIES,
  buildPuzzleBoxes,
  normalizePuzzleAnswer,
  pickSingleRevealedIndex,
  validateWordPuzzleDraft,
  validateWordPuzzleTimer,
  type SystemDesignCategory,
  type WordPuzzleDifficulty,
  type WordPuzzleQuestionAdmin,
} from '../engine/wordPuzzleEngine';
import {
  wordPuzzleService,
  type ImportWordPuzzleResponse,
  type ParsedFilePreviewResponse,
} from '../services/wordPuzzleService';

interface WordPuzzleManagerProps {
  passcode: string;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}

const SAMPLE_CSV = [
  'question,answer,category,difficulty,points',
  '"Which service converts domain names into IP addresses?","DNS","Networking","Easy",10',
  '"Which technique distributes incoming traffic across servers?","LOAD BALANCING","Load Balancing","Medium",10',
  '"Which mechanism stores frequently accessed data temporarily?","CACHING","Caching","Easy",10',
].join('\n');

export const WordPuzzleManager: React.FC<WordPuzzleManagerProps> = ({ passcode }) => {
  const [questions, setQuestions] = useState<WordPuzzleQuestionAdmin[]>([]);
  const [summary, setSummary] = useState({ total: 0, active: 0, inactive: 0 });
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [searchTerm, setSearchTerm] = useState('');

  // Add / Edit Form
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formQuestion, setFormQuestion] = useState('');
  const [formAnswer, setFormAnswer] = useState('');
  const [formCategory, setFormCategory] = useState<SystemDesignCategory>('Load Balancing');
  const [formDifficulty, setFormDifficulty] = useState<WordPuzzleDifficulty>('Medium');
  const [formPoints, setFormPoints] = useState<string>('10');
  const [formIsActive, setFormIsActive] = useState<boolean>(true);
  const [savingForm, setSavingForm] = useState(false);
  const [previewSampleSeed, setPreviewSampleSeed] = useState<number>(0);

  // Preview Modal for Existing Question
  const [previewModalItem, setPreviewModalItem] = useState<WordPuzzleQuestionAdmin | null>(null);
  const [modalRevealIdx, setModalRevealIdx] = useState<number>(0);

  // CSV / Excel Bulk Import State
  const [importFileName, setImportFileName] = useState<string>('');
  const [importPreview, setImportPreview] = useState<ParsedFilePreviewResponse | null>(null);
  const [importSummary, setImportSummary] = useState<ImportWordPuzzleResponse | null>(null);
  const [parsingFile, setParsingFile] = useState(false);
  const [importingRows, setImportingRows] = useState(false);

  // Challenge Timer Config State
  const [configuredTimer, setConfiguredTimer] = useState<number>(20);
  const [timerInput, setTimerInput] = useState<string>('20');
  const [savingTimer, setSavingTimer] = useState(false);

  const loadQuestions = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await wordPuzzleService.adminListQuestions(passcode);
      setQuestions(data.questions ?? []);
      setSummary(data.summary ?? { total: 0, active: 0, inactive: 0 });
      const activeTimer = Number(data.timerSeconds ?? 20);
      setConfiguredTimer(activeTimer);
      setTimerInput(String(activeTimer));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load Word Puzzle questions.');
    } finally {
      setLoading(false);
    }
  }, [passcode]);

  useEffect(() => {
    void loadQuestions();
  }, [loadQuestions]);

  // Live preview mask for Add/Edit form (automatically chooses 1 random clue letter)
  const formPreviewBoxes = useMemo(() => {
    const clean = normalizePuzzleAnswer(formAnswer);
    if (!clean) return [];
    const idx = pickSingleRevealedIndex(clean, () => ((previewSampleSeed % 97) + 1) / 100);
    return buildPuzzleBoxes(clean, idx);
  }, [formAnswer, previewSampleSeed]);

  const resetForm = () => {
    setEditingId(null);
    setFormQuestion('');
    setFormAnswer('');
    setFormCategory('Load Balancing');
    setFormDifficulty('Medium');
    setFormPoints('10');
    setFormIsActive(true);
  };

  const handleSaveQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);

    const check = validateWordPuzzleDraft({
      question: formQuestion,
      answer: formAnswer,
      category: formCategory,
      difficulty: formDifficulty,
      points: formPoints,
    });

    if (!check.valid || !check.normalized) {
      setErrorMsg(check.error ?? 'Invalid question data.');
      return;
    }

    setSavingForm(true);
    try {
      if (editingId === null) {
        await wordPuzzleService.adminCreateQuestion(passcode, {
          ...check.normalized,
          isActive: formIsActive,
        });
        setStatusMsg('Question added to System Design Word Puzzle bank.');
      } else {
        await wordPuzzleService.adminUpdateQuestion(passcode, editingId, {
          ...check.normalized,
          isActive: formIsActive,
        });
        setStatusMsg(`Updated Question #${editingId}.`);
      }
      resetForm();
      await loadQuestions();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save question.');
    } finally {
      setSavingForm(false);
    }
  };

  const handleEditClick = (q: WordPuzzleQuestionAdmin) => {
    setEditingId(q.id);
    setFormQuestion(q.question);
    setFormAnswer(q.answer);
    setFormCategory(q.category);
    setFormDifficulty(q.difficulty);
    setFormPoints(String(q.points));
    setFormIsActive(q.isActive);
    setStatusMsg(null);
    setErrorMsg(null);
  };

  const handleToggleActive = async (q: WordPuzzleQuestionAdmin) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await wordPuzzleService.adminToggleQuestion(passcode, q.id, !q.isActive);
      setStatusMsg(`Question #${q.id} marked ${!q.isActive ? 'Active' : 'Inactive'}.`);
      await loadQuestions();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update status.');
    }
  };

  const handleDelete = async (q: WordPuzzleQuestionAdmin) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await wordPuzzleService.adminDeleteQuestion(passcode, q.id);
      setStatusMsg(`Deleted Question #${q.id}.`);
      if (editingId === q.id) resetForm();
      await loadQuestions();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete question.');
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    setStatusMsg(null);
    setImportSummary(null);
    setImportPreview(null);
    setImportFileName(file.name);

    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.docx') && !lower.endsWith('.csv') && !lower.endsWith('.xlsx')) {
      setErrorMsg('Please select a .docx, .csv, or .xlsx file.');
      return;
    }

    setParsingFile(true);
    try {
      if (lower.endsWith('.csv')) {
        const csvText = await file.text();
        const preview = await wordPuzzleService.adminParseImportFile(passcode, {
          fileName: file.name,
          csvText,
        });
        setImportPreview(preview);
      } else {
        const base64Data = await fileToBase64(file);
        const preview = await wordPuzzleService.adminParseImportFile(passcode, {
          fileName: file.name,
          base64Data,
        });
        setImportPreview(preview);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to parse uploaded file.');
    } finally {
      setParsingFile(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!importPreview || importPreview.validRows.length === 0) return;
    setErrorMsg(null);
    setImportingRows(true);
    try {
      const result = await wordPuzzleService.adminImportQuestions(passcode, importPreview.validRows);
      const totalFailed =
        Number(result.failed || 0) +
        Math.max(0, (importPreview.failedRows?.length || 0) - (importPreview.duplicateInFileCount || 0));
      const totalDups =
        Number(result.duplicates || 0) + Number(importPreview.duplicateInFileCount || 0);
      setImportSummary({
        ...result,
        duplicates: totalDups,
        failed: totalFailed,
      });
      setStatusMsg(`Imported ${result.inserted} new Word Puzzle questions.`);
      setImportPreview(null);
      await loadQuestions();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Bulk import failed.');
    } finally {
      setImportingRows(false);
    }
  };

  const handleSaveTimer = async (overrideSeconds?: number) => {
    setErrorMsg(null);
    setStatusMsg(null);
    const targetVal = overrideSeconds !== undefined ? overrideSeconds : timerInput;
    const check = validateWordPuzzleTimer(targetVal);
    if (!check.valid || check.seconds === undefined) {
      setErrorMsg(check.error ?? 'Invalid timer seconds.');
      return;
    }

    setSavingTimer(true);
    try {
      const saved = await wordPuzzleService.adminUpdateTimer(passcode, check.seconds);
      setConfiguredTimer(saved.timerSeconds);
      setTimerInput(String(saved.timerSeconds));
      setStatusMsg(`Word Puzzle timer set to ${saved.timerSeconds} seconds per question.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save timer.');
    } finally {
      setSavingTimer(false);
    }
  };

  const handleDownloadSampleCsv = () => {
    const blob = new Blob([SAMPLE_CSV], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'word-puzzle-sample.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredQuestions = useMemo(() => {
    return questions.filter((q) => {
      if (categoryFilter !== 'ALL' && q.category !== categoryFilter) return false;
      if (statusFilter === 'ACTIVE' && !q.isActive) return false;
      if (statusFilter === 'INACTIVE' && q.isActive) return false;
      if (searchTerm.trim()) {
        const needle = searchTerm.trim().toLowerCase();
        if (
          !q.question.toLowerCase().includes(needle) &&
          !q.answer.toLowerCase().includes(needle) &&
          !q.category.toLowerCase().includes(needle)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [categoryFilter, questions, searchTerm, statusFilter]);

  return (
    <div className="space-y-6" data-testid="wp-admin-manager">
      {/* Header + Summary Cards */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
            <Puzzle size={22} />
          </div>
          <div>
            <h2 className="text-lg font-black uppercase tracking-tight text-white">
              Word Puzzle Question Manager
            </h2>
            <p className="text-xs text-slate-400">
              Isolated System Design Challenge Bank ({configuredTimer}s per question) · 18 Categories · CSV &amp; Excel Upload
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Admin Configurable Countdown Timer */}
          <div className="px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 flex items-center gap-2.5">
            <Clock size={16} className="text-indigo-400 shrink-0" />
            <div>
              <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">Timer (Sec)</p>
              <div className="flex items-center gap-1.5 mt-0.5">
                <input
                  type="number"
                  min={5}
                  max={300}
                  value={timerInput}
                  onChange={(e) => setTimerInput(e.target.value)}
                  data-testid="wp-admin-timer-input"
                  className="w-16 px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-xs font-black text-white focus:outline-none focus:border-indigo-400"
                />
                <button
                  type="button"
                  onClick={() => void handleSaveTimer()}
                  disabled={savingTimer}
                  data-testid="wp-admin-timer-save-btn"
                  className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-[11px] font-black uppercase text-white cursor-pointer disabled:opacity-50"
                >
                  {savingTimer ? '...' : 'Set'}
                </button>
                <div className="hidden sm:flex items-center gap-1 ml-1">
                  {[15, 20, 30, 45, 60].map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => void handleSaveTimer(sec)}
                      disabled={savingTimer}
                      className={`px-2 py-1 rounded-md text-[10px] font-black cursor-pointer ${
                        configuredTimer === sec
                          ? 'bg-indigo-500/30 text-indigo-200 border border-indigo-400/50'
                          : 'bg-slate-800 text-slate-400 hover:text-white'
                      }`}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="px-4 py-2 rounded-xl bg-slate-950 border border-slate-800 text-center min-w-[92px]">
            <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">Total</p>
            <p className="text-lg font-black text-white" data-testid="wp-admin-total-count">{summary.total}</p>
          </div>
          <div className="px-4 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-center min-w-[92px]">
            <p className="text-[10px] font-black uppercase tracking-wider text-emerald-300">Active</p>
            <p className="text-lg font-black text-emerald-300" data-testid="wp-admin-active-count">{summary.active}</p>
          </div>
          <div className="px-4 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-center min-w-[92px]">
            <p className="text-[10px] font-black uppercase tracking-wider text-amber-300">Inactive</p>
            <p className="text-lg font-black text-amber-300" data-testid="wp-admin-inactive-count">{summary.inactive}</p>
          </div>
          <button
            type="button"
            onClick={loadQuestions}
            disabled={loading}
            className="px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh
          </button>
        </div>
      </div>

      {/* Feedback Alerts */}
      {errorMsg && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-xs font-bold text-rose-300 flex items-center gap-2">
          <AlertTriangle size={16} /> <span>{errorMsg}</span>
        </div>
      )}
      {statusMsg && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-4 py-3 text-xs font-bold text-emerald-300 flex items-center gap-2">
          <CheckCircle2 size={16} /> <span>{statusMsg}</span>
        </div>
      )}

      {/* Two-Column Add/Edit Form + Bulk CSV/Excel Import */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Manual Add / Edit Form */}
        <form onSubmit={handleSaveQuestion} className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-black uppercase tracking-wider text-white flex items-center gap-2">
              <Plus size={16} className="text-indigo-400" />
              {editingId ? `Edit Question #${editingId}` : 'Add Word Puzzle Question'}
            </h3>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="text-xs font-bold text-slate-400 hover:text-white cursor-pointer"
              >
                Cancel Edit
              </button>
            )}
          </div>

          <div className="space-y-1.5">
            <label className="block text-[11px] font-black uppercase tracking-wider text-slate-400">
              Question Text
            </label>
            <textarea
              rows={2}
              value={formQuestion}
              onChange={(e) => setFormQuestion(e.target.value)}
              placeholder="e.g., Which component distributes incoming traffic across multiple servers?"
              data-testid="wp-form-question"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-xs font-semibold text-white focus:outline-none focus:border-indigo-400"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="block text-[11px] font-black uppercase tracking-wider text-slate-400">
                Complete Answer
              </label>
              <input
                type="text"
                value={formAnswer}
                onChange={(e) => setFormAnswer(e.target.value)}
                placeholder="e.g., LOAD BALANCING"
                data-testid="wp-form-answer"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-white uppercase focus:outline-none focus:border-indigo-400"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-black uppercase tracking-wider text-slate-400">
                System Design Topic
              </label>
              <select
                value={formCategory}
                onChange={(e) => setFormCategory(e.target.value as SystemDesignCategory)}
                data-testid="wp-form-category"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-white focus:outline-none focus:border-indigo-400"
              >
                {SYSTEM_DESIGN_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <label className="block text-[11px] font-black uppercase tracking-wider text-slate-400">
                Difficulty
              </label>
              <select
                value={formDifficulty}
                onChange={(e) => setFormDifficulty(e.target.value as WordPuzzleDifficulty)}
                data-testid="wp-form-difficulty"
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-white focus:outline-none focus:border-indigo-400"
              >
                <option value="Easy">Easy</option>
                <option value="Medium">Medium</option>
                <option value="Hard">Hard</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-black uppercase tracking-wider text-slate-400">
                Points
              </label>
              <input
                type="number"
                min={1}
                max={1000}
                value={formPoints}
                onChange={(e) => setFormPoints(e.target.value)}
                data-testid="wp-form-points"
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-white focus:outline-none focus:border-indigo-400"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-black uppercase tracking-wider text-slate-400">
                Status
              </label>
              <button
                type="button"
                onClick={() => setFormIsActive((v) => !v)}
                className={`w-full px-3 py-2 rounded-xl border text-xs font-black uppercase cursor-pointer ${
                  formIsActive
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'bg-slate-800 border-slate-700 text-slate-400'
                }`}
              >
                {formIsActive ? 'Active' : 'Inactive'}
              </button>
            </div>
          </div>

          {/* Live Single-Letter Mask Preview */}
          {formPreviewBoxes.length > 0 && (
            <div className="rounded-xl bg-slate-950 border border-slate-800 p-3.5 space-y-2" data-testid="wp-form-preview">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black uppercase tracking-wider text-indigo-300">
                  Live Student Preview (Only 1 Clue Letter Revealed)
                </span>
                <button
                  type="button"
                  onClick={() => setPreviewSampleSeed((s) => s + 17)}
                  className="text-[10px] font-bold text-slate-400 hover:text-white flex items-center gap-1 cursor-pointer"
                >
                  <Shuffle size={12} /> Reshuffle Clue
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {formPreviewBoxes.map((b) =>
                  b.isSpace ? (
                    <span key={b.index} className="w-3 text-center text-slate-600 font-bold text-xs">
                      /
                    </span>
                  ) : (
                    <span
                      key={b.index}
                      className={`w-7 h-8 rounded-lg border text-xs font-black flex items-center justify-center ${
                        b.revealed
                          ? 'bg-indigo-600 border-indigo-400 text-white'
                          : 'bg-slate-900 border-slate-700 text-slate-500'
                      }`}
                    >
                      {b.revealed ? b.char : '_'}
                    </span>
                  ),
                )}
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={savingForm}
            data-testid="wp-form-save-btn"
            className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {savingForm ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
            {editingId ? 'Save Changes' : 'Add Question'}
          </button>
        </form>

        {/* Bulk CSV / Excel Upload Manager */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-black uppercase tracking-wider text-white flex items-center gap-2">
              <FileSpreadsheet size={16} className="text-emerald-400" />
              Bulk Upload (.DOCX / CSV / Excel)
            </h3>
            <button
              type="button"
              onClick={handleDownloadSampleCsv}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-bold text-slate-200 flex items-center gap-1.5 cursor-pointer"
            >
              <Download size={13} /> Sample CSV
            </button>
          </div>

          <p className="text-xs text-slate-400">
            Upload a Microsoft Word (<code className="text-amber-300">.docx</code>) file with questions &amp; solutions, or a <code className="text-indigo-300">.csv</code> / <code className="text-indigo-300">.xlsx</code> sheet.
          </p>

          <label className="block rounded-2xl border-2 border-dashed border-slate-700 hover:border-indigo-400 bg-slate-950/60 p-5 text-center cursor-pointer transition-colors">
            <input
              type="file"
              accept=".docx,.csv,.xlsx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              onChange={handleFileChange}
              className="hidden"
              data-testid="wp-bulk-file-input"
            />
            {parsingFile ? (
              <div className="flex items-center justify-center gap-2 text-xs font-bold text-indigo-300">
                <Loader2 size={16} className="animate-spin" /> Validating {importFileName}...
              </div>
            ) : (
              <div className="space-y-1">
                <Upload className="w-6 h-6 text-indigo-400 mx-auto" />
                <p className="text-xs font-bold text-white">
                  {importFileName ? `Selected: ${importFileName}` : 'Choose .docx, .csv, or .xlsx file'}
                </p>
                <p className="text-[11px] text-slate-400">Click to upload and verify answers before importing</p>
              </div>
            )}
          </label>

          <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3.5 text-[11px] font-mono text-slate-300 space-y-1">
            <p className="font-sans font-black uppercase tracking-wider text-amber-400 text-[10px]">Expected .docx Format Example:</p>
            <p>1. Which service converts domain names into IP addresses?</p>
            <p className="text-emerald-300">Answer: DNS</p>
            <p className="text-slate-400">Category: DNS (optional)</p>
          </div>

          {/* Preview Before Confirming Import */}
          {importPreview && (
            <div className="rounded-xl bg-slate-950 border border-slate-800 p-4 space-y-3" data-testid="wp-import-preview">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-slate-200">
                  Preview: <span className="text-emerald-400">{importPreview.validRows.length} valid</span> ·{' '}
                  <span className="text-rose-400">{importPreview.failedRows.length} invalid/duplicate</span>
                </div>
                <button
                  type="button"
                  onClick={handleConfirmImport}
                  disabled={importingRows || importPreview.validRows.length === 0}
                  data-testid="wp-confirm-import-btn"
                  className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black uppercase tracking-wider cursor-pointer disabled:opacity-50"
                >
                  {importingRows ? 'Importing...' : `Import ${importPreview.validRows.length} Rows`}
                </button>
              </div>

              <div className="max-h-40 overflow-y-auto space-y-1.5 text-[11px]">
                {importPreview.validRows.slice(0, 6).map((r, i) => (
                  <div key={i} className="rounded-lg bg-slate-900 px-2.5 py-1.5 border border-slate-800 text-slate-200">
                    <span className="font-bold text-emerald-300">{r.answer}</span> · {r.category} · {r.difficulty} ({r.points} pts)
                  </div>
                ))}
                {importPreview.failedRows.map((errRow, i) => (
                  <div key={`err-${i}`} className="rounded-lg bg-rose-500/10 px-2.5 py-1.5 border border-rose-500/30 text-rose-300">
                    Row {errRow.rowNumber}: {errRow.error}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Post-Import Summary */}
          {importSummary && (
            <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3.5 text-xs space-y-1" data-testid="wp-import-summary">
              <p className="font-black text-emerald-300 uppercase tracking-wider">Import Summary</p>
              <p className="text-slate-200">
                Inserted: <strong>{importSummary.inserted}</strong> · Duplicates Skipped:{' '}
                <strong>{importSummary.duplicates}</strong> · Failed: <strong>{importSummary.failed}</strong>
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Filters & Existing Questions Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search question, answer, or topic..."
              className="w-full pl-9 pr-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs font-semibold text-white focus:outline-none focus:border-indigo-400"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Filter size={14} className="text-slate-400" />
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs font-bold text-slate-200 focus:outline-none"
            >
              <option value="ALL">All Categories (18)</option>
              {SYSTEM_DESIGN_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'INACTIVE')}
              className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs font-bold text-slate-200 focus:outline-none"
            >
              <option value="ALL">All Statuses</option>
              <option value="ACTIVE">Active Only</option>
              <option value="INACTIVE">Inactive Only</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-[10px] font-black uppercase tracking-wider text-slate-400">
                <th className="py-2.5 pr-3">ID</th>
                <th className="py-2.5 pr-3">Question</th>
                <th className="py-2.5 pr-3">Answer</th>
                <th className="py-2.5 pr-3">Category</th>
                <th className="py-2.5 pr-3">Difficulty</th>
                <th className="py-2.5 pr-3">Pts</th>
                <th className="py-2.5 pr-3">Status</th>
                <th className="py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {filteredQuestions.map((q) => (
                <tr key={q.id} className="hover:bg-slate-950/60" data-testid={`wp-admin-row-${q.id}`}>
                  <td className="py-3 pr-3 font-black text-slate-400">#{q.id}</td>
                  <td className="py-3 pr-3 text-slate-200 max-w-xs">{q.question}</td>
                  <td className="py-3 pr-3 font-black text-indigo-300">{q.answer}</td>
                  <td className="py-3 pr-3 text-slate-300">{q.category}</td>
                  <td className="py-3 pr-3 font-bold text-slate-300">{q.difficulty}</td>
                  <td className="py-3 pr-3 font-black text-amber-300">{q.points}</td>
                  <td className="py-3 pr-3">
                    <button
                      type="button"
                      onClick={() => handleToggleActive(q)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black uppercase cursor-pointer ${
                        q.isActive
                          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                          : 'bg-slate-800 text-slate-400 border border-slate-700'
                      }`}
                    >
                      {q.isActive ? <ToggleRight size={13} /> : <ToggleLeft size={13} />}
                      {q.isActive ? 'Active' : 'Inactive'}
                    </button>
                  </td>
                  <td className="py-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setPreviewModalItem(q);
                          setModalRevealIdx(pickSingleRevealedIndex(q.answer));
                        }}
                        title="Preview student view"
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                      >
                        <Eye size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleEditClick(q)}
                        title="Edit question"
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-indigo-600 text-slate-200 cursor-pointer"
                      >
                        <Edit3 size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(q)}
                        title="Delete question"
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-600 text-slate-200 cursor-pointer"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {filteredQuestions.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500 font-semibold">
                    {loading ? 'Loading questions...' : 'No Word Puzzle questions match the selected filter.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Preview Modal */}
      {previewModalItem && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black uppercase tracking-wider text-indigo-300">
                Student View Preview · #{previewModalItem.id}
              </span>
              <button
                type="button"
                onClick={() => setPreviewModalItem(null)}
                className="p-1 rounded-lg bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <p className="text-sm font-bold text-white">{previewModalItem.question}</p>
            <div className="flex flex-wrap gap-2 py-3 justify-center bg-slate-950 rounded-xl border border-slate-800">
              {buildPuzzleBoxes(previewModalItem.answer, modalRevealIdx).map((b) =>
                b.isSpace ? (
                  <span key={b.index} className="w-4 text-center text-slate-600 font-bold">
                    /
                  </span>
                ) : (
                  <span
                    key={b.index}
                    className={`w-9 h-11 rounded-xl border-2 text-sm font-black flex items-center justify-center ${
                      b.revealed
                        ? 'bg-indigo-600 border-indigo-400 text-white'
                        : 'bg-slate-900 border-slate-700 text-slate-500'
                    }`}
                  >
                    {b.revealed ? b.char : '_'}
                  </span>
                ),
              )}
            </div>
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Full Answer: <strong className="text-emerald-300">{previewModalItem.answer}</strong></span>
              <button
                type="button"
                onClick={() => setModalRevealIdx(pickSingleRevealedIndex(previewModalItem.answer))}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold flex items-center gap-1 cursor-pointer"
              >
                <Shuffle size={12} /> New Random Clue
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
