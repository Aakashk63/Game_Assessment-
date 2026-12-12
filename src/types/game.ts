export const Screen = {
  LICENSE_ENTRY: 'LICENSE_ENTRY',
  DASHBOARD: 'DASHBOARD',
  PLAYER_REGISTRATION: 'PLAYER_REGISTRATION',
  CHARACTER_SELECT: 'CHARACTER_SELECT',
  GAME_INSTRUCTIONS: 'GAME_INSTRUCTIONS',
  TUG_CURRICULUM: 'TUG_CURRICULUM',
  TUG_GRADE: 'TUG_GRADE',
  TUG_SUBJECTS: 'TUG_SUBJECTS',
  GAME_TUG: 'GAME_TUG',
  ONLINE_TUG: 'ONLINE_TUG',
  MEMORY_ARENA: 'MEMORY_ARENA',
  COLOR_BURST: 'COLOR_BURST',
  SAT_MULTIPLAYER_LOBBY: 'SAT_MULTIPLAYER_LOBBY',
  SAT_MULTIPLAYER_GAME: 'SAT_MULTIPLAYER_GAME',
  BIRD_STRIKE_LOBBY: 'BIRD_STRIKE_LOBBY',
  BIRD_STRIKE_GAME: 'BIRD_STRIKE_GAME',
  WORD_PUZZLE: 'WORD_PUZZLE',
  OPEN_WORLD_RACING_LOBBY: 'OPEN_WORLD_RACING_LOBBY',
  OPEN_WORLD_RACING_GAME: 'OPEN_WORLD_RACING_GAME',
  ADMIN_PANEL: 'ADMIN_PANEL',
} as const;
export type Screen = (typeof Screen)[keyof typeof Screen];

export const GamePhase = {
  SETUP: 'SETUP',
  PLAYING: 'PLAYING',
  WIN: 'WIN',
} as const;
export type GamePhase = (typeof GamePhase)[keyof typeof GamePhase];

export const Team = {
  TEAM_A: 'TEAM_A',
  TEAM_B: 'TEAM_B',
} as const;
export type Team = (typeof Team)[keyof typeof Team];

export type GameId =
  | 'tug_of_war'
  | 'online_tug'
  | 'memory_arena'
  | 'color_burst'
  | 'sat_challenge'
  | 'bird_strike'
  | 'word_puzzle'
  | 'open_world_racing';

export type CharacterId = 'nova' | 'kael' | 'zuri';
export type CharacterAnimationState =
  | 'idle'
  | 'walking'
  | 'running'
  | 'jumping'
  | 'thinking'
  | 'celebrate'
  | 'incorrect'
  | 'victory';

export type SatTeamId = 'BLUE' | 'ORANGE';

export interface PlayerSession {
  sessionId: string;
  playerId: string;
  studentName: string;
  selectedGame: GameId;
  characterId?: CharacterId;
  roomId?: string;
  teamId?: SatTeamId;
  startTime: number;
  endTime?: number;
  status: 'active' | 'completed' | 'abandoned';
}

export type SatOptionLetter = 'A' | 'B' | 'C' | 'D';

export interface SatOption {
  letter: SatOptionLetter;
  text: string;
}

export interface SatQuestion {
  id: number;
  points?: number;
  levelCode: string;
  levelTitle: string;
  topicName: string;
  biome: 'floating_islands' | 'neon_city' | 'sky_bridge' | 'championship_arena';
  environmentTitle: string;
  mechanicDescription: string;
  storyPrompt: string;
  question: string;
  options: SatOption[];
  themeAccent: string;
}

export interface SatQuestionResponse {
  questionId: number;
  sessionId: string;
  selectedOption: SatOptionLetter;
  selectedText: string;
  correctOption: SatOptionLetter;
  correctText: string;
  isCorrect: boolean;
  submittedAt: number;
  timeSpentSeconds: number;
}

export interface SatParticipant {
  playerId: string;
  studentName: string;
  characterId: CharacterId;
  teamId: SatTeamId;
  isHost: boolean;
  isReady: boolean;
  connected: boolean;
  joinedAt: number;
  lastSeenAt: number;
}

export interface SatRoomSubmission {
  playerId: string;
  studentName: string;
  teamId: SatTeamId;
  questionId: number;
  selectedOption: SatOptionLetter;
  selectedText: string;
  isCorrect: boolean;
  correctOption: SatOptionLetter;
  correctText: string;
  pointsAwarded: number;
  submittedAt: number;
  responseTimeMs: number;
}

export interface SatBattleRoom {
  roomCode: string;
  hostPlayerId: string;
  status: 'lobby' | 'instructions' | 'countdown' | 'playing' | 'question_review' | 'finished' | 'abandoned';
  currentQuestionIndex: number;
  questionStartedAt: number | null;
  questionDurationSeconds: number;
  countdownEndsAt: number | null;
  participants: SatParticipant[];
  submissions: SatRoomSubmission[];
  blueEnergy: number;
  orangeEnergy: number;
  blueScore: number;
  orangeScore: number;
  winnerTeam: SatTeamId | 'TIE' | null;
  totalQuestions?: number;
  assessmentName?: string;
  stateVersion?: number;
  startedAt: number | null;
  finishedAt: number | null;
  updatedAt: number;
}

