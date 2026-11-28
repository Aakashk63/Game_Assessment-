import { ReactNode, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Atom,
  BookOpen,
  Calculator,
  Check,
  Flame,
  Globe2,
  GraduationCap,
  Languages,
  Minus,
  Play,
  Plus,
  Sparkles,
  Target,
  Users,
} from 'lucide-react';
import { CURRICULA, GRADES } from '../data/curricula';
import { CurriculumId, Difficulty, SubjectId, TugSettings } from '../types/game';

interface SelectCurriculumProps {
  onBack: () => void;
  onSelectCurriculum: (id: CurriculumId) => void;
}

export function SelectCurriculum({ onBack, onSelectCurriculum }: SelectCurriculumProps) {
  return (
    <div className="p-4 sm:p-8 max-w-7xl mx-auto flex items-center justify-center min-h-full">
      <div className="bg-white rounded-[2rem] sm:rounded-[3rem] p-6 sm:p-12 shadow-[0_30px_100px_-20px_rgba(0,0,0,0.05)] border border-slate-100 w-full relative overflow-y-auto max-h-[90vh]">
        <button
          type="button"
          onClick={onBack}
          className="mb-8 flex items-center gap-3 text-slate-400 hover:text-blue-600 font-black text-xs uppercase tracking-[0.25em] transition-all group cursor-pointer"
        >
          <ArrowLeft size={18} className="group-hover:-translate-x-1 transition-transform" />
          <span>Dashboard</span>
        </button>

        <div className="mb-10 text-center">
          <span className="text-blue-500 text-[11px] font-black uppercase tracking-[0.3em] mb-3 block">
            Learning Path
          </span>
          <h2 className="text-3xl sm:text-4xl font-bold text-slate-800 tracking-tight">Select Curriculum</h2>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 sm:gap-8">
          {CURRICULA.map((curr) => {
            const isNerdc = curr.id === 'nerdc';
            return (
              <button
                key={curr.id}
                type="button"
                onClick={() => onSelectCurriculum(curr.id)}
                className={`text-left p-7 sm:p-8 rounded-[2rem] text-white shadow-lg flex flex-col justify-between min-h-[230px] group relative overflow-hidden transition-all duration-300 cursor-pointer hover:-translate-y-1.5 hover:shadow-2xl ${
                  isNerdc ? 'bg-emerald-600' : 'bg-blue-600'
                }`}
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="w-14 h-14 rounded-2xl bg-white/20 flex items-center justify-center mb-6 shadow-inner">
                    {isNerdc ? <GraduationCap size={30} /> : <Globe2 size={30} />}
                  </div>
                  <span className="px-3 py-1 rounded-full bg-white/20 text-[10px] font-black uppercase tracking-widest">
                    {curr.badge}
                  </span>
                </div>
                <div>
                  <h3 className="text-2xl sm:text-3xl font-bold leading-tight mb-2">{curr.title}</h3>
                  <p className="text-sm text-white/85 font-semibold leading-relaxed">{curr.desc}</p>
                  <div className="mt-5 flex flex-wrap gap-2">
                    {curr.subjects.map((sub) => (
                      <span
                        key={sub.id}
                        className="px-3 py-1 rounded-full bg-white/15 text-[10px] font-black uppercase tracking-widest"
                      >
                        {sub.title}
                      </span>
                    ))}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

interface SelectGradeProps {
  onBack: () => void;
  onSelectGrade: (gradeId: string) => void;
}

export function SelectGrade({ onBack, onSelectGrade }: SelectGradeProps) {
  return (
    <div className="p-4 sm:p-8 max-w-7xl mx-auto flex items-center justify-center min-h-full">
      <div className="bg-white rounded-[2rem] sm:rounded-[3rem] p-6 sm:p-12 shadow-[0_30px_100px_-20px_rgba(0,0,0,0.05)] border border-slate-100 w-full overflow-y-auto max-h-[90vh]">
        <button
          type="button"
          onClick={onBack}
          className="mb-8 flex items-center gap-3 text-slate-400 hover:text-blue-600 font-black text-xs uppercase tracking-[0.25em] transition-all group cursor-pointer"
        >
          <ArrowLeft size={18} className="group-hover:-translate-x-1 transition-transform" />
          <span>Curriculum</span>
        </button>

        <div className="mb-10 text-center">
          <span className="text-blue-500 text-[11px] font-black uppercase tracking-[0.3em] mb-3 block">
            NERDC Curriculum
          </span>
          <h2 className="text-3xl sm:text-4xl font-bold text-slate-800 tracking-tight">Select Grade</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {GRADES.map((grade) => (
            <button
              key={grade.id}
              type="button"
              onClick={() => onSelectGrade(grade.id)}
              className="rounded-[2rem] p-6 text-left shadow-md transition-all duration-300 border-2 border-slate-200 bg-white hover:border-blue-400 hover:-translate-y-1 cursor-pointer"
            >
              <div className="flex items-center justify-between gap-3 mb-5">
                <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <GraduationCap size={24} />
                </div>
                <span className="text-[10px] font-black uppercase tracking-[0.25em] text-slate-400">
                  {grade.group.toUpperCase()}
                </span>
              </div>
              <h3 className="text-2xl font-bold text-slate-900 mb-1">{grade.label}</h3>
              <p className="text-sm text-slate-500">Aligned with {grade.group.replace('-', '/').toUpperCase()} topics.</p>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

interface SelectSubjectProps {
  curriculumId: CurriculumId;
  selectedGrade?: string;
  onBack: () => void;
  onSelectSubject: (subjectId: SubjectId) => void;
}

export function SelectSubject({ curriculumId, selectedGrade, onBack, onSelectSubject }: SelectSubjectProps) {
  const curriculum = CURRICULA.find((c) => c.id === curriculumId) ?? CURRICULA[0];
  const gradeLabel = GRADES.find((g) => g.id === selectedGrade)?.label;

  const subjectIcon = (id: SubjectId) => {
    if (id === 'math') return <Calculator size={28} />;
    if (id === 'english') return <BookOpen size={28} />;
    if (id === 'science') return <Atom size={28} />;
    return <Languages size={28} />;
  };

  const subjectColor = (id: SubjectId) => {
    if (id === 'math') return 'bg-blue-600';
    if (id === 'english') return 'bg-purple-600';
    if (id === 'science') return 'bg-emerald-600';
    return 'bg-amber-600';
  };

  return (
    <div className="p-4 sm:p-8 max-w-7xl mx-auto flex items-center justify-center min-h-full">
      <div className="bg-white rounded-[2rem] sm:rounded-[3rem] p-6 sm:p-12 shadow-[0_30px_100px_-20px_rgba(0,0,0,0.05)] border border-slate-100 w-full overflow-y-auto max-h-[90vh]">
        <button
          type="button"
          onClick={onBack}
          className="mb-8 flex items-center gap-3 text-slate-400 hover:text-blue-600 font-black text-xs uppercase tracking-[0.25em] transition-all group cursor-pointer"
        >
          <ArrowLeft size={18} className="group-hover:-translate-x-1 transition-transform" />
          <span>{selectedGrade ? 'Grades' : 'Curriculum'}</span>
        </button>

        <div className="mb-10 text-center">
          <span className="text-blue-500 text-[11px] font-black uppercase tracking-[0.3em] mb-3 block">
            {curriculum.title}
            {gradeLabel ? ` · ${gradeLabel}` : ''}
          </span>
          <h2 className="text-3xl sm:text-4xl font-bold text-slate-800 tracking-tight">Select Subject</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {curriculum.subjects.map((sub) => (
            <button
              key={sub.id}
              type="button"
              onClick={() => onSelectSubject(sub.id)}
              className={`${subjectColor(
                sub.id
              )} text-left p-6 rounded-[2rem] text-white shadow-lg hover:-translate-y-1.5 hover:shadow-2xl transition-all duration-300 flex flex-col justify-between min-h-[210px] cursor-pointer`}
            >
              <div className="w-12 h-12 rounded-2xl bg-white/20 flex items-center justify-center mb-6">
                {subjectIcon(sub.id)}
              </div>
              <div>
                <h3 className="text-xl font-bold mb-2">{sub.title}</h3>
                <p className="text-xs text-white/85 font-semibold leading-relaxed">{sub.description}</p>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

interface MatchSetupWizardProps {
  settings: TugSettings;
  onChange: (next: TugSettings) => void;
  onBack: () => void;
  onStart: (finalSettings: TugSettings) => void;
}

export function MatchSetupWizard({ settings, onChange, onBack, onStart }: MatchSetupWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const curriculum = CURRICULA.find((c) => c.id === settings.curriculumId) ?? CURRICULA[0];
  const subject = curriculum.subjects.find((s) => s.id === settings.subject) ?? curriculum.subjects[0];

  const toggleTopic = (topicId: string) => {
    const exists = settings.actions.includes(topicId);
    const nextActions = exists
      ? settings.actions.filter((id) => id !== topicId)
      : [...settings.actions, topicId];
    onChange({
      ...settings,
      actions: nextActions.length > 0 ? nextActions : [topicId],
    });
  };

  return (
    <div className="p-3 sm:p-6 max-w-5xl mx-auto flex items-center justify-center min-h-full">
      <div className="w-full max-w-[920px] bg-white rounded-[1.5rem] sm:rounded-[2.5rem] shadow-2xl p-5 sm:p-8 flex flex-col max-h-[88vh] overflow-y-auto custom-scrollbar">
        <div className="flex items-center justify-between mb-6">
          <button
            type="button"
            onClick={step === 1 ? onBack : () => setStep((s) => (s === 3 ? 2 : 1))}
            className="flex items-center gap-2 text-slate-400 hover:text-blue-600 font-black text-xs uppercase tracking-[0.2em] cursor-pointer"
          >
            <ArrowLeft size={16} />
            <span>{step === 1 ? 'Subjects' : 'Previous'}</span>
          </button>

          <div className="flex items-center gap-2">
            {[1, 2, 3].map((n) => (
              <span
                key={n}
                className={`h-2 rounded-full transition-all ${
                  step === n ? 'w-8 bg-[#0086c9]' : step > n ? 'w-4 bg-blue-300' : 'w-4 bg-slate-200'
                }`}
              />
            ))}
          </div>
        </div>

        {step === 1 && (
          <div>
            <div className="text-center mb-5">
              <h3 className="text-lg font-black text-slate-700 uppercase tracking-tight">Select Topics</h3>
              <p className="text-xs text-slate-400 font-bold uppercase tracking-widest mt-1">
                {subject.title} · Choose one or more topics
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 max-w-[820px] mx-auto">
              {subject.topics.map((topic) => {
                const active = settings.actions.includes(topic.id);
                return (
                  <button
                    key={topic.id}
                    type="button"
                    onClick={() => toggleTopic(topic.id)}
                    className={`flex items-center gap-3 p-3.5 rounded-xl border-2 transition-all cursor-pointer ${
                      active
                        ? 'bg-blue-50 border-[#0086c9] text-[#0086c9] shadow-sm'
                        : 'bg-slate-50 border-slate-100 text-slate-500 hover:border-slate-200'
                    }`}
                  >
                    <div
                      className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                        active ? 'bg-[#0086c9] text-white' : 'bg-white text-slate-300'
                      }`}
                    >
                      <Check size={14} />
                    </div>
                    <span className="text-sm font-bold text-left">{topic.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {step === 2 && (
          <div>
            <div className="text-center mb-6">
              <h3 className="text-lg font-black text-slate-700 uppercase tracking-tight">Difficulty Level</h3>
              <p className="text-xs text-slate-400 font-bold uppercase tracking-widest mt-1">
                {settings.difficulty === 'easy'
                  ? 'Age 5–6 · Starter'
                  : settings.difficulty === 'medium'
                  ? 'Age 9–10 · Intermediate'
                  : 'Teenagers · Advanced'}
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 max-w-[620px] mx-auto">
              {(
                [
                  { id: 'easy', label: 'Easy', icon: <Sparkles size={22} /> },
                  { id: 'medium', label: 'Medium', icon: <Target size={22} /> },
                  { id: 'difficult', label: 'Difficult', icon: <Flame size={22} /> },
                ] as { id: Difficulty; label: string; icon: ReactNode }[]
              ).map((lvl) => {
                const active = settings.difficulty === lvl.id;
                return (
                  <button
                    key={lvl.id}
                    type="button"
                    onClick={() => onChange({ ...settings, difficulty: lvl.id })}
                    className={`flex flex-col items-center justify-center gap-2 p-6 rounded-2xl border-2 transition-all cursor-pointer ${
                      active
                        ? 'bg-[#0086c9] border-[#0086c9] text-white shadow-lg scale-105'
                        : 'bg-slate-50 border-slate-100 text-slate-500 hover:border-slate-200'
                    }`}
                  >
                    {lvl.icon}
                    <span className="text-xs font-black uppercase tracking-widest">{lvl.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-5">
            <div className="text-center">
              <h3 className="text-lg font-black text-slate-700 uppercase tracking-tight">Match Setup</h3>
            </div>

            <div className="max-w-[620px] mx-auto">
              <p className="text-center text-xs font-black text-slate-500 uppercase tracking-widest mb-2">
                Play Against
              </p>
              <div className="grid grid-cols-2 gap-3">
                {(['human', 'computer'] as const).map((opp) => (
                  <button
                    key={opp}
                    type="button"
                    aria-pressed={settings.opponent === opp}
                    onClick={() =>
                      onChange({
                        ...settings,
                        opponent: opp,
                        teamBName: opp === 'computer' ? 'Computer' : settings.teamBName === 'Computer' ? 'Team 2' : settings.teamBName,
                      })
                    }
                    className={`rounded-xl border-2 p-3 text-xs font-black uppercase tracking-wider cursor-pointer ${
                      settings.opponent === opp
                        ? 'border-blue-500 bg-blue-50 text-blue-700'
                        : 'border-slate-100 text-slate-500'
                    }`}
                  >
                    {opp === 'human' ? 'Another Player' : 'Computer AI'}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-center gap-3 max-w-[660px] mx-auto">
              <div className="flex-1 w-full flex flex-col items-center gap-2 p-3 rounded-2xl border-2 border-blue-100 bg-blue-50/30">
                <Users size={18} className="text-blue-500" />
                <input
                  type="text"
                  value={settings.teamAName}
                  onChange={(e) => onChange({ ...settings, teamAName: e.target.value })}
                  placeholder="Team 1"
                  aria-label="Team A Name"
                  className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-center text-sm font-bold focus:outline-none focus:border-blue-400"
                />
              </div>
              <span className="text-xs font-black text-[#0086c9]">VS</span>
              <div className="flex-1 w-full flex flex-col items-center gap-2 p-3 rounded-2xl border-2 border-red-100 bg-red-50/30">
                <Users size={18} className="text-red-500" />
                <input
                  type="text"
                  disabled={settings.opponent === 'computer'}
                  value={settings.opponent === 'computer' ? 'Computer' : settings.teamBName}
                  onChange={(e) => onChange({ ...settings, teamBName: e.target.value })}
                  placeholder="Team 2"
                  aria-label="Team B Name"
                  className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-center text-sm font-bold focus:outline-none focus:border-red-400 disabled:opacity-70"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-[620px] mx-auto">
              <div className="bg-slate-50 p-4 rounded-2xl border-2 border-slate-100 text-center">
                <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-2">Winning Lead</p>
                <div className="flex items-center justify-center gap-4">
                  <button
                    type="button"
                    aria-label="Decrease winning lead"
                    onClick={() => onChange({ ...settings, targetScore: Math.max(1, settings.targetScore - 1) })}
                    className="w-8 h-8 bg-white border border-slate-200 rounded-full flex items-center justify-center text-slate-500 hover:text-blue-600 cursor-pointer"
                  >
                    <Minus size={14} />
                  </button>
                  <span className="text-2xl font-black text-slate-800 tabular-nums">{settings.targetScore}</span>
                  <button
                    type="button"
                    aria-label="Increase winning lead"
                    onClick={() => onChange({ ...settings, targetScore: Math.min(20, settings.targetScore + 1) })}
                    className="w-8 h-8 bg-white border border-slate-200 rounded-full flex items-center justify-center text-slate-500 hover:text-blue-600 cursor-pointer"
                  >
                    <Plus size={14} />
                  </button>
                </div>
                <p className="mt-2 text-[10px] text-slate-400 font-bold uppercase">
                  Win by pulling <span className="text-blue-600">{settings.targetScore}</span> ahead
                </p>
              </div>

              <div className="bg-slate-50 p-4 rounded-2xl border-2 border-slate-100 text-center">
                <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-2">Time Limit</p>
                <div className="flex items-center justify-center gap-4">
                  <button
                    type="button"
                    aria-label="Decrease time limit"
                    onClick={() => onChange({ ...settings, pullDistance: Math.max(1, settings.pullDistance - 1) })}
                    className="w-8 h-8 bg-white border border-slate-200 rounded-full flex items-center justify-center text-slate-500 hover:text-amber-600 cursor-pointer"
                  >
                    <Minus size={14} />
                  </button>
                  <span className="text-2xl font-black text-slate-800 tabular-nums">{settings.pullDistance}</span>
                  <button
                    type="button"
                    aria-label="Increase time limit"
                    onClick={() => onChange({ ...settings, pullDistance: Math.min(30, settings.pullDistance + 1) })}
                    className="w-8 h-8 bg-white border border-slate-200 rounded-full flex items-center justify-center text-slate-500 hover:text-amber-600 cursor-pointer"
                  >
                    <Plus size={14} />
                  </button>
                </div>
                <p className="mt-2 text-[10px] text-slate-400 font-bold uppercase">
                  Ends at <span className="text-amber-500">{settings.pullDistance}</span> min
                </p>
              </div>
            </div>
          </div>
        )}

        <div className="mt-8 flex justify-end">
          {step < 3 ? (
            <button
              type="button"
              onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
              className="px-8 py-3.5 bg-[#0086c9] text-white rounded-2xl font-black uppercase text-xs tracking-widest shadow-lg hover:brightness-105 flex items-center gap-2 cursor-pointer"
            >
              <span>Next</span>
              <ArrowRight size={16} />
            </button>
          ) : (
            <button
              type="button"
              onClick={() =>
                onStart({
                  ...settings,
                  teamAName: settings.teamAName.trim() || 'Team 1',
                  teamBName: settings.opponent === 'computer' ? 'Computer' : settings.teamBName.trim() || 'Team 2',
                })
              }
              className="px-8 py-3.5 bg-emerald-500 text-white rounded-2xl font-black uppercase text-xs tracking-widest shadow-lg hover:brightness-105 flex items-center gap-2 cursor-pointer"
            >
              <Play size={16} />
              <span>Start Battle</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
