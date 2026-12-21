import { SYSTEM_DESIGN_CATEGORIES, normalizeSystemDesignCategory, normalizeDifficulty } from './wordPuzzleEngine.ts';

export type RacingCarType = 'sports' | 'supercar' | 'muscle' | 'suv' | 'sedan' | 'polycraft' | 'amg_gt3';
export type RacingOptionLetter = 'A' | 'B' | 'C' | 'D';
export type RacingPhase =
  | 'driving'
  | 'question'
  | 'breakdown'
  | 'repair'
  | 'final_drive'
  | 'endpoint_approach'
  | 'completed';

export type RacingWeatherMode = 'day' | 'sunset' | 'night' | 'rain' | 'dynamic' | 'clear';
export type RacingGraphicsPreset = 'low' | 'medium' | 'high' | 'ultra';

export function normalizeWeatherMode(mode?: string | null): RacingWeatherMode {
  const m = String(mode || 'dynamic').toLowerCase();
  if (m === 'clear' || m === 'day') return 'day';
  if (m === 'sunset' || m === 'night' || m === 'rain' || m === 'dynamic') return m;
  return 'dynamic';
}

export interface GraphicsPresetConfig {
  id: RacingGraphicsPreset;
  label: string;
  pixelRatioMax: number;
  antialias: boolean;
  shadows: boolean;
  shadowMapSize: number;
  envReflections: boolean;
  clearcoat: boolean;
  rainParticles: number;
  tireEffects: boolean;
  parkedCars: boolean;
  maxDrawDist: number;
}

export const GRAPHICS_PRESETS: Record<RacingGraphicsPreset, GraphicsPresetConfig> = {
  low: {
    id: 'low',
    label: 'Low',
    pixelRatioMax: 1.0,
    antialias: false,
    shadows: false,
    shadowMapSize: 512,
    envReflections: false,
    clearcoat: false,
    rainParticles: 450,
    tireEffects: false,
    parkedCars: false,
    maxDrawDist: 520,
  },
  medium: {
    id: 'medium',
    label: 'Medium',
    pixelRatioMax: 1.25,
    antialias: true,
    shadows: false,
    shadowMapSize: 512,
    envReflections: true,
    clearcoat: true,
    rainParticles: 950,
    tireEffects: true,
    parkedCars: true,
    maxDrawDist: 820,
  },
  high: {
    id: 'high',
    label: 'High',
    pixelRatioMax: 1.5,
    antialias: true,
    shadows: true,
    shadowMapSize: 1024,
    envReflections: true,
    clearcoat: true,
    rainParticles: 1600,
    tireEffects: true,
    parkedCars: true,
    maxDrawDist: 1200,
  },
  ultra: {
    id: 'ultra',
    label: 'Ultra',
    pixelRatioMax: 2.0,
    antialias: true,
    shadows: true,
    shadowMapSize: 2048,
    envReflections: true,
    clearcoat: true,
    rainParticles: 2400,
    tireEffects: true,
    parkedCars: true,
    maxDrawDist: 1500,
  },
};

export const RACING_DRIVE_NORMAL_SECONDS = 20;
export const RACING_DRIVE_REPAIR_SECONDS = 15;
export const RACING_MIN_PLAYERS = 2;
export const RACING_MAX_PLAYERS = 50;

export const WORLD_HALF_EXTENT = 950;
// Giant London Roundabout Plaza after crossing Tower Bridge
export const ENDPOINT_POSITION = { x: 735, y: 0.2, z: 552 } as const;
export const ENDPOINT_TRIGGER_RADIUS = 24;

export interface CarSpec {
  id: RacingCarType;
  name: string;
  tagline: string;
  maxSpeedKmh: number;
  engineForce: number;
  brakeForce: number;
  massKg: number;
  handlingStat: number;
  accelStat: number;
  speedStat: number;
  brakingStat: number;
  suspensionStiffness: number;
  suspensionDamping: number;
  suspensionRestLength: number;
  rollInfluence: number;
  frictionSlip: number;
  maxSteerRad: number;
  chassisSize: [number, number, number];
  wheelRadius: number;
  wheelWidth: number;
  defaultColor: string;
}

export const CAR_WORLD_SCALE = 1.52;

