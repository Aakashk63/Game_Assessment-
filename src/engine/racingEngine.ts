import { SYSTEM_DESIGN_CATEGORIES, normalizeSystemDesignCategory, normalizeDifficulty } from './wordPuzzleEngine.ts';

export type RacingCarType = 'sports' | 'supercar' | 'muscle' | 'suv' | 'sedan';
export type RacingOptionLetter = 'A' | 'B' | 'C' | 'D';
export type RacingPhase =
  | 'driving'
  | 'question'
  | 'breakdown'
  | 'repair'
  | 'final_drive'
  | 'endpoint_approach'
  | 'completed';

export type RacingWeatherMode = 'clear' | 'rain' | 'dynamic';
export type RacingGraphicsPreset = 'low' | 'medium' | 'high' | 'ultra';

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
    maxDrawDist: 380,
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
    maxDrawDist: 680,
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
    maxDrawDist: 880,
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
    maxDrawDist: 1050,
  },
};

export const RACING_DRIVE_NORMAL_SECONDS = 20;
export const RACING_DRIVE_REPAIR_SECONDS = 15;
export const RACING_MIN_PLAYERS = 2;
export const RACING_MAX_PLAYERS = 16;

export const WORLD_HALF_EXTENT = 460;
export const ENDPOINT_POSITION = { x: 240, y: 0, z: -280 } as const;
export const ENDPOINT_TRIGGER_RADIUS = 18;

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
    suspensionRestLength: 0.34,
    rollInfluence: 0.08,
    frictionSlip: 2.35,
    maxSteerRad: 0.54,
    chassisSize: [1.92, 0.56, 4.35],
    wheelRadius: 0.36,
    wheelWidth: 0.28,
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
    suspensionRestLength: 0.28,
    rollInfluence: 0.05,
    frictionSlip: 2.55,
    maxSteerRad: 0.52,
    chassisSize: [2.04, 0.48, 4.48],
    wheelRadius: 0.35,
    wheelWidth: 0.32,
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
    suspensionRestLength: 0.38,
    rollInfluence: 0.14,
    frictionSlip: 1.95,
    maxSteerRad: 0.5,
    chassisSize: [2.0, 0.62, 4.6],
    wheelRadius: 0.38,
    wheelWidth: 0.3,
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
    suspensionRestLength: 0.48,
    rollInfluence: 0.15,
    frictionSlip: 2.2,
    maxSteerRad: 0.56,
    chassisSize: [2.12, 0.84, 4.72],
    wheelRadius: 0.44,
    wheelWidth: 0.32,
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
    suspensionRestLength: 0.36,
    rollInfluence: 0.09,
    frictionSlip: 2.28,
    maxSteerRad: 0.56,
    chassisSize: [1.88, 0.62, 4.45],
    wheelRadius: 0.35,
    wheelWidth: 0.25,
    defaultColor: '#dc2626',
  },
};

export const CAR_PAINT_SWATCHES = [
  '#f8fafc',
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
  speedKmh: number;
  gear: number;
  steeringAngle: number;
  isBraking: boolean;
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
  totalQuestions: number;
  currentQuestionIndex: number;
  phase: RacingPhase;
  driveDurationSeconds: 15 | 20;
  driveStartedAtMs: number;
  driveDeadlineAtMs: number;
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
  questionCount: number;
  questionSetName: string;
  weatherMode: RacingWeatherMode;
  players: RacingPlayer[];
  progressBoard: RacingPlayerProgress[];
  startedAtMs: number | null;
  updatedAtMs: number;
}

/**
 * Deterministic spawn slot along the main 4-lane South Boulevard facing North (-Z).
 */
export function getRacingSpawnTransform(slotIndex: number): {
  x: number;
  y: number;
  z: number;
  rotY: number;
} {
  const safe = Math.max(0, slotIndex);
  const col = safe % 4;
  const row = Math.floor(safe / 4);
  const xOffsets = [-9, -3, 3, 9];
  return {
    x: xOffsets[col],
    y: 0.95,
    z: 240 + row * 12,
    rotY: 0,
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
  if (abs < 35) return '1';
  if (abs < 75) return '2';
  if (abs < 120) return '3';
  if (abs < 165) return '4';
  if (abs < 210) return '5';
  return '6';
}

export function filterInterestedVehicles(
  myPos: { x: number; z: number },
  allVehicles: RacingVehicleTelemetry[],
  myPlayerId: string,
  maxRadius = 420,
): RacingVehicleTelemetry[] {
  const maxR2 = maxRadius * maxRadius;
  return allVehicles.filter((v) => {
    if (v.playerId === myPlayerId) return false;
    const dx = v.posX - myPos.x;
    const dz = v.posZ - myPos.z;
    return dx * dx + dz * dz <= maxR2;
  });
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

// Road axis coordinates shared by 3D road builder, vehicle off-road grip, and minimap rendering
export const CITY_ROAD_COORDS = [-360, -240, -120, 0, 120, 240, 360] as const;
export const CITY_ROAD_WIDTH = 22;
export const CITY_HIGHWAY_RING = 360;

export function isOnAsphaltRoad(x: number, z: number): boolean {
  const half = CITY_ROAD_WIDTH * 0.55;
  for (const coord of CITY_ROAD_COORDS) {
    if (Math.abs(x - coord) <= half || Math.abs(z - coord) <= half) {
      return true;
    }
  }
  return false;
}
