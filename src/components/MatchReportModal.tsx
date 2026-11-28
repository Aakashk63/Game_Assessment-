import { Download, X } from 'lucide-react';
import { AttemptRecord, Team, TugSettings } from '../types/game';

interface MatchReportModalProps {
  attempts: AttemptRecord[];
  settings: TugSettings;
  curriculumTitle: string;
  gradeLabel?: string;
  winnerName: string;
  isDraw: boolean;
  finalScoreA: number;
  finalScoreB: number;
  onClose: () => void;
}

const escapeHtml = (val: string) =>
  val
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

export function MatchReportModal({
  attempts,
  settings,
  curriculumTitle,
  gradeLabel,
  winnerName,
  isDraw,
  finalScoreA,
  finalScoreB,
  onClose,
}: MatchReportModalProps) {
  const dateStr = new Date().toLocaleString();

  const teamStats = ([Team.TEAM_A, Team.TEAM_B] as Team[]).map((team) => {
    const teamName = team === Team.TEAM_A ? settings.teamAName : settings.teamBName;
    const rows = attempts.filter((a) => a.team === team);
    const correct = rows.filter((a) => a.isCorrect).length;
    const wrong = rows.length - correct;
    const accuracy = rows.length > 0 ? Math.round((correct / rows.length) * 100) : 0;
    return { team, teamName, correct, wrong, accuracy };
  });

  const topicMap = new Map<string, { label: string; correct: number; wrong: number }>();
  for (const a of attempts) {
    const label = a.topicLabel || a.topicId || 'General';
    const entry = topicMap.get(label) ?? { label, correct: 0, wrong: 0 };
    if (a.isCorrect) entry.correct += 1;
    else entry.wrong += 1;
    topicMap.set(label, entry);
  }
  const topicStats = Array.from(topicMap.values());

  const handlePrintPdf = () => {
    const html = `<!doctype html>
      <html>
        <head>
          <title>EduGames Match Report</title>
          <style>
            body { font-family: Arial, sans-serif; color: #0f172a; margin: 32px; }
            h1, h2 { margin: 0 0 12px; }
            h1 { color: #0369a1; }
            .meta { margin: 18px 0; display: grid; gap: 6px; }
            table { width: 100%; border-collapse: collapse; margin: 14px 0 26px; font-size: 12px; }
            th, td { border: 1px solid #cbd5e1; padding: 8px; text-align: left; }
            th { background: #e0f2fe; }
            .muted { color: #64748b; }
          </style>
        </head>
        <body>
          <h1>EduGames Match Report</h1>
          <div class="meta">
            <div><strong>Date:</strong> ${escapeHtml(dateStr)}</div>
            <div><strong>Curriculum:</strong> ${escapeHtml(curriculumTitle)}</div>
            <div><strong>Subject:</strong> ${escapeHtml(settings.subject)}</div>
            ${gradeLabel ? `<div><strong>Grade:</strong> ${escapeHtml(gradeLabel)}</div>` : ''}
            <div><strong>Result:</strong> ${escapeHtml(isDraw ? 'Draw' : `${winnerName} won`)}</div>
            <div><strong>Final Score:</strong> ${escapeHtml(settings.teamAName)} ${finalScoreA} - ${finalScoreB} ${escapeHtml(settings.teamBName)}</div>
          </div>
          <h2>Team Summary</h2>
          <table>
            <thead><tr><th>Team</th><th>Correct</th><th>Wrong</th><th>Accuracy</th></tr></thead>
            <tbody>${teamStats
              .map(
                (t) =>
                  `<tr><td>${escapeHtml(t.teamName)}</td><td>${t.correct}</td><td>${t.wrong}</td><td>${t.accuracy}%</td></tr>`
              )
              .join('')}</tbody>
          </table>
          <h2>Answer Log</h2>
          <table>
            <thead><tr><th>#</th><th>Team</th><th>Topic</th><th>Question</th><th>Selected</th><th>Correct</th><th>Result</th></tr></thead>
            <tbody>${
              attempts
                .map(
                  (a, idx) =>
                    `<tr><td>${idx + 1}</td><td>${escapeHtml(a.teamName)}</td><td>${escapeHtml(
                      a.topicLabel || 'Selected topic'
                    )}</td><td>${escapeHtml(a.question)}</td><td>${escapeHtml(a.selectedAnswer)}</td><td>${escapeHtml(
                      a.correctAnswer
                    )}</td><td>${a.isCorrect ? 'Correct' : 'Wrong'}</td></tr>`
                )
                .join('') || '<tr><td colspan="7">No attempts recorded.</td></tr>'
            }</tbody>
          </table>
          <p class="muted">Generated locally by EduGames Arena.</p>
        </body>
      </html>`;
    const win = window.open('', '_blank', 'width=1024,height=768');
    if (win) {
      win.document.write(html);
      win.document.close();
      win.focus();
      win.print();
    }
  };

  return (
    <div className="fixed inset-0 z-[260] bg-slate-950/70 backdrop-blur-md p-3 sm:p-6 overflow-y-auto">
      <div className="mx-auto w-full max-w-5xl bg-white rounded-[2rem] shadow-2xl border border-slate-200 overflow-hidden">
        <div className="p-5 sm:p-7 border-b border-slate-100 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.3em] text-blue-500">Match Feedback</p>
            <h2 className="mt-1 text-2xl sm:text-3xl font-black text-slate-900">Game Report</h2>
            <p className="mt-1 text-sm font-bold text-slate-500">
              {curriculumTitle}
              {gradeLabel ? ` · ${gradeLabel}` : ''} · {dateStr}
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handlePrintPdf}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-black uppercase tracking-widest text-white shadow-lg hover:brightness-110 cursor-pointer"
            >
              <Download size={16} />
              <span>Download PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close report"
              className="inline-flex items-center justify-center rounded-xl bg-slate-100 px-3 py-2.5 text-slate-500 hover:bg-slate-200 cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="p-5 sm:p-7 space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
            <div className="rounded-2xl bg-slate-50 p-4 border border-slate-100">
              <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Result</p>
              <p className="mt-1 text-lg font-black text-slate-900">{isDraw ? 'Draw' : `${winnerName} won`}</p>
            </div>
            {teamStats.map((t) => (
              <div key={t.team} className="rounded-2xl bg-slate-50 p-4 border border-slate-100">
                <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">{t.teamName}</p>
                <p className="mt-1 text-lg font-black text-slate-900">
                  {t.correct} correct · {t.wrong} wrong
                </p>
                <p className="text-xs font-bold text-slate-500">{t.accuracy}% accuracy</p>
              </div>
            ))}
            <div className="rounded-2xl bg-slate-50 p-4 border border-slate-100">
              <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Final Score</p>
              <p className="mt-1 text-lg font-black text-slate-900">
                {finalScoreA} - {finalScoreB}
              </p>
            </div>
          </div>

          {topicStats.length > 0 && (
            <div>
              <h3 className="text-xs font-black uppercase tracking-widest text-slate-500 mb-2">Topic Breakdown</h3>
              <div className="flex flex-wrap gap-2">
                {topicStats.map((ts) => {
                  const total = ts.correct + ts.wrong;
                  const acc = total > 0 ? Math.round((ts.correct / total) * 100) : 0;
                  return (
                    <div key={ts.label} className="px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
                      <span className="text-slate-800">{ts.label}:</span>{' '}
                      <span className="text-blue-600">{acc}%</span> ({ts.correct}/{total})
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="overflow-x-auto rounded-2xl border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase font-black">
                <tr>
                  <th className="p-3">Team</th>
                  <th className="p-3">Topic</th>
                  <th className="p-3">Question</th>
                  <th className="p-3">Selected</th>
                  <th className="p-3">Correct</th>
                  <th className="p-3">Result</th>
                </tr>
              </thead>
              <tbody>
                {attempts.map((a) => (
                  <tr key={a.id} className="border-t border-slate-100">
                    <td className="p-3 font-bold text-slate-700">{a.teamName}</td>
                    <td className="p-3 text-slate-500">{a.topicLabel || 'Selected topic'}</td>
                    <td className="p-3 font-medium text-slate-700 min-w-[200px]">{a.question}</td>
                    <td className="p-3 text-slate-600">{a.selectedAnswer}</td>
                    <td className="p-3 text-slate-600">{a.correctAnswer}</td>
                    <td className={`p-3 font-black ${a.isCorrect ? 'text-green-600' : 'text-red-600'}`}>
                      {a.isCorrect ? 'Correct' : 'Wrong'}
                    </td>
                  </tr>
                ))}
                {attempts.length === 0 && (
                  <tr>
                    <td colSpan={6} className="p-4 text-slate-500 font-bold text-center">
                      No attempts recorded.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

