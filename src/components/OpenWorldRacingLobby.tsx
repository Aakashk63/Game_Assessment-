import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Car,
  CheckCircle2,
  CloudRain,
  Copy,
  Flag,
  Gauge,
  Play,
  PlusCircle,
  Shield,
  Sparkles,
  Sun,
  Users,
} from 'lucide-react';
import {
  CAR_PAINT_SWATCHES,
  CAR_SPECS,
  RACING_MAX_PLAYERS,
  canStartRacingMatch,
  reconcileRacingRoom,
  type RacingCarType,
  type RacingRoomState,
  type RacingSessionState,
  type RacingWeatherMode,
} from '../engine/racingEngine';
import { racingService } from '../services/racingService';
import { preloadRacingGlbModels } from '../three/racingCarMesh';
import { loadLondonPhysicsData } from '../three/racingWorldBuilder';
import type { PlayerSession } from '../types/game';

interface OpenWorldRacingLobbyProps {
  session: PlayerSession;
  initialRoom?: RacingRoomState | null;
  onEnterRace: (
    room: RacingRoomState,
    raceSession: RacingSessionState | null,
    selectedCar: RacingCarType,
    selectedColor: string,
  ) => void;
  onBack: () => void;
}

const CAR_ORDER: RacingCarType[] = ['sports', 'supercar', 'muscle', 'suv', 'sedan', 'polycraft', 'amg_gt3'];

