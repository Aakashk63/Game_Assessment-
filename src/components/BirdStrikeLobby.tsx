import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  CheckCircle2,
  Clock,
  Copy,
  Crosshair,
  Play,
  PlusCircle,
  Shield,
  Shuffle,
  Sparkles,
  Users,
} from 'lucide-react';
import { canStartMultiplayerBattle, TEAM_CONFIG } from '../engine/satMultiplayerEngine';
import { birdBattleRoomService } from '../services/birdBattleRoomService';
import type { BirdBattleRoom, CharacterId, PlayerSession, SatTeamId } from '../types/game';

interface BirdStrikeLobbyProps {
  session: PlayerSession;
  initialRoom?: BirdBattleRoom | null;
  onEnterBattle: (room: BirdBattleRoom) => void;
  onBack: () => void;
}

export function BirdStrikeLobby({
  session,
  initialRoom = null,
  onEnterBattle,
  onBack,
}: BirdStrikeLobbyProps) {
  const [room, setRoom] = useState<BirdBattleRoom | null>(initialRoom);
  const [joinCode, setJoinCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  const characterId: CharacterId = session.characterId ?? 'nova';

  useEffect(() => {
    if (!room?.roomCode) return;
    const unsub = birdBattleRoomService.subscribeRoom(room.roomCode, (updated) => {
      setRoom(updated);
    });
    let pollInFlight = false;
    const pollDelay = 2500 + Math.floor(Math.random() * 500);
    const poll = window.setInterval(async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (birdBattleRoomService.isRealtimeSubscribed(room.roomCode)) return;
      if (pollInFlight) return;
      pollInFlight = true;
      try {
        const fresh = await birdBattleRoomService.getRoom(room.roomCode);
        if (fresh) {
          setRoom((prev) =>
            prev &&
            prev.updatedAt === fresh.updatedAt &&
            prev.status === fresh.status &&
            prev.participants.length === fresh.participants.length
              ? prev
              : fresh
          );
        }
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
      room.status === 'playing' ||
      room.status === 'attack_phase' ||
      room.status === 'finished'
    ) {
      onEnterBattle(room);
    }
  }, [room, onEnterBattle]);

  const handleCreateRoom = async () => {
    setLoading(true);
    setError(null);
    try {
      const created = await birdBattleRoomService.createRoom(
        session.playerId,
        session.studentName,
        characterId
      );
      setRoom(created);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to create Bird Strike room.');
    } finally {
      setLoading(false);
    }
  };

  const handleJoinRoom = async () => {
    const cleaned = joinCode.replace(/\D/g, '').trim();
    if (cleaned.length !== 6) {
      setError('Please enter a valid 6-digit Bird Strike room code.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const joined = await birdBattleRoomService.joinRoom(
        cleaned,
        session.playerId,
        session.studentName,
        characterId
      );
      setRoom(joined);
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
              className="inline-flex items-center gap-2 text-slate-400 hover:text-amber-300 text-xs font-black uppercase tracking-widest cursor-pointer"
            >
              <ArrowLeft size={16} />
              <span>Dashboard</span>
            </button>
            <span className="px-3 py-1 rounded-full bg-amber-500/15 border border-amber-400/30 text-amber-300 text-[10px] font-black uppercase tracking-widest">
              SAT Part 2 · Bird Strike Siege
            </span>
          </div>

          <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 sm:p-10 shadow-2xl space-y-6">
            <div className="text-center space-y-2">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-orange-500/20 border border-orange-400/30 text-orange-300 text-[10px] font-black uppercase tracking-widest">
                <Crosshair size={13} />
                <span>BIRD STRIKE – SAT BATTLE</span>
              </div>
              <h2 className="text-2xl sm:text-4xl font-black uppercase tracking-tight">
                Slingshot Siege Lobby
              </h2>
              <p className="text-slate-400 text-xs sm:text-sm max-w-xl mx-auto">
                Answer the first 5 SAT challenges correctly to unlock bird projectiles, aim your 3D slingshot, and demolish the rival team&apos;s fortress!
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="p-3.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs font-bold text-center"
              >
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="rounded-2xl bg-slate-950/70 border border-blue-500/30 p-6 flex flex-col justify-between gap-5">
                <div className="space-y-2">
                  <div className="w-11 h-11 rounded-xl bg-blue-600/20 border border-blue-400/30 text-blue-400 flex items-center justify-center">
                    <PlusCircle size={22} />
                  </div>
                  <h3 className="text-lg font-black uppercase tracking-tight">Create Siege Room</h3>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Generate a 6-digit Bird Strike code, balance Team Blue and Team Orange squads, and command Question 01.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleCreateRoom}
                  className="w-full py-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-black text-xs uppercase tracking-widest shadow-lg transition-all cursor-pointer disabled:opacity-60"
                >
                  {loading ? 'Creating Room...' : 'Create Siege Room'}
                </button>
              </div>

              <div className="rounded-2xl bg-slate-950/70 border border-orange-500/30 p-6 flex flex-col justify-between gap-5">
                <div className="space-y-3">
                  <div className="w-11 h-11 rounded-xl bg-orange-500/20 border border-orange-400/30 text-orange-400 flex items-center justify-center">
                    <Users size={22} />
                  </div>
                  <h3 className="text-lg font-black uppercase tracking-tight">Join Siege Room</h3>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={joinCode}
                    onChange={(e) => {
                      setJoinCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                      setError(null);
                    }}
                    placeholder="Enter 6-digit room code"
                    aria-label="Enter 6-digit siege room code"
                    className="w-full px-4 py-3 rounded-xl bg-slate-900 border border-slate-700 text-center text-lg font-black tracking-[0.3em] text-amber-300 placeholder:text-slate-600 placeholder:tracking-normal placeholder:text-sm focus:outline-none focus:border-amber-400"
                  />
                </div>
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleJoinRoom}
                  className="w-full py-3.5 rounded-xl bg-orange-500 hover:bg-orange-400 text-white font-black text-xs uppercase tracking-widest shadow-lg transition-all cursor-pointer disabled:opacity-60"
                >
                  {loading ? 'Joining...' : 'Join Siege Room'}
                </button>
              </div>
            </div>

            <div className="rounded-2xl bg-slate-950/50 border border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
              <span>
                <strong className="text-white">5 SAT Questions:</strong> Correct answer unlocks 1 Slingshot Bird
              </span>
              <span>
                <strong className="text-amber-300">Win Condition:</strong> Destroy opponent fortress (0%) or hold higher integrity after Q5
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
            <p
              className={`text-[10px] font-black uppercase tracking-widest ${
                isBlue ? 'text-cyan-300' : 'text-orange-300'
              }`}
            >
              {isBlue ? 'TEAM BLUE FORTRESS' : 'TEAM ORANGE FORTRESS'}
            </p>
            <p className="text-xs text-slate-400 font-semibold mt-0.5">
              {members.length} Defender{members.length === 1 ? '' : 's'}
            </p>
          </div>
          <span
            className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase ${
              isBlue ? 'bg-blue-600/30 text-blue-200' : 'bg-orange-500/30 text-orange-200'
            }`}
          >
            {TEAM_CONFIG[teamId].shortName}
          </span>
        </div>

        <div className="space-y-2 min-h-[110px]">
          {members.length === 0 ? (
            <div className="h-24 rounded-xl border border-dashed border-slate-700 flex items-center justify-center text-xs text-slate-500 font-semibold">
              Waiting for players on this fortress...
            </div>
          ) : (
            members.map((p) => {
              const isMe = p.playerId === session.playerId;
              return (
                <div
                  key={p.playerId}
                  className="bg-slate-900/90 border border-slate-800 rounded-xl p-3 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-8 h-8 rounded-lg flex items-center justify-center font-black text-xs text-white ${
                        isBlue ? 'bg-blue-600' : 'bg-orange-500'
                      }`}
                    >
                      {p.studentName.slice(0, 1).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <p className="font-bold text-sm text-white truncate">
                        {p.studentName} {isMe ? '(You)' : ''}
                      </p>
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        {p.isHost ? 'Squad Host' : 'Striker'}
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
                          const next = await birdBattleRoomService.assignPlayerTeam(
                            room.roomCode,
                            p.playerId,
                            teamId === 'BLUE' ? 'ORANGE' : 'BLUE'
                          );
                          if (next) setRoom(next);
                        }}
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
            <span className="text-[10px] font-black uppercase tracking-widest text-amber-400">
              Bird Strike · SAT Battle Staging
            </span>
            <h2 className="text-2xl sm:text-3xl font-black uppercase tracking-tight mt-0.5">
              Fortress Squad Staging
            </h2>
          </div>

          <div className="px-4 py-2 rounded-xl bg-slate-950 border border-amber-500/40 flex items-center gap-2.5">
            <Shield size={16} className="text-amber-400" />
            <div>
              <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">
                Room Code
              </p>
              <p className="text-lg font-black tracking-[0.2em] text-amber-300">{room.roomCode}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(room.roomCode);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
              aria-label="Copy siege room code"
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 cursor-pointer"
            >
              <Copy size={14} />
            </button>
            {copied && <span className="text-[10px] font-bold text-emerald-400">Copied</span>}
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
                const updated = await birdBattleRoomService.toggleReady(
                  room.roomCode,
                  session.playerId
                );
                if (updated) setRoom(updated);
              }}
              className={`px-5 py-3 rounded-xl font-black text-xs uppercase tracking-widest transition-all cursor-pointer ${
                me?.isReady
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                  : 'bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-500/40'
              }`}
            >
              {me?.isReady ? 'Ready ✓' : "I'm Ready"}
            </button>

            {isHost && (
              <button
                type="button"
                onClick={async () => {
                  const updated = await birdBattleRoomService.autoBalanceRoom(room.roomCode);
                  if (updated) setRoom(updated);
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
                  const updated = await birdBattleRoomService.startBattle(room.roomCode);
                  if (updated) setRoom(updated);
                }}
                className="px-7 py-3.5 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 text-slate-950 font-black text-xs uppercase tracking-widest shadow-lg disabled:opacity-40 flex items-center gap-2 cursor-pointer"
              >
                <Play size={15} />
                <span>Launch Bird Strike Battle</span>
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

