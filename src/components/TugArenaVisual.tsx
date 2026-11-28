import { useEffect, useState } from 'react';
import { Timer } from 'lucide-react';
import { computeRopeOffsetPercent, formatTimer } from '../engine/tugEngine';
import { Team } from '../types/game';

interface TugArenaVisualProps {
  scoreA: number;
  scoreB: number;
  teamAName: string;
  teamBName: string;
  targetScore: number;
  timeRemaining: number;
  isPaused: boolean;
  activePull: 'A' | 'B' | null;
  teamAFeedback?: 'correct' | 'wrong' | null;
  teamBFeedback?: 'correct' | 'wrong' | null;
  winner?: Team | null;
}

type AthleteMood = 'idle' | 'pull' | 'brace' | 'happy' | 'encourage' | 'victory' | 'loss';

interface AthleteProps {
  x: number;
  y: number;
  facing: 'right' | 'left';
  scale?: number;
  skin: string;
  skinShadow: string;
  hairColor: string;
  hairStyle: 'tousled' | 'ponytail' | 'spiky' | 'curly';
  jerseyColor: string;
  jerseyAccent: string;
  shortsColor: string;
  shoeColor: string;
  numberLabel: string;
  mood: AthleteMood;
  heaveOffset?: number;
  breathOffset?: number;
}

