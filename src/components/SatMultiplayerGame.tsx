import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Flag,
  Play,
  Rocket,
  Send,
  Shield,
  Sparkles,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { CHARACTERS } from '../data/characters';
import {
  getActiveSatQuestions,
  refreshQuestionBankFromServer,
} from '../services/questionBankService';
import {
  computeTeamStanding,
  determineWinningTeam,
  findUnansweredQuestionNumbers,
  getTeamPilotCharacters,
  isQuestionRoundComplete,
  POINTS_PER_CORRECT_ANSWER,
  reconcileSatRoom,
  TEAM_CONFIG,
} from '../engine/satMultiplayerEngine';
import { audioService } from '../services/audioService';
import { satRoomService } from '../services/satRoomService';
import {
  CharacterAnimationState,
  PlayerSession,
  SatBattleRoom,
  SatOptionLetter,
  SatTeamId,
} from '../types/game';
import { SatTeamResults } from './SatTeamResults';
import { Skybound3DScene } from './Skybound3DScene';

interface SatMultiplayerGameProps {
  initialRoom: SatBattleRoom;
  session: PlayerSession;
  isMuted: boolean;
  onToggleMute: () => void;
  onPlayAgain: () => void;
  onReturnDashboard: () => void;
}

export function SatMultiplayerGame({
  initialRoom,
  session,
  isMuted,
  onToggleMute,
  onPlayAgain,
  onReturnDashboard,
}: SatMultiplayerGameProps) {
  const [room, setRoom] = useState<SatBattleRoom>(initialRoom);
  const [selectedOption, setSelectedOption] = useState<SatOptionLetter | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [advancing, setAdvancing] = useState(false);
  const [prevAdvancing, setPrevAdvancing] = useState(false);
  const [unansweredMissing, setUnansweredMissing] = useState<number[] | null>(null);
  const [startingCountdown, setStartingCountdown] = useState(false);
  const [advanceError, setAdvanceError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(Date.now());
  const transitionLockRef = useRef<string | null>(null);
  const advancingRef = useRef(false);
  const prevAdvancingRef = useRef(false);

  const [satQuestions, setSatQuestions] = useState(() => getActiveSatQuestions('sat_challenge'));
  const effectiveTotalQuestions = Math.max(1, satQuestions.length);
  const safeQuestionIndex = Math.max(0, Math.min(effectiveTotalQuestions - 1, room.currentQuestionIndex));
  const isHost = room.hostPlayerId === session.playerId;
  const me = room.participants.find((p) => p.playerId === session.playerId);
  const myTeam: SatTeamId = me?.teamId ?? 'BLUE';
  const currentQuestion = satQuestions[safeQuestionIndex] ?? satQuestions[0];

  useEffect(() => {
    refreshQuestionBankFromServer('sat_challenge').then((qs) => {
      setSatQuestions(qs);
    });
  }, []);

  // Subscribe & fallback poll with monotonic reconciliation so stale packets never revert state
  useEffect(() => {
    const unsub = satRoomService.subscribeRoom(room.roomCode, (updated) => {
      setRoom((prev) => reconcileSatRoom(prev, updated));
    });
    let pollInFlight = false;
    const pollDelay = 8000 + Math.floor(Math.random() * 2000);
    const poll = window.setInterval(async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (satRoomService.isRealtimeSubscribed(room.roomCode)) return;
      if (pollInFlight) return;
      pollInFlight = true;
      try {
        const fresh = await satRoomService.getRoom(room.roomCode);
        if (!fresh) return;
        setRoom((prev) => reconcileSatRoom(prev, fresh));
      } finally {
        pollInFlight = false;
      }
    }, pollDelay);
    return () => {
      unsub();
      window.clearInterval(poll);
    };
  }, [room.roomCode]);

  // Disconnection / Reconnection presence handlers
  useEffect(() => {
    const onOffline = () => {
      satRoomService.markConnection(room.roomCode, session.playerId, false);
    };
    const onOnline = async () => {
      const refreshed = await satRoomService.markConnection(room.roomCode, session.playerId, true);
      if (refreshed) setRoom(refreshed);
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [room.roomCode, session.playerId]);

  // Synchronized tick every 250ms while the pre-match countdown screen is active
  useEffect(() => {
    if (room.status !== 'countdown') return;
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [room.status]);

  // Reset local option choice and advance locks whenever question or status transitions
  useEffect(() => {
    setSelectedOption(null);
    advancingRef.current = false;
    prevAdvancingRef.current = false;
    setAdvancing(false);
    setPrevAdvancing(false);
    setAdvanceError(null);
    setUnansweredMissing(null);
    transitionLockRef.current = null;
  }, [room.currentQuestionIndex, room.status]);

  // Host transitions countdown -> playing automatically when countdown completes
  useEffect(() => {
    if (!isHost || room.status !== 'countdown' || !room.countdownEndsAt) return;
    const key = `countdown:${room.roomCode}:${room.currentQuestionIndex}`;
    if (nowMs >= room.countdownEndsAt && transitionLockRef.current !== key) {
      transitionLockRef.current = key;
      satRoomService.startInstructionsOrCountdown(room.roomCode, 'playing').then((next) => {
        if (next) setRoom(next);
      });
    }
  }, [isHost, room.status, room.countdownEndsAt, room.roomCode, room.currentQuestionIndex, nowMs]);

  // Host reveals question review only after all connected players submit (unlimited time per question)
  useEffect(() => {
    if (!isHost || room.status !== 'playing') return;
    const key = `review:${room.roomCode}:${safeQuestionIndex}`;
    if (isQuestionRoundComplete(room, nowMs, currentQuestion.id) && transitionLockRef.current !== key) {
      transitionLockRef.current = key;
      satRoomService
        .enterQuestionReview(room.roomCode, safeQuestionIndex)
        .then((next) => {
          if (next) setRoom((prev) => reconcileSatRoom(prev, next));
        });
    }
  }, [isHost, room, safeQuestionIndex, currentQuestion.id, nowMs]);

  const mySubmission = useMemo(
    () =>
      room.submissions.find(
        (s) => s.playerId === session.playerId && s.questionId === currentQuestion.id
      ),
    [room.submissions, session.playerId, currentQuestion.id]
  );

  // Keyboard accessibility: keys A-D / 1-4 select option, Enter submits
  useEffect(() => {
    if (room.status !== 'playing' || mySubmission) return;
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toUpperCase();
      if (k === 'A' || k === '1') setSelectedOption('A');
      else if (k === 'B' || k === '2') setSelectedOption('B');
      else if (k === 'C' || k === '3') setSelectedOption('C');
      else if (k === 'D' || k === '4') setSelectedOption('D');
      else if (e.key === 'Enter' && selectedOption) {
        handleSubmit();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.status, mySubmission, selectedOption]);

  const handleSubmit = async (explicit?: SatOptionLetter) => {
    const choice = explicit ?? selectedOption;
    if (!choice || room.status !== 'playing' || mySubmission || submitting) return;
    setSubmitting(true);
    try {
      const updated = await satRoomService.submitAnswer(
        room.roomCode,
        session.playerId,
        currentQuestion.id,
        choice
      );
      if (updated) {
        setRoom(updated);
        const sub = updated.submissions.find(
          (s) => s.playerId === session.playerId && s.questionId === currentQuestion.id
        );
        if (sub?.isCorrect) audioService.playCorrect();
        else audioService.playWrong();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const computedBlue = computeTeamStanding('BLUE', room.participants, room.submissions, effectiveTotalQuestions);
  const computedOrange = computeTeamStanding('ORANGE', room.participants, room.submissions, effectiveTotalQuestions);
  const blueStanding = {
    ...computedBlue,
    normalizedScore:
      typeof room.blueScore === 'number' ? room.blueScore : computedBlue.normalizedScore,
    energyPercent:
      typeof room.blueEnergy === 'number' ? room.blueEnergy : computedBlue.energyPercent,
  };
  const orangeStanding = {
    ...computedOrange,
    normalizedScore:
      typeof room.orangeScore === 'number' ? room.orangeScore : computedOrange.normalizedScore,
    energyPercent:
      typeof room.orangeEnergy === 'number' ? room.orangeEnergy : computedOrange.energyPercent,
  };
  const leadingTeam = determineWinningTeam(blueStanding, orangeStanding);
  const blueCharacters = useMemo(
    () => getTeamPilotCharacters(room.participants, 'BLUE', 2),
    [room.participants]
  );
  const orangeCharacters = useMemo(
    () => getTeamPilotCharacters(room.participants, 'ORANGE', 2),
    [room.participants]
  );

  if (room.status === 'finished') {
    return (
      <SatTeamResults
        room={room}
        session={session}
        onPlayAgain={onPlayAgain}
        onReturnDashboard={onReturnDashboard}
      />
    );
  }

  // Instructions Screen (Synchronized Multiplayer Briefing)
  if (room.status === 'instructions') {
    return (
      <div className="flex-1 bg-[#0b1120] text-white flex items-center justify-center p-4 sm:p-8 overflow-y-auto">
        <div className="max-w-3xl w-full bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-10 shadow-2xl space-y-6">
          <div className="flex items-center justify-between gap-2">
            <span className="px-3 py-1 rounded-full bg-cyan-500/15 border border-cyan-400/30 text-cyan-300 text-[10px] font-black uppercase tracking-widest">
              Skybound Briefing · Room {room.roomCode}
            </span>
            <span className="text-xs font-bold text-slate-400">
              Your Team:{' '}
              <strong className={myTeam === 'BLUE' ? 'text-cyan-300' : 'text-orange-300'}>
                {TEAM_CONFIG[myTeam].name}
              </strong>
            </span>
          </div>

          <h2 className="text-2xl sm:text-3xl font-black uppercase tracking-tight">
            SKYBOUND – TEAM ENERGY RACE
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs sm:text-sm">
            <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800">
              <p className="font-black text-cyan-300 uppercase text-[11px] mb-1">1. Synchronized Questions</p>
              <p className="text-slate-300">
                Both teams receive the exact same {effectiveTotalQuestions} SAT questions simultaneously with unlimited time per question.
              </p>
            </div>
            <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800">
              <p className="font-black text-cyan-300 uppercase text-[11px] mb-1">2. Individual Answers</p>
              <p className="text-slate-300">
                Every student answers independently. Correct answers award +{POINTS_PER_CORRECT_ANSWER} pts and boost your vehicle.
              </p>
            </div>
            <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800">
              <p className="font-black text-cyan-300 uppercase text-[11px] mb-1">3. Fair Team Energy</p>
              <p className="text-slate-300">
                Team Energy is normalized by team member count so uneven team sizes stay 100% fair!
              </p>
            </div>
            <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800">
              <p className="font-black text-cyan-300 uppercase text-[11px] mb-1">4. Blind Submissions</p>
              <p className="text-slate-300">
                Answers stay hidden until everyone submits at their own pace—then both vehicles surge!
              </p>
            </div>
          </div>

          <div className="flex justify-end pt-2">
            {isHost ? (
              <button
                type="button"
                disabled={startingCountdown}
                onClick={async () => {
                  if (startingCountdown) return;
                  setStartingCountdown(true);
                  try {
                    const next = await satRoomService.startInstructionsOrCountdown(room.roomCode, 'countdown');
                    if (next) setRoom(next);
                  } finally {
                    setStartingCountdown(false);
                  }
                }}
                className="px-8 py-4 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 text-white font-black text-xs sm:text-sm uppercase tracking-widest shadow-xl flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Play size={16} />
                <span>{startingCountdown ? 'Launching...' : 'Start Countdown'}</span>
              </button>
            ) : (
              <p className="text-xs font-bold uppercase tracking-widest text-cyan-300 animate-pulse">
                Waiting for host to launch countdown...
              </p>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Synchronized Countdown Screen
  if (room.status === 'countdown') {
    const secs = room.countdownEndsAt
      ? Math.max(1, Math.ceil((room.countdownEndsAt - nowMs) / 1000))
      : 3;
    return (
      <div className="flex-1 bg-[#0b1120] text-white flex flex-col items-center justify-center p-6 text-center gap-4">
        <Rocket size={44} className="text-cyan-400 animate-bounce" />
        <p className="text-xs font-black uppercase tracking-[0.3em] text-cyan-300">
          Engines Charging · Room {room.roomCode}
        </p>
        <div className="text-7xl sm:text-8xl font-black text-white tabular-nums">{secs}</div>
        <p className="text-sm text-slate-400 font-semibold">
          Get ready, {session.studentName}! {TEAM_CONFIG[myTeam].name}
        </p>
      </div>
    );
  }

  const isReview = room.status === 'question_review';
  const currentSubs = room.submissions.filter((s) => s.questionId === currentQuestion.id);
  const myAnimState: CharacterAnimationState = isReview
    ? mySubmission?.isCorrect
      ? 'celebrate'
      : 'incorrect'
    : mySubmission
    ? 'running'
    : selectedOption
    ? 'thinking'
    : 'idle';

  const blueRoundCorrect = currentSubs.some((s) => s.teamId === 'BLUE' && s.isCorrect);
  const orangeRoundCorrect = currentSubs.some((s) => s.teamId === 'ORANGE' && s.isCorrect);
  const blueAnim: CharacterAnimationState = isReview && blueRoundCorrect ? 'celebrate' : 'running';
  const orangeAnim: CharacterAnimationState = isReview && orangeRoundCorrect ? 'celebrate' : 'running';

  const renderTeamStatusPanel = (teamId: SatTeamId) => {
    const isBlue = teamId === 'BLUE';
    const standing = isBlue ? blueStanding : orangeStanding;
    const members = room.participants.filter((p) => p.teamId === teamId);

    return (
      <div
        className={`rounded-2xl border p-3.5 space-y-2.5 ${
          isBlue ? 'bg-blue-950/40 border-blue-500/35' : 'bg-orange-950/30 border-orange-500/35'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className={`text-[10px] font-black uppercase tracking-widest truncate ${isBlue ? 'text-cyan-300' : 'text-orange-300'}`}>
              {TEAM_CONFIG[teamId].name}
            </p>
            <p className="text-xs font-bold text-slate-300">
              Energy: <span className="text-white font-black">{standing.energyPercent}%</span> ·{' '}
              Score: <span className="text-white font-black">{standing.normalizedScore}</span>
            </p>
          </div>
          <span
            className={`px-2 py-1 rounded-lg text-[10px] font-black ${
              isBlue ? 'bg-blue-600/30 text-blue-200' : 'bg-orange-500/30 text-orange-200'
            }`}
          >
            Pos {standing.energyPercent}%
          </span>
        </div>

        <div className="h-2 bg-slate-800 rounded-full overflow-hidden">
          <div
            className={`h-full transition-all duration-700 ${
              isBlue ? 'bg-gradient-to-r from-blue-500 to-cyan-400' : 'bg-gradient-to-r from-orange-500 to-amber-400'
            }`}
            style={{ width: `${Math.max(4, standing.energyPercent)}%` }}
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {members.map((m) => {
            const sub = currentSubs.find((s) => s.playerId === m.playerId);
            const char = CHARACTERS.find((c) => c.id === m.characterId) ?? CHARACTERS[0];
            let statusLabel = 'Thinking';
            let statusStyle = 'bg-slate-800 text-slate-300';
            if (isReview) {
              statusLabel = sub?.isCorrect ? 'Correct ✓' : 'Missed';
              statusStyle = sub?.isCorrect
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                : 'bg-rose-500/20 text-rose-300 border border-rose-500/40';
            } else if (sub) {
              statusLabel = 'Locked In';
              statusStyle = 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40';
            }
            return (
              <div
                key={m.playerId}
                className="flex items-center gap-1.5 bg-slate-900/80 border border-slate-800 rounded-lg px-2 py-1 text-[11px]"
              >
                <span
                  className="w-4 h-4 rounded text-[9px] font-black text-white flex items-center justify-center"
                  style={{ backgroundColor: char.primaryColor }}
                >
                  {char.name[0]}
                </span>
                <span className="font-bold text-white truncate max-w-[90px]">{m.studentName}</span>
                <span className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${statusStyle}`}>
                  {statusLabel}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#0b1120] text-white overflow-y-auto">
      {/* Top Multiplayer HUD */}
      <div className="sticky top-0 z-30 bg-slate-950/95 backdrop-blur-md border-b border-slate-800 px-3 sm:px-6 py-2.5">
        <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="px-2.5 py-1 rounded-lg bg-cyan-500/15 border border-cyan-400/30 text-cyan-300 text-[10px] font-black uppercase tracking-widest flex items-center gap-1">
              <Shield size={12} /> ROOM {room.roomCode}
            </span>
            <span className="text-xs font-black uppercase text-white">
              PLAYER: <span className="text-cyan-300">{session.studentName}</span>
            </span>
            <span className="hidden md:inline-block text-xs font-black uppercase text-slate-400">
              {currentQuestion.levelCode} · Q{safeQuestionIndex + 1}/{effectiveTotalQuestions}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden sm:flex items-center gap-2">
              <span className="text-[10px] font-black uppercase text-slate-400">
                STAGE {safeQuestionIndex + 1}/{effectiveTotalQuestions}
              </span>
              <div className="w-28 h-2 bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-blue-500 to-cyan-400 transition-all duration-500"
                  style={{ width: `${((safeQuestionIndex + (isReview ? 1 : 0)) / effectiveTotalQuestions) * 100}%` }}
                />
              </div>
            </div>

            {isReview && (
              <div className="px-3 py-1 rounded-lg font-black text-xs tabular-nums flex items-center gap-1.5 border bg-slate-900 border-slate-700 text-cyan-300">
                <span>REVIEW</span>
              </div>
            )}

            <button
              type="button"
              onClick={onToggleMute}
              aria-label={isMuted ? 'Unmute sound' : 'Mute sound'}
              className="p-2 rounded-lg bg-slate-900 border border-slate-800 text-slate-300 hover:text-white cursor-pointer"
            >
              {isMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
            </button>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 max-w-[1440px] w-full mx-auto p-3 sm:p-5 flex flex-col gap-4">
        {/* Dual Team Status Panels */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {renderTeamStatusPanel('BLUE')}
          {renderTeamStatusPanel('ORANGE')}
        </div>

        {/* 3D Racing Environment + Side Question Panel */}
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch min-h-[380px]">
          {/* Large 3D Skybound Racing World */}
          <div className="lg:col-span-7 rounded-2xl border border-slate-800 bg-slate-950 overflow-hidden relative min-h-[290px] sm:min-h-[380px] flex flex-col">
            <div className="absolute top-3 left-3 right-3 z-10 flex flex-wrap justify-between items-center gap-2 pointer-events-none">
              <div className="px-3 py-1.5 rounded-xl bg-slate-950/80 backdrop-blur-md border border-slate-700/80">
                <p className="text-[9px] font-black uppercase tracking-widest text-cyan-300">
                  {currentQuestion.levelCode} · {currentQuestion.levelTitle}
                </p>
                <p className="text-xs font-bold text-white">{currentQuestion.environmentTitle}</p>
              </div>
              <div className="px-3 py-1.5 rounded-xl bg-slate-950/80 backdrop-blur-md border border-slate-700/80 text-[11px] font-semibold text-slate-200 flex items-center gap-1.5">
                <Flag size={13} className="text-amber-400" />
                <span>{currentQuestion.mechanicDescription}</span>
              </div>
            </div>

            <div className="flex-1">
              <Skybound3DScene
                biome={currentQuestion.biome}
                levelNumber={safeQuestionIndex + 1}
                totalQuestions={effectiveTotalQuestions}
                blueEnergy={blueStanding.energyPercent}
                orangeEnergy={orangeStanding.energyPercent}
                blueScore={blueStanding.normalizedScore}
                orangeScore={orangeStanding.normalizedScore}
                leadingTeam={leadingTeam}
                myTeam={myTeam}
                myCharacterId={me?.characterId ?? session.characterId ?? 'nova'}
                blueCharacters={blueCharacters}
                orangeCharacters={orangeCharacters}
                myAnimationState={myAnimState}
                blueAnimState={blueAnim}
                orangeAnimState={orangeAnim}
              />
            </div>
          </div>

          {/* Synchronized SAT Question Panel */}
          <div className="lg:col-span-5 rounded-2xl border border-slate-800 bg-slate-900/95 p-5 sm:p-6 flex flex-col justify-between gap-4 shadow-2xl">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="px-2.5 py-1 rounded-md bg-violet-500/20 border border-violet-400/30 text-violet-300 text-[10px] font-black uppercase tracking-widest">
                  Q{safeQuestionIndex + 1}/{effectiveTotalQuestions} · {currentQuestion.topicName}
                </span>
                <span className="text-[11px] font-bold text-slate-400">
                  +{currentQuestion.points ?? POINTS_PER_CORRECT_ANSWER} pts
                </span>
              </div>
              <h3 className="text-lg sm:text-xl font-black text-white leading-snug">
                {currentQuestion.question}
              </h3>
            </div>

            <div className="grid grid-cols-1 gap-2.5">
              {currentQuestion.options.map((opt) => {
                const chosen = mySubmission?.selectedOption === opt.letter || (!mySubmission && selectedOption === opt.letter);
                const locked = Boolean(mySubmission) || isReview || submitting;

                let optStyle =
                  'bg-slate-950/70 border-slate-800 text-slate-200 hover:border-cyan-400/70 hover:bg-slate-800/80';
                if (isReview) {
                  const isVerifiedAnswer = currentSubs[0]?.correctOption === opt.letter;
                  if (isVerifiedAnswer) {
                    optStyle = 'bg-emerald-500/20 border-emerald-400 text-emerald-200';
                  } else if (chosen && !mySubmission?.isCorrect) {
                    optStyle = 'bg-rose-500/20 border-rose-400 text-rose-200';
                  }
                } else if (chosen) {
                  optStyle = 'bg-blue-600/25 border-cyan-400 text-white ring-1 ring-cyan-400/50';
                }

                return (
                  <button
                    key={opt.letter}
                    type="button"
                    disabled={locked}
                    onClick={() => setSelectedOption(opt.letter)}
                    className={`p-3.5 rounded-xl border text-left transition-all flex items-center gap-3 cursor-pointer disabled:cursor-default ${optStyle}`}
                  >
                    <span
                      className={`w-8 h-8 rounded-lg flex items-center justify-center font-black text-xs shrink-0 ${
                        chosen ? 'bg-cyan-400 text-slate-950' : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {opt.letter}
                    </span>
                    <span className="font-bold text-sm">{opt.text}</span>
                  </button>
                );
              })}
            </div>

            {/* Submission / Review Footer */}
            <div className="pt-2 border-t border-slate-800 space-y-3">
              {!isReview && mySubmission && (
                <div className="p-3 rounded-xl bg-cyan-500/15 border border-cyan-400/30 text-cyan-200 text-xs font-bold flex items-center gap-2">
                  <Zap size={15} className="text-cyan-300 shrink-0" />
                  <span>Answer locked in! Waiting for all teammates & opponents to submit...</span>
                </div>
              )}

              {isReview && (
                <div
                  className={`p-3 rounded-xl border text-xs font-bold flex items-center gap-2 ${
                    mySubmission?.isCorrect
                      ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                      : 'bg-amber-500/15 border-amber-400/40 text-amber-200'
                  }`}
                >
                  {mySubmission?.isCorrect ? (
                    <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />
                  ) : (
                    <Sparkles size={16} className="text-amber-300 shrink-0" />
                  )}
                  <span>
                    {mySubmission?.isCorrect
                      ? 'Correct! Vehicle thrusters surged forward (+100 pts).'
                      : currentSubs[0]
                      ? `Round complete! Verified answer: ${currentSubs[0].correctOption}) ${currentSubs[0].correctText}. Keep racing!`
                      : 'Round complete! Advancing to the next sector.'}
                  </span>
                </div>
              )}

              {!isReview ? (
                <div className="space-y-2">
                  <button
                    type="button"
                    disabled={!selectedOption || Boolean(mySubmission) || submitting}
                    onClick={() => handleSubmit()}
                    className="w-full py-3.5 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 hover:brightness-110 text-white font-black text-xs uppercase tracking-widest shadow-lg disabled:opacity-40 flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Send size={15} />
                    <span>
                      {mySubmission ? 'Submitted ✓' : submitting ? 'Locking Answer...' : 'Submit Answer'}
                    </span>
                  </button>
                  {isHost && safeQuestionIndex > 0 && (
                    <button
                      type="button"
                      disabled={prevAdvancing}
                      onClick={async () => {
                        if (prevAdvancingRef.current || safeQuestionIndex <= 0) return;
                        prevAdvancingRef.current = true;
                        setPrevAdvancing(true);
                        setAdvanceError(null);
                        try {
                          const prevRoom = await satRoomService.previousQuestion(
                            room.roomCode,
                            session.playerId,
                            safeQuestionIndex
                          );
                          if (prevRoom) setRoom((p) => reconcileSatRoom(p, prevRoom));
                        } catch (err) {
                          setAdvanceError(
                            err instanceof Error ? err.message : 'Unable to return to previous question.'
                          );
                        } finally {
                          prevAdvancingRef.current = false;
                          setPrevAdvancing(false);
                        }
                      }}
                      className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-black text-[11px] uppercase tracking-widest disabled:opacity-50 flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <ArrowLeft size={14} />
                      <span>{prevAdvancing ? 'Returning...' : 'Previous Question'}</span>
                    </button>
                  )}
                </div>
              ) : isHost ? (
                <div className="space-y-2">
                  {advanceError && (
                    <p className="text-center text-xs font-bold text-rose-400">{advanceError}</p>
                  )}
                  {unansweredMissing && unansweredMissing.length > 0 && (
                    <div className="rounded-xl bg-amber-500/15 border border-amber-400/40 p-3 text-xs text-amber-200 space-y-1">
                      <p className="font-black uppercase text-[11px] text-amber-300">
                        Unanswered Questions Detected: {unansweredMissing.map((n) => `Q${n}`).join(', ')}
                      </p>
                      <p className="text-[11px]">
                        Use Previous Question to let students complete missing questions, or click View Championship Results again to finalize anyway.
                      </p>
                    </div>
                  )}
                  <div className="flex gap-2">
                    {safeQuestionIndex > 0 && (
                      <button
                        type="button"
                        disabled={prevAdvancing || advancing}
                        onClick={async () => {
                          if (prevAdvancingRef.current || safeQuestionIndex <= 0) return;
                          prevAdvancingRef.current = true;
                          setPrevAdvancing(true);
                          setAdvanceError(null);
                          setUnansweredMissing(null);
                          try {
                            const prevRoom = await satRoomService.previousQuestion(
                              room.roomCode,
                              session.playerId,
                              safeQuestionIndex
                            );
                            if (prevRoom) setRoom((p) => reconcileSatRoom(p, prevRoom));
                          } catch (err) {
                            setAdvanceError(
                              err instanceof Error ? err.message : 'Unable to return to previous question.'
                            );
                          } finally {
                            prevAdvancingRef.current = false;
                            setPrevAdvancing(false);
                          }
                        }}
                        className="px-4 py-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-black text-xs uppercase tracking-widest disabled:opacity-50 flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <ArrowLeft size={15} />
                        <span>{prevAdvancing ? 'Returning...' : 'Previous'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={advancing || prevAdvancing}
                      onClick={async () => {
                        if (advancingRef.current || room.status !== 'question_review') return;
                        const isFinalQuestion = safeQuestionIndex + 1 >= effectiveTotalQuestions;
                        if (isFinalQuestion && unansweredMissing === null) {
                          const missing = findUnansweredQuestionNumbers(room, satQuestions);
                          if (missing.length > 0) {
                            setUnansweredMissing(missing);
                            return;
                          }
                        }
                        advancingRef.current = true;
                        setAdvancing(true);
                        setAdvanceError(null);
                        setUnansweredMissing(null);
                        const expectedIdx = safeQuestionIndex;
                        try {
                          const next = await satRoomService.advanceNextQuestionOrFinish(
                            room.roomCode,
                            expectedIdx
                          );
                          if (next) {
                            setRoom((prev) => reconcileSatRoom(prev, next));
                            if (
                              next.status === 'question_review' &&
                              next.currentQuestionIndex === expectedIdx
                            ) {
                              advancingRef.current = false;
                              setAdvancing(false);
                              setAdvanceError('Could not advance stage. Please try again.');
                            }
                          } else {
                            const fresh = await satRoomService.getRoom(room.roomCode);
                            if (fresh && (fresh.status !== 'question_review' || fresh.currentQuestionIndex !== expectedIdx)) {
                              setRoom((prev) => reconcileSatRoom(prev, fresh));
                            } else {
                              advancingRef.current = false;
                              setAdvancing(false);
                              setAdvanceError('Could not load next question. Please try again.');
                            }
                          }
                        } catch {
                          const fresh = await satRoomService.getRoom(room.roomCode).catch(() => null);
                          if (fresh && (fresh.status !== 'question_review' || fresh.currentQuestionIndex !== expectedIdx)) {
                            setRoom((prev) => reconcileSatRoom(prev, fresh));
                          } else {
                            advancingRef.current = false;
                            setAdvancing(false);
                            setAdvanceError('Network delay advancing question. Click to retry.');
                          }
                        }
                      }}
                      className="flex-1 py-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs uppercase tracking-widest shadow-lg disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <span>
                        {advancing
                          ? safeQuestionIndex + 1 < effectiveTotalQuestions
                            ? 'Loading Next Question...'
                            : 'Finalizing Results...'
                          : safeQuestionIndex + 1 < effectiveTotalQuestions
                          ? 'Launch Next Stage'
                          : unansweredMissing && unansweredMissing.length > 0
                          ? 'Confirm & View Results'
                          : 'View Championship Results'}
                      </span>
                      <ArrowRight size={16} />
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-center text-xs font-bold uppercase tracking-widest text-cyan-300 animate-pulse">
                  Host is advancing to next stage...
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

