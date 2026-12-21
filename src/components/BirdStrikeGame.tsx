import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Camera,
  CheckCircle2,
  Clock,
  Crosshair,
  Eye,
  Send,
  Shield,
  ShieldAlert,
  Sparkles,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import {
  BIRD_ATTACK_TIMEOUT_SECONDS,
  BIRD_BATTLE_QUESTION_COUNT,
  getAvailableBirdsForPlayer,
  getBirdBattleQuestions,
  getTeamBirdStats,
  hasPendingAttackLaunchesOrFlights,
  isBirdQuestionPhaseComplete,
  isTeamEliminated,
} from '../engine/birdBattleEngine';
import { TEAM_CONFIG } from '../engine/satMultiplayerEngine';
import { audioService } from '../services/audioService';
import { birdBattleRoomService } from '../services/birdBattleRoomService';
import { refreshQuestionBankFromServer } from '../services/questionBankService';
import type {
  BirdBattleRoom,
  BuildingBlockSnapshot,
  PlayerSession,
  SatOptionLetter,
  SatTeamId,
} from '../types/game';
import { BirdStrike3DArena } from './BirdStrike3DArena';
import { BirdStrikeResults } from './BirdStrikeResults';

interface BirdStrikeGameProps {
  initialRoom: BirdBattleRoom;
  session: PlayerSession;
  isMuted: boolean;
  onToggleMute: () => void;
  onPlayAgain: () => void;
  onReturnDashboard: () => void;
}

