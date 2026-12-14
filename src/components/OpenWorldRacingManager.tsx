import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Car,
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  Filter,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ToggleLeft,
  ToggleRight,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { SYSTEM_DESIGN_CATEGORIES } from '../engine/wordPuzzleEngine';
import {
  validateRacingQuestionDraft,
  type RacingOptionLetter,
  type RacingQuestionAdmin,
} from '../engine/racingEngine';
import {
  racingService,
  type RacingParsedImportPreview,
} from '../services/racingService';

interface OpenWorldRacingManagerProps {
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
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
}

const SAMPLE_RACING_CSV = [
  'question,option_a,option_b,option_c,option_d,correct_answer,category,difficulty,points',
  '"Which technique distributes network traffic across multiple servers?","Caching","Load Balancing","Database Sharding","Rate Limiting","B","Load Balancing","Medium",10',
  '"Which layer caches static content geographically closer to end users?","CDN","DNS","TCP","ORM","A","CDN","Easy",10',
].join('\n');

export const OpenWorldRacingManager: React.FC<OpenWorldRacingManagerProps> = ({ passcode }) => {
  const [questions, setQuestions] = useState<RacingQuestionAdmin[]>([]);
  const [summary, setSummary] = useState({ total: 0, active: 0, inactive: 0 });
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [searchTerm, setSearchTerm] = useState('');

  // Manual Add / Edit Form
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formQuestion, setFormQuestion] = useState('');
  const [optionA, setOptionA] = useState('');
  const [optionB, setOptionB] = useState('');
  const [optionC, setOptionC] = useState('');
  const [optionD, setOptionD] = useState('');
  const [correctAnswer, setCorrectAnswer] = useState<RacingOptionLetter>('B');
  const [category, setCategory] = useState<string>('Load Balancing');
  const [difficulty, setDifficulty] = useState<'Easy' | 'Medium' | 'Hard'>('Medium');
  const [points, setPoints] = useState<string>('10');
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);

  // Preview Modal
  const [previewItem, setPreviewItem] = useState<RacingQuestionAdmin | null>(null);

  // Bulk Upload Preview & Summary
  const [importFileName, setImportFileName] = useState('');
  const [importPreview, setImportPreview] = useState<RacingParsedImportPreview | null>(null);
  const [importSummary, setImportSummary] = useState<{ inserted: number; duplicates: number; failed: number } | null>(null);
  const [parsingFile, setParsingFile] = useState(false);
  const [importing, setImporting] = useState(false);

  const loadQuestions = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await racingService.adminListQuestions(passcode);
      setQuestions(data.questions ?? []);
      setSummary(data.summary ?? { total: 0, active: 0, inactive: 0 });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load Open World Racing questions.');
    } finally {
      setLoading(false);
    }
  }, [passcode]);

  useEffect(() => {
    void loadQuestions();
  }, [loadQuestions]);

  const resetForm = () => {
    setEditingId(null);
    setFormQuestion('');
    setOptionA('');
    setOptionB('');
    setOptionC('');
    setOptionD('');
    setCorrectAnswer('B');
    setCategory('Load Balancing');
    setDifficulty('Medium');
    setPoints('10');
    setIsActive(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);

    const check = validateRacingQuestionDraft({
      question: formQuestion,
      optionA,
      optionB,
      optionC,
      optionD,
      correctAnswer,
      category,
      difficulty,
      points,
    });
    if (!check.valid || !check.normalized) {
      setErrorMsg(check.error ?? 'Invalid MCQ question data.');
      return;
    }

    setSaving(true);
    try {
      if (editingId === null) {
        await racingService.adminCreateQuestion(passcode, {
          ...check.normalized,
          isActive,
        });
        setStatusMsg('Added new question to Open World Racing bank.');
      } else {
        await racingService.adminUpdateQuestion(passcode, editingId, {
          ...check.normalized,
          isActive,
        });
        setStatusMsg(`Updated Question #${editingId}.`);
      }
      resetForm();
      await loadQuestions();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save question.');
    } finally {
      setSaving(false);
    }
  };

  const handleEditClick = (q: RacingQuestionAdmin) => {
    setEditingId(q.id);
    setFormQuestion(q.question);
    setOptionA(q.optionA);
    setOptionB(q.optionB);
    setOptionC(q.optionC);
    setOptionD(q.optionD);
    setCorrectAnswer(q.correctAnswer);
    setCategory(q.category);
    setDifficulty(q.difficulty);
    setPoints(String(q.points));
    setIsActive(q.isActive);
    setErrorMsg(null);
    setStatusMsg(null);
  };

  const handleToggle = async (q: RacingQuestionAdmin) => {
    setErrorMsg(null);
    try {
      await racingService.adminToggleQuestion(passcode, q.id, !q.isActive);
      setStatusMsg(`Question #${q.id} marked ${!q.isActive ? 'Active' : 'Inactive'}.`);
      await loadQuestions();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Status update failed.');
    }
  };

  const handleDelete = async (q: RacingQuestionAdmin) => {
    setErrorMsg(null);
    try {
      await racingService.adminDeleteQuestion(passcode, q.id);
      setStatusMsg(`Deleted Question #${q.id}.`);
      if (editingId === q.id) resetForm();
      await loadQuestions();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    setStatusMsg(null);
    setImportPreview(null);
    setImportSummary(null);
    setImportFileName(file.name);

    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.docx') && !lower.endsWith('.csv') && !lower.endsWith('.xlsx')) {
      setErrorMsg('Please upload a .docx, .csv, or .xlsx file.');
      return;
    }

    setParsingFile(true);
    try {
      if (lower.endsWith('.csv')) {
        const csvText = await file.text();
        const preview = await racingService.adminParseImportFile(passcode, { fileName: file.name, csvText });
        setImportPreview(preview);
      } else {
        const base64Data = await fileToBase64(file);
        const preview = await racingService.adminParseImportFile(passcode, { fileName: file.name, base64Data });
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
    setImporting(true);
    try {
      const res = await racingService.adminImportQuestions(passcode, importPreview.validRows);
      setImportSummary({
        inserted: Number(res.inserted || 0),
        duplicates: Number(res.duplicates || 0) + Number(importPreview.duplicateInFileCount || 0),
        failed:
          Number(res.failed || 0) +
          Math.max(0, (importPreview.failedRows?.length || 0) - (importPreview.duplicateInFileCount || 0)),
      });
      setStatusMsg(`Imported ${res.inserted} Open World Racing MCQ questions.`);
      setImportPreview(null);
      await loadQuestions();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setImporting(false);
    }
  };

  const handleDownloadSample = () => {
    const blob = new Blob([SAMPLE_RACING_CSV], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'open-world-racing-sample.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const filtered = useMemo(() => {
    return questions.filter((q) => {
      if (categoryFilter !== 'ALL' && q.category !== categoryFilter) return false;
      if (statusFilter === 'ACTIVE' && !q.isActive) return false;
      if (statusFilter === 'INACTIVE' && q.isActive) return false;
      if (searchTerm.trim()) {
        const needle = searchTerm.trim().toLowerCase();
        if (
          !q.question.toLowerCase().includes(needle) &&
          !q.category.toLowerCase().includes(needle)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [categoryFilter, questions, searchTerm, statusFilter]);

  return (
    <div className="space-y-6" data-testid="owr-admin-manager">
      {/* Header Summary Card */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-cyan-500/20 border border-cyan-400/30 flex items-center justify-center text-cyan-300">
            <Car size={22} />
          </div>
          <div>
            <h2 className="text-lg font-black uppercase tracking-tight text-white">
              Open World Racing – Question Manager
            </h2>
            <p className="text-xs text-slate-400">
              Isolated System Design 4-Option MCQ Bank · Active Checkpoints Used Across Multiplayer Sessions
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="px-4 py-2 rounded-xl bg-slate-950 border border-slate-800 text-center min-w-[88px]">
            <p className="text-[10px] font-black uppercase text-slate-400">Total</p>
            <p className="text-lg font-black text-white" data-testid="owr-admin-total-count">{summary.total}</p>
          </div>
          <div className="px-4 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-center min-w-[88px]">
            <p className="text-[10px] font-black uppercase text-emerald-300">Active</p>
            <p className="text-lg font-black text-emerald-300" data-testid="owr-admin-active-count">{summary.active}</p>
          </div>
          <div className="px-4 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-center min-w-[88px]">
            <p className="text-[10px] font-black uppercase text-amber-300">Inactive</p>
            <p className="text-lg font-black text-amber-300">{summary.inactive}</p>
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

      {/* Manual MCQ Form + CSV/Excel Import */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form onSubmit={handleSave} className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3.5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-black uppercase tracking-wider text-white flex items-center gap-2">
              <Plus size={16} className="text-cyan-400" />
              {editingId ? `Edit Racing MCQ #${editingId}` : 'Add Racing Question (MCQ)'}
            </h3>
            {editingId && (
              <button type="button" onClick={resetForm} className="text-xs font-bold text-slate-400 hover:text-white cursor-pointer">
                Cancel Edit
              </button>
            )}
          </div>

          <div>
            <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Question Prompt</label>
            <textarea
              rows={2}
              value={formQuestion}
              onChange={(e) => setFormQuestion(e.target.value)}
              placeholder="e.g., Which technique distributes network traffic across multiple servers?"
              data-testid="owr-form-question"
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs font-semibold text-white"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Option A</label>
              <input value={optionA} onChange={(e) => setOptionA(e.target.value)} data-testid="owr-form-a" className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white" />
            </div>
            <div>
              <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Option B</label>
              <input value={optionB} onChange={(e) => setOptionB(e.target.value)} data-testid="owr-form-b" className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white" />
            </div>
            <div>
              <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Option C</label>
              <input value={optionC} onChange={(e) => setOptionC(e.target.value)} data-testid="owr-form-c" className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white" />
            </div>
            <div>
              <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Option D</label>
              <input value={optionD} onChange={(e) => setOptionD(e.target.value)} data-testid="owr-form-d" className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white" />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div>
              <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Correct</label>
              <select
                value={correctAnswer}
                onChange={(e) => setCorrectAnswer(e.target.value as RacingOptionLetter)}
                data-testid="owr-form-correct"
                className="w-full px-2.5 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs font-black text-emerald-300"
              >
                <option value="A">A</option>
                <option value="B">B</option>
                <option value="C">C</option>
                <option value="D">D</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Difficulty</label>
              <select
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as 'Easy' | 'Medium' | 'Hard')}
                className="w-full px-2.5 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-white"
              >
                <option value="Easy">Easy</option>
                <option value="Medium">Medium</option>
                <option value="Hard">Hard</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Points</label>
              <input
                type="number"
                min={1}
                max={1000}
                value={points}
                onChange={(e) => setPoints(e.target.value)}
                className="w-full px-2.5 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-white"
              />
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Status</label>
              <button
                type="button"
                onClick={() => setIsActive((v) => !v)}
                className={`w-full px-2.5 py-2 rounded-xl border text-xs font-black uppercase cursor-pointer ${
                  isActive ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300' : 'bg-slate-800 border-slate-700 text-slate-400'
                }`}
              >
                {isActive ? 'Active' : 'Inactive'}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">System Design Topic</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-white"
            >
              {SYSTEM_DESIGN_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </div>

          <button
            type="submit"
            disabled={saving}
            data-testid="owr-form-save-btn"
            className="w-full py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
            {editingId ? 'Save Changes' : 'Add Question'}
          </button>
        </form>

        {/* Bulk Upload Panel */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-black uppercase tracking-wider text-white flex items-center gap-2">
              <FileSpreadsheet size={16} className="text-emerald-400" />
              Bulk Upload (.DOCX / CSV / Excel)
            </h3>
            <button
              type="button"
              onClick={handleDownloadSample}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-bold text-slate-200 flex items-center gap-1.5 cursor-pointer"
            >
              <Download size={13} /> Sample CSV
            </button>
          </div>

          <p className="text-xs text-slate-400">
            Upload a Microsoft Word (<code className="text-amber-300">.docx</code>) file with MCQ questions &amp; answer keys, or a <code className="text-cyan-300">.csv</code> / <code className="text-cyan-300">.xlsx</code> sheet.
          </p>

          <label className="block rounded-2xl border-2 border-dashed border-slate-700 hover:border-cyan-400 bg-slate-950/60 p-6 text-center cursor-pointer">
            <input type="file" accept=".docx,.csv,.xlsx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={handleFileChange} className="hidden" data-testid="owr-bulk-file-input" />
            {parsingFile ? (
              <div className="flex items-center justify-center gap-2 text-xs font-bold text-cyan-300">
                <Loader2 size={16} className="animate-spin" /> Validating {importFileName}...
              </div>
            ) : (
              <div className="space-y-1">
                <Upload className="w-6 h-6 text-cyan-400 mx-auto" />
                <p className="text-xs font-bold text-white">
                  {importFileName ? `Selected: ${importFileName}` : 'Choose .docx, .csv, or .xlsx file'}
                </p>
                <p className="text-[11px] text-slate-400">Answers are verified strictly against your document before importing</p>
              </div>
            )}
          </label>

          <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3.5 text-[11px] font-mono text-slate-300 space-y-1">
            <p className="font-sans font-black uppercase tracking-wider text-amber-400 text-[10px]">Expected .docx Format Example:</p>
            <p>1. Which component distributes incoming network traffic across multiple servers?</p>
            <p>A) Database &nbsp; B) Load Balancer &nbsp; C) CDN &nbsp; D) API</p>
            <p className="text-emerald-300">Answer: B</p>
          </div>

          {importPreview && (
            <div className="rounded-xl bg-slate-950 border border-slate-800 p-4 space-y-3" data-testid="owr-import-preview">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-200">
                  Preview: <span className="text-emerald-400">{importPreview.validRows.length} valid</span> ·{' '}
                  <span className="text-rose-400">{importPreview.failedRows.length} invalid/dup</span>
                </span>
                <button
                  type="button"
                  onClick={handleConfirmImport}
                  disabled={importing || importPreview.validRows.length === 0}
                  data-testid="owr-confirm-import-btn"
                  className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black uppercase cursor-pointer disabled:opacity-50"
                >
                  {importing ? 'Importing...' : `Import ${importPreview.validRows.length} Rows`}
                </button>
              </div>
              <div className="max-h-36 overflow-y-auto space-y-1.5 text-[11px]">
                {importPreview.validRows.slice(0, 6).map((r, idx) => (
                  <div key={idx} className="rounded-lg bg-slate-900 px-2.5 py-1.5 border border-slate-800 text-slate-200">
                    [{r.correctAnswer}] {r.question.slice(0, 65)}... ({r.category})
                  </div>
                ))}
                {importPreview.failedRows.map((err, idx) => (
                  <div key={idx} className="rounded-lg bg-rose-500/10 px-2.5 py-1.5 border border-rose-500/30 text-rose-300">
                    Row {err.rowNumber}: {err.error}
                  </div>
                ))}
              </div>
            </div>
          )}

          {importSummary && (
            <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3.5 text-xs" data-testid="owr-import-summary">
              Inserted: <strong>{importSummary.inserted}</strong> · Duplicates: <strong>{importSummary.duplicates}</strong> · Failed: <strong>{importSummary.failed}</strong>
            </div>
          )}
        </div>
      </div>

      {/* Questions List */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search question prompt or topic..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
            />
          </div>
          <div className="flex items-center gap-2">
            <Filter size={14} className="text-slate-400" />
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs font-bold text-slate-200"
            >
              <option value="ALL">All Categories</option>
              {SYSTEM_DESIGN_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'INACTIVE')}
              className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs font-bold text-slate-200"
            >
              <option value="ALL">All</option>
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-[10px] font-black uppercase text-slate-400">
                <th className="py-2 pr-3">ID</th>
                <th className="py-2 pr-3">Question</th>
                <th className="py-2 pr-3">Correct</th>
                <th className="py-2 pr-3">Topic</th>
                <th className="py-2 pr-3">Difficulty</th>
                <th className="py-2 pr-3">Pts</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filtered.map((q) => (
                <tr key={q.id} className="hover:bg-slate-950/60" data-testid={`owr-admin-row-${q.id}`}>
                  <td className="py-2.5 pr-3 font-black text-slate-400">#{q.id}</td>
                  <td className="py-2.5 pr-3 text-slate-200 max-w-md">{q.question}</td>
                  <td className="py-2.5 pr-3 font-black text-emerald-300">{q.correctAnswer}</td>
                  <td className="py-2.5 pr-3 text-slate-300">{q.category}</td>
                  <td className="py-2.5 pr-3 font-bold text-slate-300">{q.difficulty}</td>
                  <td className="py-2.5 pr-3 font-black text-amber-300">{q.points}</td>
                  <td className="py-2.5 pr-3">
                    <button
                      type="button"
                      onClick={() => void handleToggle(q)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black uppercase cursor-pointer ${
                        q.isActive ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30' : 'bg-slate-800 text-slate-400 border border-slate-700'
                      }`}
                    >
                      {q.isActive ? <ToggleRight size={13} /> : <ToggleLeft size={13} />}
                      {q.isActive ? 'Active' : 'Inactive'}
                    </button>
                  </td>
                  <td className="py-2.5 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      <button type="button" onClick={() => setPreviewItem(q)} className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer" title="Preview">
                        <Eye size={13} />
                      </button>
                      <button type="button" onClick={() => handleEditClick(q)} className="p-1.5 rounded-lg bg-slate-800 hover:bg-cyan-600 text-slate-200 cursor-pointer" title="Edit">
                        <Edit3 size={13} />
                      </button>
                      <button type="button" onClick={() => void handleDelete(q)} className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-600 text-slate-200 cursor-pointer" title="Delete">
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Preview Modal */}
      {previewItem && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black uppercase text-cyan-300">Checkpoint Question Preview · #{previewItem.id}</span>
              <button type="button" onClick={() => setPreviewItem(null)} className="p-1 rounded-lg bg-slate-800 text-slate-400 hover:text-white cursor-pointer">
                <X size={16} />
              </button>
            </div>
            <p className="text-base font-bold text-white">{previewItem.question}</p>
            <div className="grid grid-cols-1 gap-2 text-xs">
              {(['A', 'B', 'C', 'D'] as const).map((L) => {
                const txt = L === 'A' ? previewItem.optionA : L === 'B' ? previewItem.optionB : L === 'C' ? previewItem.optionC : previewItem.optionD;
                return (
                  <div
                    key={L}
                    className={`p-3 rounded-xl border ${
                      L === previewItem.correctAnswer ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200 font-bold' : 'bg-slate-950 border-slate-800 text-slate-300'
                    }`}
                  >
                    <strong>{L}.</strong> {txt}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