export const CAR_SPECS: Record<RacingCarType, CarSpec> = {
  sports: {
    id: 'sports',
    name: 'Apex GT',
    tagline: 'Balanced track agility & sharp cornering',
    maxSpeedKmh: 215,
    engineForce: 5400,
    brakeForce: 95,
    massKg: 1280,
    handlingStat: 90,
    accelStat: 84,
    speedStat: 86,
    brakingStat: 88,
    suspensionStiffness: 38,
    suspensionDamping: 4.5,
    suspensionRestLength: 0.51,
    rollInfluence: 0.08,
    frictionSlip: 2.35,
    maxSteerRad: 0.54,
    chassisSize: [2.92, 0.86, 6.61],
    wheelRadius: 0.55,
    wheelWidth: 0.43,
    defaultColor: '#f8fafc',
  },
  supercar: {
    id: 'supercar',
    name: 'Vortex Aero',
    tagline: 'Extreme acceleration & blisteringly high top speed',
    maxSpeedKmh: 255,
    engineForce: 6800,
    brakeForce: 112,
    massKg: 1160,
    handlingStat: 95,
    accelStat: 96,
    speedStat: 98,
    brakingStat: 94,
    suspensionStiffness: 46,
    suspensionDamping: 5.2,
    suspensionRestLength: 0.43,
    rollInfluence: 0.05,
    frictionSlip: 2.55,
    maxSteerRad: 0.52,
    chassisSize: [3.10, 0.74, 6.80],
    wheelRadius: 0.53,
    wheelWidth: 0.49,
    defaultColor: '#f97316',
  },
  muscle: {
    id: 'muscle',
    name: 'Titan V8',
    tagline: 'Heavy raw V8 torque & classic highway power',
    maxSpeedKmh: 225,
    engineForce: 6400,
    brakeForce: 84,
    massKg: 1620,
    handlingStat: 74,
    accelStat: 90,
    speedStat: 88,
    brakingStat: 76,
    suspensionStiffness: 30,
    suspensionDamping: 3.6,
    suspensionRestLength: 0.57,
    rollInfluence: 0.14,
    frictionSlip: 1.95,
    maxSteerRad: 0.5,
    chassisSize: [3.04, 0.94, 6.99],
    wheelRadius: 0.58,
    wheelWidth: 0.45,
    defaultColor: '#94a3b8',
  },
  suv: {
    id: 'suv',
    name: 'Ranger 4x4',
    tagline: 'Commanding ride height & long-travel off-curb suspension',
    maxSpeedKmh: 185,
    engineForce: 5200,
    brakeForce: 92,
    massKg: 2050,
    handlingStat: 78,
    accelStat: 74,
    speedStat: 74,
    brakingStat: 82,
    suspensionStiffness: 26,
    suspensionDamping: 4.0,
    suspensionRestLength: 0.72,
    rollInfluence: 0.15,
    frictionSlip: 2.2,
    maxSteerRad: 0.56,
    chassisSize: [3.22, 1.27, 7.17],
    wheelRadius: 0.66,
    wheelWidth: 0.49,
    defaultColor: '#10b981',
  },
  sedan: {
    id: 'sedan',
    name: 'Civic Line',
    tagline: 'Hyper-GT coupe handling & razor-sharp LED aero styling',
    maxSpeedKmh: 205,
    engineForce: 5100,
    brakeForce: 98,
    massKg: 1380,
    handlingStat: 86,
    accelStat: 82,
    speedStat: 82,
    brakingStat: 92,
    suspensionStiffness: 34,
    suspensionDamping: 4.2,
    suspensionRestLength: 0.55,
    rollInfluence: 0.09,
    frictionSlip: 2.28,
    maxSteerRad: 0.56,
    chassisSize: [2.86, 0.94, 6.77],
    wheelRadius: 0.53,
    wheelWidth: 0.38,
    defaultColor: '#dc2626',
  },
  polycraft: {
    id: 'polycraft',
    name: 'PolyCraft GT',
    tagline: 'Twin-vent carbon hyper-coupe with forged multi-spoke grip',
    maxSpeedKmh: 248,
    engineForce: 6650,
    brakeForce: 108,
    massKg: 1220,
    handlingStat: 93,
    accelStat: 92,
    speedStat: 94,
    brakingStat: 92,
    suspensionStiffness: 42,
    suspensionDamping: 4.8,
    suspensionRestLength: 0.45,
    rollInfluence: 0.06,
    frictionSlip: 2.48,
    maxSteerRad: 0.53,
    chassisSize: [3.04, 0.86, 6.94],
    wheelRadius: 0.56,
    wheelWidth: 0.45,
    defaultColor: '#84cc16',
  },
  amg_gt3: {
    id: 'amg_gt3',
    name: 'AMG GT3 Evo',
    tagline: 'Red Bull Racing #3 GT3 endurance beast with peak downforce',
    maxSpeedKmh: 262,
    engineForce: 7150,
    brakeForce: 118,
    massKg: 1265,
    handlingStat: 98,
    accelStat: 95,
    speedStat: 99,
    brakingStat: 97,
    suspensionStiffness: 48,
    suspensionDamping: 5.4,
    suspensionRestLength: 0.43,
    rollInfluence: 0.04,
    frictionSlip: 2.68,
    maxSteerRad: 0.52,
    chassisSize: [3.11, 0.81, 7.11],
    wheelRadius: 0.53,
    wheelWidth: 0.48,
    defaultColor: '#1e3a8a',
  },
};

