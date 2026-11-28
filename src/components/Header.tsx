import { GraduationCap, Home, Maximize2, Minimize2, Pause, Play, Shield, Trophy, User, Volume2, VolumeX } from 'lucide-react';

interface HeaderProps {
  schoolName: string;
  playerName?: string;
  daysLeft: string | number;
  isMuted: boolean;
  onToggleMute: () => void;
  showMatchControls?: boolean;
  showHomeButton?: boolean;
  isPaused?: boolean;
  onTogglePause?: () => void;
  onExitMatch?: () => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
}

export function Header({
  schoolName,
  playerName,
  daysLeft,
  isMuted,
  onToggleMute,
  showMatchControls = false,
  showHomeButton = false,
  isPaused = false,
  onTogglePause,
  onExitMatch,
  isFullscreen = false,
  onToggleFullscreen,
}: HeaderProps) {
  const btnBase =
    'w-8 h-8 md:w-10 md:h-10 flex items-center justify-center rounded-xl md:rounded-2xl shadow-md active:scale-90 transition-all border-b-[3px] hover:brightness-105 shrink-0 cursor-pointer';

  return (
    <header className="h-12 md:h-16 bg-white border-b-2 border-blue-100 flex items-center px-3 sm:px-4 md:px-8 shrink-0 z-[100] relative gap-2">
      <div className="flex items-center gap-2 flex-1 min-w-0">
        <div className="flex items-center">
          <div className="w-7 h-7 md:w-10 md:h-10 bg-blue-600 rounded-lg flex items-center justify-center text-white shadow-lg z-10 border-b-2 border-blue-800">
            <GraduationCap size={16} />
          </div>
          <div className="w-5 h-5 md:w-8 md:h-8 bg-amber-600 rounded-md flex items-center justify-center text-white shadow -ml-2 mt-2 border-b-2 border-amber-700">
            <Trophy size={11} />
          </div>
        </div>
        <div className="ml-1 hidden sm:flex flex-col justify-center">
          <h2 className="text-xs md:text-sm font-black text-slate-800 uppercase tracking-tight leading-none">
            EduGames Arena
          </h2>
          <span className="text-[9px] font-bold text-blue-500 uppercase tracking-widest mt-0.5 opacity-75">
            Learning Through Play
          </span>
        </div>
      </div>

      <div className="flex-1 flex items-center justify-center gap-2 min-w-0">
        <div className="flex items-center gap-1.5 px-3 md:px-4 py-1 md:py-1.5 bg-blue-50/70 rounded-full border border-blue-200 shadow-inner min-w-0 max-w-[200px] md:max-w-[280px]">
          <Shield size={12} className="text-blue-500 shrink-0" />
          <h1 className="text-[10px] md:text-xs font-black text-slate-800 uppercase tracking-wider truncate">
            {schoolName || 'Demo School'}
          </h1>
        </div>

        {playerName && (
          <div className="hidden sm:flex items-center gap-1.5 px-3 py-1 bg-indigo-50 rounded-full border border-indigo-200 text-indigo-700 max-w-[180px]">
            <User size={12} className="shrink-0" />
            <span className="text-[10px] font-black uppercase tracking-wider truncate">
              PLAYER: {playerName}
            </span>
          </div>
        )}
      </div>

      <div className="flex items-center gap-2 flex-1 justify-end min-w-0">
        <div className="hidden md:flex items-center gap-1.5 font-bold text-[10px] uppercase tracking-wider text-slate-400 mr-1 whitespace-nowrap">
          <span>{typeof daysLeft === 'number' ? `${daysLeft} Days Left` : daysLeft}</span>
        </div>

        <button
          type="button"
          onClick={onToggleMute}
          aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
          className={`${btnBase} ${
            isMuted
              ? 'bg-slate-200 border-slate-300 text-slate-500'
              : 'bg-blue-50 border-blue-200 text-blue-600'
          }`}
        >
          {isMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
        </button>

        {showMatchControls && onTogglePause && (
          <button
            type="button"
            onClick={onTogglePause}
            aria-label={isPaused ? 'Resume match' : 'Pause match'}
            className={`${btnBase} bg-amber-50 border-amber-200 text-amber-600`}
          >
            {isPaused ? <Play size={16} /> : <Pause size={16} />}
          </button>
        )}

        {onToggleFullscreen && (
          <button
            type="button"
            onClick={onToggleFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            className={`${btnBase} hidden sm:flex bg-slate-50 border-slate-200 text-slate-600`}
          >
            {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>
        )}

        {(showMatchControls || showHomeButton) && onExitMatch && (
          <button
            type="button"
            onClick={onExitMatch}
            aria-label="Return to Dashboard"
            className={`${btnBase} bg-slate-100 border-slate-300 text-slate-700`}
          >
            <Home size={16} />
          </button>
        )}
      </div>
    </header>
  );
}
