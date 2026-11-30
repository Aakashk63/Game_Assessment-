import { useCallback, useEffect, useRef, useState } from 'react';
import { Brain, RotateCcw, Sparkles, Trophy } from 'lucide-react';
import {
  createMemoryGrid,
  getMemoryMemorizeSeconds,
  getMemorySequenceLength,
  MAX_MEMORY_MISSION,
  scoreForMemoryLevelClear,
  updateTopTenLeaderboard,
} from '../engine/memoryEngine';
import { audioService } from '../services/audioService';
import { apiService } from '../services/apiService';
import { LeaderboardEntry, MemoryTile } from '../types/game';

interface MemoryArenaGameProps {
  registeredName: string;
  onBack: () => void;
}

export function MemoryArenaGame({ registeredName, onBack }: MemoryArenaGameProps) {
  // phase: 0 = lobby, 1 = memorize, 2 = recall, 3 = game over
  const [phase, setPhase] = useState<0 | 1 | 2 | 3>(1);
  const playerName = registeredName;
  const [level, setLevel] = useState(1);
  const [score, setScore] = useState(0);
  const [record, setRecord] = useState(() => parseInt(localStorage.getItem('memory_arena_record') || '0', 10));
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>(() => {
    const raw = localStorage.getItem('memory_arena_leaderboard');
    return raw ? (JSON.parse(raw) as LeaderboardEntry[]) : [];
  });
  const [tiles, setTiles] = useState<MemoryTile[]>([]);
  const [nextTarget, setNextTarget] = useState(1);
  const [memorizeTimeLeft, setMemorizeTimeLeft] = useState(10);
  const [levelCleared, setLevelCleared] = useState(false);

  const timerRef = useRef<number | null>(null);

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const enterRecallPhase = useCallback(() => {
    clearTimer();
    setTiles((prev) => prev.map((t) => ({ ...t, isVisible: false })));
    setPhase(2);
  }, []);

  const startLevel = useCallback(
    (lvl: number) => {
      clearTimer();
      setTiles(createMemoryGrid(lvl));
      setNextTarget(1);
      const duration = getMemoryMemorizeSeconds(lvl);
      setMemorizeTimeLeft(duration);
      setLevelCleared(false);
      setPhase(1);
      timerRef.current = window.setInterval(() => {
        setMemorizeTimeLeft((prev) => {
          if (prev <= 0.1) {
            enterRecallPhase();
            return 0;
          }
          return Number((prev - 0.1).toFixed(1));
        });
      }, 100);
    },
    [enterRecallPhase]
  );

  useEffect(() => {
    localStorage.setItem('memory_player_name', playerName);
    startLevel(1);
    return () => clearTimer();
  }, [playerName, startLevel]);

  const endGame = (finalScore: number, reachedLevel: number) => {
    clearTimer();
    if (finalScore > record) {
      setRecord(finalScore);
      localStorage.setItem('memory_arena_record', String(finalScore));
    }
    const updated = updateTopTenLeaderboard(leaderboard, {
      name: playerName.trim() || 'Anonymous',
      score: finalScore,
      level: reachedLevel,
      timestamp: Date.now(),
    });
    setLeaderboard(updated);
    localStorage.setItem('memory_arena_leaderboard', JSON.stringify(updated));
    void apiService.recordGameScore({
      gameId: 'memory_arena',
      playerId: playerName.trim() || 'Anonymous',
      studentName: playerName.trim() || 'Anonymous',
      score: finalScore,
      details: { level: reachedLevel },
    });
    setPhase(3);
  };

  const handleTileClick = (tileId: number) => {
    if (phase !== 2 || levelCleared) return;
    const tile = tiles.find((t) => t.id === tileId);
    if (!tile || tile.isClicked || tile.number === null) return;

    if (tile.number === nextTarget) {
      audioService.playCorrect();
      setTiles((prev) => prev.map((t) => (t.id === tileId ? { ...t, isClicked: true, isVisible: true } : t)));
      const seqLen = getMemorySequenceLength(level);
      if (nextTarget === seqLen) {
        setLevelCleared(true);
        const earned = scoreForMemoryLevelClear(level);
        const nextScore = score + earned;
        setScore(nextScore);
        window.setTimeout(() => {
          const nextLvl = level + 1;
          setLevel(nextLvl);
          startLevel(nextLvl);
        }, 650);
      } else {
        setNextTarget((n) => n + 1);
      }
    } else {
      audioService.playWrong();
      endGame(score, level);
    }
  };

  const handleEnterArena = () => {
    if (!playerName.trim()) return;
    localStorage.setItem('memory_player_name', playerName.trim());
    setScore(0);
    setLevel(1);
    startLevel(1);
  };

  const badgeColor = (idx: number) => {
    if (idx === 0) return 'bg-amber-100 text-amber-600';
    if (idx === 1) return 'bg-slate-200 text-slate-600';
    if (idx === 2) return 'bg-orange-100 text-orange-600';
    return 'bg-blue-50 text-blue-500';
  };

  const maxMemorize = getMemoryMemorizeSeconds(level);

  return (
    <div className="flex-1 flex flex-col items-center justify-center p-4 overflow-y-auto relative">
      <div className="w-full max-w-[1050px] flex flex-col md:flex-row gap-6 items-stretch justify-center">
        <div className="flex-1 bg-white rounded-[2rem] p-5 md:p-8 shadow-2xl border border-slate-100 flex flex-col items-center">
          <div className="w-full flex flex-wrap justify-between items-center gap-3 p-4 rounded-2xl bg-slate-50 border border-slate-100 mb-6">
            <div className="flex items-center gap-5">
              <div className="text-center">
                <p className="text-[9px] font-black text-slate-400 uppercase">Mission</p>
                <p className="text-lg font-black text-slate-800">
                  {level} <span className="text-slate-300">/ {MAX_MEMORY_MISSION}</span>
                </p>
              </div>
              <div className="text-center">
                <p className="text-[9px] font-black text-[#0086c9] uppercase">Score</p>
                <p className="text-xl font-black text-[#0086c9] tabular-nums">{score}</p>
              </div>
              <div className="text-center">
                <p className="text-[9px] font-black text-amber-500 uppercase">Record</p>
                <p className="text-lg font-black text-slate-800 tabular-nums">{record}</p>
              </div>
            </div>

            {phase === 1 && (
              <div className="flex items-center gap-3">
                <div className="hidden sm:block w-28 h-2 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-blue-500 transition-all duration-100"
                    style={{ width: `${(memorizeTimeLeft / maxMemorize) * 100}%` }}
                  />
                </div>
                <button
                  type="button"
                  onClick={enterRecallPhase}
                  className="px-4 py-2 bg-[#0086c9] text-white rounded-xl font-black uppercase text-[10px] tracking-widest shadow cursor-pointer"
                >
                  {Math.ceil(memorizeTimeLeft)}s · I&apos;m Ready
                </button>
              </div>
            )}

            {phase === 2 && (
              <div className="px-4 py-2 rounded-full bg-amber-50 border border-amber-200 text-amber-600 font-black text-xs uppercase tracking-widest">
                Next: {nextTarget}
              </div>
            )}
          </div>

          <div
            className={`grid grid-cols-4 gap-3 w-full max-w-[380px] aspect-square transition-all duration-500 ${
              levelCleared ? 'scale-105 opacity-60' : ''
            }`}
          >
            {tiles.map((tile) => (
              <button
                key={tile.id}
                type="button"
                disabled={phase !== 2 || tile.isClicked || levelCleared}
                onClick={() => handleTileClick(tile.id)}
                className={`w-full h-full aspect-square rounded-2xl shadow-md flex items-center justify-center text-2xl md:text-3xl font-black transition-all cursor-pointer ${
                  tile.number === null
                    ? 'bg-orange-50/70 border-2 border-orange-100'
                    : tile.isVisible
                    ? 'bg-gradient-to-br from-[#0086c9] to-blue-600 text-white'
                    : 'bg-gradient-to-br from-amber-100 to-amber-200 hover:from-amber-200 hover:to-amber-300 text-transparent'
                } ${tile.isClicked ? 'opacity-45 grayscale' : ''}`}
              >
                {tile.isVisible ? tile.number : ''}
              </button>
            ))}
          </div>
        </div>

        <div className="w-full md:w-[280px] bg-white rounded-[2rem] p-6 shadow-xl border border-slate-100 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-black text-slate-800 uppercase text-xs flex items-center gap-2">
              <Trophy size={15} className="text-[#0086c9]" /> Global Ranking
            </h3>
            <span className="text-[9px] font-black uppercase bg-blue-50 text-[#0086c9] px-2 py-1 rounded-lg">
              Top 10
            </span>
          </div>
          <div className="space-y-2.5 overflow-y-auto max-h-[340px]">
            {leaderboard.map((entry, idx) => (
              <div
                key={entry.timestamp}
                className="bg-slate-50 p-3 rounded-xl border border-slate-100 flex items-center justify-between"
              >
                <div className="flex items-center gap-2.5">
                  <span className={`w-7 h-7 rounded-lg flex items-center justify-center font-black text-[10px] ${badgeColor(idx)}`}>
                    {idx + 1}
                  </span>
                  <div>
                    <p className="font-black text-slate-800 text-xs">{entry.name}</p>
                    <p className="text-[9px] font-bold text-slate-400 uppercase">Level {entry.level}</p>
                  </div>
                </div>
                <span className="font-black text-[#0086c9] text-xs">{entry.score}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {levelCleared && (
        <div className="fixed inset-0 z-[150] flex items-center justify-center pointer-events-none">
          <div className="bg-white/95 backdrop-blur-md px-10 py-6 rounded-[2rem] shadow-2xl border-4 border-[#0086c9] flex flex-col items-center gap-2">
            <Sparkles className="text-amber-400" size={30} />
            <h2 className="text-2xl font-black text-slate-800 uppercase tracking-tight">Level Clear!</h2>
          </div>
        </div>
      )}

      {phase === 3 && (
        <div className="fixed inset-0 z-[200] bg-slate-900/70 backdrop-blur-xl flex items-center justify-center p-4">
          <div className="bg-white p-8 rounded-[2.5rem] shadow-2xl border-4 border-white flex flex-col items-center text-center max-w-sm w-full">
            <div className="w-16 h-16 bg-red-500 text-white rounded-2xl flex items-center justify-center mb-5 shadow-xl rotate-12">
              <Brain size={30} />
            </div>
            <h2 className="text-2xl font-black text-slate-800 mb-1 uppercase">Chain Broken!</h2>
            <div className="text-5xl font-black text-[#0086c9] mb-3">{score}</div>
            <p className="text-slate-400 font-bold text-sm mb-8">
              Sequence interrupted at <span className="text-[#0086c9]">Level {level}</span>.
            </p>
            <div className="w-full grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={handleEnterArena}
                className="py-3.5 bg-[#0086c9] text-white rounded-2xl font-black uppercase text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RotateCcw size={15} /> Replay
              </button>
              <button
                type="button"
                onClick={onBack}
                className="py-3.5 bg-slate-100 text-slate-700 rounded-2xl font-black uppercase text-xs cursor-pointer"
              >
                Dashboard
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

