import { Brain, Compass, Crosshair, Globe, Sparkles, Zap } from 'lucide-react';

interface DashboardProps {
  onSelectTugOfWar: () => void;
  onSelectOnlineTugOfWar: () => void;
  onSelectMemoryArena: () => void;
  onSelectColorBurst: () => void;
  onSelectSatChallenge: () => void;
  onSelectBirdStrike: () => void;
}

export function Dashboard({
  onSelectTugOfWar,
  onSelectOnlineTugOfWar,
  onSelectMemoryArena,
  onSelectColorBurst,
  onSelectSatChallenge,
  onSelectBirdStrike,
}: DashboardProps) {
  const cardBase =
    'group relative min-h-[210px] sm:h-[290px] rounded-[2rem] overflow-hidden shadow-xl cursor-pointer hover:-translate-y-2 hover:shadow-2xl transition-all duration-500 border-4 border-white flex flex-col items-center justify-center text-center p-6';

  return (
    <div className="p-4 sm:p-6 md:p-8 max-w-full mx-auto w-full flex flex-col items-center justify-start min-h-full pb-20 overflow-y-auto">
      <div className="mb-6 md:mb-10 text-center max-w-2xl px-4 shrink-0">
        <div className="inline-flex items-center gap-2 px-3 py-1 bg-blue-50 text-blue-600 rounded-full text-[10px] font-black uppercase tracking-[0.2em] mb-4 border border-blue-100">
          <Sparkles size={12} />
          <span>Arena 1.9.3</span>
        </div>
        <h1 className="text-3xl sm:text-4xl md:text-5xl font-black text-slate-800 mb-2 uppercase tracking-tighter">
          Games Dashboard
        </h1>
        <p className="text-slate-400 text-xs sm:text-sm font-medium leading-relaxed">
          Level up your skills through interactive play!
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4 md:gap-5 w-full max-w-[1620px] px-4">
        <button
          type="button"
          onClick={onSelectTugOfWar}
          className={`${cardBase} bg-slate-900 text-white justify-end p-0`}
        >
          <img
            src="/tug-of-war-cover.jpg"
            alt="Tug of War Team Challenge Cover"
            className="absolute inset-0 w-full h-full object-cover object-center group-hover:scale-105 transition-transform duration-500"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/25 to-transparent" />
          <div className="absolute top-4 left-4 bg-white/20 backdrop-blur-md px-3 py-1 rounded-full border border-white/20 z-10">
            <span className="text-[9px] font-black text-white uppercase tracking-widest">Multiplayer</span>
          </div>
          <div className="relative z-10 w-full p-5 pt-8 text-center">
            <h3 className="text-lg md:text-xl font-black tracking-tight uppercase drop-shadow">Tug of War</h3>
            <p className="mt-1 text-white/90 text-[10px] font-bold uppercase tracking-wide drop-shadow">
              Academic Battle
            </p>
          </div>
        </button>

        <button type="button" onClick={onSelectOnlineTugOfWar} className={`${cardBase} bg-sky-600 text-white`}>
          <div className="absolute top-4 left-4 bg-white/20 backdrop-blur-md px-3 py-1 rounded-full border border-white/20">
            <span className="text-[9px] font-black text-white uppercase tracking-widest">Online</span>
          </div>
          <div className="w-16 h-16 bg-white/20 rounded-2xl flex items-center justify-center mb-4 border border-white/10 shadow-inner group-hover:scale-110 transition-transform">
            <Globe size={32} />
          </div>
          <h3 className="text-lg md:text-xl font-black tracking-tight uppercase">Online Tug</h3>
          <p className="mt-1.5 text-white/85 text-[10px] font-bold uppercase tracking-wide">Room Code Battle</p>
        </button>

        <button type="button" onClick={onSelectMemoryArena} className={`${cardBase} bg-purple-500 text-white`}>
          <div className="absolute top-4 left-4 bg-white/20 backdrop-blur-md px-3 py-1 rounded-full border border-white/20">
            <span className="text-[9px] font-black text-white uppercase tracking-widest">Solo Focus</span>
          </div>
          <div className="w-16 h-16 bg-white/20 rounded-2xl flex items-center justify-center mb-4 border border-white/10 shadow-inner group-hover:scale-110 transition-transform">
            <Brain size={32} />
          </div>
          <h3 className="text-lg md:text-xl font-black tracking-tight uppercase">Memory Arena</h3>
          <p className="mt-1.5 text-white/85 text-[10px] font-bold uppercase tracking-wide">Brain Training</p>
        </button>

        <button type="button" onClick={onSelectColorBurst} className={`${cardBase} bg-orange-500 text-white`}>
          <div className="absolute top-4 left-4 bg-white/20 backdrop-blur-md px-3 py-1 rounded-full border border-white/20">
            <span className="text-[9px] font-black text-white uppercase tracking-widest">Rapid Response</span>
          </div>
          <div className="w-16 h-16 bg-white/20 rounded-2xl flex items-center justify-center mb-4 border border-white/10 shadow-inner group-hover:scale-110 transition-transform">
            <Zap size={32} />
          </div>
          <h3 className="text-lg md:text-xl font-black tracking-tight uppercase">Color Burst</h3>
          <p className="mt-1.5 text-white/85 text-[10px] font-bold uppercase tracking-wide">Perception Test</p>
        </button>

        <button
          type="button"
          onClick={onSelectSatChallenge}
          className={`${cardBase} bg-gradient-to-br from-[#0f172a] via-blue-700 to-cyan-600 text-white sm:col-span-2 lg:col-span-1`}
        >
          <div className="absolute top-4 left-4 bg-white/20 backdrop-blur-md px-3 py-1 rounded-full border border-white/20">
            <span className="text-[9px] font-black text-white uppercase tracking-widest">Multiplayer Race</span>
          </div>
          <div className="w-16 h-16 bg-white/20 rounded-2xl flex items-center justify-center mb-4 border border-white/20 shadow-inner group-hover:scale-110 transition-transform">
            <Compass size={32} />
          </div>
          <h3 className="text-lg md:text-xl font-black tracking-tight uppercase leading-tight">
            SAT Challenge Arena
          </h3>
          <p className="mt-1.5 text-cyan-200 text-[9px] font-bold uppercase tracking-wide">
            Skybound · Team Energy Race
          </p>
        </button>

        <button
          type="button"
          onClick={onSelectBirdStrike}
          className={`${cardBase} bg-gradient-to-br from-[#0f172a] via-orange-600 to-amber-500 text-white`}
        >
          <div className="absolute top-4 left-4 bg-white/20 backdrop-blur-md px-3 py-1 rounded-full border border-white/20">
            <span className="text-[9px] font-black text-white uppercase tracking-widest">SAT Part 2</span>
          </div>
          <div className="w-16 h-16 bg-white/20 rounded-2xl flex items-center justify-center mb-4 border border-white/20 shadow-inner group-hover:scale-110 transition-transform">
            <Crosshair size={32} />
          </div>
          <h3 className="text-lg md:text-xl font-black tracking-tight uppercase leading-tight">
            Bird Strike
          </h3>
          <p className="mt-1.5 text-amber-100 text-[9px] font-bold uppercase tracking-wide">
            SAT Slingshot Battle
          </p>
        </button>
      </div>
    </div>
  );
}