export const CAR_PAINT_SWATCHES = [
  '#f8fafc',
  '#84cc16',
  '#dc2626',
  '#f97316',
  '#2563eb',
  '#f59e0b',
  '#10b981',
  '#06b6d4',
  '#1e293b',
];

export interface RacingQuestionPublic {
  id: number;
  question: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  category: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  points: number;
}

export interface RacingQuestionAdmin extends RacingQuestionPublic {
  correctAnswer: RacingOptionLetter;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface RacingPlayer {
  playerId: string;
  studentName: string;
  carType: RacingCarType;
  carColor: string;
  isCreator: boolean;
  isReady: boolean;
  connected: boolean;
  spawnIndex?: number;
}

export interface RacingVehicleTelemetry {
  playerId: string;
  studentName?: string;
  carType: RacingCarType;
  carColor: string;
  posX: number;
  posY: number;
  posZ: number;
  rotY: number;
  velX?: number;
  velZ?: number;
  yawRate?: number;
  speedKmh: number;
  gear: number;
  rpmRatio?: number;
  steeringAngle: number;
  isBraking: boolean;
  isDrifting?: boolean;
  collisionDamage?: number;
  frontDamage?: number;
  rearDamage?: number;
  isDamaged: boolean;
  repairProgress: number;
  updatedAt: number;
}

export interface RacingPlayerProgress {
  playerId: string;
  studentName: string;
  carType: RacingCarType;
  currentQuestionIndex: number;
  totalQuestions: number;
  correctCount: number;
  wrongAttempts: number;
  repairCount: number;
  score: number;
  phase: RacingPhase;
  reachedEndpoint: boolean;
  finishPosition: number | null;
  rank?: number;
}

export interface RacingSessionState {
  sessionId: string;
  roomId: string;
  roomCode: string;
  playerId: string;
  assignedQuestionIds: number[];
  completedQuestionIds?: number[];
  totalQuestions: number;
  currentQuestionIndex: number;
  phase: RacingPhase;
  stateVersion?: number;
  driveDurationSeconds: 15 | 20;
  driveStartedAtMs: number;
  driveDeadlineAtMs: number;
  questionPhaseStartedAtMs?: number | null;
  score: number;
  correctCount: number;
  wrongAttempts: number;
  repairCount: number;
  totalDrivingSeconds: number;
  finishPosition: number | null;
  startedAtMs: number;
  completedAtMs: number | null;
  currentQuestion: RacingQuestionPublic | null;
}

export interface RacingRoomState {
  roomId: string;
  roomCode: string;
  creatorPlayerId: string;
  status: 'lobby' | 'racing' | 'completed' | 'abandoned';
  stateVersion?: number;
  questionCount: number;
  questionIds?: number[];
  questionSetName: string;
  weatherMode: RacingWeatherMode;
  countdownStartedAtMs?: number | null;
  countdownDeadlineAtMs?: number | null;
  players: RacingPlayer[];
  progressBoard: RacingPlayerProgress[];
  startedAtMs: number | null;
  updatedAtMs: number;
}

const RACING_PHASE_ORDER: Record<RacingPhase, number> = {
  driving: 0,
  question: 1,
  breakdown: 2,
  repair: 3,
  final_drive: 4,
  endpoint_approach: 5,
  completed: 6,
};

/**
 * Monotonic room-state reconciliation.
 * Ensures stale polling responses or out-of-order Realtime events never overwrite newer room state.
 */
export function reconcileRacingRoom(
  current: RacingRoomState,
  incoming: RacingRoomState,
): RacingRoomState {
  if (current.roomCode !== incoming.roomCode) return incoming;
  if (current.status === 'completed' && incoming.status !== 'completed') return current;
  if (incoming.status === 'completed') return incoming;

  const curVer = current.stateVersion ?? 0;
  const incVer = incoming.stateVersion ?? 0;
  if (curVer > 0 && incVer > 0) {
    if (incVer < curVer) return current;
    if (incVer > curVer) return incoming;
  }

  if (incoming.updatedAtMs < current.updatedAtMs) return current;
  return incoming;
}

/**
 * Monotonic session-state reconciliation.
 * Prevents stale events from reopening completed questions, rolling back scores,
 * or regressing an accepted phase transition.
 */
export function reconcileRacingSession(
  current: RacingSessionState | null,
  incoming: RacingSessionState | null,
): RacingSessionState | null {
  if (!incoming) return current;
  if (!current) return incoming;
  if (current.sessionId !== incoming.sessionId) return incoming;

  // Completed race state is immutable
  if (current.phase === 'completed' && incoming.phase !== 'completed') return current;
  if (incoming.phase === 'completed') return incoming;

  const curVer = current.stateVersion ?? 0;
  const incVer = incoming.stateVersion ?? 0;
  if (curVer > 0 && incVer > 0) {
    if (incVer < curVer) return current;
    if (incVer > curVer) {
      const mergedCompleted = Array.from(
        new Set([...(current.completedQuestionIds ?? []), ...(incoming.completedQuestionIds ?? [])]),
      );
      return { ...incoming, completedQuestionIds: mergedCompleted };
    }
  }

  // Fallback monotonic guards when stateVersion is missing/equal
  if (incoming.correctCount < current.correctCount) return current;
  if (incoming.currentQuestionIndex < current.currentQuestionIndex) return current;
  if (incoming.score < current.score) return current;
  if (
    incoming.currentQuestionIndex === current.currentQuestionIndex &&
    incoming.correctCount === current.correctCount &&
    (RACING_PHASE_ORDER[incoming.phase] ?? 0) < (RACING_PHASE_ORDER[current.phase] ?? 0) &&
    current.phase !== 'breakdown' &&
    current.phase !== 'repair'
  ) {
    return current;
  }

  const mergedCompleted = Array.from(
    new Set([...(current.completedQuestionIds ?? []), ...(incoming.completedQuestionIds ?? [])]),
  );
  return { ...incoming, completedQuestionIds: mergedCompleted };
}

export function isRacingQuestionCompleted(
  session: RacingSessionState | null,
  questionId: number | null | undefined,
): boolean {
  if (!session || questionId === null || questionId === undefined) return false;
  if (Array.isArray(session.completedQuestionIds) && session.completedQuestionIds.includes(questionId)) {
    return true;
  }
  const idx = session.assignedQuestionIds.indexOf(questionId);
  return idx >= 0 && idx < session.currentQuestionIndex;
}

/**
 * Deterministic spawn slot along London West Avenue (Hyde Park Gate) facing South (+Z) toward Tower Bridge.
 */
export function getRacingSpawnTransform(slotIndex: number): {
  x: number;
  y: number;
  z: number;
  rotY: number;
} {
  const safe = Math.max(0, slotIndex);
  const col = safe % 2;
  const row = Math.floor(safe / 2);
  const xOffsets = [-503.0, -497.0];
  return {
    x: xOffsets[col],
    y: 1.25,
    z: -432 + row * 11.5,
    rotY: Math.PI,
  };
}

export function canStartRacingMatch(players: RacingPlayer[], requesterPlayerId: string): {
  canStart: boolean;
  reason?: string;
} {
  const connected = players.filter((p) => p.connected);
  if (connected.length < RACING_MIN_PLAYERS) {
    return {
      canStart: false,
      reason: `Mandatory multiplayer: at least ${RACING_MIN_PLAYERS} players must join before starting (${connected.length}/${RACING_MIN_PLAYERS}).`,
    };
  }
  const creator = connected.find((p) => p.playerId === requesterPlayerId && p.isCreator);
  if (!creator) {
    return { canStart: false, reason: 'Only the room creator can launch the race.' };
  }
  const notReady = connected.filter((p) => !p.isCreator && !p.isReady);
  if (notReady.length > 0) {
    return {
      canStart: false,
      reason: `Waiting for ${notReady.map((p) => p.studentName).join(', ')} to select a car & ready up.`,
    };
  }
  return { canStart: true };
}

export function computeNextPhaseAfterAnswer(params: {
  isCorrect: boolean;
  currentQuestionIndex: number;
  totalQuestions: number;
}): {
  nextPhase: RacingPhase;
  nextQuestionIndex: number;
  driveDurationSeconds: 15 | 20;
} {
  if (!params.isCorrect) {
    return {
      nextPhase: 'breakdown',
      nextQuestionIndex: params.currentQuestionIndex,
      driveDurationSeconds: RACING_DRIVE_REPAIR_SECONDS,
    };
  }
  const advanced = params.currentQuestionIndex + 1;
  if (advanced >= params.totalQuestions) {
    return {
      nextPhase: 'final_drive',
      nextQuestionIndex: advanced,
      driveDurationSeconds: RACING_DRIVE_NORMAL_SECONDS,
    };
  }
  return {
    nextPhase: 'driving',
    nextQuestionIndex: advanced,
    driveDurationSeconds: RACING_DRIVE_NORMAL_SECONDS,
  };
}

export function isPlayerWithinEndpoint(posX: number, posZ: number): boolean {
  const dx = posX - ENDPOINT_POSITION.x;
  const dz = posZ - ENDPOINT_POSITION.z;
  return dx * dx + dz * dz <= ENDPOINT_TRIGGER_RADIUS * ENDPOINT_TRIGGER_RADIUS;
}

export function computeRacingLeaderboard(board: RacingPlayerProgress[]): RacingPlayerProgress[] {
  return [...board]
    .sort((a, b) => {
      if (a.finishPosition && b.finishPosition) return a.finishPosition - b.finishPosition;
      if (a.finishPosition && !b.finishPosition) return -1;
      if (!a.finishPosition && b.finishPosition) return 1;
      if (b.correctCount !== a.correctCount) return b.correctCount - a.correctCount;
      if (b.score !== a.score) return b.score - a.score;
      return a.wrongAttempts - b.wrongAttempts;
    })
    .map((entry, idx) => ({
      ...entry,
      rank: idx + 1,
    }));
}

export function computeGearFromSpeed(speedKmh: number, reverse = false): string {
  if (reverse) return 'R';
  const abs = Math.abs(speedKmh);
  if (abs < 2) return 'N';
  if (abs < 38) return '1';
  if (abs < 78) return '2';
  if (abs < 124) return '3';
  if (abs < 168) return '4';
  if (abs < 214) return '5';
  return '6';
}

export function computeMultiGearRpm(
  speedKmh: number,
  maxSpeedKmh: number,
  throttle: boolean,
  reverse = false,
): { gear: string; rpmRatio: number } {
  const gear = computeGearFromSpeed(speedKmh, reverse);
  const abs = Math.abs(speedKmh);
  if (gear === 'N') {
    return { gear, rpmRatio: throttle ? 0.42 : 0.16 };
  }
  if (gear === 'R') {
    const r = Math.min(1, 0.22 + (abs / Math.max(40, maxSpeedKmh * 0.42)) * 0.72);
    return { gear, rpmRatio: r };
  }
  const bands: Record<string, [number, number]> = {
    '1': [0, 38],
    '2': [30, 78],
    '3': [68, 124],
    '4': [112, 168],
    '5': [156, 214],
    '6': [200, Math.max(245, maxSpeedKmh + 8)],
  };
  const [low, high] = bands[gear] ?? [0, maxSpeedKmh];
  const raw = (abs - low) / Math.max(10, high - low);
  const clamped = Math.max(0.24, Math.min(0.98, raw));
  return { gear, rpmRatio: throttle ? Math.min(1, clamped + 0.08) : clamped * 0.85 };
}

export function computeSlipAngleRad(forwardSpeedMs: number, lateralSpeedMs: number): number {
  const fwdMag = Math.max(1.8, Math.abs(forwardSpeedMs));
  return Math.atan2(lateralSpeedMs, fwdMag);
}

export interface DriftPhysicsResult {
  nextDriftFactor: number;
  rearGripMultiplier: number;
  frontGripMultiplier: number;
  rearBrakeScale: number;
  counterSteerAssistTorque: number;
  slipAngleRad: number;
  isDrifting: boolean;
}

export function computeDriftPhysicsStep(params: {
  dt: number;
  speedKmh: number;
  forwardSpeedMs: number;
  lateralSpeedMs: number;
  steerAngleRad: number;
  wantThrottle: boolean;
  wantHandbrake: boolean;
  prevDriftFactor: number;
  yawRate?: number;
}): DriftPhysicsResult {
  const {
    dt,
    speedKmh,
    forwardSpeedMs,
    lateralSpeedMs,
    steerAngleRad,
    wantThrottle,
    wantHandbrake,
    prevDriftFactor,
    yawRate = 0,
  } = params;

  const slipAngleRad = computeSlipAngleRad(forwardSpeedMs, lateralSpeedMs);
  const absSlip = Math.abs(slipAngleRad);

  let targetDrift = 0;
  if (speedKmh > 14 && wantHandbrake) {
    targetDrift = 1.0;
  } else if (speedKmh > 28 && absSlip > 0.20) {
    targetDrift = Math.min(1.0, (absSlip - 0.12) * 1.9);
  }

  // Ramp loss rapidly on handbrake / slide, recover rear traction smoothly on exit
  const rate = targetDrift > prevDriftFactor ? 6.5 : wantThrottle ? 1.85 : 2.9;
  const nextDriftFactor = Math.max(
    0,
    Math.min(1, prevDriftFactor + (targetDrift - prevDriftFactor) * Math.min(1, dt * rate)),
  );

  // Rear grip drops enough for Cannon RaycastVehicle to break lateral traction cleanly into real powerslides
  const rearGripMultiplier = Math.max(0.24, 1 - nextDriftFactor * 0.76);
  const frontGripMultiplier = nextDriftFactor > 0.2 ? 1.15 : 1.0;

  // Handbrake locks rear wheels strongly off-throttle, releases rear lock under throttle to hold slide
  const rearBrakeScale =
    wantHandbrake && speedKmh > 12 ? (wantThrottle ? 0.08 : 1.25) : 0;

  // Counter-steer stabilization: opposite steer sign (-latSign) catches slide; rate damping prevents 180 spinouts
  const latSign = Math.sign(lateralSpeedMs);
  const steerSign = Math.sign(steerAngleRad);
  const isCounterSteering = latSign !== 0 && steerSign !== 0 && steerSign === -latSign;
  let counterSteerAssistTorque = 0;
  if (nextDriftFactor > 0.15) {
    if (absSlip > 0.14) {
      counterSteerAssistTorque =
        (-latSign * Math.max(0, absSlip - 0.18) * 14000 +
          (isCounterSteering ? -latSign * 3800 : 0) -
          yawRate * 4200) *
        nextDriftFactor;
    } else if (Math.abs(steerAngleRad) > 0.12 && speedKmh > 24) {
      counterSteerAssistTorque = steerSign * 1400 * nextDriftFactor;
    }
  }

  const isDrifting =
    speedKmh > 16 &&
    (absSlip > 0.16 || (nextDriftFactor > 0.35 && (Math.abs(lateralSpeedMs) > 1.5 || Math.abs(steerAngleRad) > 0.14)));

  return {
    nextDriftFactor,
    rearGripMultiplier,
    frontGripMultiplier,
    rearBrakeScale,
    counterSteerAssistTorque,
    slipAngleRad,
    isDrifting,
  };
}

export interface CollisionImpactOutcome {
  damageAdded: number;
  frontHit: number;
  rearHit: number;
  heavyImpact: boolean;
  shakeIntensity: number;
}

export function classifyCollisionImpact(
  impactDeltaMs: number,
  relForwardDot: number,
): CollisionImpactOutcome {
  if (impactDeltaMs < 2.8) {
    return { damageAdded: 0, frontHit: 0, rearHit: 0, heavyImpact: false, shakeIntensity: 0 };
  }
  const scaled = Math.min(48, Math.round((impactDeltaMs - 2.4) * 2.35));
  const frontBias = relForwardDot >= -0.15 ? 1 : 0.2;
  const rearBias = relForwardDot <= 0.15 ? 1 : 0.2;
  const norm = Math.min(1, scaled / 35);
  return {
    damageAdded: scaled,
    frontHit: Number((norm * frontBias).toFixed(2)),
    rearHit: Number((norm * rearBias).toFixed(2)),
    heavyImpact: impactDeltaMs >= 13.5,
    shakeIntensity: Math.min(1, (impactDeltaMs - 2.4) / 18),
  };
}

export type TokyoDynamicPropKind = 'traffic_cone' | 'water_barrier' | 'trash_bin' | 'street_sign';

export interface TokyoDynamicPropSpawn {
  id: number;
  kind: TokyoDynamicPropKind;
  x: number;
  z: number;
  rotY: number;
  massKg: number;
  halfExtents: [number, number, number];
}

export function getLondonDynamicPropSpawns(): TokyoDynamicPropSpawn[] {
  const props: TokyoDynamicPropSpawn[] = [];
  let id = 1;
  const add = (
    kind: TokyoDynamicPropKind,
    x: number,
    z: number,
    rotY = 0,
  ) => {
    const massKg =
      kind === 'traffic_cone' ? 7 : kind === 'street_sign' ? 14 : kind === 'trash_bin' ? 24 : 52;
    const halfExtents: [number, number, number] =
      kind === 'traffic_cone'
        ? [0.24, 0.42, 0.24]
        : kind === 'street_sign'
          ? [0.35, 0.58, 0.22]
          : kind === 'trash_bin'
            ? [0.34, 0.55, 0.34]
            : [1.15, 0.48, 0.36];
    props.push({ id: id++, kind, x, z, rotY, massKg, halfExtents });
  };

  // London West Avenue chicane cones ahead of starting grid (drivers see & interact immediately facing South +Z)
  for (let i = 0; i < 6; i += 1) {
    add('traffic_cone', -496.4, -396 + i * 4.2, 0);
  }
  for (let i = 0; i < 5; i += 1) {
    add('traffic_cone', -503.6, -384 + i * 4.2, 0);
  }
  // Left carriageway West Ave cones & barriers
  for (let i = 0; i < 4; i += 1) {
    add('traffic_cone', -518.5, -395 + i * 4.5, 0);
  }
  add('water_barrier', -495.8, -352, 0);
  add('water_barrier', -518.8, -352, 0);
  add('water_barrier', 195, 392.5, Math.PI / 2);
  add('water_barrier', 415, 392.5, Math.PI / 2);

  // Curbside bins & directional street signs at key London hubs (West Ave, Tower Bridge approaches, Roundabout)
  for (const [ix, iz] of [
    [-500, -340],
    [-500, -180],
    [160, 392.5],
    [735, 558],
  ]) {
    add('trash_bin', ix - 6.5, iz + 6.5, 0);
    add('trash_bin', ix + 6.5, iz - 6.5, Math.PI);
    add('street_sign', ix - 6.2, iz - 8.2, 0.15);
    add('street_sign', ix + 6.2, iz + 8.2, -0.15);
  }
  add('traffic_cone', 260, 389.0, 0);
  add('traffic_cone', 295, 396.0, 0);

  return props;
}

export const getTokyoDynamicPropSpawns = getLondonDynamicPropSpawns;

export function filterInterestedVehicles(
  myPos: { x: number; z: number },
  allVehicles: RacingVehicleTelemetry[],
  myPlayerId: string,
  maxRadius = 380,
  maxVisible = 18,
): RacingVehicleTelemetry[] {
  const maxR2 = maxRadius * maxRadius;
  return allVehicles
    .map((v) => {
      const dx = v.posX - myPos.x;
      const dz = v.posZ - myPos.z;
      return { v, d2: dx * dx + dz * dz };
    })
    .filter(({ v, d2 }) => v.playerId !== myPlayerId && d2 <= maxR2)
    .sort((a, b) => a.d2 - b.d2)
    .slice(0, maxVisible)
    .map(({ v }) => v);
}

export function validateRacingQuestionDraft(input: {
  question: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctAnswer: string;
  category: string;
  difficulty?: string;
  points?: number | string;
}): {
  valid: boolean;
  error?: string;
  normalized?: {
    question: string;
    optionA: string;
    optionB: string;
    optionC: string;
    optionD: string;
    correctAnswer: RacingOptionLetter;
    category: string;
    difficulty: 'Easy' | 'Medium' | 'Hard';
    points: number;
  };
} {
  const question = String(input.question ?? '').trim().replace(/\s+/g, ' ');
  const optionA = String(input.optionA ?? '').trim();
  const optionB = String(input.optionB ?? '').trim();
  const optionC = String(input.optionC ?? '').trim();
  const optionD = String(input.optionD ?? '').trim();
  const correctAnswer = String(input.correctAnswer ?? '').trim().toUpperCase();
  const normalizedCat =
    normalizeSystemDesignCategory(input.category, '') ??
    (SYSTEM_DESIGN_CATEGORIES.includes(input.category as (typeof SYSTEM_DESIGN_CATEGORIES)[number])
      ? input.category
      : String(input.category ?? '').trim());
  const difficulty = normalizeDifficulty(input.difficulty ?? 'Medium');
  const points = Number(input.points ?? 10);

  if (question.length < 5) return { valid: false, error: 'Question must be at least 5 characters.' };
  if (!optionA || !optionB || !optionC || !optionD) {
    return { valid: false, error: 'All four options (A, B, C, D) are required.' };
  }
  if (!['A', 'B', 'C', 'D'].includes(correctAnswer)) {
    return { valid: false, error: `Correct answer must be A, B, C, or D (got "${input.correctAnswer}").` };
  }
  if (!normalizedCat) return { valid: false, error: 'System Design category is required.' };
  if (!difficulty) return { valid: false, error: `Invalid difficulty "${input.difficulty}".` };
  if (!Number.isInteger(points) || points <= 0 || points > 1000) {
    return { valid: false, error: 'Points must be an integer between 1 and 1000.' };
  }

  return {
    valid: true,
    normalized: {
      question,
      optionA,
      optionB,
      optionC,
      optionD,
      correctAnswer: correctAnswer as RacingOptionLetter,
      category: normalizedCat,
      difficulty,
      points,
    },
  };
}

// Road axis coordinates shared by minimap fallback and helper compatibility
export const CITY_ROAD_COORDS = [-360, -240, -120, 0, 120, 240, 360] as const;
export const CITY_ROAD_WIDTH = 22;
export const CITY_HIGHWAY_RING = 360;

let runtimeLondonRoadSet: Set<string> | null = null;
export function registerLondonRoadPoints(points: Array<[number, number]>): void {
  const s = new Set<string>();
  for (const [rx, rz] of points) {
    s.add(`${Math.round(rx / 15) * 15},${Math.round(rz / 15) * 15}`);
  }
  runtimeLondonRoadSet = s;
}

export function isOnAsphaltRoad(x: number, z: number): boolean {
  if (runtimeLondonRoadSet) {
    const gx = Math.round(x / 15) * 15;
    const gz = Math.round(z / 15) * 15;
    if (runtimeLondonRoadSet.has(`${gx},${gz}`)) return true;
  }
  // Primary London Boulevards (West Ave Hyde Park Gate, Tower Bridge Crossing, Giant Roundabout)
  if (x >= -526 && x <= -490 && z >= -850 && z <= 140) return true;
  if (x >= -120 && x <= 560 && z >= 378 && z <= 406) return true;
  const dr = Math.hypot(x - 735, z - 640);
  if (dr >= 68 && dr <= 122) return true;
  if (Math.abs(x - 535) <= 22 && z >= -200 && z <= 580) return true;
  return false;
}