export const OpenWorldRacingLobby: React.FC<OpenWorldRacingLobbyProps> = ({
  session,
  initialRoom = null,
  onEnterRace,
  onBack,
}) => {
  const [room, setRoom] = useState<RacingRoomState | null>(initialRoom);
  const [joinCode, setJoinCode] = useState('');
  const [selectedCar, setSelectedCar] = useState<RacingCarType>('sports');
  const [selectedColor, setSelectedColor] = useState<string>(CAR_SPECS.sports.defaultColor);

  const [questionCount, setQuestionCount] = useState<number>(5);
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [weatherMode, setWeatherMode] = useState<RacingWeatherMode>('dynamic');
  const [availableCategories, setAvailableCategories] = useState<string[]>([]);
  const [maxPoolSize, setMaxPoolSize] = useState<number>(18);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const onEnterRaceRef = useRef(onEnterRace);
  const selectedCarRef = useRef(selectedCar);
  const selectedColorRef = useRef(selectedColor);
  const realtimeRef = useRef<ReturnType<typeof racingService.subscribeRealtimeRoom> | null>(null);
  onEnterRaceRef.current = onEnterRace;
  selectedCarRef.current = selectedCar;
  selectedColorRef.current = selectedColor;

  // Fetch available System Design topics & warm up Blender GLB + London Physics JSON cleanly in background
  useEffect(() => {
    preloadRacingGlbModels();
    void loadLondonPhysicsData();
    void racingService.getQuestionSets().then((info) => {
      setAvailableCategories(info.categories || []);
      setMaxPoolSize(Math.max(1, info.totalActive || 18));
    }).catch(() => {});
  }, []);

  // Live room sync (Supabase Realtime + fallback HTTP poll only when Realtime is unhealthy)
  useEffect(() => {
    if (!room?.roomCode) return;
    let pollInFlight = false;
    const applyLobbyRoom = (incoming: RacingRoomState, sess: RacingSessionState | null) => {
      setRoom((prev) => (prev ? reconcileRacingRoom(prev, incoming) : incoming));
      if (incoming.status === 'racing' || incoming.status === 'completed') {
        onEnterRaceRef.current(incoming, sess, selectedCarRef.current, selectedColorRef.current);
      }
    };

    const sub = racingService.subscribeRealtimeRoom(room.roomCode, session.playerId, {
      onTelemetry: () => {},
      onRoomEvent: () => {
        void racingService.getRoomState(room.roomCode, session.playerId).then((res) => {
          applyLobbyRoom(res.room, res.session);
        }).catch(() => {});
      },
    });
    realtimeRef.current = sub;

    const poll = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (pollInFlight) return;
      pollInFlight = true;
      void racingService.getRoomState(room.roomCode, session.playerId).then((res) => {
        applyLobbyRoom(res.room, res.session);
      }).catch(() => {}).finally(() => {
        pollInFlight = false;
      });
    }, 3000);

    return () => {
      sub.unsubscribe();
      realtimeRef.current = null;
      window.clearInterval(poll);
    };
  }, [room?.roomCode, session.playerId]);

  const handleSelectCar = async (carId: RacingCarType) => {
    setSelectedCar(carId);
    const defaultCol = CAR_SPECS[carId].defaultColor;
    setSelectedColor(defaultCol);
    if (room) {
      try {
        const me = room.players.find((p) => p.playerId === session.playerId);
        const res = await racingService.setReady({
          roomCode: room.roomCode,
          playerId: session.playerId,
          carType: carId,
          carColor: defaultCol,
          isReady: me?.isReady ?? true,
        });
        setRoom(res.room);
        realtimeRef.current?.broadcastRoomEvent();
      } catch {
        // ignore transient errors
      }
    }
  };

  const handleSelectColor = async (colorHex: string) => {
    setSelectedColor(colorHex);
    if (room) {
      try {
        const me = room.players.find((p) => p.playerId === session.playerId);
        const res = await racingService.setReady({
          roomCode: room.roomCode,
          playerId: session.playerId,
          carType: selectedCar,
          carColor: colorHex,
          isReady: me?.isReady ?? true,
        });
        setRoom(res.room);
        realtimeRef.current?.broadcastRoomEvent();
      } catch {
        // ignore
      }
    }
  };

  const handleCreateRoom = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await racingService.createRoom({
        playerId: session.playerId,
        studentName: session.studentName,
        carType: selectedCar,
        carColor: selectedColor,
        questionCount,
        category: selectedCategory,
        weatherMode,
      });
      setRoom(res.room);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create Open World Racing room.');
    } finally {
      setLoading(false);
    }
  };

  const handleJoinRoom = async () => {
    const cleaned = joinCode.replace(/\D/g, '').trim();
    if (cleaned.length !== 6) {
      setError('Enter a valid 6-digit racing room code.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await racingService.joinRoom({
        roomCode: cleaned,
        playerId: session.playerId,
        studentName: session.studentName,
        carType: selectedCar,
        carColor: selectedColor,
      });
      // Immediately ready-up or let user toggle Ready inside lobby
      setRoom(res.room);
      realtimeRef.current?.broadcastRoomEvent();
      if (res.room.status === 'racing' || res.room.status === 'completed') {
        onEnterRace(res.room, res.session, selectedCar, selectedColor);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to join room.');
    } finally {
      setLoading(false);
    }
  };

  const handleToggleReady = async () => {
    if (!room) return;
    const me = room.players.find((p) => p.playerId === session.playerId);
    const nextReady = !(me?.isReady ?? false);
    setLoading(true);
    setError(null);
    try {
      const res = await racingService.setReady({
        roomCode: room.roomCode,
        playerId: session.playerId,
        carType: selectedCar,
        carColor: selectedColor,
        isReady: nextReady,
      });
      setRoom(res.room);
      realtimeRef.current?.broadcastRoomEvent();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update readiness.');
    } finally {
      setLoading(false);
    }
  };

  const handleConfigureRoom = async (next: {
    questionCount?: number;
    category?: string;
    weatherMode?: RacingWeatherMode;
  }) => {
    if (!room) return;
    const qCnt = next.questionCount ?? questionCount;
    const cat = next.category ?? selectedCategory;
    const wMode = next.weatherMode ?? weatherMode;
    setQuestionCount(qCnt);
    setSelectedCategory(cat);
    setWeatherMode(wMode);
    try {
      const res = await racingService.configureRoom({
        roomCode: room.roomCode,
        playerId: session.playerId,
        questionCount: qCnt,
        category: cat,
        weatherMode: wMode,
      });
      setRoom(res.room);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update room settings.');
    }
  };

  const handleStartRace = async () => {
    if (!room) return;
    setLoading(true);
    setError(null);
    try {
      const res = await racingService.startRoom({
        roomCode: room.roomCode,
        playerId: session.playerId,
      });
      realtimeRef.current?.broadcastRoomEvent();
      onEnterRace(res.room, res.session, selectedCar, selectedColor);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start race.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopyCode = () => {
    if (!room) return;
    navigator.clipboard?.writeText(room.roomCode).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const me = room?.players.find((p) => p.playerId === session.playerId);
  const startCheck = room ? canStartRacingMatch(room.players, session.playerId) : { canStart: false };
  const activeSpec = CAR_SPECS[selectedCar];

  return (
    <div
      className="flex-1 overflow-y-auto bg-slate-950 text-white p-4 sm:p-6 font-['Plus_Jakarta_Sans','Quicksand',system-ui,sans-serif] antialiased"
      data-testid="owr-lobby"
    >
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Top Lobby Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900 border border-slate-800 rounded-3xl p-5 shadow-xl">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white cursor-pointer"
            >
              <ArrowLeft size={18} />
            </button>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-black uppercase tracking-tight">
                  System Design: Open World Racing
                </h1>
                <span className="px-2.5 py-0.5 rounded-full bg-cyan-500/20 border border-cyan-400/40 text-cyan-300 text-[10px] font-black uppercase tracking-wider">
                  Multiplayer Required
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Driver: <strong className="text-white">{session.studentName}</strong> · 20s Free Drive → System Design MCQ → Finish Plaza
              </p>
            </div>
          </div>

          {room && (
            <div className="flex items-center gap-2.5 bg-slate-950 border border-slate-800 rounded-2xl px-4 py-2">
              <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">Room Code</span>
              <span className="text-xl font-black tracking-widest text-cyan-400" data-testid="owr-room-code">
                {room.roomCode}
              </span>
              <button
                type="button"
                onClick={handleCopyCode}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                title="Copy Room Code"
              >
                <Copy size={14} />
              </button>
              {copied && <span className="text-[10px] font-bold text-emerald-400">Copied!</span>}
            </div>
          )}
        </div>

        {error && (
          <div className="rounded-2xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-xs font-bold text-rose-300">
            {error}
          </div>
        )}

        {/* Vehicle Garage Selector (Always Visible Before Launch) */}
        <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-black uppercase tracking-wider text-white flex items-center gap-2">
              <Car size={18} className="text-cyan-400" /> Select Your Open-World Vehicle
            </h2>

            <div className="flex items-center gap-2">
              <span className="text-[11px] font-bold text-slate-400">Paint:</span>
              {CAR_PAINT_SWATCHES.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  onClick={() => void handleSelectColor(swatch)}
                  className={`w-6 h-6 rounded-full border-2 cursor-pointer transition-transform ${
                    selectedColor === swatch ? 'border-white scale-115' : 'border-slate-700 opacity-80 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: swatch }}
                  aria-label={`Paint ${swatch}`}
                />
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {CAR_ORDER.map((carId) => {
              const spec = CAR_SPECS[carId];
              const isSelected = selectedCar === carId;
              const badgeLabel = carId === 'amg_gt3' ? 'GT3' : carId === 'polycraft' ? 'HYPER' : carId.toUpperCase();
              return (
                <button
                  key={carId}
                  type="button"
                  onClick={() => void handleSelectCar(carId)}
                  data-testid={`owr-car-${carId}`}
                  className={`text-left rounded-2xl p-4 border-2 transition-all cursor-pointer space-y-2.5 ${
                    isSelected
                      ? 'bg-cyan-500/15 border-cyan-400 shadow-lg shadow-cyan-500/10'
                      : 'bg-slate-950/70 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-black uppercase tracking-tight text-white">{spec.name}</span>
                    <span className="px-2 py-0.5 rounded-md bg-slate-800 text-[10px] font-bold text-slate-300 uppercase">
                      {badgeLabel}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-snug min-h-[30px]">{spec.tagline}</p>
                  <div className="space-y-1 text-[10px] font-bold text-slate-300">
                    <div className="flex justify-between gap-2">
                      <span>Top Speed</span>
                      <span className="whitespace-nowrap">{spec.maxSpeedKmh} km/h</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                      <div className="h-full bg-cyan-400" style={{ width: `${spec.speedStat}%` }} />
                    </div>
                    <div className="flex justify-between gap-2">
                      <span>Accel · Handling</span>
                      <span className="whitespace-nowrap">{spec.accelStat} / {spec.handlingStat}</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                      <div className="h-full bg-emerald-400" style={{ width: `${spec.handlingStat}%` }} />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="rounded-2xl bg-slate-950/80 border border-slate-800 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
            <span className="flex items-center gap-2">
              <Gauge size={15} className="text-cyan-400" />
              Selected: <strong className="text-white">{activeSpec.name}</strong> ({activeSpec.massKg} kg · {activeSpec.maxSpeedKmh} km/h max)
            </span>
            <span className="text-slate-400">Controls: W/A/S/D or Arrows · Space Handbrake · C Camera</span>
          </div>
        </div>

        {/* Create or Join Room Panel */}
        {!room ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-4">
              <div className="flex items-center gap-2 text-cyan-400 text-xs font-black uppercase tracking-wider">
                <PlusCircle size={16} /> Host Open-World Session
              </div>
              <h3 className="text-lg font-black">Create Multiplayer Room</h3>
              <p className="text-xs text-slate-400">
                Create a live 3D city room and share the 6-digit code with teammates. Requires at least 2 drivers to start.
              </p>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1">
                    Questions
                  </label>
                  <select
                    value={questionCount}
                    onChange={(e) => setQuestionCount(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-white"
                  >
                    {[2, 3, 5, 10, 15].filter((n) => n <= Math.max(5, maxPoolSize)).map((n) => (
                      <option key={n} value={n}>
                        {n} Checkpoints
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1">
                    Weather
                  </label>
                  <select
                    value={weatherMode}
                    onChange={(e) => setWeatherMode(e.target.value as RacingWeatherMode)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-white"
                  >
                    <option value="dynamic">Dynamic London Cycle</option>
                    <option value="day">London Day</option>
                    <option value="sunset">London Sunset</option>
                    <option value="night">London Night</option>
                    <option value="rain">Rain &amp; Wet Asphalt</option>
                  </select>
                </div>
              </div>

              <button
                type="button"
                onClick={handleCreateRoom}
                disabled={loading}
                data-testid="owr-create-room-btn"
                className="w-full py-3.5 rounded-2xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Flag size={15} /> Create Room &amp; Get Code
              </button>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-4">
              <div className="flex items-center gap-2 text-indigo-400 text-xs font-black uppercase tracking-wider">
                <Users size={16} /> Join Teammates
              </div>
              <h3 className="text-lg font-black">Enter 6-Digit Room Code</h3>
              <p className="text-xs text-slate-400">
                Join an existing open-world race room with your classmates to drive together and compete live.
              </p>

              <div className="space-y-3 pt-2">
                <input
                  type="text"
                  maxLength={6}
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="Enter 6-digit code (e.g. 482910)"
                  data-testid="owr-join-code-input"
                  className="w-full px-4 py-3.5 rounded-2xl bg-slate-950 border border-slate-700 text-lg font-black tracking-widest text-center text-white focus:outline-none focus:border-indigo-400"
                />
                <button
                  type="button"
                  onClick={handleJoinRoom}
                  disabled={loading}
                  data-testid="owr-join-room-btn"
                  className="w-full py-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Sparkles size={15} /> Join Multiplayer Room
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* Active Room Waiting Roster */
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-black uppercase tracking-wider flex items-center gap-2">
                  <Users size={16} className="text-cyan-400" />
                  Connected Drivers ({room.players.length} / {RACING_MAX_PLAYERS})
                </h3>
                <span className="text-xs font-bold text-slate-400">
                  {room.questionCount} Questions · {room.questionSetName}
                </span>
              </div>

              <div className="space-y-2.5">
                {room.players.map((p) => (
                  <div
                    key={p.playerId}
                    data-testid={`owr-player-${p.playerId}`}
                    className="rounded-2xl bg-slate-950 border border-slate-800 p-3.5 flex items-center justify-between"
                  >
                    <div className="flex items-center gap-3">
                      <span
                        className="w-4 h-4 rounded-full border border-white/40"
                        style={{ backgroundColor: p.carColor }}
                      />
                      <div>
                        <p className="text-sm font-black text-white flex items-center gap-2">
                          {p.studentName}
                          {p.isCreator && (
                            <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[9px] font-black uppercase">
                              Host
                            </span>
                          )}
                          {p.playerId === session.playerId && (
                            <span className="px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 text-[9px] font-black uppercase">
                              You
                            </span>
                          )}
                        </p>
                        <p className="text-[11px] font-bold text-slate-400">
                          {CAR_SPECS[p.carType]?.name ?? p.carType} ({p.carType.toUpperCase()})
                        </p>
                      </div>
                    </div>

                    <span
                      className={`px-3 py-1 rounded-full text-[10px] font-black uppercase ${
                        p.isReady
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {p.isReady ? 'Ready' : 'Selecting Car'}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-5 flex flex-col justify-between">
              <div className="space-y-4">
                <h3 className="text-sm font-black uppercase tracking-wider flex items-center gap-2">
                  <Shield size={16} className="text-amber-400" /> Match Configuration
                </h3>

                {me?.isCreator ? (
                  <div className="space-y-3">
                    <div>
                      <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                        System Design Topic Pool
                      </label>
                      <select
                        value={selectedCategory}
                        onChange={(e) => void handleConfigureRoom({ category: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-white"
                      >
                        <option value="ALL">All System Design Topics</option>
                        {availableCategories.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                        Questions Assigned
                      </label>
                      <select
                        value={room.questionCount}
                        onChange={(e) => void handleConfigureRoom({ questionCount: Number(e.target.value) })}
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-white"
                      >
                        {[2, 3, 5, 10, 15].map((n) => (
                          <option key={n} value={n}>
                            {n} Questions
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                        City Weather
                      </label>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(['dynamic', 'clear', 'rain'] as const).map((w) => (
                          <button
                            key={w}
                            type="button"
                            onClick={() => void handleConfigureRoom({ weatherMode: w })}
                            className={`px-2 py-2 rounded-xl border text-[10px] font-black uppercase flex items-center justify-center gap-1 cursor-pointer ${
                              room.weatherMode === w
                                ? 'bg-cyan-600 border-cyan-400 text-white'
                                : 'bg-slate-950 border-slate-800 text-slate-400'
                            }`}
                          >
                            {w === 'rain' ? <CloudRain size={12} /> : <Sun size={12} />} {w}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Once you select your vehicle class and click Ready, the host can launch the Open World Racing Challenge as soon as at least 2 players are connected.
                  </p>
                )}
              </div>

              <div className="space-y-3 pt-4 border-t border-slate-800">
                {!me?.isCreator && (
                  <button
                    type="button"
                    onClick={handleToggleReady}
                    disabled={loading}
                    data-testid="owr-ready-btn"
                    className={`w-full py-3.5 rounded-2xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer ${
                      me?.isReady
                        ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                        : 'bg-indigo-600 hover:bg-indigo-500 text-white'
                    }`}
                  >
                    <CheckCircle2 size={16} />
                    {me?.isReady ? 'Ready (Click to Unready)' : 'Confirm Car & Ready'}
                  </button>
                )}

                {me?.isCreator && (
                  <>
                    <button
                      type="button"
                      onClick={handleStartRace}
                      disabled={loading || !startCheck.canStart}
                      data-testid="owr-start-race-btn"
                      className="w-full py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      <Play size={16} /> Start Open World Race
                    </button>
                    {!startCheck.canStart && startCheck.reason && (
                      <p className="text-[11px] font-bold text-amber-300 text-center" data-testid="owr-start-guard">
                        {startCheck.reason}
                      </p>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
