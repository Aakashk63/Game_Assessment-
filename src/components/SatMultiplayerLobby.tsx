import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  CheckCircle2,
  Clock,
  Copy,
  Play,
  PlusCircle,
  Rocket,
  Shield,
  Shuffle,
  Sparkles,
  Users,
} from 'lucide-react';
import { CHARACTERS } from '../data/characters';
import {
  canStartMultiplayerBattle,
  POINTS_PER_CORRECT_ANSWER,
  reconcileSatRoom,
  TEAM_CONFIG,
} from '../engine/satMultiplayerEngine';
import {
  getActiveSatQuestions,
  refreshQuestionBankFromServer,
} from '../services/questionBankService';
import { satRoomService } from '../services/satRoomService';
import { CharacterId, PlayerSession, SatBattleRoom, SatTeamId } from '../types/game';

interface SatMultiplayerLobbyProps {
  session: PlayerSession;
  initialRoom?: SatBattleRoom | null;
  onRoomJoined?: (room: SatBattleRoom) => void;
  onEnterBattle: (room: SatBattleRoom) => void;
  onBack: () => void;
}

export function SatMultiplayerLobby({
  session,
  initialRoom = null,
  onRoomJoined,
  onEnterBattle,
  onBack,
}: SatMultiplayerLobbyProps) {
  const [room, setRoom] = useState<SatBattleRoom | null>(initialRoom);
  const [joinCode, setJoinCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [activeQuestionCount, setActiveQuestionCount] = useState(
    () => getActiveSatQuestions('sat_challenge').length
  );

  const onRoomJoinedRef = useRef(onRoomJoined);
  onRoomJoinedRef.current = onRoomJoined;
  const characterId: CharacterId = session.characterId ?? 'nova';

  useEffect(() => {
    refreshQuestionBankFromServer('sat_challenge')
      .then((qs) => {
        if (qs.length > 0) setActiveQuestionCount(qs.length);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!room?.roomCode) return;
    const applyUpdate = (incoming: SatBattleRoom) => {
      setRoom((prev) => {
        const next = prev ? reconcileSatRoom(prev, incoming) : incoming;
        if (next.totalQuestions && next.totalQuestions > 0) {
          setActiveQuestionCount(next.totalQuestions);
        }
        onRoomJoinedRef.current?.(next);
        return next;
      });
    };
    const unsub = satRoomService.subscribeRoom(room.roomCode, applyUpdate);
    let pollInFlight = false;
    const pollDelay = 6000 + Math.floor(Math.random() * 1200);
    const poll = window.setInterval(async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (satRoomService.isRealtimeSubscribed(room.roomCode)) return;
      if (pollInFlight) return;
      pollInFlight = true;
      try {
        const fresh = await satRoomService.getRoom(room.roomCode);
        if (fresh) applyUpdate(fresh);
      } finally {
        pollInFlight = false;
      }
    }, pollDelay);
    return () => {
      unsub();
      window.clearInterval(poll);
    };
  }, [room?.roomCode]);

  useEffect(() => {
    if (!room) return;
    if (
      room.status === 'instructions' ||
      room.status === 'countdown' ||
      room.status === 'playing' ||
      room.status === 'question_review' ||
      room.status === 'finished'
    ) {
      onEnterBattle(room);
    }
  }, [room, onEnterBattle]);

  const handleCreateRoom = async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = await refreshQuestionBankFromServer('sat_challenge').catch(() => null);
      if (qs && qs.length > 0) setActiveQuestionCount(qs.length);
      const created = await satRoomService.createRoom(
        session.playerId,
        session.studentName,
        characterId
      );
      setRoom(created);
      onRoomJoinedRef.current?.(created);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to create battle room.');
    } finally {
      setLoading(false);
    }
  };

  const handleJoinRoom = async () => {
    const cleaned = joinCode.replace(/\D/g, '').trim();
    if (cleaned.length !== 6) {
      setError('Please enter a valid 6-digit battle room code.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [qs, joined] = await Promise.all([
        refreshQuestionBankFromServer('sat_challenge').catch(() => null),
        satRoomService.joinRoom(
          cleaned,
          session.playerId,
          session.studentName,
          characterId
        ),
      ]);
      if (qs && qs.length > 0) setActiveQuestionCount(qs.length);
      setRoom(joined);
      onRoomJoinedRef.current?.(joined);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to join room.');
    } finally {
      setLoading(false);
    }
  };

  if (!room) {
    return (
      <div className="flex-1 overflow-y-auto bg-[#0b1120] text-white p-4 sm:p-8 flex items-center justify-center">
        <div className="w-full max-w-4xl space-y-6">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-2 text-slate-400 hover:text-cyan-300 text-xs font-black uppercase tracking-widest cursor-pointer"
            >
              <ArrowLeft size={16} />
              <span>Change Avatar</span>
            </button>
            <span className="px-3 py-1 rounded-full bg-cyan-500/15 border border-cyan-400/30 text-cyan-300 text-[10px] font-black uppercase tracking-widest">
              Multiplayer Only · Skybound Energy Race
            </span>
          </div>

          <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 sm:p-10 shadow-2xl space-y-6">
            <div className="text-center space-y-2">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/20 border border-indigo-400/30 text-indigo-300 text-[10px] font-black uppercase tracking-widest">
                <Rocket size={13} />
                <span>Skybound Team Energy Race</span>
              </div>
              <h2 className="text-2xl sm:text-4xl font-black uppercase tracking-tight">
                Multiplayer Battle Lobby
              </h2>
              <p className="text-slate-400 text-xs sm:text-sm max-w-xl mx-auto">
                Compete in <span className="text-blue-400 font-bold">Cyber Rangers</span> vs{' '}
                <span className="text-orange-400 font-bold">Nova Guardians</span>. Every student answers all {activeQuestionCount} SAT challenges independently!
              </p>
            </div>

            {error && (
              <div role="alert" className="p-3.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs font-bold text-center">
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="rounded-2xl bg-slate-950/70 border border-blue-500/30 p-6 flex flex-col justify-between gap-5">
                <div className="space-y-2">
                  <div className="w-11 h-11 rounded-xl bg-blue-600/20 border border-blue-400/30 text-blue-400 flex items-center justify-center">
                    <PlusCircle size={22} />
                  </div>
                  <h3 className="text-lg font-black uppercase tracking-tight">Create Battle Room</h3>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Host a live Skybound match, generate a 6-digit room code, balance teams, and launch the race.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleCreateRoom}
                  className="w-full py-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-black text-xs uppercase tracking-widest shadow-lg transition-all cursor-pointer disabled:opacity-60"
                >
                  {loading ? 'Creating Room...' : 'Create Battle Room'}
                </button>
              </div>

              <div className="rounded-2xl bg-slate-950/70 border border-orange-500/30 p-6 flex flex-col justify-between gap-5">
                <div className="space-y-3">
                  <div className="w-11 h-11 rounded-xl bg-orange-500/20 border border-orange-400/30 text-orange-400 flex items-center justify-center">
                    <Users size={22} />
                  </div>
                  <h3 className="text-lg font-black uppercase tracking-tight">Join Battle Room</h3>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={joinCode}
                    onChange={(e) => {
                      setJoinCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                      setError(null);
                    }}
                    placeholder="Enter 6-digit room code"
                    aria-label="Enter 6-digit room code"
                    className="w-full px-4 py-3 rounded-xl bg-slate-900 border border-slate-700 text-center text-lg font-black tracking-[0.3em] text-cyan-300 placeholder:text-slate-600 placeholder:tracking-normal placeholder:text-sm focus:outline-none focus:border-cyan-400"
                  />
                </div>
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleJoinRoom}
                  className="w-full py-3.5 rounded-xl bg-orange-500 hover:bg-orange-400 text-white font-black text-xs uppercase tracking-widest shadow-lg transition-all cursor-pointer disabled:opacity-60"
                >
                  {loading ? 'Joining...' : 'Join Battle Room'}
                </button>
              </div>
            </div>

            <div className="rounded-2xl bg-slate-950/50 border border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
              <span>
                <strong className="text-white">Fair Scoring:</strong> +{POINTS_PER_CORRECT_ANSWER} pts per correct answer · Team energy normalized by team size
              </span>
              <span>
                <strong className="text-cyan-300">Pace:</strong> Unlimited time per question
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const isHost = room.hostPlayerId === session.playerId;
  const me = room.participants.find((p) => p.playerId === session.playerId);
  const bluePlayers = room.participants.filter((p) => p.teamId === 'BLUE');
  const orangePlayers = room.participants.filter((p) => p.teamId === 'ORANGE');
  const readiness = canStartMultiplayerBattle(room.participants);

  const renderTeamColumn = (teamId: SatTeamId, members: typeof bluePlayers) => {
    const cfg = TEAM_CONFIG[teamId];
    const isBlue = teamId === 'BLUE';
    return (
      <div
        className={`rounded-2xl border p-5 space-y-4 ${
          isBlue
            ? 'bg-blue-950/30 border-blue-500/40'
            : 'bg-orange-950/25 border-orange-500/40'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className={`text-[10px] font-black uppercase tracking-widest ${isBlue ? 'text-cyan-300' : 'text-orange-300'}`}>
              {cfg.name}
            </p>
            <p className="text-xs text-slate-400 font-semibold mt-0.5">
              {members.length} Player{members.length === 1 ? '' : 's'}
            </p>
          </div>
          <span
            className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase ${
              isBlue ? 'bg-blue-600/30 text-blue-200' : 'bg-orange-500/30 text-orange-200'
            }`}
          >
            {cfg.shortName}
          </span>
        </div>

        <div className="space-y-2 min-h-[120px]">
          {members.length === 0 ? (
            <div className="h-28 rounded-xl border border-dashed border-slate-700 flex items-center justify-center text-xs text-slate-500 font-semibold">
              Waiting for players on this team...
            </div>
          ) : (
            members.map((p) => {
              const char = CHARACTERS.find((c) => c.id === p.characterId) ?? CHARACTERS[0];
              const isMe = p.playerId === session.playerId;
              return (
                <div
                  key={p.playerId}
                  className="bg-slate-900/90 border border-slate-800 rounded-xl p-3 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="w-9 h-9 rounded-xl flex items-center justify-center text-white font-black text-xs shrink-0"
                      style={{ backgroundColor: char.primaryColor }}
                    >
                      {char.name[0]}
                    </div>
                    <div className="min-w-0">
                      <p className="font-bold text-sm text-white truncate">
                        {p.studentName} {isMe ? '(You)' : ''}
                      </p>
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        {char.name} {p.isHost ? '· Host' : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {p.isReady ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 text-[10px] font-black uppercase">
                        <CheckCircle2 size={12} /> Ready
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 text-slate-400 text-[10px] font-black uppercase">
                        <Clock size={12} /> Waiting
                      </span>
                    )}

                    {isHost && (
                      <button
                        type="button"
                        onClick={async () => {
                          const next = await satRoomService.assignPlayerTeam(
                            room.roomCode,
                            p.playerId,
                            teamId === 'BLUE' ? 'ORANGE' : 'BLUE'
                          );
                          if (next) setRoom((prev) => (prev ? reconcileSatRoom(prev, next) : next));
                        }}
                        title={`Move ${p.studentName} to ${teamId === 'BLUE' ? 'Team Orange' : 'Team Blue'}`}
                        aria-label={`Switch team for ${p.studentName}`}
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                      >
                        <ArrowLeftRight size={13} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#0b1120] text-white p-4 sm:p-6 flex items-center justify-center">
      <div className="w-full max-w-5xl bg-slate-900/95 border border-slate-800 rounded-3xl p-5 sm:p-8 shadow-2xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-5">
          <div>
            <span className="text-[10px] font-black uppercase tracking-widest text-cyan-400">
              Skybound Multiplayer Staging
            </span>
            <h2 className="text-2xl sm:text-3xl font-black uppercase tracking-tight mt-0.5">
              Squad & Team Assignment
            </h2>
          </div>

          <div className="flex items-center gap-3">
            <div className="px-4 py-2 rounded-xl bg-slate-950 border border-cyan-500/40 flex items-center gap-2.5">
              <Shield size={16} className="text-cyan-400" />
              <div>
                <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Room Code</p>
                <p className="text-lg font-black tracking-[0.2em] text-cyan-300">{room.roomCode}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(room.roomCode);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
                aria-label="Copy battle room code"
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 cursor-pointer"
              >
                <Copy size={14} />
              </button>
              {copied && <span className="text-[10px] font-bold text-emerald-400">Copied</span>}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {renderTeamColumn('BLUE', bluePlayers)}
          {renderTeamColumn('ORANGE', orangePlayers)}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                const updated = await satRoomService.toggleReady(room.roomCode, session.playerId);
                if (updated) setRoom((prev) => (prev ? reconcileSatRoom(prev, updated) : updated));
              }}
              className={`px-5 py-3 rounded-xl font-black text-xs uppercase tracking-widest transition-all cursor-pointer ${
                me?.isReady
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                  : 'bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-cyan-500/40'
              }`}
            >
              {me?.isReady ? 'Ready ✓' : "I'm Ready"}
            </button>

            {isHost && (
              <button
                type="button"
                onClick={async () => {
                  const updated = await satRoomService.autoBalanceRoom(room.roomCode);
                  if (updated) setRoom((prev) => (prev ? reconcileSatRoom(prev, updated) : updated));
                }}
                className="px-4 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-black text-xs uppercase tracking-widest flex items-center gap-2 cursor-pointer"
              >
                <Shuffle size={14} />
                <span>Auto-Balance</span>
              </button>
            )}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            {!readiness.canStart && (
              <span className="text-xs font-semibold text-amber-300 flex items-center gap-1.5">
                <Sparkles size={14} /> {readiness.reason}
              </span>
            )}

            {isHost ? (
              <button
                type="button"
                disabled={!readiness.canStart}
                onClick={async () => {
                  const updated = await satRoomService.startInstructionsOrCountdown(
                    room.roomCode,
                    'instructions'
                  );
                  if (updated) setRoom((prev) => (prev ? reconcileSatRoom(prev, updated) : updated));
                }}
                className="px-7 py-3.5 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 text-white font-black text-xs uppercase tracking-widest shadow-lg disabled:opacity-40 flex items-center gap-2 cursor-pointer"
              >
                <Play size={15} />
                <span>Launch Skybound Race</span>
              </button>
            ) : (
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                Waiting for host to launch...
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

