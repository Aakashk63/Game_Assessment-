import { useState } from 'react';
import { ArrowLeft, ArrowRight, RotateCcw, RotateCw, Sparkles } from 'lucide-react';
import { CHARACTERS } from '../data/characters';
import { SPLINE_COMMUNITY_REFERENCES } from '../data/splineAssets';
import { CharacterAnimationState, CharacterId } from '../types/game';
import { Character3DCanvas } from './Character3DCanvas';

interface CharacterSelectionProps {
  studentName: string;
  initialCharacter?: CharacterId;
  onConfirm: (characterId: CharacterId) => void;
  onBack: () => void;
}

const PREVIEW_STATES: { id: CharacterAnimationState; label: string }[] = [
  { id: 'idle', label: 'Idle' },
  { id: 'walking', label: 'Walk' },
  { id: 'running', label: 'Run' },
  { id: 'jumping', label: 'Jump' },
  { id: 'thinking', label: 'Think' },
  { id: 'celebrate', label: 'Celebrate' },
];

export function CharacterSelection({
  studentName,
  initialCharacter = 'nova',
  onConfirm,
  onBack,
}: CharacterSelectionProps) {
  const [selectedId, setSelectedId] = useState<CharacterId>(initialCharacter);
  const [previewState, setPreviewState] = useState<CharacterAnimationState>('idle');
  const [rotationAngle, setRotationAngle] = useState(0);

  const activeChar = CHARACTERS.find((c) => c.id === selectedId) ?? CHARACTERS[0];

  return (
    <div className="flex-1 flex items-center justify-center p-4 sm:p-6 overflow-y-auto bg-[#0b1120] text-white">
      <div className="w-full max-w-5xl bg-slate-900 rounded-3xl shadow-2xl border border-slate-800 overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        {/* Left 3D Character Inspector */}
        <div className="lg:col-span-6 bg-gradient-to-b from-slate-950 via-[#0f172a] to-slate-950 p-6 flex flex-col justify-between relative min-h-[360px] border-b lg:border-b-0 lg:border-r border-slate-800">
          <div className="flex items-center justify-between gap-2 z-10">
            <span className="px-3 py-1 rounded-full bg-cyan-500/15 border border-cyan-400/30 text-cyan-300 text-[10px] font-black uppercase tracking-widest">
              3D Pilot Inspector
            </span>
            <span className="text-[11px] font-bold text-slate-400">
              Drag to Rotate · Eyes Track Cursor
            </span>
          </div>

          <div className="h-[260px] sm:h-[310px] w-full">
            <Character3DCanvas
              characterId={selectedId}
              variant="player"
              animationState={previewState}
              interactive
              rotationOffset={rotationAngle}
            />
          </div>

          <div className="space-y-3 z-10">
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setRotationAngle((r) => r - 0.6)}
                aria-label="Rotate character left"
                className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors cursor-pointer"
              >
                <RotateCcw size={16} />
              </button>
              <div className="flex flex-wrap justify-center gap-1.5">
                {PREVIEW_STATES.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setPreviewState(st.id)}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer ${
                      previewState === st.id
                        ? 'bg-cyan-400 text-slate-950'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setRotationAngle((r) => r + 0.6)}
                aria-label="Rotate character right"
                className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors cursor-pointer"
              >
                <RotateCw size={16} />
              </button>
            </div>
          </div>
        </div>

        {/* Right Character Picker */}
        <div className="lg:col-span-6 p-6 sm:p-8 flex flex-col justify-between gap-5">
          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-[10px] font-black uppercase tracking-[0.25em] text-cyan-400">
                Pilot: {studentName}
              </span>
              <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                Skybound Energy Race
              </span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-black text-white uppercase tracking-tight">
              Select Your Pilot
            </h2>
            <p className="text-xs sm:text-sm text-slate-400 font-semibold mt-1">
              Choose your Skybound pilot before entering the Multiplayer Battle Lobby.
            </p>
          </div>

          <div className="space-y-3">
            {CHARACTERS.map((char) => {
              const selected = char.id === selectedId;
              return (
                <button
                  key={char.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(char.id);
                    setPreviewState('celebrate');
                  }}
                  className={`w-full text-left p-4 rounded-2xl border-2 transition-all flex items-center justify-between gap-4 cursor-pointer ${
                    selected
                      ? 'border-cyan-400 bg-blue-950/50 shadow-lg'
                      : 'border-slate-800 bg-slate-950/60 hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center gap-3.5">
                    <div
                      className="w-12 h-12 rounded-xl flex items-center justify-center text-white font-black text-lg shadow"
                      style={{ backgroundColor: char.primaryColor }}
                    >
                      {char.name[0]}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-black text-white text-base uppercase">{char.name}</h3>
                        <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-md bg-slate-800 text-cyan-300 border border-slate-700">
                          {char.badgeText}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 font-semibold mt-0.5">{char.tagline}</p>
                    </div>
                  </div>
                  {selected && <Sparkles size={18} className="text-cyan-400 shrink-0" />}
                </button>
              );
            })}
          </div>

          <div className="text-[10px] text-slate-500 leading-relaxed border-t border-slate-800 pt-3">
            3D design inspired by Spline Community concepts ({SPLINE_COMMUNITY_REFERENCES[0].title} by{' '}
            {SPLINE_COMMUNITY_REFERENCES[0].creator}, {SPLINE_COMMUNITY_REFERENCES[1].title} by{' '}
            {SPLINE_COMMUNITY_REFERENCES[1].creator}).
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <button
              type="button"
              onClick={onBack}
              className="px-5 py-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-black text-xs uppercase tracking-widest flex items-center justify-center gap-2 cursor-pointer"
            >
              <ArrowLeft size={16} />
              <span>Back</span>
            </button>
            <button
              type="button"
              onClick={() => onConfirm(activeChar.id)}
              className="flex-1 py-3.5 px-6 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 hover:brightness-110 text-white font-black text-xs sm:text-sm uppercase tracking-widest shadow-xl flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <span>Enter Multiplayer Lobby · {activeChar.name}</span>
              <ArrowRight size={18} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
