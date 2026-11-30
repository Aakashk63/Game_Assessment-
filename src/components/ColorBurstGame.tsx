import { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw, Trophy, Zap } from 'lucide-react';
import {
  COLOR_BURST_POINTS_PER_HIT,
  ColorPuzzle,
  generateColorPuzzle,
} from '../engine/colorBurstEngine';
import { updateTopTenLeaderboard } from '../engine/memoryEngine';
import { audioService } from '../services/audioService';
import { apiService } from '../services/apiService';
import { LeaderboardEntry } from '../types/game';

interface ColorBurstGameProps {
  registeredName: string;
  onBack: () => void;
}

export function ColorBurstGame({ registeredName, onBack }: ColorBurstGameProps) {
  // phase: 0 = lobby, 1 = playing, 2 = game over
  const [phase, setPhase] = useState<0 | 1 | 2>(1);
  const playerName = registeredName;
  const [level, setLevel] = useState(1);
  const [score, setScore] = useState(0);
  const [record, setRecord] = useState(() => parseInt(localStorage.getItem('color_burst_record') || '0', 10));
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>(() => {
    const raw = localStorage.getItem('color_burst_leaderboard');
    return raw ? (JSON.parse(raw) as LeaderboardEntry[]) : [];
  });
  const [puzzle, setPuzzle] = useState<ColorPuzzle>(() => generateColorPuzzle(1));
  const [timeLeft, setTimeLeft] = useState(15);
  const [locked, setLocked] = useState(false);

  const timerRef = useRef<number | null>(null);
  const scoreRef = useRef(score);
  const levelRef = useRef(level);
  scoreRef.current = score;
  levelRef.current = level;

  const stopTimer = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const finishGame = useCallback(() => {
    stopTimer();
    const finalScore = scoreRef.current;
    const finalLevel = levelRef.current;
    if (finalScore > record) {
      setRecord(finalScore);
      localStorage.setItem('color_burst_record', String(finalScore));
    }
    const updated = updateTopTenLeaderboard(leaderboard, {
      name: playerName.trim() || 'Anonymous',
      score: finalScore,
      level: finalLevel,
      timestamp: Date.now(),
    });
    setLeaderboard(updated);
    localStorage.setItem('color_burst_leaderboard', JSON.stringify(updated));
    void apiService.recordGameScore({
      gameId: 'color_burst',
      playerId: playerName.trim() || 'Anonymous',
      studentName: playerName.trim() || 'Anonymous',
      score: finalScore,
      details: { level: finalLevel },
    });
    setPhase(2);
  }, [leaderboard, playerName, record]);

  const startTimer = useCallback(() => {
    stopTimer();
    timerRef.current = window.setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 0.1) {
          finishGame();
          return 0;
        }
        return Number((prev - 0.1).toFixed(1));
      });
    }, 100);
  }, [finishGame]);

  useEffect(() => {
    localStorage.setItem('color_burst_player_name', playerName);
    loadLevel(1);
    startTimer();
    return () => stopTimer();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadLevel = (lvl: number) => {
    const next = generateColorPuzzle(lvl);
    setPuzzle(next);
    setTimeLeft(next.timeLimitSeconds);
    setLocked(false);
  };

  const handleStart = () => {
    if (!playerName.trim()) return;
    localStorage.setItem('color_burst_player_name', playerName.trim());
    setScore(0);
    setLevel(1);
    scoreRef.current = 0;
    levelRef.current = 1;
    loadLevel(1);
    setPhase(1);
    startTimer();
  };

  const handleTileClick = (idx: number) => {
    if (phase !== 1 || locked) return;
    if (idx === puzzle.targetIndex) {
      audioService.playCorrect();
      setLocked(true);
      const nextScore = score + COLOR_BURST_POINTS_PER_HIT;
      setScore(nextScore);
      scoreRef.current = nextScore;
      window.setTimeout(() => {
        const nextLvl = level + 1;
        setLevel(nextLvl);
        levelRef.current = nextLvl;
        loadLevel(nextLvl);
      }, 240);
    } else {
      audioService.playWrong();
      finishGame();
    }
  };

  const badgeColor = (idx: number) => {
    if (idx === 0) return 'bg-amber-100 text-amber-600';
    if (idx === 1) return 'bg-slate-200 text-slate-600';
    if (idx === 2) return 'bg-orange-100 text-orange-600';
    return 'bg-blue-50 text-blue-500';
  };

  return (
    <div className="flex-1 flex flex-col items-center justify-center p-4 overflow-y-auto relative">
      <div className="w-full max-w-[1050px] flex flex-col md:flex-row gap-6 items-stretch justify-center">
        <div className="flex-1 bg-white rounded-[2rem] p-5 md:p-8 shadow-2xl border border-slate-100 flex flex-col items-center">
          <div className="w-full flex flex-wrap justify-between items-center gap-3 p-4 rounded-2xl bg-slate-50 border border-slate-100 mb-6">
            <div className="flex items-center gap-5">
              <div className="text-center">
                <p className="text-[9px] font-black text-slate-400 uppercase">Level</p>
                <p className="text-lg font-black text-blue-600">{level}</p>
              </div>
              <div className="text-center">
                <p className="text-[9px] font-black text-slate-400 uppercase">Score</p>
                <p className="text-xl font-black text-blue-600 tabular-nums">{score}</p>
              </div>
              <div className="text-center">
                <p className="text-[9px] font-black text-slate-400 uppercase">Record</p>
                <p className="text-lg font-black text-slate-800 tabular-nums">{record}</p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <div className="hidden sm:block w-28 h-2 bg-slate-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-blue-500 transition-all duration-100"
                  style={{ width: `${(timeLeft / puzzle.timeLimitSeconds) * 100}%` }}
                />
              </div>
              <div className="bg-blue-100 text-blue-600 px-3 py-1 rounded-lg font-black text-xs tabular-nums">
                {Math.ceil(timeLeft)}s
              </div>
            </div>
          </div>

          <div
            className="grid w-full max-w-[390px] aspect-square gap-2"
            style={{ gridTemplateColumns: `repeat(${puzzle.gridSize}, 1fr)` }}
          >
            {Array.from({ length: puzzle.gridSize * puzzle.gridSize }).map((_, idx) => (
              <button
                key={idx}
                type="button"
                disabled={phase !== 1 || locked}
                onClick={() => handleTileClick(idx)}
                aria-label={`Color tile ${idx + 1}`}
                className="w-full h-full aspect-square rounded-xl border-2 border-white/25 shadow-sm hover:brightness-105 active:opacity-80 transition-all cursor-pointer"
                style={{
                  backgroundColor: idx === puzzle.targetIndex ? puzzle.targetColor : puzzle.baseColor,
                }}
              />
            ))}
          </div>
        </div>

        <div className="w-full md:w-[280px] bg-white rounded-[2rem] p-6 shadow-xl border border-slate-100 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-black text-slate-800 uppercase text-xs flex items-center gap-2">
              <Trophy size={15} className="text-orange-500" /> Global Ranking
            </h3>
            <span className="text-[9px] font-black uppercase bg-orange-50 text-orange-600 px-2 py-1 rounded-lg">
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
                <span className="font-black text-orange-600 text-xs">{entry.score}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {phase === 2 && (
        <div className="fixed inset-0 z-[200] bg-slate-900/70 backdrop-blur-xl flex items-center justify-center p-4">
          <div className="bg-white p-8 rounded-[2.5rem] shadow-2xl border-4 border-white flex flex-col items-center text-center max-w-sm w-full">
            <div className="w-16 h-16 bg-orange-500 text-white rounded-2xl flex items-center justify-center mb-5 shadow-xl">
              <Zap size={30} />
            </div>
            <h2 className="text-2xl font-black text-slate-800 mb-1 uppercase">Time&apos;s Up!</h2>
            <div className="text-5xl font-black text-orange-500 mb-3">{score}</div>
            <p className="text-slate-400 font-bold text-sm mb-8">
              Reached <span className="text-orange-500">Level {level}</span> ({puzzle.gridSize}×{puzzle.gridSize} grid).
            </p>
            <div className="w-full grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={handleStart}
                className="py-3.5 bg-orange-500 text-white rounded-2xl font-black uppercase text-xs flex items-center justify-center gap-1.5 cursor-pointer"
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