function AthletePlayer({
  x,
  y,
  facing,
  scale = 1,
  skin,
  skinShadow,
  hairColor,
  hairStyle,
  jerseyColor,
  jerseyAccent,
  shortsColor,
  shoeColor,
  numberLabel,
  mood,
  heaveOffset = 0,
  breathOffset = 0,
}: AthleteProps) {
  const dir = facing === 'right' ? 1 : -1;

  // Dynamic upper-body lean around hip pivot (0, 12)
  const baseLean =
    mood === 'pull'
      ? -25
      : mood === 'brace'
        ? -11
        : mood === 'victory'
          ? -3
          : mood === 'loss'
            ? -8
            : -17;
  const leanDeg = baseLean + heaveOffset * (mood === 'pull' ? -4.2 : 1.4) + breathOffset * 1.1;
  const victoryLift = mood === 'victory' ? -Math.abs(heaveOffset) * 5 : 0;

  // Exact forward kinematics for shoulder joints so both arms stay locked to shoulders & rope
  const rad = (leanDeg * Math.PI) / 180;
  const rot = (px: number, py: number) => ({
    x: Number((px * Math.cos(rad) - (py - 12) * Math.sin(rad)).toFixed(2)),
    y: Number((12 + px * Math.sin(rad) + (py - 12) * Math.cos(rad)).toFixed(2)),
  });

  const backShoulder = rot(5, -12);
  const frontShoulder = rot(-1, -10);

  // Rope lies at y=144 in arena SVG; with y=134, rope grip is at local y=10
  const ropeY = 10;
  const backGrip = mood === 'victory' ? rot(14, -34) : { x: 29, y: ropeY };
  const frontGrip = mood === 'victory' ? rot(-12, -33) : { x: 20, y: ropeY };

  const backElbow =
    mood === 'victory'
      ? { x: (backShoulder.x + backGrip.x) / 2 + 5, y: (backShoulder.y + backGrip.y) / 2 + 1 }
      : { x: (backShoulder.x + backGrip.x) / 2, y: Math.max(backShoulder.y, backGrip.y) + 4 };

  const frontElbow =
    mood === 'victory'
      ? { x: (frontShoulder.x + frontGrip.x) / 2 - 5, y: (frontShoulder.y + frontGrip.y) / 2 + 1 }
      : { x: (frontShoulder.x + frontGrip.x) / 2 - 1.5, y: Math.max(frontShoulder.y, frontGrip.y) + 6 };

  return (
    <g transform={`translate(${x}, ${y + victoryLift}) scale(${dir * scale}, ${scale})`}>
      {/* Grounded contact shadows beneath both planted shoes */}
      <ellipse cx="-16" cy="48.5" rx="12" ry="3.2" fill="rgba(15, 23, 42, 0.16)" />
      <ellipse cx="18" cy="48.5" rx="12" ry="3.2" fill="rgba(15, 23, 42, 0.18)" />

      {/* Action dust puffs on hard pull */}
      {mood === 'pull' && (
        <g opacity="0.6">
          <circle cx="-28" cy="45" r="3.4" fill="#cbd5e1" />
          <circle cx="-34" cy="41.5" r="2.2" fill="#e2e8f0" />
          <circle cx="29" cy="46" r="2.6" fill="#cbd5e1" />
        </g>
      )}

      {/* Back Leg (braced rear push-off leg) */}
      <g>
        <path
          d="M -6,12 L -17,27 L -10,30 L 1,15 Z"
          fill={shortsColor}
          stroke="#0f172a"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        <path
          d="M -15,27 L -20,40 L -14,41.5 L -10,29 Z"
          fill={skinShadow}
          stroke="#0f172a"
          strokeWidth="1.1"
          strokeLinejoin="round"
        />
        <path d="M -19.5,35.5 L -21,41 L -14,42 L -12.5,36.5 Z" fill="#ffffff" stroke="#0f172a" strokeWidth="1" />
        {/* Athletic sneaker + rubber sole */}
        <path
          d="M -23.5,41 Q -24.5,47 -17.5,47 L -7,47 Q -5,44 -10.5,40.5 L -20.5,39.5 Z"
          fill={shoeColor}
          stroke="#0f172a"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        <path d="M -23.5,45.5 L -7,45.5" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" />
        <path d="M -13.5,41 L -11,43" stroke="#ffffff" strokeWidth="1.1" strokeLinecap="round" />
      </g>

      {/* Far (Back) Arm rendered seamlessly with layered outline stroke */}
      <g>
        <path
          d={`M ${backShoulder.x},${backShoulder.y} Q ${backElbow.x},${backElbow.y} ${backGrip.x},${backGrip.y}`}
          fill="none"
          stroke="#0f172a"
          strokeWidth="7.4"
          strokeLinecap="round"
        />
        <path
          d={`M ${backShoulder.x},${backShoulder.y} Q ${backElbow.x},${backElbow.y} ${backGrip.x},${backGrip.y}`}
          fill="none"
          stroke={skinShadow}
          strokeWidth="5.1"
          strokeLinecap="round"
        />
      </g>

      {/* Upper Body & Head pivoting smoothly around hip (0, 12) */}
      <g transform={`translate(0, 12) rotate(${leanDeg}) translate(0, -12)`}>
        {/* Far sleeve overlapping shoulder */}
        <ellipse
          cx="6.5"
          cy="-12"
          rx="5.4"
          ry="4.4"
          transform="rotate(24 6.5 -12)"
          fill={jerseyAccent}
          stroke="#0f172a"
          strokeWidth="1.1"
        />

        {/* Athletic Torso Jersey */}
        <path
          d="M -12,-16.5 Q 0,-21.5 11.5,-16.5 L 12.5,10.5 Q 0,13.5 -12,10.5 Z"
          fill={jerseyColor}
          stroke="#0f172a"
          strokeWidth="1.3"
          strokeLinejoin="round"
        />
        {/* Jersey collar, chest band & number */}
        <path d="M -4.5,-18.5 Q 0.5,-13.5 6.5,-17.5" fill="none" stroke="#ffffff" strokeWidth="2.1" strokeLinecap="round" />
        <path d="M -11,-1.5 L 11.5,-1.5 L 11.5,3 L -11,3 Z" fill={jerseyAccent} opacity="0.92" />
        <text
          x="1"
          y="-4.5"
          textAnchor="middle"
          fontSize="7.2"
          fontWeight="900"
          fill="#ffffff"
          opacity="0.95"
        >
          {numberLabel}
        </text>

        {/* Neck */}
        <path d="M -3.8,-23.5 L 5,-23.5 L 5.8,-16.5 L -4.8,-16.5 Z" fill={skinShadow} stroke="#0f172a" strokeWidth="1.1" />

        {/* Expressive Head & Hair in 3/4 view */}
        <g transform="translate(1, -35.5)">
          <ellipse cx="0" cy="0" rx="13.5" ry="14" fill={skin} stroke="#0f172a" strokeWidth="1.3" />
          {/* Ear */}
          <circle cx="-11" cy="2.2" r="3.3" fill={skinShadow} stroke="#0f172a" strokeWidth="1.1" />
          <path d="M -11.5,1.2 Q -10,2.2 -11.2,3.4" fill="none" stroke="#0f172a" strokeWidth="0.9" strokeLinecap="round" />

          {/* Effort sweat drop on temple when pulling or recovering */}
          {(mood === 'pull' || mood === 'encourage') && (
            <path d="M -5,-7 Q -6.8,-3.5 -5,-2.5 Q -3.2,-3.5 -5,-7 Z" fill="#60a5fa" stroke="#1d4ed8" strokeWidth="0.7" />
          )}

          {/* Hair Styles with natural bangs framing forehead */}
          {hairStyle === 'tousled' && (
            <path
              d="M -14,0 Q -15.5,-14 -2,-16.5 Q 11,-16.5 14,-5.5 Q 9.5,-8.5 5,-5.5 Q 1.5,-9.5 -2.5,-5.5 Q -7.5,-8 -10.5,2 Q -12.5,3.5 -14,0 Z"
              fill={hairColor}
              stroke="#0f172a"
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
          )}
          {hairStyle === 'ponytail' && (
            <g>
              <path
                d="M -12,-5 Q -25,-8 -26,5.5 Q -20,7.5 -15,-0.5 Q -13.5,2.5 -11.5,0 Z"
                fill={hairColor}
                stroke="#0f172a"
                strokeWidth="1.2"
              />
              <circle cx="-13" cy="-3.5" r="2.5" fill={jerseyAccent} stroke="#0f172a" strokeWidth="1" />
              <path
                d="M -13.5,0 Q -15,-15 0,-16.5 Q 12,-15.5 14,-5 Q 8.5,-9 3.5,-6 Q -3,-10 -10.5,-1 Z"
                fill={hairColor}
                stroke="#0f172a"
                strokeWidth="1.2"
              />
            </g>
          )}
          {hairStyle === 'spiky' && (
            <g>
              <path
                d="M -14,0 L -15,-9.5 L -9,-15.5 L -3,-13 L 2.5,-18.5 L 7.5,-13 L 14,-14.5 L 12.5,-5.5 Q 6.5,-9 1,-6.5 Q -6,-9 -11,2 Z"
                fill={hairColor}
                stroke="#0f172a"
                strokeWidth="1.2"
                strokeLinejoin="round"
              />
              <path d="M -12.5,-5.5 Q 0,-8.5 13,-5" fill="none" stroke={jerseyColor} strokeWidth="3" strokeLinecap="round" />
            </g>
          )}
          {hairStyle === 'curly' && (
            <path
              d="M -14,2 Q -17,-6 -11,-11.5 Q -8,-18.5 0,-16.5 Q 8,-18.5 12,-11.5 Q 16,-7 13.5,-3.5 Q 8,-8.5 2,-6.5 Q -5,-9 -11,-0.5 Z"
              fill={hairColor}
              stroke="#0f172a"
              strokeWidth="1.2"
            />
          )}

          {/* Warm cheek blush & subtle nose */}
          <ellipse cx="4.5" cy="4.2" rx="3" ry="1.8" fill="#fb7185" opacity="0.45" />
          <path d="M 8.2,0.5 Q 10.6,2 8.7,3.3" fill="none" stroke={skinShadow} strokeWidth="1.5" strokeLinecap="round" />

          {/* Expressive 3/4 Eyes */}
          {mood === 'happy' || mood === 'victory' ? (
            <g>
              <path d="M 1.2,-1.2 Q 3.8,-4.5 6.4,-1.2" fill="none" stroke="#0f172a" strokeWidth="1.9" strokeLinecap="round" />
              <path d="M 8.2,-1.4 Q 10.2,-4.2 12.1,-1.4" fill="none" stroke="#0f172a" strokeWidth="1.7" strokeLinecap="round" />
            </g>
          ) : mood === 'pull' ? (
            <g>
              {/* Focused determined pull eyes */}
              <path d="M 1.2,-2.2 L 5.8,-0.8 L 1.4,0.4" fill="none" stroke="#0f172a" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              <ellipse cx="9.6" cy="-1.4" rx="1.6" ry="2.1" fill="#ffffff" stroke="#0f172a" strokeWidth="0.9" />
              <circle cx="10.1" cy="-1.3" r="1.1" fill="#0f172a" />
            </g>
          ) : (
            <g>
              {/* Near bright eye */}
              <ellipse cx="3.8" cy="-1.6" rx="2.4" ry="2.8" fill="#ffffff" stroke="#0f172a" strokeWidth="0.9" />
              <circle cx="4.6" cy="-1.5" r="1.5" fill="#0f172a" />
              <circle cx="4.1" cy="-2.2" r="0.6" fill="#ffffff" />
              {/* Far eye in 3/4 depth */}
              <ellipse cx="10.2" cy="-1.8" rx="1.7" ry="2.5" fill="#ffffff" stroke="#0f172a" strokeWidth="0.9" />
              <circle cx="10.7" cy="-1.7" r="1.2" fill="#0f172a" />
              <circle cx="10.3" cy="-2.3" r="0.45" fill="#ffffff" />
            </g>
          )}

          {/* Expressive Eyebrows */}
          {mood === 'pull' ? (
            <g>
              <path d="M 1,-6 L 6.5,-4" fill="none" stroke="#0f172a" strokeWidth="1.8" strokeLinecap="round" />
              <path d="M 8,-4.3 L 11.8,-5.8" fill="none" stroke="#0f172a" strokeWidth="1.6" strokeLinecap="round" />
            </g>
          ) : mood === 'encourage' || mood === 'loss' ? (
            <g>
              <path d="M 1,-4.8 Q 3.8,-6.8 6.5,-5.8" fill="none" stroke="#0f172a" strokeWidth="1.7" strokeLinecap="round" />
              <path d="M 8.2,-5.8 Q 10.2,-6.5 12,-4.8" fill="none" stroke="#0f172a" strokeWidth="1.5" strokeLinecap="round" />
            </g>
          ) : (
            <g>
              <path d="M 1.2,-5.6 Q 3.8,-7.5 6.4,-5.5" fill="none" stroke="#0f172a" strokeWidth="1.6" strokeLinecap="round" />
              <path d="M 8.3,-5.5 Q 10.2,-7 11.8,-5.4" fill="none" stroke="#0f172a" strokeWidth="1.4" strokeLinecap="round" />
            </g>
          )}

          {/* Expressive Mouth */}
          {mood === 'pull' && (
            <path d="M 2.5,6.8 Q 6.8,5 10.2,6.8 Q 6.8,9.2 2.5,6.8 Z" fill="#ffffff" stroke="#0f172a" strokeWidth="1.1" strokeLinejoin="round" />
          )}
          {(mood === 'happy' || mood === 'victory') && (
            <g>
              <path d="M 2.2,5.5 Q 6.8,11.8 11.2,5.5 Z" fill="#dc2626" stroke="#0f172a" strokeWidth="1.1" strokeLinejoin="round" />
              <path d="M 3.4,5.7 Q 6.8,7.4 10,5.7" fill="#ffffff" />
            </g>
          )}
          {(mood === 'encourage' || mood === 'loss') && (
            <path d="M 3,7.2 Q 6.5,5.3 10.2,7.2" fill="none" stroke="#0f172a" strokeWidth="1.6" strokeLinecap="round" />
          )}
          {(mood === 'idle' || mood === 'brace') && (
            <path d="M 2.6,6 Q 6.8,9.6 10.8,5.8" fill="none" stroke="#0f172a" strokeWidth="1.6" strokeLinecap="round" />
          )}
        </g>

        {/* Near Sleeve cap */}
        <ellipse
          cx="-1.5"
          cy="-10"
          rx="6"
          ry="4.8"
          transform="rotate(28 -1.5 -10)"
          fill={jerseyColor}
          stroke="#0f172a"
          strokeWidth="1.2"
        />
      </g>

      {/* Front Leg (bracing forward with bent athletic knee) */}
      <g>
        <path
          d="M -1,10 L 16,22.5 L 10,29 L -6,16 Z"
          fill={shortsColor}
          stroke="#0f172a"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        <path
          d="M 14.5,24 L 18.5,40.5 L 12,41.5 L 9,27 Z"
          fill={skin}
          stroke="#0f172a"
          strokeWidth="1.1"
          strokeLinejoin="round"
        />
        <path d="M 17.5,35.5 L 18.5,41.5 L 12,42 L 11,36 Z" fill="#ffffff" stroke="#0f172a" strokeWidth="1" />
        {/* Front athletic sneaker + white midsole + lace */}
        <path
          d="M 11,40.5 L 24,40.5 Q 29.5,43.5 26.5,47 L 11,47 Q 9,44 11,40.5 Z"
          fill={shoeColor}
          stroke="#0f172a"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        <path d="M 11,45.5 L 26.5,45.5" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" />
        <path d="M 18,41 L 20.5,43" stroke="#ffffff" strokeWidth="1.1" strokeLinecap="round" />
      </g>

      {/* Near (Front) Arm connected seamlessly to shoulder & front rope fist */}
      <g>
        <path
          d={`M ${frontShoulder.x},${frontShoulder.y} Q ${frontElbow.x},${frontElbow.y} ${frontGrip.x},${frontGrip.y}`}
          fill="none"
          stroke="#0f172a"
          strokeWidth="7.8"
          strokeLinecap="round"
        />
        <path
          d={`M ${frontShoulder.x},${frontShoulder.y} Q ${frontElbow.x},${frontElbow.y} ${frontGrip.x},${frontGrip.y}`}
          fill="none"
          stroke={skin}
          strokeWidth="5.4"
          strokeLinecap="round"
        />
      </g>

      {/* Gripping Fists wrapped cleanly on top of rope (or raised cheering in Victory) */}
      {mood === 'victory' ? (
        <g>
          <circle cx={backGrip.x} cy={backGrip.y} r="4" fill={skinShadow} stroke="#0f172a" strokeWidth="1.1" />
          <circle cx={frontGrip.x} cy={frontGrip.y} r="4.3" fill={skin} stroke="#0f172a" strokeWidth="1.2" />
        </g>
      ) : (
        <g>
          {/* Back hand wrapped over rope */}
          <rect
            x={backGrip.x - 4.2}
            y={ropeY - 4.2}
            width="8.5"
            height="8.5"
            rx="3.4"
            fill={skinShadow}
            stroke="#0f172a"
            strokeWidth="1.1"
          />
          <line x1={backGrip.x - 1} y1={ropeY - 3.6} x2={backGrip.x - 1} y2={ropeY + 3.6} stroke="#0f172a" strokeWidth="0.75" opacity="0.45" />
          {/* Front hand wrapped over rope */}
          <rect
            x={frontGrip.x - 4.5}
            y={ropeY - 4.4}
            width="9"
            height="9"
            rx="3.6"
            fill={skin}
            stroke="#0f172a"
            strokeWidth="1.2"
          />
          <line x1={frontGrip.x - 1.5} y1={ropeY - 3.8} x2={frontGrip.x - 1.5} y2={ropeY + 3.8} stroke="#0f172a" strokeWidth="0.8" opacity="0.5" />
          <line x1={frontGrip.x + 1.5} y1={ropeY - 3.8} x2={frontGrip.x + 1.5} y2={ropeY + 3.8} stroke="#0f172a" strokeWidth="0.8" opacity="0.5" />
        </g>
      )}
    </g>
  );
}

