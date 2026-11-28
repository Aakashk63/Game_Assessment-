import { ArrowLeft, CheckCircle2, Play, Sparkles } from 'lucide-react';
import { CHARACTERS } from '../data/characters';
import { GAME_META } from '../services/sessionService';
import { CharacterId, GameId } from '../types/game';

interface GameInstructionsModalProps {
  gameId: GameId;
  studentName: string;
  characterId?: CharacterId;
  onStartGame: () => void;
  onBack: () => void;
}

export function GameInstructionsModal({
  gameId,
  studentName,
  characterId,
  onStartGame,
  onBack,
}: GameInstructionsModalProps) {
  const meta = GAME_META[gameId];
  const chosenChar = CHARACTERS.find((c) => c.id === characterId);

  return (
    <div className="flex-1 flex items-center justify-center p-4 sm:p-6 overflow-y-auto bg-slate-100">
      <div className="w-full max-w-2xl bg-white rounded-[2rem] sm:rounded-[2.75rem] shadow-2xl border border-slate-100 overflow-hidden">
        <div className={`bg-gradient-to-r ${meta.accentBg} px-6 sm:px-10 py-6 text-white`}>
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-[10px] font-black uppercase tracking-[0.2em] bg-white/20 px-3 py-1 rounded-full">
              Mission Briefing
            </span>
            <span className="text-xs font-bold bg-black/15 px-3 py-1 rounded-full">
              Player: {studentName}
            </span>
          </div>
          <h2 className="text-2xl sm:text-3xl font-black uppercase tracking-tight">{meta.title}</h2>
          <p className="text-xs sm:text-sm text-white/90 font-semibold mt-1">{meta.subtitle}</p>
        </div>

        <div className="p-6 sm:p-8 space-y-6">
          {chosenChar && (
            <div className="flex items-center gap-4 p-4 rounded-2xl bg-indigo-50/70 border border-indigo-100">
              <div
                className="w-12 h-12 rounded-2xl flex items-center justify-center text-white font-black text-lg shadow"
                style={{ backgroundColor: chosenChar.primaryColor }}
              >
                {chosenChar.name[0]}
              </div>
              <div>
                <p className="text-[10px] font-black uppercase tracking-widest text-indigo-500">
                  Selected Explorer
                </p>
                <p className="font-black text-slate-800 text-sm">
                  {chosenChar.name} — {chosenChar.role}
                </p>
              </div>
            </div>
          )}

          <div className="space-y-3">
            <h3 className="text-xs font-black uppercase tracking-[0.2em] text-slate-400 flex items-center gap-1.5">
              <Sparkles size={14} className={meta.accentText} />
              <span>How to Play</span>
            </h3>
            <ul className="space-y-2.5">
              {meta.instructions.map((rule, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-100 text-xs sm:text-sm font-semibold text-slate-700"
                >
                  <CheckCircle2 size={18} className={`${meta.accentText} shrink-0 mt-0.5`} />
                  <span>{rule}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="flex flex-col sm:flex-row gap-3 pt-2">
            <button
              type="button"
              onClick={onBack}
              className="px-6 py-4 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-black text-xs uppercase tracking-widest flex items-center justify-center gap-2 cursor-pointer"
            >
              <ArrowLeft size={16} />
              <span>Back</span>
            </button>
            <button
              type="button"
              onClick={onStartGame}
              className={`flex-1 py-4 px-6 rounded-2xl text-white font-black text-sm uppercase tracking-widest shadow-xl transition-all hover:scale-[1.01] active:scale-95 flex items-center justify-center gap-2 cursor-pointer ${meta.buttonBg}`}
            >
              <Play size={18} />
              <span>Start Game</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