export function BirdStrikeGame({
  initialRoom,
  session,
  isMuted,
  onToggleMute,
  onPlayAgain,
  onReturnDashboard,
}: BirdStrikeGameProps) {
  const [room, setRoom] = useState<BirdBattleRoom>(initialRoom);
  const [selectedOption, setSelectedOption] = useState<SatOptionLetter | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [advancing, setAdvancing] = useState(false);
  const [nowMs, setNowMs] = useState(Date.now());
  const [unlockNotice, setUnlockNotice] = useState<'unlocked' | 'missed' | null>(null);
  const [cameraViewMode, setCameraViewMode] = useState<'auto' | 'overview' | 'slingshot'>('auto');
  const [launchError, setLaunchError] = useState<string | null>(null);
  const attackDelayRef = useRef<number | null>(null);
  const transitionLockRef = useRef<string | null>(null);
  const advancingRef = useRef(false);

  const [questions, setQuestions] = useState(() => getBirdBattleQuestions());
  const currentQuestion = questions[room.currentQuestionIndex] ?? questions[0];

  useEffect(() => {
    refreshQuestionBankFromServer('bird_strike').then(() => {
      setQuestions(getBirdBattleQuestions());
    });
  }, []);
  const isHost = room.hostPlayerId === session.playerId;
  const me = room.participants.find((p) => p.playerId === session.playerId);
  const myTeam: SatTeamId = me?.teamId ?? 'BLUE';

  // Synchronize live room updates across tabs & Supabase
  useEffect(() => {
    const unsub = birdBattleRoomService.subscribeRoom(room.roomCode, (updated) => {
      setRoom(updated);
    });
    let pollInFlight = false;
    const pollDelay = 3500 + Math.floor(Math.random() * 800);
    const poll = window.setInterval(async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (birdBattleRoomService.isRealtimeSubscribed(room.roomCode)) return;
      if (pollInFlight) return;
      pollInFlight = true;
      try {
        const fresh = await birdBattleRoomService.getRoom(room.roomCode);
        if (!fresh) return;
        setRoom((prev) =>
          prev.updatedAt === fresh.updatedAt &&
          prev.status === fresh.status &&
          prev.currentQuestionIndex === fresh.currentQuestionIndex &&
          prev.submissions.length === fresh.submissions.length &&
          prev.launches.length === fresh.launches.length &&
          prev.blueScore === fresh.blueScore &&
          prev.orangeScore === fresh.orangeScore
            ? prev
            : fresh
        );
      } finally {
        pollInFlight = false;
      }
    }, pollDelay);
    return () => {
      unsub();
      window.clearInterval(poll);
    };
  }, [room.roomCode]);

  // Connection presence listeners
  useEffect(() => {
    const onOffline = () => {
      birdBattleRoomService.markConnection(room.roomCode, session.playerId, false);
    };
    const onOnline = async () => {
      const refreshed = await birdBattleRoomService.markConnection(room.roomCode, session.playerId, true);
      if (refreshed) setRoom(refreshed);
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [room.roomCode, session.playerId]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  // Reset per-question transient UI and advance locks on advance
  useEffect(() => {
    setSelectedOption(null);
    setUnlockNotice(null);
    setLaunchError(null);
    advancingRef.current = false;
    setAdvancing(false);
  }, [room.currentQuestionIndex, room.status]);

  // Host transitions Question Phase -> Attack Phase after a brief 1.3s feedback beat once all submit or timer expires
  useEffect(() => {
    if (!isHost || room.status !== 'playing') {
      if (attackDelayRef.current !== null) {
        window.clearTimeout(attackDelayRef.current);
        attackDelayRef.current = null;
      }
      return;
    }
    const expectedIdx = room.currentQuestionIndex;
    const key = `attack:${room.roomCode}:${expectedIdx}`;
    if (isBirdQuestionPhaseComplete(room, nowMs) && transitionLockRef.current !== key) {
      if (attackDelayRef.current === null) {
        attackDelayRef.current = window.setTimeout(() => {
          attackDelayRef.current = null;
          transitionLockRef.current = key;
          birdBattleRoomService.enterAttackPhase(room.roomCode, expectedIdx).then((next) => {
            if (next) setRoom(next);
          });
        }, 1300);
      }
    }
  }, [isHost, room, nowMs]);

  useEffect(() => {
    return () => {
      if (attackDelayRef.current !== null) {
        window.clearTimeout(attackDelayRef.current);
      }
    };
  }, []);

  const mySubmission = useMemo(
    () =>
      room.submissions.find(
        (s) => s.playerId === session.playerId && s.questionId === currentQuestion.id
      ),
    [room.submissions, session.playerId, currentQuestion.id]
  );

  // If my answer arrived and hasn't shown notice yet, show feedback notification
  useEffect(() => {
    if (!mySubmission) return;
    setUnlockNotice(mySubmission.isCorrect ? 'unlocked' : 'missed');
  }, [mySubmission]);

  // Keyboard selection during Question Phase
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
      const updated = await birdBattleRoomService.submitAnswer(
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
        if (sub?.isCorrect) {
          audioService.playCorrect();
          audioService.playBirdUnlocked();
          setUnlockNotice('unlocked');
        } else {
          audioService.playWrong();
          setUnlockNotice('missed');
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (room.status === 'finished') {
    return (
      <BirdStrikeResults
        room={room}
        session={session}
        onPlayAgain={onPlayAgain}
        onReturnDashboard={onReturnDashboard}
      />
    );
  }

  const secondsLeft =
    room.status === 'playing' && room.questionStartedAt
      ? Math.max(0, room.questionDurationSeconds - Math.floor((nowMs - room.questionStartedAt) / 1000))
      : room.status === 'attack_phase' && room.attackStartedAt
      ? Math.max(0, BIRD_ATTACK_TIMEOUT_SECONDS - Math.floor((nowMs - room.attackStartedAt) / 1000))
      : room.questionDurationSeconds;

  const isAttackPhase = room.status === 'attack_phase';
  const myAvailableBirds = getAvailableBirdsForPlayer(room.birds, session.playerId);
  const myActiveBird = isAttackPhase && !isTeamEliminated(room, myTeam) ? myAvailableBirds[0] ?? null : null;
  const blueBirdStats = getTeamBirdStats(room.birds, 'BLUE');
  const orangeBirdStats = getTeamBirdStats(room.birds, 'ORANGE');
  const unresolvedFlights = room.launches.some((l) => !l.resolved);
  const stillPendingAttacks = hasPendingAttackLaunchesOrFlights(room);
  const canHostAdvance =
    isHost &&
    isAttackPhase &&
    !unresolvedFlights &&
    (!stillPendingAttacks || secondsLeft <= 0);

  const handleLaunchBird = async (
    birdId: string,
    origin: [number, number, number],
    velocity: [number, number, number]
  ) => {
    setLaunchError(null);
    const res = await birdBattleRoomService.launchBird(
      room.roomCode,
      session.playerId,
      birdId,
      origin,
      velocity
    );
    if (res.error) {
      setLaunchError(res.error);
    }
    if (res.room) {
      setRoom(res.room);
    }
  };

  const handleResolveLaunch = async (
    launchId: string,
    updatedBlocks: BuildingBlockSnapshot[]
  ) => {
    const updated = await birdBattleRoomService.resolveLaunchPhysics(
      room.roomCode,
      launchId,
      updatedBlocks
    );
    if (updated) {
      setRoom(updated);
    }
  };

  const currentSubs = room.submissions.filter((s) => s.questionId === currentQuestion.id);

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#0b1120] text-white overflow-y-auto">
      {/* TOP HUD */}
      <div className="sticky top-0 z-30 bg-slate-950/95 backdrop-blur-md border-b border-slate-800 px-3 sm:px-5 py-2.5">
        <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <span className="px-2.5 py-1 rounded-lg bg-orange-500/20 border border-orange-400/35 text-orange-300 text-[10px] font-black uppercase tracking-widest flex items-center gap-1">
              <Crosshair size={12} /> BIRD STRIKE · ROOM {room.roomCode}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-cyan-300 text-[11px] font-black uppercase">
              Question {room.currentQuestionIndex + 1}/{BIRD_BATTLE_QUESTION_COUNT}
            </span>
            <span
              className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider ${
                isAttackPhase
                  ? 'bg-amber-400 text-slate-950'
                  : 'bg-blue-600/30 text-blue-200 border border-blue-500/40'
              }`}
            >
              {isAttackPhase ? 'Attack Phase · Slingshot Active' : 'Question Phase'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setCameraViewMode((m) =>
                  m === 'auto' ? 'overview' : m === 'overview' ? 'slingshot' : 'auto'
                )
              }
              className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 hover:text-amber-300 text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
              title="Toggle 3D Camera Angle"
            >
              <Camera size={13} />
              <span>Cam: {cameraViewMode}</span>
            </button>

            <div
              className={`px-3 py-1 rounded-lg font-black text-xs tabular-nums flex items-center gap-1.5 border ${
                secondsLeft <= 7
                  ? 'bg-rose-500/20 border-rose-500/50 text-rose-300 animate-pulse'
                  : 'bg-slate-900 border-slate-700 text-amber-300'
              }`}
            >
              <Clock size={13} />
              <span>{secondsLeft}s</span>
            </div>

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

      {/* Building Health & Team Scores Header Row */}
      <div className="max-w-[1440px] w-full mx-auto px-3 sm:px-5 pt-3 grid grid-cols-1 md:grid-cols-2 gap-3">
        {/* Team Blue Building Status */}
        <div className="rounded-2xl border border-blue-500/35 bg-blue-950/35 p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-black uppercase tracking-wider text-cyan-300">
                TEAM BLUE BUILDING: {room.blueHealth}% HEALTH
              </p>
              <p className="text-[11px] font-bold text-slate-300">
                Score: <strong className="text-white">{room.blueScore}</strong> · Birds Ready:{' '}
                <strong className="text-cyan-300">{blueBirdStats.available}</strong>
              </p>
            </div>
            {room.blueHealth <= 0 && (
              <span className="px-2 py-0.5 rounded bg-rose-500/25 text-rose-300 text-[10px] font-black uppercase inline-flex items-center gap-1">
                <ShieldAlert size={12} /> ELIMINATED
              </span>
            )}
          </div>
          <div className="h-2.5 bg-slate-900 rounded-full overflow-hidden border border-slate-800">
            <div
              className="h-full bg-gradient-to-r from-blue-600 to-cyan-400 transition-all duration-500"
              style={{ width: `${Math.max(0, room.blueHealth)}%` }}
            />
          </div>
        </div>

        {/* Team Orange Building Status */}
        <div className="rounded-2xl border border-orange-500/35 bg-orange-950/30 p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-black uppercase tracking-wider text-orange-300">
                TEAM ORANGE BUILDING: {room.orangeHealth}% HEALTH
              </p>
              <p className="text-[11px] font-bold text-slate-300">
                Score: <strong className="text-white">{room.orangeScore}</strong> · Birds Ready:{' '}
                <strong className="text-amber-300">{orangeBirdStats.available}</strong>
              </p>
            </div>
            {room.orangeHealth <= 0 && (
              <span className="px-2 py-0.5 rounded bg-rose-500/25 text-rose-300 text-[10px] font-black uppercase inline-flex items-center gap-1">
                <ShieldAlert size={12} /> ELIMINATED
              </span>
            )}
          </div>
          <div className="h-2.5 bg-slate-900 rounded-full overflow-hidden border border-slate-800">
            <div
              className="h-full bg-gradient-to-r from-orange-600 to-amber-400 transition-all duration-500"
              style={{ width: `${Math.max(0, room.orangeHealth)}%` }}
            />
          </div>
        </div>
      </div>

      {/* MAIN ARENA & QUESTION INTERFACE */}
      <div className="flex-1 max-w-[1440px] w-full mx-auto p-3 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch min-h-[380px]">
        {/* Interactive 3D Slingshot Battleground */}
        <div
          className={`${
            isAttackPhase ? 'lg:col-span-9' : 'lg:col-span-7'
          } rounded-2xl border border-slate-800 bg-slate-950 overflow-hidden relative min-h-[340px] sm:min-h-[420px] flex flex-col transition-all`}
        >
          <BirdStrike3DArena
            myTeam={myTeam}
            myPlayerId={session.playerId}
            phase={room.status}
            blocks={room.blocks}
            launches={room.launches}
            availableBird={myActiveBird}
            cameraViewMode={cameraViewMode}
            onLaunchBird={handleLaunchBird}
            onResolveLaunch={handleResolveLaunch}
          />
        </div>

        {/* Right Panel: SAT Question Card OR Attack Phase Tactical Feed */}
        <div
          className={`${
            isAttackPhase ? 'lg:col-span-3' : 'lg:col-span-5'
          } rounded-2xl border border-slate-800 bg-slate-900/95 p-4 sm:p-5 flex flex-col justify-between gap-4 shadow-2xl`}
        >
          {!isAttackPhase ? (
            <>
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="px-2.5 py-1 rounded-md bg-amber-500/20 border border-amber-400/35 text-amber-300 text-[10px] font-black uppercase tracking-widest">
                    Q{room.currentQuestionIndex + 1}/{BIRD_BATTLE_QUESTION_COUNT} ·{' '}
                    {currentQuestion.topicName}
                  </span>
                  <span className="text-[11px] font-bold text-cyan-300">+1 Bird on Correct</span>
                </div>
                <h3 className="text-lg sm:text-xl font-black text-white leading-snug">
                  {currentQuestion.question}
                </h3>
              </div>

              <div className="grid grid-cols-1 gap-2.5">
                {currentQuestion.options.map((opt) => {
                  const chosen =
                    mySubmission?.selectedOption === opt.letter ||
                    (!mySubmission && selectedOption === opt.letter);
                  const locked = Boolean(mySubmission) || submitting;

                  let optStyle =
                    'bg-slate-950/70 border-slate-800 text-slate-200 hover:border-amber-400/70 hover:bg-slate-800/80';
                  if (mySubmission) {
                    if (opt.letter === mySubmission.correctOption) {
                      optStyle = 'bg-emerald-500/20 border-emerald-400 text-emerald-200';
                    } else if (chosen && !mySubmission.isCorrect) {
                      optStyle = 'bg-rose-500/20 border-rose-400 text-rose-200';
                    }
                  } else if (chosen) {
                    optStyle = 'bg-amber-500/20 border-amber-400 text-white ring-1 ring-amber-400/50';
                  }

                  return (
                    <button
                      key={opt.letter}
                      type="button"
                      disabled={locked}
                      onClick={() => setSelectedOption(opt.letter)}
                      className={`p-3 rounded-xl border text-left transition-all flex items-center gap-3 cursor-pointer disabled:cursor-default ${optStyle}`}
                    >
                      <span
                        className={`w-8 h-8 rounded-lg flex items-center justify-center font-black text-xs shrink-0 ${
                          chosen ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {opt.letter}
                      </span>
                      <span className="font-bold text-sm">{opt.text}</span>
                    </button>
                  );
                })}
              </div>

              <div className="pt-2 border-t border-slate-800 space-y-3">
                {unlockNotice === 'unlocked' && (
                  <div
                    role="status"
                    className="p-3 rounded-xl bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 text-xs font-black uppercase tracking-wider flex items-center gap-2 animate-bounce"
                  >
                    <Sparkles size={16} className="text-amber-300 shrink-0" />
                    <span>BIRD UNLOCKED! Get ready to aim &amp; launch!</span>
                  </div>
                )}

                {unlockNotice === 'missed' && mySubmission && (
                  <div
                    role="status"
                    className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/40 text-rose-200 text-xs font-bold flex items-center gap-2"
                  >
                    <XCircle size={16} className="text-rose-400 shrink-0" />
                    <span>
                      Not quite! Answer: {mySubmission.correctOption}) {mySubmission.correctText}. Cheer on your squad next round!
                    </span>
                  </div>
                )}

                <button
                  type="button"
                  disabled={!selectedOption || Boolean(mySubmission) || submitting}
                  onClick={() => handleSubmit()}
                  className="w-full py-3.5 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 hover:brightness-110 text-slate-950 font-black text-xs uppercase tracking-widest shadow-lg disabled:opacity-40 flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Send size={15} />
                  <span>
                    {mySubmission
                      ? 'Submitted · Waiting for Squad'
                      : submitting
                      ? 'Verifying Answer...'
                      : 'Submit Answer'}
                  </span>
                </button>
              </div>
            </>
          ) : (
            <div className="flex flex-col justify-between h-full gap-4">
              <div className="space-y-3">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-400/20 border border-amber-400/40 text-amber-300 text-[10px] font-black uppercase tracking-widest">
                  <Crosshair size={13} /> Attack Phase
                </div>
                <h3 className="text-lg font-black uppercase tracking-tight">
                  {myActiveBird
                    ? 'Slingshot Armed & Ready!'
                    : unresolvedFlights
                    ? 'Bird Strike In Flight!'
                    : 'Round Strikes Summary'}
                </h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {myActiveBird
                    ? 'Click and drag backward on your bird inside the 3D slingshot, align the trajectory arc onto the rival fortress, and release to fire!'
                    : mySubmission?.isCorrect
                    ? 'Your bird projectile has been launched! Watch the fortress impact and structural physics collapse.'
                    : 'No bird unlocked this round. Watch the 3D siege and prepare for the next SAT challenge!'}
                </p>

                {launchError && (
                  <p className="p-2.5 rounded-xl bg-rose-500/20 border border-rose-500/40 text-rose-200 text-xs font-bold">
                    {launchError}
                  </p>
                )}

                {/* Player Submission & Attack Status List (scrollable for 35+ players) */}
                <div className="space-y-1.5 pt-2">
                  <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                    Squad Attack Status ({room.participants.length} Players)
                  </p>
                  <div className="space-y-1.5 max-h-[210px] overflow-y-auto pr-1">
                    {room.participants.map((p) => {
                    const pSub = currentSubs.find((s) => s.playerId === p.playerId);
                    const pBird = room.birds.find(
                      (b) => b.playerId === p.playerId && b.questionId === currentQuestion.id
                    );
                    let badge = 'No Bird';
                    let badgeCls = 'bg-slate-800 text-slate-400';
                    if (pBird) {
                      if (pBird.used) {
                        badge = 'Launched ✓';
                        badgeCls = 'bg-emerald-500/20 text-emerald-300';
                      } else {
                        badge = 'Ready to Aim';
                        badgeCls = 'bg-amber-500/25 text-amber-300';
                      }
                    } else if (!pSub) {
                      badge = 'Pending';
                    }
                    return (
                      <div
                        key={p.playerId}
                        className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-950/70 border border-slate-800 text-xs"
                      >
                        <span className="font-bold text-white truncate max-w-[120px]">
                          {p.studentName}
                        </span>
                        <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${badgeCls}`}>
                          {badge}
                        </span>
                      </div>
                    );
                  })}
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-800">
                {isHost ? (
                  <button
                    type="button"
                    disabled={!canHostAdvance || advancing}
                    onClick={async () => {
                      if (advancingRef.current || !canHostAdvance) return;
                      advancingRef.current = true;
                      setAdvancing(true);
                      setLaunchError(null);
                      const expectedIdx = room.currentQuestionIndex;
                      try {
                        const next = await birdBattleRoomService.advanceNextQuestionOrFinish(
                          room.roomCode,
                          expectedIdx
                        );
                        if (next) {
                          setRoom(next);
                        } else {
                          advancingRef.current = false;
                          setAdvancing(false);
                          setLaunchError('Could not advance to next question. Please retry.');
                        }
                      } catch {
                        advancingRef.current = false;
                        setAdvancing(false);
                        setLaunchError('Network delay advancing question. Please retry.');
                      }
                    }}
                    className="w-full py-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs uppercase tracking-widest shadow-lg disabled:opacity-40 flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>
                      {advancing
                        ? 'Loading Next Question...'
                        : unresolvedFlights
                        ? 'Resolving Physics Impact...'
                        : room.currentQuestionIndex + 1 < BIRD_BATTLE_QUESTION_COUNT
                        ? `Next Question (${room.currentQuestionIndex + 2}/${BIRD_BATTLE_QUESTION_COUNT})`
                        : 'Reveal Siege Results'}
                    </span>
                    <ArrowRight size={16} />
                  </button>
                ) : (
                  <p className="text-center text-[11px] font-bold uppercase tracking-widest text-amber-300 flex items-center justify-center gap-1.5">
                    <Eye size={13} />{' '}
                    {unresolvedFlights
                      ? 'Simulating collision physics...'
                      : stillPendingAttacks
                      ? 'Waiting for remaining bird strikes...'
                      : 'Host advancing to next round...'}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* BOTTOM SECTION: Player Identity, Bird Ammunition, Launch Instructions */}
      <div className="bg-slate-950/90 border-t border-slate-800 px-3 sm:px-5 py-3">
        <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span
              className={`px-3 py-1 rounded-xl text-xs font-black uppercase flex items-center gap-1.5 ${
                myTeam === 'BLUE'
                  ? 'bg-blue-600/25 border border-blue-400/40 text-cyan-300'
                  : 'bg-orange-500/25 border border-orange-400/40 text-amber-300'
              }`}
            >
              <Shield size={13} /> {session.studentName} · {TEAM_CONFIG[myTeam].shortName}
            </span>
            <span className="text-xs font-semibold text-slate-400 hidden sm:inline">
              {isAttackPhase
                ? myActiveBird
                  ? 'Drag back on Bird -> Aim Trajectory -> Release to Launch!'
                  : 'All your birds for this phase have launched.'
                : 'Solve the SAT prompt to earn a bird projectile for your slingshot.'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">
              Your Ammunition:
            </span>
            {myAvailableBirds.length === 0 ? (
              <span className="px-3 py-1 rounded-lg bg-slate-900 border border-slate-800 text-[11px] font-bold text-slate-500">
                0 Ready
              </span>
            ) : (
              myAvailableBirds.map((b, idx) => (
                <span
                  key={b.id}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-400/40 text-amber-300 text-xs font-black"
                >
                  <CheckCircle2 size={13} /> Bird #{idx + 1}
                </span>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