export function TugArenaVisual({
  scoreA,
  scoreB,
  teamAName,
  teamBName,
  targetScore,
  timeRemaining,
  isPaused,
  activePull,
  teamAFeedback = null,
  teamBFeedback = null,
  winner = null,
}: TugArenaVisualProps) {
  const [bounceTick, setBounceTick] = useState(0);
  const [breathTick, setBreathTick] = useState(0);

  // Active tug heave / victory bounce
  useEffect(() => {
    if (!activePull && !winner) {
      setBounceTick(0);
      return;
    }
    const id = window.setInterval(() => setBounceTick((t) => (t <= 0 ? 1 : -1)), 140);
    return () => window.clearInterval(id);
  }, [activePull, winner]);

  // Gentle breathing sway when match is running
  useEffect(() => {
    if (isPaused || winner) {
      setBreathTick(0);
      return;
    }
    const id = window.setInterval(() => {
      setBreathTick((b) => (b >= 1 ? -1 : 1));
    }, 900);
    return () => window.clearInterval(id);
  }, [isPaused, winner]);

  // Keep shift visible without pushing anchor athletes off-card
  const rawOffsetPercent = computeRopeOffsetPercent(scoreA, scoreB, targetScore);
  const visualShiftPercent = Number((rawOffsetPercent * 0.45).toFixed(2));
  const heaveX = (activePull === 'A' ? -7 : activePull === 'B' ? 7 : 0) + bounceTick * 2.5;

  const resolveMood = (team: Team): AthleteMood => {
    if (winner === team) return 'victory';
    if (winner && winner !== team) return 'loss';
    const fb = team === Team.TEAM_A ? teamAFeedback : teamBFeedback;
    if (fb === 'correct') return activePull ? 'pull' : 'happy';
    if (fb === 'wrong') return 'encourage';
    if (activePull === 'A') return team === Team.TEAM_A ? 'pull' : 'brace';
    if (activePull === 'B') return team === Team.TEAM_B ? 'pull' : 'brace';
    return 'idle';
  };

  const moodA = resolveMood(Team.TEAM_A);
  const moodB = resolveMood(Team.TEAM_B);

  return (
    <div className="relative w-full h-full flex flex-col items-center justify-center bg-gradient-to-b from-sky-50 via-white to-emerald-50/40 overflow-hidden min-h-[210px] md:min-h-[300px] rounded-3xl border border-white shadow-inner">
      {/* Top Score & Timer Header */}
      <div className="absolute top-0 inset-x-0 h-11 md:h-14 bg-white/85 backdrop-blur-sm flex justify-between items-center px-4 md:px-6 z-20 border-b border-slate-100">
        <div className="flex flex-col items-start leading-none">
          <span className="text-[8px] md:text-[10px] font-black text-blue-600 uppercase tracking-widest mb-0.5 truncate max-w-[90px]">
            {teamAName}
          </span>
          <span className="text-sm md:text-lg font-black text-slate-800 tabular-nums">{scoreA}</span>
        </div>

        <div className="bg-slate-900 text-white px-3 md:px-4 py-1.5 rounded-xl flex items-center gap-1.5 shadow-lg">
          <Timer size={13} className={isPaused ? 'text-slate-400' : 'animate-pulse text-blue-400'} />
          <span className="text-xs md:text-sm font-black tabular-nums">{formatTimer(timeRemaining)}</span>
        </div>

        <div className="flex flex-col items-end leading-none">
          <span className="text-[8px] md:text-[10px] font-black text-red-600 uppercase tracking-widest mb-0.5 truncate max-w-[90px]">
            {teamBName}
          </span>
          <span className="text-sm md:text-lg font-black text-slate-800 tabular-nums">{scoreB}</span>
        </div>
      </div>

      {/* Center Dashed Line */}
      <div className="absolute left-1/2 -translate-x-1/2 h-full w-0 border-l-2 md:border-l-4 border-dashed border-slate-200 z-0" />

      {/* Victory Zone Side Watermarks */}
      <div className="absolute left-2 md:left-4 top-1/2 -translate-y-1/2 opacity-[0.06] pointer-events-none select-none font-black text-blue-600 text-2xl md:text-4xl tracking-[0.35em] [writing-mode:vertical-lr] uppercase">
        Victory Zone
      </div>
      <div className="absolute right-2 md:right-4 top-1/2 -translate-y-1/2 opacity-[0.06] pointer-events-none rotate-180 select-none font-black text-red-600 text-2xl md:text-4xl tracking-[0.35em] [writing-mode:vertical-lr] uppercase">
        Victory Zone
      </div>

      {/* Shifting Tug-of-War Teams & Rope */}
      <div
        className="relative w-full h-full flex items-center justify-center transition-transform duration-700 ease-out pt-10 md:pt-12"
        style={{ transform: `translateX(${visualShiftPercent}%)` }}
      >
        <div
          className="transition-transform duration-200 ease-out w-[min(100%,560px)]"
          style={{ transform: `translateX(${heaveX}px)` }}
        >
          <svg viewBox="0 0 560 198" className="w-full h-auto drop-shadow-sm" aria-label="Tug of War Arena">
            <defs>
              <linearGradient id="arenaTurf" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#dcfce7" stopOpacity="0.95" />
                <stop offset="100%" stopColor="#bbf7d0" stopOpacity="0.45" />
              </linearGradient>
              <linearGradient id="ropeGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#f59e0b" />
                <stop offset="50%" stopColor="#d97706" />
                <stop offset="100%" stopColor="#92400e" />
              </linearGradient>
            </defs>

            {/* Grounded stadium turf oval */}
            <ellipse cx="280" cy="183" rx="205" ry="13" fill="url(#arenaTurf)" />
            <ellipse cx="280" cy="183" rx="192" ry="7" fill="rgba(148, 163, 184, 0.14)" />

            {/* Trailing slack rope ends behind anchor athletes */}
            <path
              d="M 118,144 Q 88,150 78,173 Q 73,183 89,184"
              fill="none"
              stroke="#92400e"
              strokeWidth="6.5"
              strokeLinecap="round"
            />
            <path
              d="M 118,144 Q 88,150 78,173 Q 73,183 89,184"
              fill="none"
              stroke="#f59e0b"
              strokeWidth="3.1"
              strokeDasharray="6 6"
              strokeLinecap="round"
            />
            <path
              d="M 442,144 Q 472,150 482,173 Q 487,183 471,184"
              fill="none"
              stroke="#92400e"
              strokeWidth="6.5"
              strokeLinecap="round"
            />
            <path
              d="M 442,144 Q 472,150 482,173 Q 487,183 471,184"
              fill="none"
              stroke="#f59e0b"
              strokeWidth="3.1"
              strokeDasharray="6 6"
              strokeLinecap="round"
            />

            {/* Main Braided Hemp Rope spanning between teams */}
            <line x1="116" y1="144" x2="444" y2="144" stroke="#78350f" strokeWidth="8.5" strokeLinecap="round" />
            <line x1="116" y1="144" x2="444" y2="144" stroke="url(#ropeGrad)" strokeWidth="6.5" strokeLinecap="round" />
            <line
              x1="118"
              y1="144"
              x2="442"
              y2="144"
              stroke="#fde68a"
              strokeWidth="2.8"
              strokeDasharray="7 7"
              strokeLinecap="round"
            />

            {/* Red Center Ribbon Marker tied to rope */}
            <g transform={`translate(280, 144) rotate(${bounceTick * 3.5})`}>
              <path d="M -2,0 L -8,20 L -1,16 L 1,21 Z" fill="#dc2626" stroke="#7f1d1d" strokeWidth="1" />
              <path d="M 2,0 L 8,19 L 2,15 L -1,20 Z" fill="#ef4444" stroke="#7f1d1d" strokeWidth="1" />
              <rect x="-4" y="-5" width="8" height="10" rx="2.5" fill="#ef4444" stroke="#7f1d1d" strokeWidth="1.2" />
            </g>

            {/* Team A (Blue) Athletes */}
            <AthletePlayer
              x={124}
              y={134}
              facing="right"
              scale={1.08}
              skin="#f7c8a0"
              skinShadow="#e0a477"
              hairColor="#6b3e26"
              hairStyle="tousled"
              jerseyColor="#2563eb"
              jerseyAccent="#1d4ed8"
              shortsColor="#1e293b"
              shoeColor="#2563eb"
              numberLabel="01"
              mood={moodA}
              heaveOffset={bounceTick}
              breathOffset={breathTick}
            />
            <AthletePlayer
              x={186}
              y={135}
              facing="right"
              scale={1.02}
              skin="#fbd5b5"
              skinShadow="#e5b288"
              hairColor="#ea580c"
              hairStyle="ponytail"
              jerseyColor="#3b82f6"
              jerseyAccent="#0284c7"
              shortsColor="#1e3a8a"
              shoeColor="#0284c7"
              numberLabel="02"
              mood={moodA}
              heaveOffset={bounceTick}
              breathOffset={-breathTick}
            />

            {/* Team B (Red) Athletes */}
            <AthletePlayer
              x={374}
              y={135}
              facing="left"
              scale={1.02}
              skin="#f5c095"
              skinShadow="#d8986a"
              hairColor="#1e293b"
              hairStyle="spiky"
              jerseyColor="#ef4444"
              jerseyAccent="#b91c1c"
              shortsColor="#1e293b"
              shoeColor="#dc2626"
              numberLabel="02"
              mood={moodB}
              heaveOffset={bounceTick}
              breathOffset={breathTick}
            />
            <AthletePlayer
              x={436}
              y={134}
              facing="left"
              scale={1.08}
              skin="#d99a6c"
              skinShadow="#b9774c"
              hairColor="#292524"
              hairStyle="curly"
              jerseyColor="#dc2626"
              jerseyAccent="#991b1b"
              shortsColor="#111827"
              shoeColor="#b91c1c"
              numberLabel="01"
              mood={moodB}
              heaveOffset={bounceTick}
              breathOffset={-breathTick}
            />
          </svg>
        </div>
      </div>
    </div>
  );
}
