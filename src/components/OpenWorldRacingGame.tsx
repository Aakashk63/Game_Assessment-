import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  Camera,
  CheckCircle2,
  Clock,
  CloudRain,
  Compass,
  Flag,
  Gauge,
  Navigation,
  Settings,
  Sparkles,
  Sun,
  Trophy,
  Users,
  Wrench,
  Zap,
} from 'lucide-react';
import {
  CAR_SPECS,
  ENDPOINT_POSITION,
  GRAPHICS_PRESETS,
  WORLD_HALF_EXTENT,
  computeGearFromSpeed,
  computeRacingLeaderboard,
  isRacingQuestionCompleted,
  reconcileRacingRoom,
  reconcileRacingSession,
  type RacingCarType,
  type RacingGraphicsPreset,
  type RacingOptionLetter,
  type RacingRoomState,
  type RacingSessionState,
  type RacingVehicleTelemetry,
  type RacingWeatherMode,
} from '../engine/racingEngine';
import { getCachedLondonPhysicsData, loadLondonPhysicsData } from '../three/racingWorldBuilder';
import { racingService } from '../services/racingService';
import { racingAudioService } from '../services/racingAudioService';
import type { PlayerSession } from '../types/game';
import { OpenWorldRacing3D, type TouchControlState } from './OpenWorldRacing3D';
import type { PerfSnapshot } from '../engine/racingPerformance';

interface OpenWorldRacingGameProps {
  initialRoom: RacingRoomState;
  initialSession: RacingSessionState | null;
  playerSession: PlayerSession;
  initialCar: RacingCarType;
  initialColor: string;
  onExit: () => void;
}

const CAM_LABELS = ['Chase Cam', 'Close Chase', 'Cockpit Cam', 'Cinematic'];
const WEATHER_ORDER: RacingWeatherMode[] = ['dynamic', 'day', 'sunset', 'night', 'rain'];
const GRAPHICS_ORDER: RacingGraphicsPreset[] = ['low', 'medium', 'high', 'ultra'];