export interface SatTeamStanding {
  teamId: SatTeamId;
  teamName: string;
  normalizedScore: number;
  rawPoints: number;
  energyPercent: number;
  accuracyPercent: number;
  avgResponseMs: number;
  correctCount: number;
  incorrectCount: number;
  memberCount: number;
}

export interface SatPlayerStanding {
  playerId: string;
  studentName: string;
  characterId: CharacterId;
  teamId: SatTeamId;
  totalScore: number;
  correctCount: number;
  incorrectCount: number;
  accuracyPercent: number;
  avgResponseMs: number;
}

export interface SatAssessmentResult {
  sessionId: string;
  studentName: string;
  characterId: CharacterId;
  assessmentName: string;
  totalQuestions: number;
  correctAnswers: number;
  incorrectAnswers: number;
  totalScore: number;
  maxScore: number;
  accuracy: number;
  completionTimeSeconds: number;
  achievementTitle: string;
  submittedAt: number;
  responses: SatQuestionResponse[];
}

export type CurriculumId = 'general' | 'nerdc';
export type SubjectId = 'math' | 'english' | 'science' | 'motherTongue';
export type Difficulty = 'easy' | 'medium' | 'difficult';
export type OpponentType = 'human' | 'computer';

export interface GradeOption {
  id: string;
  label: string;
  group: string;
  enabled: boolean;
}

export interface TopicOption {
  id: string;
  label: string;
}

export interface SubjectConfig {
  id: SubjectId;
  title: string;
  description: string;
  defaultActions: string[];
  topics: TopicOption[];
  topicsByGrade?: Record<string, TopicOption[]>;
}

export interface CurriculumConfig {
  id: CurriculumId;
  title: string;
  badge: string;
  desc: string;
  enabled: boolean;
  subjects: SubjectConfig[];
}

export interface TugSettings {
  curriculumId: CurriculumId;
  grade?: string;
  subject: SubjectId;
  actions: string[];
  difficulty: Difficulty;
  opponent: OpponentType;
  targetScore: number;
  pullDistance: number; // minutes
  teamAName: string;
  teamBName: string;
}

export interface Question {
  prompt?: string;
  num1?: number;
  num2?: number;
  operator?: string;
  answer: string | number;
  options?: string[];
  topicId?: string;
  topicLabel?: string;
}

export interface TeamFeedback {
  type: 'correct' | 'wrong';
  text: string;
}

export interface TeamState {
  question: Question | null;
  input: string;
  feedback: TeamFeedback | null;
  score: number;
}

export interface AttemptRecord {
  id: string;
  team: Team;
  teamName: string;
  question: string;
  selectedAnswer: string;
  correctAnswer: string;
  isCorrect: boolean;
  topicId?: string;
  topicLabel?: string;
  options?: string[];
  answeredAt: number;
}

export interface LeaderboardEntry {
  name: string;
  score: number;
  level: number;
  timestamp: number;
}

export interface MemoryTile {
  id: number;
  number: number | null;
  isVisible: boolean;
  isClicked: boolean;
}

export interface MultiplayerRoom {
  room_code: string;
  host_player_id: string;
  guest_player_id: string | null;
  host_name: string;
  guest_name: string | null;
  status: 'waiting' | 'playing' | 'finished' | 'abandoned';
  score_a: number;
  score_b: number;
  winner: 'TEAM_A' | 'TEAM_B' | 'DRAW' | null;
  settings: TugSettings;
  current_question_a: Question | null;
  current_question_b: Question | null;
  attempts: AttemptRecord[];
  started_at: string | null;
  updated_at: string;
}

export interface BirdAmmoToken {
  id: string;
  playerId: string;
  studentName: string;
  teamId: SatTeamId;
  questionId: number;
  unlockedAt: number;
  used: boolean;
  launchedAt?: number;
  damageDealt?: number;
}

export interface BuildingBlockSnapshot {
  id: string;
  team: SatTeamId;
  tier: 1 | 2 | 3 | 4;
  pos: [number, number, number];
  quat: [number, number, number, number];
  halfExtents: [number, number, number];
  hp: number;
  maxHp: number;
  destroyed: boolean;
}

export interface BirdLaunchEvent {
  launchId: string;
  birdId: string;
  shooterId: string;
  shooterName: string;
  shooterTeam: SatTeamId;
  targetTeam: SatTeamId;
  questionId: number;
  origin: [number, number, number];
  velocity: [number, number, number];
  launchedAt: number;
  resolved: boolean;
  damageDealt: number;
  targetHealthAfter?: number;
}

export interface BirdBattleRoom {
  roomCode: string;
  hostPlayerId: string;
  status: 'lobby' | 'playing' | 'attack_phase' | 'finished' | 'abandoned';
  currentQuestionIndex: number;
  questionStartedAt: number | null;
  attackStartedAt: number | null;
  questionDurationSeconds: number;
  participants: SatParticipant[];
  submissions: SatRoomSubmission[];
  birds: BirdAmmoToken[];
  launches: BirdLaunchEvent[];
  blocks: BuildingBlockSnapshot[];
  blueHealth: number;
  orangeHealth: number;
  blueScore: number;
  orangeScore: number;
  winnerTeam: SatTeamId | 'TIE' | null;
  eliminatedTeam: SatTeamId | 'BOTH' | null;
  endReason: 'destruction' | 'five_questions' | null;
  startedAt: number | null;
  finishedAt: number | null;
  updatedAt: number;
}
