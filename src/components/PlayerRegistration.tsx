import { FormEvent, useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ArrowLeft, ArrowRight, Sparkles, UserCheck } from 'lucide-react';
import { GAME_META, validatePlayerName } from '../services/sessionService';
import { GameId } from '../types/game';

interface PlayerRegistrationProps {
  gameId: GameId;
  initialName?: string;
  onConfirm: (playerName: string) => void;
  onBack: () => void;
}

export function PlayerRegistration({
  gameId,
  initialName = '',
  onConfirm,
  onBack,
}: PlayerRegistrationProps) {
  const [name, setName] = useState(initialName);
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  const meta = GAME_META[gameId];

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced || !cardRef.current) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        cardRef.current,
        { y: 24, opacity: 0, scale: 0.97 },
        { y: 0, opacity: 1, scale: 1, duration: 0.45, ease: 'power3.out' }
      );
    });
    return () => ctx.revert();
  }, [gameId]);

  const handleChange = (value: string) => {
    setName(value);
    if (touched) {
      const check = validatePlayerName(value);
      setError(check.valid ? null : check.error ?? null);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    const check = validatePlayerName(name);
    if (!check.valid) {
      setError(check.error ?? 'Please enter a valid name.');
      return;
    }
    setError(null);
    onConfirm(check.trimmed);
  };

  return (
    <div className="flex-1 flex items-center justify-center p-4 sm:p-6 overflow-y-auto bg-gradient-to-br from-slate-100 via-blue-50/40 to-slate-100">
      <div
        ref={cardRef}
        className="w-full max-w-xl bg-white rounded-[2rem] sm:rounded-[2.75rem] shadow-[0_30px_90px_-20px_rgba(15,23,42,0.18)] border border-slate-100 overflow-hidden"
      >
        <div className={`bg-gradient-to-r ${meta.accentBg} px-6 sm:px-10 py-6 sm:py-8 text-white relative overflow-hidden`}>
          <div className="flex items-center justify-between gap-3 mb-3">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/20 backdrop-blur-md text-[10px] font-black uppercase tracking-widest border border-white/20">
              <Sparkles size={12} />
              <span>{meta.title}</span>
            </span>
            <span className="text-[10px] font-black uppercase tracking-widest bg-black/15 px-3 py-1 rounded-full">
              {meta.badge}
            </span>
          </div>
          <h2 className="text-2xl sm:text-3xl font-black uppercase tracking-tight">
            WELCOME TO THE ARENA!
          </h2>
          <p className="text-white/90 text-xs sm:text-sm font-semibold mt-1">
            Before entering the game, tell us who you are.
          </p>
        </div>

        <form onSubmit={handleSubmit} noValidate className="p-6 sm:p-10 space-y-6">
          <div>
            <label
              htmlFor="arena-player-name"
              className="block text-xs font-black uppercase tracking-[0.2em] text-slate-500 mb-2"
            >
              PLAYER NAME
            </label>
            <div className="relative">
              <UserCheck
                size={20}
                className={`absolute left-4 top-1/2 -translate-y-1/2 ${
                  error ? 'text-red-400' : 'text-slate-400'
                }`}
              />
              <input
                id="arena-player-name"
                type="text"
                autoFocus
                maxLength={60}
                value={name}
                onChange={(e) => handleChange(e.target.value)}
                onBlur={() => {
                  setTouched(true);
                  const check = validatePlayerName(name);
                  setError(check.valid ? null : check.error ?? null);
                }}
                placeholder="Enter your full name."
                aria-invalid={Boolean(error)}
                aria-describedby={error ? 'player-name-error' : undefined}
                className={`w-full pl-12 pr-4 py-4 rounded-2xl bg-slate-50 border-2 font-bold text-slate-800 text-base transition-all focus:outline-none ${
                  error
                    ? 'border-red-400 bg-red-50/40 focus:border-red-500'
                    : 'border-slate-200 focus:border-blue-500 focus:bg-white'
                }`}
              />
            </div>

            {error ? (
              <p id="player-name-error" role="alert" className="mt-2 text-xs font-bold text-red-600">
                {error}
              </p>
            ) : (
              <p className="mt-2 text-[11px] font-semibold text-slate-400">
                2–50 characters. Your name appears in the arena HUD and final score report.
              </p>
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-3 pt-1">
            <button
              type="button"
              onClick={onBack}
              className="sm:w-auto px-6 py-4 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-black text-xs uppercase tracking-widest flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <ArrowLeft size={16} />
              <span>BACK TO DASHBOARD</span>
            </button>
            <button
              type="submit"
              className={`flex-1 py-4 px-6 rounded-2xl text-white font-black text-xs sm:text-sm uppercase tracking-widest shadow-xl transition-all hover:scale-[1.01] active:scale-95 flex items-center justify-center gap-2 cursor-pointer ${meta.buttonBg}`}
            >
              <span>CONTINUE TO GAME</span>
              <ArrowRight size={18} />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