export const OpenWorldRacingGame: React.FC<OpenWorldRacingGameProps> = ({
  initialRoom,
  initialSession,
  playerSession,
  initialCar,
  initialColor,
  onExit,
}) => {
  const [room, setRoom] = useState<RacingRoomState>(initialRoom);
  const [raceSession, setRaceSession] = useState<RacingSessionState | null>(initialSession);
  const [vehiclesMap, setVehiclesMap] = useState<Record<string, RacingVehicleTelemetry>>({});

  const [cameraMode, setCameraMode] = useState(0);
  const [weatherMode, setWeatherMode] = useState<RacingWeatherMode>(initialRoom.weatherMode ?? 'dynamic');
  const [graphicsPreset, setGraphicsPreset] = useState<RacingGraphicsPreset>('medium');
  const [autoQuality, setAutoQuality] = useState(true);
  const [showPerfHud, setShowPerfHud] = useState(() =>
    typeof window !== 'undefined' && window.location.search.includes('perf=1'),
  );
  const [perfSnap, setPerfSnap] = useState<PerfSnapshot | null>(null);
  const [showControlsHelp, setShowControlsHelp] = useState(false);

  const [secondsLeft, setSecondsLeft] = useState<number>(20);
  const [speedKmh, setSpeedKmh] = useState<number>(0);
  const [gearLabel, setGearLabel] = useState<string>('N');
  const [rpmRatio, setRpmRatio] = useState<number>(0.18);
  const [chassisIntegrity, setChassisIntegrity] = useState<number>(100);
  const [nearEndpoint, setNearEndpoint] = useState(false);
  const [endpointBanner, setEndpointBanner] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [submittingAnswer, setSubmittingAnswer] = useState(false);
  const [questionFeedback, setQuestionFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  // Repair Bay State (3D inspection + 4 interactive steps -> 15s drive!)
  const [inRepairBay, setInRepairBay] = useState(false);
  const [repairSteps, setRepairSteps] = useState({
    tire: false,
    engine: false,
    suspension: false,
    ignition: false,
  });
  const [submittingRepair, setSubmittingRepair] = useState(false);

  const touchControlsRef = useRef<TouchControlState>({
    throttle: false,
    brake: false,
    left: false,
    right: false,
    handbrake: false,
  });

  const minimapCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const myTelemetryRef = useRef<RacingVehicleTelemetry>({
    playerId: playerSession.playerId,
    studentName: playerSession.studentName,
    carType: initialCar,
    carColor: initialColor,
    posX: 0,
    posY: 0.9,
    posZ: 240,
    rotY: 0,
    speedKmh: 0,
    gear: 1,
    steeringAngle: 0,
    isBraking: false,
    isDamaged: false,
    repairProgress: 100,
    updatedAt: Date.now(),
  });
  const serverOffsetMsRef = useRef<number>(0);
  const phaseAdvancingRef = useRef(false);
  const completingEndpointRef = useRef(false);
  const realtimeRef = useRef<ReturnType<typeof racingService.subscribeRealtimeRoom> | null>(null);
  const lastRtBroadcastAtRef = useRef<number>(0);
  const lastHttpTelemetryAtRef = useRef<number>(0);
  const liveVehiclesMapRef = useRef<Record<string, RacingVehicleTelemetry>>({});
  const remoteListRef = useRef<RacingVehicleTelemetry[]>([]);
  const lastUiSyncAtRef = useRef<number>(0);
  const lastRoomSyncAtRef = useRef<number>(0);
  const roomRef = useRef(room);
  const sessionRef = useRef(raceSession);
  roomRef.current = room;
  sessionRef.current = raceSession;

  const myPlayer = useMemo(
    () => room.players.find((p) => p.playerId === playerSession.playerId),
    [room.players, playerSession.playerId],
  );
  const myCar = myPlayer?.carType ?? initialCar;
  const myColor = myPlayer?.carColor ?? initialColor;
  const spawnIdx = myPlayer?.spawnIndex ?? 0;

  const activePhase = raceSession?.phase ?? 'driving';
  const effectivePhase =
    activePhase === 'breakdown' && inRepairBay ? 'repair' : activePhase;

  const recoverOnLambda = useCallback(async () => {
    try {
      const rec = await racingService.recoverRoom({
        playerId: playerSession.playerId,
        room: roomRef.current,
        session: sessionRef.current,
        vehicle: myTelemetryRef.current,
      });
      if (rec.room) setRoom(rec.room);
      if (rec.session) setRaceSession(rec.session);
      return true;
    } catch {
      return false;
    }
  }, [playerSession.playerId]);

  const withSessionRecovery = useCallback(
    async <T,>(op: () => Promise<T>): Promise<T> => {
      try {
        return await op();
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (/not found|expired/i.test(msg)) {
          const ok = await recoverOnLambda();
          if (ok) return op();
        }
        throw err;
      }
    },
    [recoverOnLambda],
  );

  const applyRoomUpdate = useCallback((incoming: RacingRoomState) => {
    lastRoomSyncAtRef.current = Date.now();
    setRoom((prev) => reconcileRacingRoom(prev, incoming));
  }, []);

  const applySessionUpdate = useCallback((incoming: RacingSessionState | null) => {
    if (!incoming) return;
    lastRoomSyncAtRef.current = Date.now();
    setRaceSession((prev) => reconcileRacingSession(prev, incoming));
  }, []);

  const syncFromServer = useCallback(async () => {
    try {
      const res = await withSessionRecovery(() =>
        racingService.getRoomState(room.roomCode, playerSession.playerId),
      );
      if (res.serverTimeMs) {
        serverOffsetMsRef.current = res.serverTimeMs - Date.now();
      }
      applyRoomUpdate(res.room);
      if (res.session) {
        applySessionUpdate(res.session);
      }
      let changed = false;
      const map = liveVehiclesMapRef.current;
      for (const v of res.vehicles ?? []) {
        if (v.playerId !== playerSession.playerId) {
          const existing = map[v.playerId];
          if (!existing || v.updatedAt >= existing.updatedAt) {
            map[v.playerId] = v;
            changed = true;
          }
        }
      }
      if (changed) {
        remoteListRef.current = Object.values(map);
        setVehiclesMap({ ...map });
      }
    } catch {
      // ignore transient reconnect hiccup
    }
  }, [room.roomCode, playerSession.playerId, withSessionRecovery, applyRoomUpdate, applySessionUpdate]);

  // Initial sync + Realtime channel + fallback telemetry/state polling (Zero 20Hz React re-renders)
  useEffect(() => {
    void syncFromServer();

    const sub = racingService.subscribeRealtimeRoom(room.roomCode, playerSession.playerId, {
      onTelemetry: (t) => {
        const existing = liveVehiclesMapRef.current[t.playerId];
        if (existing && t.updatedAt < existing.updatedAt) return;
        liveVehiclesMapRef.current[t.playerId] = t;
        remoteListRef.current = Object.values(liveVehiclesMapRef.current);
        const now = Date.now();
        if (now - lastUiSyncAtRef.current >= 450) {
          lastUiSyncAtRef.current = now;
          setVehiclesMap({ ...liveVehiclesMapRef.current });
        }
      },
      onRoomEvent: () => {
        void syncFromServer();
      },
    });
    realtimeRef.current = sub;

    let pollInFlight = false;
    const statePoll = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (sub.isRealtimeSubscribed() && Date.now() - lastRoomSyncAtRef.current < 5000) return;
      if (pollInFlight) return;
      pollInFlight = true;
      void syncFromServer().finally(() => {
        pollInFlight = false;
      });
    }, 3500);

    return () => {
      sub.unsubscribe();
      realtimeRef.current = null;
      window.clearInterval(statePoll);
    };
  }, [room.roomCode, playerSession.playerId, syncFromServer]);

  // Developer-only Performance HUD toggle (Shift+P)
  useEffect(() => {
    const onDevKey = (e: KeyboardEvent) => {
      if (e.shiftKey && e.code === 'KeyP') {
        setShowPerfHud((v) => !v);
      }
    };
    window.addEventListener('keydown', onDevKey);
    return () => window.removeEventListener('keydown', onDevKey);
  }, []);

  // Driving countdown synced cleanly to server deadline with deadlock watchdog
  const phaseAdvanceStartedAtRef = useRef<number>(0);
  useEffect(() => {
    if (!raceSession) return;
    if (raceSession.phase !== 'driving' && raceSession.phase !== 'final_drive') {
      setSecondsLeft(0);
      return;
    }

    const tick = () => {
      const approxServerNow = Date.now() + serverOffsetMsRef.current;
      const remMs = Math.max(0, raceSession.driveDeadlineAtMs - approxServerNow);
      const sec = Math.ceil(remMs / 1000);
      setSecondsLeft(sec);

      if (phaseAdvancingRef.current && Date.now() - phaseAdvanceStartedAtRef.current > 4500) {
        phaseAdvancingRef.current = false;
      }

      if (remMs <= 0 && !phaseAdvancingRef.current) {
        phaseAdvancingRef.current = true;
        phaseAdvanceStartedAtRef.current = Date.now();
        withSessionRecovery(() =>
          racingService.advancePhase({ roomCode: room.roomCode, playerId: playerSession.playerId }),
        )
          .then((res) => {
            applyRoomUpdate(res.room);
            applySessionUpdate(res.session);
            realtimeRef.current?.broadcastRoomEvent();
          })
          .catch(() => {
            // If deadline differs slightly, re-sync cleanly
            void syncFromServer();
          })
          .finally(() => {
            phaseAdvancingRef.current = false;
          });
      }
    };

    tick();
    const id = window.setInterval(tick, 180);
    return () => window.clearInterval(id);
  }, [
    raceSession?.phase,
    raceSession?.driveDeadlineAtMs,
    room.roomCode,
    playerSession.playerId,
    syncFromServer,
  ]);

  // Trigger Endpoint Completion when eligible driver arrives at Finish Plaza
  const tryCompleteEndpoint = useCallback(async () => {
    if (!raceSession || completingEndpointRef.current) return;
    const eligible =
      raceSession.phase === 'endpoint_approach' ||
      (raceSession.phase === 'final_drive' &&
        Date.now() + serverOffsetMsRef.current >= raceSession.driveDeadlineAtMs - 800);

    if (!eligible) {
      if (raceSession.correctCount < raceSession.totalQuestions) {
        setEndpointBanner(
          `Finish Plaza ahead! Answer all ${raceSession.totalQuestions} System Design questions first (${raceSession.correctCount}/${raceSession.totalQuestions}).`,
        );
      } else {
        setEndpointBanner('Finish Plaza reached! Complete your final driving countdown to finish the race.');
      }
      return;
    }

    completingEndpointRef.current = true;
    try {
      const res = await withSessionRecovery(() =>
        racingService.completeEndpoint({
          roomCode: room.roomCode,
          playerId: playerSession.playerId,
          posX: myTelemetryRef.current.posX,
          posZ: myTelemetryRef.current.posZ,
        }),
      );
      setRoom(res.room);
      setRaceSession(res.session);
      setEndpointBanner(null);
      racingAudioService.playVictory();
      realtimeRef.current?.broadcastRoomEvent();
    } catch (err) {
      setEndpointBanner(err instanceof Error ? err.message : null);
    } finally {
      completingEndpointRef.current = false;
    }
  }, [playerSession.playerId, raceSession, room.roomCode]);

  useEffect(() => {
    if (!nearEndpoint) {
      setEndpointBanner(null);
      return;
    }
    void tryCompleteEndpoint();
  }, [nearEndpoint, tryCompleteEndpoint]);

  // Telemetry callback from 60fps 3D simulation (throttled to ~20Hz)
  const handleTelemetryTick = useCallback(
    (t: {
      posX: number;
      posY: number;
      posZ: number;
      rotY: number;
      velX: number;
      velZ: number;
      yawRate: number;
      speedKmh: number;
      gear: number;
      rpmRatio: number;
      steeringAngle: number;
      isBraking: boolean;
      isDrifting: boolean;
      collisionDamage: number;
      frontDamage: number;
      rearDamage: number;
    }) => {
      const nextGear = computeGearFromSpeed(t.speedKmh, t.gear < 0);
      const nextIntegrity = Math.max(0, Math.round(100 - t.collisionDamage));
      setSpeedKmh((prev) => (prev === t.speedKmh ? prev : t.speedKmh));
      setGearLabel((prev) => (prev === nextGear ? prev : nextGear));
      setRpmRatio((prev) => (Math.abs(prev - t.rpmRatio) < 0.03 ? prev : t.rpmRatio));
      setChassisIntegrity((prev) => (prev === nextIntegrity ? prev : nextIntegrity));

      const full: RacingVehicleTelemetry = {
        playerId: playerSession.playerId,
        studentName: playerSession.studentName,
        carType: myCar,
        carColor: myColor,
        posX: t.posX,
        posY: t.posY,
        posZ: t.posZ,
        rotY: t.rotY,
        velX: t.velX,
        velZ: t.velZ,
        yawRate: t.yawRate,
        speedKmh: t.speedKmh,
        gear: t.gear,
        rpmRatio: t.rpmRatio,
        steeringAngle: t.steeringAngle,
        isBraking: t.isBraking,
        isDrifting: t.isDrifting,
        collisionDamage: t.collisionDamage,
        frontDamage: t.frontDamage,
        rearDamage: t.rearDamage,
        isDamaged: activePhase === 'breakdown' || activePhase === 'repair',
        repairProgress: activePhase === 'breakdown' || activePhase === 'repair' ? 0 : 100,
        updatedAt: Date.now(),
      };
      myTelemetryRef.current = full;

      const playerCount = room.players.length;
      const now = Date.now();
      const rtIntervalMs = playerCount >= 30 ? 110 : playerCount >= 15 ? 75 : 40;
      if (now - lastRtBroadcastAtRef.current >= rtIntervalMs) {
        lastRtBroadcastAtRef.current = now;
        realtimeRef.current?.broadcastTelemetry(full);
      }

      // Persist / relay telemetry via HTTP fallback only when Realtime is down, or at low 1.5s cadence
      const rtHealthy = Boolean(realtimeRef.current?.isRealtimeSubscribed());
      const httpIntervalMs = rtHealthy
        ? 1500
        : playerCount >= 30
          ? 550
          : playerCount >= 15
            ? 400
            : 300;
      if (now - lastHttpTelemetryAtRef.current >= httpIntervalMs) {
        lastHttpTelemetryAtRef.current = now;
        void racingService
          .sendTelemetry({
            roomCode: room.roomCode,
            playerId: playerSession.playerId,
            posX: t.posX,
            posY: t.posY,
            posZ: t.posZ,
            rotY: t.rotY,
            velX: t.velX,
            velZ: t.velZ,
            yawRate: t.yawRate,
            speedKmh: t.speedKmh,
            gear: t.gear,
            rpmRatio: t.rpmRatio,
            steeringAngle: t.steeringAngle,
            isBraking: t.isBraking,
            isDrifting: t.isDrifting,
            collisionDamage: t.collisionDamage,
            frontDamage: t.frontDamage,
            rearDamage: t.rearDamage,
          })
          .then((res) => {
            if (Array.isArray(res.vehicles)) {
              let changed = false;
              const map = liveVehiclesMapRef.current;
              for (const rv of res.vehicles) {
                if (rv.playerId !== playerSession.playerId) {
                  const existing = map[rv.playerId];
                  if (!existing || rv.updatedAt >= existing.updatedAt) {
                    map[rv.playerId] = rv;
                    changed = true;
                  }
                }
              }
              if (changed) {
                remoteListRef.current = Object.values(map);
                setVehiclesMap({ ...map });
              }
            }
          })
          .catch(() => {});
      }
    },
    [activePhase, myCar, myColor, playerSession.playerId, playerSession.studentName, room.roomCode],
  );

  // Draw Crisp 2D Minimap Radar (Real London Streets, River Thames, Finish Beacon, Remote Players, My Heading Arrow)
  useEffect(() => {
    let cancelled = false;
    let bgCanvas: HTMLCanvasElement | null = null;
    const renderBgCanvas = () => {
      const phys = getCachedLondonPhysicsData();
      const canvas = minimapCanvasRef.current;
      if (!phys || !canvas) return;
      const W = canvas.width;
      const H = canvas.height;
      const off = document.createElement('canvas');
      off.width = W;
      off.height = H;
      const bctx = off.getContext('2d');
      if (!bctx) return;

      bctx.fillStyle = '#09111f';
      bctx.fillRect(0, 0, W, H);
      // Hyde Park subtle green west tint
      bctx.fillStyle = 'rgba(22, 101, 52, 0.24)';
      bctx.fillRect(0, 0, W * 0.25, H);

      const mapToPx = (v: number) => ((v + WORLD_HALF_EXTENT) / (WORLD_HALF_EXTENT * 2)) * W;
      const stepPx = Math.max(2, (16 / (WORLD_HALF_EXTENT * 2)) * W);

      bctx.fillStyle = 'rgba(14, 165, 233, 0.36)';
      for (const [rx, rz] of phys.riverPts) {
        bctx.fillRect(mapToPx(rx) - stepPx * 0.6, mapToPx(rz) - stepPx * 0.6, stepPx * 1.25, stepPx * 1.25);
      }

      bctx.fillStyle = '#475569';
      for (const [rx, rz] of phys.roadPts) {
        bctx.fillRect(mapToPx(rx) - stepPx * 0.55, mapToPx(rz) - stepPx * 0.55, stepPx * 1.15, stepPx * 1.15);
      }
      bgCanvas = off;
    };

    renderBgCanvas();
    if (!bgCanvas) {
      loadLondonPhysicsData().then(() => {
        if (!cancelled) renderBgCanvas();
      });
    }

    const id = window.setInterval(() => {
      const canvas = minimapCanvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const W = canvas.width;
      const H = canvas.height;
      const mapToPx = (v: number) => ((v + WORLD_HALF_EXTENT) / (WORLD_HALF_EXTENT * 2)) * W;

      if (bgCanvas) {
        ctx.drawImage(bgCanvas, 0, 0);
      } else {
        ctx.fillStyle = '#090f1e';
        ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = '#334155';
        ctx.fillRect(mapToPx(-522), mapToPx(-850), 6, mapToPx(140) - mapToPx(-850));
        ctx.fillRect(mapToPx(-120), mapToPx(380), mapToPx(560) - mapToPx(-120), 5);
      }

      // Finish Plaza Endpoint Pin
      const ex = mapToPx(ENDPOINT_POSITION.x);
      const ez = mapToPx(ENDPOINT_POSITION.z);
      ctx.fillStyle = 'rgba(34, 211, 238, 0.38)';
      ctx.beginPath();
      ctx.arc(ex, ez, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#22d3ee';
      ctx.beginPath();
      ctx.arc(ex, ez, 4.5, 0, Math.PI * 2);
      ctx.fill();

      // Remote vehicles (read directly from high-frequency ref without React re-render lag)
      for (const rv of Object.values(liveVehiclesMapRef.current)) {
        if (rv.playerId === playerSession.playerId) continue;
        const rx = mapToPx(rv.posX);
        const rz = mapToPx(rv.posZ);
        ctx.fillStyle = rv.carColor || '#f59e0b';
        ctx.beginPath();
        ctx.arc(rx, rz, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // Local Driver directional triangle
      const mine = myTelemetryRef.current;
      const mx = mapToPx(mine.posX);
      const mz = mapToPx(mine.posZ);
      ctx.save();
      ctx.translate(mx, mz);
      ctx.rotate(-mine.rotY);
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.moveTo(0, -6.5);
      ctx.lineTo(4.8, 5.2);
      ctx.lineTo(-4.8, 5.2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }, 100);

    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [playerSession.playerId]);

  const handleAnswerSelect = async (letter: RacingOptionLetter) => {
    const q = raceSession?.currentQuestion;
    if (!q || submittingAnswer) return;
    if (isRacingQuestionCompleted(raceSession, q.id)) return;
    setSubmittingAnswer(true);
    setActionError(null);
    setQuestionFeedback(null);

    const selectedText =
      letter === 'A'
        ? q.optionA
        : letter === 'B'
          ? q.optionB
          : letter === 'C'
            ? q.optionC
            : q.optionD;

    try {
      const res = await withSessionRecovery(() =>
        racingService.submitAnswer({
          roomCode: room.roomCode,
          playerId: playerSession.playerId,
          questionId: q.id,
          selectedOption: letter,
          selectedText,
        }),
      );

      // Immediately commit authoritative server state so stale polls can never reopen this question
      applyRoomUpdate(res.room);
      applySessionUpdate(res.session);
      realtimeRef.current?.broadcastRoomEvent();

      if (res.isCorrect) {
        racingAudioService.playCorrect();
        setQuestionFeedback({ ok: true, msg: res.alreadySolved ? 'Question already solved!' : `Correct! +${res.pointsAwarded} pts — Next driving phase unlocked!` });
        window.setTimeout(() => {
          setQuestionFeedback(null);
        }, 1200);
      } else {
        racingAudioService.playBreakdown();
        setInRepairBay(false);
        setRepairSteps({ tire: false, engine: false, suspension: false, ignition: false });
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Answer submission failed.');
    } finally {
      setSubmittingAnswer(false);
    }
  };

  const handleOpenRepairBay = () => {
    setInRepairBay(true);
    setRepairSteps({ tire: false, engine: false, suspension: false, ignition: false });
  };

  const handleRepairStepClick = async (step: 'tire' | 'engine' | 'suspension' | 'ignition') => {
    if (submittingRepair) return;
    if (step === 'tire') {
      racingAudioService.playRepairStep();
      setRepairSteps((s) => ({ ...s, tire: true }));
      return;
    }
    if (step === 'engine') {
      racingAudioService.playRepairStep();
      setRepairSteps((s) => ({ ...s, engine: true }));
      return;
    }
    if (step === 'suspension') {
      racingAudioService.playRepairStep();
      setRepairSteps((s) => ({ ...s, suspension: true }));
      return;
    }
    // Step 4: Ignition Restart -> requires prior 3 steps completed, awards 15s recovery drive!
    if (!repairSteps.tire || !repairSteps.engine || !repairSteps.suspension) {
      setActionError('Complete tire, engine, and suspension repairs before restarting ignition!');
      return;
    }
    setActionError(null);
    setRepairSteps((s) => ({ ...s, ignition: true }));
    setSubmittingRepair(true);
    try {
      racingAudioService.playIgnition();
      const res = await withSessionRecovery(() =>
        racingService.completeRepair({
          roomCode: room.roomCode,
          playerId: playerSession.playerId,
        }),
      );
      setInRepairBay(false);
      applyRoomUpdate(res.room);
      applySessionUpdate(res.session);
      realtimeRef.current?.broadcastRoomEvent();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to complete vehicle repair.');
    } finally {
      setSubmittingRepair(false);
    }
  };

  const leaderboard = useMemo(() => computeRacingLeaderboard(room.progressBoard ?? []), [room.progressBoard]);
  const distToEndpointMeters = useMemo(() => {
    const mine = myTelemetryRef.current;
    return Math.round(Math.hypot(ENDPOINT_POSITION.x - mine.posX, ENDPOINT_POSITION.z - mine.posZ));
  }, [speedKmh, secondsLeft]);

  const remoteList = useMemo(() => Object.values(vehiclesMap), [vehiclesMap]);
  const isDamaged = activePhase === 'breakdown' || activePhase === 'repair';

  return (
    <div className="relative flex-1 w-full h-full bg-slate-950 overflow-hidden select-none font-['Plus_Jakarta_Sans','Quicksand',system-ui,sans-serif] antialiased" data-testid="owr-game-root">
      {/* Fullscreen 3D City & Raycast Physics Simulation */}
      <OpenWorldRacing3D
        myPlayerId={playerSession.playerId}
        myName={playerSession.studentName}
        myCarType={myCar}
        myCarColor={myColor}
        spawnIndex={spawnIdx}
        phase={effectivePhase}
        cameraMode={cameraMode}
        weatherMode={weatherMode}
        graphicsPreset={graphicsPreset}
        autoQuality={autoQuality}
        repairProgress={{
          tire: repairSteps.tire,
          engine: repairSteps.engine,
          suspension: repairSteps.suspension,
        }}
        remoteVehicles={remoteList}
        remoteVehiclesRef={remoteListRef}
        touchControlsRef={touchControlsRef}
        onCycleCamera={() => setCameraMode((c) => (c + 1) % 4)}
        onDetectedPreset={(p) => setGraphicsPreset(p)}
        onPerfTick={showPerfHud ? setPerfSnap : undefined}
        onTelemetryTick={handleTelemetryTick}
        onNearEndpointChange={setNearEndpoint}
      />

      {/* TOP HUD BAR */}
      <div className="pointer-events-none absolute top-3 left-3 right-3 flex flex-wrap items-start justify-between gap-3 z-20">
        {/* Driver & Timer Pill */}
        <div className="pointer-events-auto flex flex-wrap items-center gap-2 bg-slate-950/92 border border-slate-700/80 rounded-2xl p-2.5 shadow-2xl">
          <button
            type="button"
            onClick={onExit}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white cursor-pointer"
            title="Exit Race"
          >
            <ArrowLeft size={16} />
          </button>

          <div className="px-2.5">
            <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">Driver · {CAR_SPECS[myCar]?.name}</p>
            <p className="text-sm font-black text-white">{playerSession.studentName}</p>
          </div>

          <div className="px-3 py-1.5 rounded-xl bg-indigo-500/20 border border-indigo-400/30 text-center">
            <p className="text-[9px] font-black uppercase text-indigo-300">Score</p>
            <p className="text-sm font-black text-white" data-testid="owr-hud-score">{raceSession?.score ?? 0}</p>
          </div>

          <div className="px-3 py-1.5 rounded-xl bg-emerald-500/20 border border-emerald-400/30 text-center">
            <p className="text-[9px] font-black uppercase text-emerald-300">Questions</p>
            <p className="text-sm font-black text-white" data-testid="owr-hud-progress">
              {Math.min(raceSession?.totalQuestions ?? room.questionCount, raceSession?.currentQuestionIndex ?? 0)} / {raceSession?.totalQuestions ?? room.questionCount}
            </p>
          </div>

          {/* Authoritative Drive Phase Timer */}
          <div
            data-testid="owr-drive-timer-badge"
            className={`px-4 py-1.5 rounded-xl border text-center min-w-[140px] ${
              isDamaged
                ? 'bg-rose-500/25 border-rose-400/60 text-rose-200'
                : activePhase === 'endpoint_approach'
                  ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200'
                  : raceSession?.driveDurationSeconds === 15
                    ? 'bg-amber-500/25 border-amber-400 text-amber-100'
                    : 'bg-sky-500/20 border-sky-400/50 text-white'
            }`}
          >
            <p className="text-[9px] font-black uppercase tracking-wider flex items-center justify-center gap-1">
              <Clock size={10} />
              {activePhase === 'question'
                ? 'Checkpoint Active'
                : activePhase === 'breakdown' || activePhase === 'repair'
                  ? 'Breakdown · Repair'
                  : activePhase === 'endpoint_approach'
                    ? 'Finish Approach'
                    : activePhase === 'final_drive'
                      ? 'Final Drive'
                      : raceSession?.driveDurationSeconds === 15
                        ? 'Recovery Drive (15s)'
                        : 'Drive Time'}
            </p>
            <p className="text-base font-black tabular-nums leading-tight" data-testid="owr-drive-seconds">
              {activePhase === 'driving' || activePhase === 'final_drive'
                ? `${secondsLeft}s`
                : activePhase === 'endpoint_approach'
                  ? 'GO TO FINISH!'
                  : activePhase.toUpperCase()}
            </p>
          </div>
        </div>

        {/* Right Controls + Minimap */}
        <div className="pointer-events-auto flex items-start gap-2.5">
          <div className="bg-slate-950/92 border border-slate-700/80 rounded-2xl p-2 flex flex-col gap-1.5 shadow-xl">
            <button
              type="button"
              onClick={() => setCameraMode((c) => (c + 1) % 4)}
              className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-[10px] font-black text-slate-200 flex items-center gap-1.5 cursor-pointer"
              title="Press C to cycle camera"
            >
              <Camera size={12} /> {CAM_LABELS[cameraMode % 4]}
            </button>
            <button
              type="button"
              onClick={() =>
                setWeatherMode((w) => WEATHER_ORDER[(WEATHER_ORDER.indexOf(w === 'clear' ? 'day' : w) + 1) % WEATHER_ORDER.length])
              }
              data-testid="owr-weather-btn"
              className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-[10px] font-black text-slate-200 flex items-center gap-1.5 cursor-pointer"
            >
              {weatherMode === 'rain' ? <CloudRain size={12} /> : <Sun size={12} />} {(weatherMode === 'clear' ? 'day' : weatherMode).toUpperCase()}
            </button>
            <button
              type="button"
              onClick={() => {
                setAutoQuality(false);
                setGraphicsPreset((g) => GRAPHICS_ORDER[(GRAPHICS_ORDER.indexOf(g) + 1) % GRAPHICS_ORDER.length]);
              }}
              data-testid="owr-gfx-preset-btn"
              className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-[10px] font-black text-slate-200 flex items-center gap-1.5 cursor-pointer"
              title="Cycle graphics quality (Low / Medium / High / Ultra)"
            >
              <Settings size={12} /> {autoQuality ? `Auto · ${GRAPHICS_PRESETS[graphicsPreset].label}` : `GFX: ${GRAPHICS_PRESETS[graphicsPreset].label}`}
            </button>
            <button
              type="button"
              onClick={() => setShowControlsHelp((s) => !s)}
              className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-[10px] font-black text-slate-200 flex items-center gap-1.5 cursor-pointer"
            >
              <Compass size={12} /> Controls
            </button>
          </div>

          {/* Minimap Radar */}
          <div className="bg-slate-950/90 border-2 border-slate-700 rounded-2xl p-2 shadow-2xl space-y-1">
            <canvas
              ref={minimapCanvasRef}
              width={144}
              height={144}
              className="rounded-xl block"
              data-testid="owr-minimap"
            />
            <div className="flex items-center justify-between text-[10px] font-black text-cyan-300 px-1">
              <span className="flex items-center gap-1"><Navigation size={10} /> Finish</span>
              <span>{distToEndpointMeters}m</span>
            </div>
          </div>
        </div>
      </div>

      {/* DEVELOPER-ONLY PERFORMANCE MONITORING HUD (Shift+P or ?perf=1) */}
      {showPerfHud && perfSnap && (
        <div
          data-testid="owr-dev-perf-hud"
          className="pointer-events-none absolute bottom-24 left-3 z-30 bg-slate-950/92 border border-emerald-500/40 rounded-xl p-3 font-mono text-[10px] text-emerald-300 space-y-0.5 shadow-2xl min-w-[210px]"
        >
          <p className="text-[9px] font-black uppercase tracking-wider text-emerald-400">DEV PERF MONITOR (SHIFT+P)</p>
          <p>FPS: <strong>{perfSnap.fps}</strong> · Avg: {perfSnap.avgFps} · 1% Low: {perfSnap.low1Fps}</p>
          <p>Frame: {perfSnap.frameTimeMs}ms · Phys: {perfSnap.physicsMs}ms · JS: {perfSnap.jsMs}ms</p>
          <p>Draw Calls: {perfSnap.drawCalls} · Tris: {perfSnap.triangles.toLocaleString()}</p>
          <p>Objects: {perfSnap.activeObjects} {perfSnap.memoryMb !== null ? `· Mem: ${perfSnap.memoryMb} MB` : ''}</p>
          <p>Quality: {perfSnap.preset.toUpperCase()} · Scale: {Math.round(perfSnap.resolutionScale * 100)}%</p>
        </div>
      )}

      {/* RIGHT COMPACT LIVE MULTIPLAYER LEADERBOARD */}
      <div className="pointer-events-none absolute top-48 right-3 z-20 hidden sm:block">
        <div
          className="pointer-events-auto w-56 bg-slate-950/90 border border-slate-800 rounded-2xl p-3 shadow-xl space-y-2"
          data-testid="owr-live-leaderboard"
        >
          <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 flex items-center justify-between">
            <span className="flex items-center gap-1"><Users size={11} /> Live Race</span>
            <span>Room {room.roomCode}</span>
          </p>
          <div className="space-y-1.5">
            {leaderboard.slice(0, 6).map((entry) => (
              <div
                key={entry.playerId}
                className={`rounded-lg px-2 py-1.5 text-[11px] flex items-center justify-between ${
                  entry.playerId === playerSession.playerId
                    ? 'bg-cyan-500/20 border border-cyan-400/40 text-white'
                    : 'bg-slate-900/80 text-slate-300'
                }`}
              >
                <div className="truncate pr-2">
                  <span className="font-black text-amber-300 mr-1">#{entry.rank}</span>
                  <span className="font-bold">{entry.studentName}</span>
                </div>
                <div className="shrink-0 font-black tabular-nums">
                  {entry.correctCount}/{entry.totalQuestions} · {entry.score}p
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Non-blocking Endpoint Guidance Banner */}
      {(endpointBanner || activePhase === 'endpoint_approach') && activePhase !== 'completed' && (
        <div className="pointer-events-none absolute top-24 left-1/2 -translate-x-1/2 z-20">
          <div className="pointer-events-auto bg-cyan-950/90 border border-cyan-400 text-cyan-100 px-5 py-2.5 rounded-2xl shadow-2xl flex items-center gap-3 text-xs font-black">
            <Flag size={16} className="text-cyan-300 animate-bounce" />
            <span>
              {endpointBanner ||
                `All questions solved! Drive into the glowing cyan Finish Plaza (${distToEndpointMeters}m away) to complete the race!`}
            </span>
            {activePhase === 'endpoint_approach' && nearEndpoint && (
              <button
                type="button"
                onClick={() => void tryCompleteEndpoint()}
                data-testid="owr-cross-finish-btn"
                className="px-3 py-1 rounded-lg bg-cyan-500 text-slate-950 font-black uppercase cursor-pointer"
              >
                Finish Now
              </button>
            )}
          </div>
        </div>
      )}

      {/* Optional Keyboard Help Drawer */}
      {showControlsHelp && (
        <div className="absolute top-24 left-4 z-30 bg-slate-950/95 border border-slate-700 rounded-2xl p-4 text-xs text-slate-300 space-y-1.5 shadow-2xl">
          <p className="font-black text-white uppercase">Driving Controls</p>
          <p><strong>W / ↑</strong> Accelerate</p>
          <p><strong>S / ↓</strong> Brake / Reverse</p>
          <p><strong>A / D / ← / →</strong> Steer Left / Right</p>
          <p><strong>Space</strong> Handbrake Drift</p>
          <p><strong>C</strong> Switch Camera Angle</p>
        </div>
      )}

      {/* BOTTOM RACING HUD: Speedometer, Gear, Damage Status, Optional On-Screen Pedals */}
      <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex flex-wrap items-end justify-between gap-3 z-20">
        {/* Compact Touch / Mouse Steering Controls */}
        <div className="pointer-events-auto flex items-center gap-1.5 bg-slate-950/88 border border-slate-800 rounded-2xl p-2">
          <button
            type="button"
            onPointerDown={() => { touchControlsRef.current.left = true; }}
            onPointerUp={() => { touchControlsRef.current.left = false; }}
            onPointerLeave={() => { touchControlsRef.current.left = false; }}
            className="w-11 h-11 rounded-xl bg-slate-800 active:bg-cyan-600 text-white font-black text-sm cursor-pointer"
          >
            ←
          </button>
          <button
            type="button"
            onPointerDown={() => { touchControlsRef.current.right = true; }}
            onPointerUp={() => { touchControlsRef.current.right = false; }}
            onPointerLeave={() => { touchControlsRef.current.right = false; }}
            className="w-11 h-11 rounded-xl bg-slate-800 active:bg-cyan-600 text-white font-black text-sm cursor-pointer"
          >
            →
          </button>
          <button
            type="button"
            onPointerDown={() => { touchControlsRef.current.handbrake = true; }}
            onPointerUp={() => { touchControlsRef.current.handbrake = false; }}
            onPointerLeave={() => { touchControlsRef.current.handbrake = false; }}
            className="px-3 h-11 rounded-xl bg-amber-600/80 active:bg-amber-500 text-white font-black text-[10px] uppercase cursor-pointer"
          >
            Drift
          </button>
          <button
            type="button"
            onPointerDown={() => { touchControlsRef.current.brake = true; }}
            onPointerUp={() => { touchControlsRef.current.brake = false; }}
            onPointerLeave={() => { touchControlsRef.current.brake = false; }}
            className="px-3 h-11 rounded-xl bg-rose-600/80 active:bg-rose-500 text-white font-black text-[10px] uppercase cursor-pointer"
          >
            Brake
          </button>
          <button
            type="button"
            onPointerDown={() => { touchControlsRef.current.throttle = true; }}
            onPointerUp={() => { touchControlsRef.current.throttle = false; }}
            onPointerLeave={() => { touchControlsRef.current.throttle = false; }}
            className="px-4 h-11 rounded-xl bg-emerald-600 active:bg-emerald-500 text-white font-black text-xs uppercase cursor-pointer"
          >
            Gas
          </button>
        </div>

        {/* Digital Speedometer + Multi-Gear RPM + Collision Integrity */}
        <div className="pointer-events-auto bg-slate-950/92 border border-slate-700/80 rounded-2xl px-5 py-3 flex items-center gap-5 shadow-2xl">
          <div className="flex items-center gap-2.5">
            <Gauge size={22} className="text-cyan-400" />
            <div className="min-w-[126px]">
              <p className="text-2xl font-black tabular-nums leading-none text-white" data-testid="owr-speedometer">
                {speedKmh} <span className="text-xs font-bold text-slate-400">KM/H</span>
              </p>
              <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                <div
                  className={`h-full transition-all duration-75 ${rpmRatio > 0.85 ? 'bg-rose-500' : rpmRatio > 0.65 ? 'bg-amber-400' : 'bg-cyan-400'}`}
                  style={{ width: `${Math.round(rpmRatio * 100)}%` }}
                />
              </div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mt-1">
                Status:{' '}
                <span className={isDamaged ? 'text-rose-400' : chassisIntegrity < 75 ? 'text-amber-400' : 'text-emerald-400'}>
                  {isDamaged ? 'DAMAGED' : chassisIntegrity < 100 ? `BODY ${chassisIntegrity}%` : 'OPTIMAL'}
                </span>
              </p>
            </div>
          </div>

          <div className="w-11 h-11 rounded-xl bg-slate-900 border border-slate-700 flex flex-col items-center justify-center">
            <span className="text-[8px] font-black uppercase text-slate-400">Gear</span>
            <span className="text-base font-black text-amber-400" data-testid="owr-gear-indicator">{gearLabel}</span>
          </div>
        </div>
      </div>

      {/* PHASE 2 OVERLAY: SYSTEM DESIGN MCQ CHECKPOINT (Blocks driving until solved) */}
      {activePhase === 'question' &&
        raceSession?.currentQuestion &&
        !isRacingQuestionCompleted(raceSession, raceSession.currentQuestion.id) && (
        <div
          className="absolute inset-0 z-30 bg-slate-950/86 flex items-center justify-center p-4"
          data-testid="owr-question-modal"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <div className="w-full max-w-2xl bg-slate-900 border border-slate-700 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="px-3 py-1 rounded-full bg-indigo-500/20 border border-indigo-400/40 text-indigo-300 text-xs font-black uppercase">
                  Question {(raceSession.currentQuestionIndex ?? 0) + 1} of {raceSession.totalQuestions}
                </span>
              </div>
              <span className="px-3 py-1 rounded-full bg-amber-500/20 text-amber-300 text-xs font-black">
                +{raceSession.currentQuestion.points} pts · {raceSession.currentQuestion.difficulty}
              </span>
            </div>

            <h2 className="text-xl sm:text-2xl font-black text-white leading-snug" data-testid="owr-question-prompt">
              {raceSession.currentQuestion.question}
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(['A', 'B', 'C', 'D'] as const).map((letter) => {
                const optionText =
                  letter === 'A'
                    ? raceSession.currentQuestion!.optionA
                    : letter === 'B'
                      ? raceSession.currentQuestion!.optionB
                      : letter === 'C'
                        ? raceSession.currentQuestion!.optionC
                        : raceSession.currentQuestion!.optionD;
                return (
                  <button
                    key={letter}
                    type="button"
                    disabled={submittingAnswer}
                    onClick={() => void handleAnswerSelect(letter)}
                    data-testid={`owr-option-${letter}`}
                    className="text-left p-4 rounded-2xl bg-slate-950 hover:bg-indigo-600/25 border-2 border-slate-800 hover:border-indigo-400 transition-all cursor-pointer disabled:opacity-50 flex items-start gap-3"
                  >
                    <span className="w-8 h-8 rounded-xl bg-slate-800 text-white font-black text-xs flex items-center justify-center shrink-0">
                      {letter}
                    </span>
                    <span className="text-sm font-bold text-slate-100 leading-snug">{optionText}</span>
                  </button>
                );
              })}
            </div>

            {actionError && <p className="text-xs font-bold text-rose-400">{actionError}</p>}
            {questionFeedback && (
              <div className="rounded-2xl bg-emerald-500/15 border border-emerald-500/35 px-4 py-3 text-sm font-bold text-emerald-300 flex items-center gap-2">
                <CheckCircle2 size={18} /> {questionFeedback.msg}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Non-blocking Answer Confirmation Toast (persists after modal closes) */}
      {questionFeedback?.ok && activePhase !== 'question' && (
        <div
          data-testid="owr-correct-toast"
          className="pointer-events-none absolute top-24 left-1/2 -translate-x-1/2 z-40 rounded-2xl bg-emerald-950/95 border border-emerald-400/70 px-5 py-2.5 text-sm font-black text-emerald-200 shadow-2xl flex items-center gap-2"
        >
          <CheckCircle2 size={18} className="text-emerald-400" /> {questionFeedback.msg}
        </div>
      )}

      {/* PHASE 4: VEHICLE BREAKDOWN WARNING */}
      {activePhase === 'breakdown' && !inRepairBay && (
        <div className="absolute inset-0 z-30 bg-rose-950/80 flex items-center justify-center p-4" data-testid="owr-breakdown-modal">
          <div className="w-full max-w-md bg-slate-900 border-2 border-rose-500 rounded-3xl p-7 text-center space-y-5 shadow-2xl">
            <div className="w-16 h-16 rounded-2xl bg-rose-500/20 text-rose-400 flex items-center justify-center mx-auto animate-pulse">
              <AlertTriangle size={36} />
            </div>
            <div className="space-y-2">
              <h2 className="text-2xl font-black uppercase text-rose-400 tracking-tight">
                VEHICLE BREAKDOWN!
              </h2>
              <p className="text-sm font-semibold text-slate-200">
                Your answer was incorrect. Engine malfunction, tire puncture, and suspension failure detected!
              </p>
              <p className="text-xs text-slate-400">
                Your vehicle needs repair before continuing. After repairing, you will unlock a 15-second recovery drive to retry this checkpoint.
              </p>
            </div>

            <button
              type="button"
              onClick={handleOpenRepairBay}
              data-testid="owr-open-repair-btn"
              className="w-full py-3.5 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-black uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer shadow-lg"
            >
              <Wrench size={18} /> REPAIR VEHICLE
            </button>
          </div>
        </div>
      )}

      {/* PHASE 5: INTERACTIVE 3D VEHICLE REPAIR BAY (Car spins visibly behind bottom mechanic dock) */}
      {activePhase === 'breakdown' && inRepairBay && (
        <div className="pointer-events-none absolute inset-x-0 bottom-16 z-30 flex justify-center p-4" data-testid="owr-repair-bay">
          <div className="pointer-events-auto w-full max-w-3xl bg-slate-950/95 border border-amber-500/60 rounded-3xl p-5 shadow-2xl space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[10px] font-black uppercase tracking-widest text-amber-400 flex items-center gap-1">
                  <Wrench size={12} /> Interactive 3D Vehicle Repair Bay
                </p>
                <h3 className="text-base font-black text-white">
                  Fix all damaged parts below to unlock your 15-second recovery drive
                </h3>
              </div>
              <span className="text-xs font-bold text-slate-400">
                {[repairSteps.tire, repairSteps.engine, repairSteps.suspension].filter(Boolean).length} / 3 Systems Repaired
              </span>
            </div>

            {actionError && <p className="text-xs font-bold text-rose-400">{actionError}</p>}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <button
                type="button"
                onClick={() => void handleRepairStepClick('tire')}
                disabled={repairSteps.tire}
                data-testid="owr-repair-tire-btn"
                className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                  repairSteps.tire
                    ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                    : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-white'
                }`}
              >
                <p className="text-[10px] font-black uppercase">1. Punctured Tire</p>
                <p className="text-xs font-bold mt-1">{repairSteps.tire ? 'Replaced ✓' : 'Replace Wheel'}</p>
              </button>

              <button
                type="button"
                onClick={() => void handleRepairStepClick('engine')}
                disabled={repairSteps.engine}
                data-testid="owr-repair-engine-btn"
                className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                  repairSteps.engine
                    ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                    : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-white'
                }`}
              >
                <p className="text-[10px] font-black uppercase">2. Overheated Engine</p>
                <p className="text-xs font-bold mt-1">{repairSteps.engine ? 'Tuned ✓' : 'Clear Smoke & Tune'}</p>
              </button>

              <button
                type="button"
                onClick={() => void handleRepairStepClick('suspension')}
                disabled={repairSteps.suspension}
                data-testid="owr-repair-suspension-btn"
                className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                  repairSteps.suspension
                    ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                    : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-white'
                }`}
              >
                <p className="text-[10px] font-black uppercase">3. Suspension</p>
                <p className="text-xs font-bold mt-1">{repairSteps.suspension ? 'Aligned ✓' : 'Lift & Align'}</p>
              </button>

              <button
                type="button"
                onClick={() => void handleRepairStepClick('ignition')}
                disabled={submittingRepair || !repairSteps.tire || !repairSteps.engine || !repairSteps.suspension}
                data-testid="owr-repair-ignition-btn"
                className="p-3 rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-left transition-all cursor-pointer disabled:opacity-40"
              >
                <p className="text-[10px] uppercase flex items-center gap-1"><Zap size={12} /> 4. Restart</p>
                <p className="text-xs mt-1">{submittingRepair ? 'Restarting...' : 'Start 15s Drive'}</p>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* GAME COMPLETION: INDIVIDUAL VICTORY SEQUENCE */}
      {activePhase === 'completed' && raceSession && (
        <div className="absolute inset-0 z-40 bg-slate-950/92 flex items-center justify-center p-4 overflow-y-auto" data-testid="owr-victory-modal">
          <div className="w-full max-w-2xl bg-slate-900 border border-cyan-400/50 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-5">
              <div className="flex items-center gap-3">
                <div className="w-14 h-14 rounded-2xl bg-amber-500/20 text-amber-400 flex items-center justify-center">
                  <Trophy size={32} />
                </div>
                <div>
                  <span className="text-[11px] font-black uppercase tracking-widest text-cyan-400">
                    Finish Plaza Reached · Room #{room.roomCode}
                  </span>
                  <h2 className="text-2xl sm:text-3xl font-black text-white">
                    Race Completed! Position #{raceSession.finishPosition ?? 1}
                  </h2>
                </div>
              </div>
              <div className="text-right">
                <p className="text-[10px] font-black uppercase text-slate-400">Final Score</p>
                <p className="text-3xl font-black text-emerald-400" data-testid="owr-final-score">
                  {raceSession.score} pts
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="rounded-2xl bg-slate-950 border border-slate-800 p-4">
                <p className="text-[10px] font-black uppercase text-slate-400">Total Questions</p>
                <p className="text-2xl font-black text-white mt-1">{raceSession.totalQuestions}</p>
              </div>
              <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/30 p-4">
                <p className="text-[10px] font-black uppercase text-emerald-300">Correct Answers</p>
                <p className="text-2xl font-black text-emerald-300 mt-1" data-testid="owr-final-correct">
                  {raceSession.correctCount}
                </p>
              </div>
              <div className="rounded-2xl bg-rose-500/10 border border-rose-500/30 p-4">
                <p className="text-[10px] font-black uppercase text-rose-300">Wrong Attempts</p>
                <p className="text-2xl font-black text-rose-300 mt-1" data-testid="owr-final-wrong">
                  {raceSession.wrongAttempts}
                </p>
              </div>
              <div className="rounded-2xl bg-amber-500/10 border border-amber-500/30 p-4">
                <p className="text-[10px] font-black uppercase text-amber-300">Vehicle Repairs</p>
                <p className="text-2xl font-black text-amber-300 mt-1" data-testid="owr-final-repairs">
                  {raceSession.repairCount}
                </p>
              </div>
              <div className="rounded-2xl bg-sky-500/10 border border-sky-500/30 p-4">
                <p className="text-[10px] font-black uppercase text-sky-300">Total Driving Time</p>
                <p className="text-2xl font-black text-sky-300 mt-1">{raceSession.totalDrivingSeconds}s</p>
              </div>
              <div className="rounded-2xl bg-indigo-500/10 border border-indigo-500/30 p-4">
                <p className="text-[10px] font-black uppercase text-indigo-300">Final Rank</p>
                <p className="text-2xl font-black text-indigo-300 mt-1" data-testid="owr-final-rank">
                  #{raceSession.finishPosition ?? 1}
                </p>
              </div>
            </div>

            <div className="bg-slate-950 border border-slate-800 rounded-2xl p-4 space-y-2">
              <p className="text-[11px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Award size={14} className="text-cyan-400" /> Multiplayer Race Standings (Other drivers continue independently)
              </p>
              <div className="space-y-1.5">
                {leaderboard.map((row) => (
                  <div key={row.playerId} className="flex items-center justify-between text-xs py-1 border-b border-slate-900 last:border-0">
                    <span className="font-bold text-white">
                      <span className="text-amber-300 mr-2">#{row.rank}</span>
                      {row.studentName} · <span className="text-slate-400">{CAR_SPECS[row.carType]?.name}</span>
                    </span>
                    <span className="font-black text-slate-200">
                      {row.correctCount}/{row.totalQuestions} · {row.score} pts ·{' '}
                      <span className={row.reachedEndpoint ? 'text-emerald-400' : 'text-cyan-300'}>
                        {row.reachedEndpoint ? `Finished #${row.finishPosition}` : 'Racing'}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={onExit}
                className="px-6 py-3 rounded-2xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-black uppercase tracking-wider flex items-center gap-2 cursor-pointer"
              >
                <Sparkles size={16} /> Return to Dashboard
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
