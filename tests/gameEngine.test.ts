import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AdaptiveGraphicsGovernor,
  classifyHardwareTier,
  computeRollingPerfStats,
} from '../src/engine/racingPerformance.ts';
import {
  buildQuestionDeck,
  computeRopeOffsetPercent,
  DEFAULT_TUG_SETTINGS,
  evaluateTugOutcome,
  formatTimer,
  validateAnswer,
} from '../src/engine/tugEngine.ts';
import {
  createMemoryGrid,
  getMemoryMemorizeSeconds,
  getMemorySequenceLength,
  scoreForMemoryLevelClear,
  updateTopTenLeaderboard,
} from '../src/engine/memoryEngine.ts';
import {
  COLOR_BURST_POINTS_PER_HIT,
  generateColorPuzzle,
  getColorTimeLimit,
  getGridSizeForLevel,
} from '../src/engine/colorBurstEngine.ts';
import { SAT_QUESTIONS } from '../src/data/satQuestions.ts';
import {
  buildLeaderboardSummary,
  dedupeLiveAssessmentsByName,
  formatAssessmentTitle,
  formatShortPlayerId,
  getStudentInitials,
  groupAnswersByStudent,
  toLocalDateKey,
} from '../src/engine/adminLeaderboardEngine.ts';
import { evaluateAnswerLocally } from '../src/engine/satEvaluator.ts';
import { setStoredCustomQuestionBank } from '../src/services/questionBankService.ts';
import { calculateSatSummary, getAchievementTitle } from '../src/engine/satEngine.ts';
import {
  balanceTeams,
  canStartMultiplayerBattle,
  computeAllPlayerStandings,
  computeTeamStanding,
  determineWinningTeam,
  findUnansweredQuestionNumbers,
  getTeamPilotCharacters,
  isQuestionRoundComplete,
  reconcileSatRoom,
} from '../src/engine/satMultiplayerEngine.ts';
import {
  BIRD_BATTLE_QUESTION_COUNT,
  computeBuildingHealthPercent,
  createUnlockedBirdIfEligible,
  evaluateBirdBattleOutcome,
  getBirdBattleQuestions,
  validateLaunchPermission,
} from '../src/engine/birdBattleEngine.ts';
import {
  SYSTEM_DESIGN_CATEGORIES,
  buildPuzzleBoxes,
  isPuzzleAnswerMatch,
  normalizePuzzleAnswer,
  normalizeSystemDesignCategory,
  pickSingleRevealedIndex,
  validateWordPuzzleDraft,
  validateWordPuzzleTimer,
} from '../src/engine/wordPuzzleEngine.ts';
import {
  parseCsvText,
  parseUploadedWordPuzzleFile,
  validateAndTransformWordPuzzleRows,
} from '../server/wordPuzzleFileParser.mjs';
import {
  CAR_SPECS,
  ENDPOINT_POSITION,
  GRAPHICS_PRESETS,
  RACING_DRIVE_NORMAL_SECONDS,
  RACING_DRIVE_REPAIR_SECONDS,
  canStartRacingMatch,
  classifyCollisionImpact,
  computeDriftPhysicsStep,
  computeGearFromSpeed,
  computeMultiGearRpm,
  computeNextPhaseAfterAnswer,
  computeRacingLeaderboard,
  filterInterestedVehicles,
  getTokyoDynamicPropSpawns,
  isOnAsphaltRoad,
  isPlayerWithinEndpoint,
  normalizeWeatherMode,
  validateRacingQuestionDraft,
} from '../src/engine/racingEngine.ts';
import { parseUploadedRacingFile, validateAndTransformRacingRows } from '../server/racingFileParser.mjs';
import { deflateRawSync } from 'node:zlib';
import { parseQuestionsFromDocxBuffer } from '../server/docxParser.mjs';
import {
  BLUE_SLINGSHOT_ORIGIN,
  BirdPhysicsSimulation,
  createInitialFortressBlocks,
} from '../src/three/birdPhysicsWorld.ts';
import { validatePlayerName } from '../src/services/sessionService.ts';
import { Team } from '../src/types/game.ts';
import type { BirdBattleRoom, SatParticipant, SatRoomSubmission } from '../src/types/game.ts';

test('tugEngine builds question deck and validates answers deterministically', () => {
  const deck = buildQuestionDeck(DEFAULT_TUG_SETTINGS, 20);
  assert.ok(deck.length >= 20);
  const first = deck[0];
  assert.equal(validateAnswer(first, String(first.answer)), true);
  assert.equal(validateAnswer(first, 'definitely-wrong-answer'), false);
});

test('tugEngine evaluates lead win, timeout win, and draw', () => {
  const leadWin = evaluateTugOutcome(5, 0, 5, 120);
  assert.deepEqual(leadWin, { finished: true, winner: Team.TEAM_A, isDraw: false });

  const timeoutWin = evaluateTugOutcome(2, 4, 5, 0);
  assert.deepEqual(timeoutWin, { finished: true, winner: Team.TEAM_B, isDraw: false });

  const draw = evaluateTugOutcome(3, 3, 5, 0);
  assert.deepEqual(draw, { finished: true, winner: null, isDraw: true });

  const ongoing = evaluateTugOutcome(3, 1, 5, 45);
  assert.deepEqual(ongoing, { finished: false, winner: null, isDraw: false });
});

test('tugEngine computes rope offset and formats MM:SS timer', () => {
  assert.equal(computeRopeOffsetPercent(5, 0, 5), -26);
  assert.equal(computeRopeOffsetPercent(0, 5, 5), 26);
  assert.equal(computeRopeOffsetPercent(2, 2, 5), 0);
  assert.equal(formatTimer(305), '05:05');
});

test('memoryEngine generates 16-tile grid with 3+level targets and scores correctly', () => {
  const grid = createMemoryGrid(3);
  assert.equal(grid.length, 16);
  const numbered = grid.filter((t) => t.number !== null);
  assert.equal(numbered.length, getMemorySequenceLength(3));
  assert.equal(scoreForMemoryLevelClear(4), 100);
  assert.equal(getMemoryMemorizeSeconds(2), 9);
  assert.equal(getMemoryMemorizeSeconds(20), 3);

  const board = updateTopTenLeaderboard(
    [{ name: 'A', score: 50, level: 2, timestamp: 1 }],
    { name: 'B', score: 125, level: 3, timestamp: 2 }
  );
  assert.equal(board[0].name, 'B');
});

test('colorBurstEngine scales grid size 2..8 and generates distinct target color', () => {
  assert.equal(getGridSizeForLevel(1), 2);
  assert.equal(getGridSizeForLevel(5), 3);
  assert.equal(getGridSizeForLevel(10), 4);
  assert.equal(getGridSizeForLevel(50), 8);
  assert.equal(getColorTimeLimit(1), 14.8);
  assert.equal(COLOR_BURST_POINTS_PER_HIT, 10);

  const puzzle = generateColorPuzzle(4);
  assert.equal(puzzle.gridSize, 3);
  assert.notEqual(puzzle.baseColor, puzzle.targetColor);
  assert.ok(puzzle.targetIndex >= 0 && puzzle.targetIndex < 9);
});

test('validatePlayerName enforces mandatory 2..50 chars and trims whitespace', () => {
  assert.equal(validatePlayerName('').valid, false);
  assert.equal(validatePlayerName('   ').valid, false);
  assert.equal(validatePlayerName('A').valid, false);
  assert.equal(validatePlayerName('A'.repeat(51)).valid, false);

  const ok = validatePlayerName('  Aakash   Sharma  ');
  assert.equal(ok.valid, true);
  assert.equal(ok.trimmed, 'Aakash Sharma');
});

test('SAT_QUESTIONS preserves all 10 exact questions in order without leaking answers', () => {
  assert.equal(SAT_QUESTIONS.length, 10);
  assert.equal(SAT_QUESTIONS[0].question, 'Solve 2x - 5 = 7. What is x?');
  assert.equal(SAT_QUESTIONS[9].question, 'If 2 + 3 = 10, 3 + 4 = 21 and 4 + 5 = 36, then 5 + 6 = ?');

  for (let i = 0; i < 10; i++) {
    assert.equal(SAT_QUESTIONS[i].id, i + 1);
    assert.equal(SAT_QUESTIONS[i].options.length, 4);
    assert.equal('answer' in SAT_QUESTIONS[i], false);
  }
});

test('SAT evaluator matches the verified 10-question answer key and calculates score', () => {
  const expected: Array<[number, 'A' | 'B' | 'C' | 'D', string]> = [
    [1, 'C', '6'],
    [2, 'D', '88'],
    [3, 'D', '122'],
    [4, 'A', '5'],
    [5, 'C', '48'],
    [6, 'C', 'Circle'],
    [7, 'B', '27 years'],
    [8, 'A', '2, 3, 1, 4'],
    [9, 'B', 'Saturday'],
    [10, 'C', '55'],
  ];

  const responses = expected.map(([id, letter, text]) => {
    const res = evaluateAnswerLocally(id, letter);
    assert.equal(res.isCorrect, true);
    assert.equal(res.correctOption, letter);
    assert.equal(res.correctText, text);
    return {
      questionId: id,
      sessionId: 'sess-test',
      selectedOption: letter,
      selectedText: text,
      correctOption: res.correctOption,
      correctText: res.correctText,
      isCorrect: res.isCorrect,
      submittedAt: Date.now(),
      timeSpentSeconds: 5,
    };
  });

  const summary = calculateSatSummary(responses);
  assert.equal(summary.totalScore, 100);
  assert.equal(summary.accuracy, 100);
  assert.equal(summary.achievementTitle, 'Grand Arena Champion');
  assert.equal(getAchievementTitle(70), 'Master Strategist');
});

test('satMultiplayerEngine enforces minimum 2 players across both teams and fair normalized scoring', () => {
  const solo: SatParticipant[] = [
    {
      playerId: 'p1',
      studentName: 'Aakash',
      characterId: 'nova',
      teamId: 'BLUE',
      isHost: true,
      isReady: true,
      connected: true,
      joinedAt: 1,
      lastSeenAt: 1,
    },
  ];
  assert.equal(canStartMultiplayerBattle(solo).canStart, false);

  const sameTeam: SatParticipant[] = [
    ...solo,
    {
      playerId: 'p2',
      studentName: 'Riya',
      characterId: 'kael',
      teamId: 'BLUE',
      isHost: false,
      isReady: true,
      connected: true,
      joinedAt: 2,
      lastSeenAt: 2,
    },
  ];
  assert.equal(canStartMultiplayerBattle(sameTeam).canStart, false);

  const balanced = balanceTeams(sameTeam);
  assert.equal(canStartMultiplayerBattle(balanced).canStart, true);

  // Fair team normalization: 2 Blue players (1 right, 1 wrong on Q1 = 50 normalized)
  // vs 1 Orange player (1 right on Q1 = 100 normalized, faster response)
  const unevenPlayers: SatParticipant[] = [
    { ...solo[0], teamId: 'BLUE' },
    { ...sameTeam[1], teamId: 'BLUE' },
    {
      playerId: 'p3',
      studentName: 'Kabir',
      characterId: 'zuri',
      teamId: 'ORANGE',
      isHost: false,
      isReady: true,
      connected: true,
      joinedAt: 3,
      lastSeenAt: 3,
    },
  ];
  const subs: SatRoomSubmission[] = [
    {
      playerId: 'p1',
      studentName: 'Aakash',
      teamId: 'BLUE',
      questionId: 1,
      selectedOption: 'C',
      selectedText: '6',
      isCorrect: true,
      correctOption: 'C',
      correctText: '6',
      pointsAwarded: 100,
      submittedAt: 100,
      responseTimeMs: 2500,
    },
    {
      playerId: 'p2',
      studentName: 'Riya',
      teamId: 'BLUE',
      questionId: 1,
      selectedOption: 'A',
      selectedText: '8',
      isCorrect: false,
      correctOption: 'C',
      correctText: '6',
      pointsAwarded: 0,
      submittedAt: 101,
      responseTimeMs: 3000,
    },
    {
      playerId: 'p3',
      studentName: 'Kabir',
      teamId: 'ORANGE',
      questionId: 1,
      selectedOption: 'C',
      selectedText: '6',
      isCorrect: true,
      correctOption: 'C',
      correctText: '6',
      pointsAwarded: 100,
      submittedAt: 102,
      responseTimeMs: 1800,
    },
  ];

  const blue = computeTeamStanding('BLUE', unevenPlayers, subs);
  const orange = computeTeamStanding('ORANGE', unevenPlayers, subs);
  assert.equal(blue.normalizedScore, 50);
  assert.equal(orange.normalizedScore, 100);
  assert.equal(determineWinningTeam(blue, orange), 'ORANGE');

  const standings = computeAllPlayerStandings(unevenPlayers, subs);
  assert.equal(standings[0].studentName, 'Kabir');
  assert.equal(standings[0].totalScore, 100);
});

test('birdBattleEngine enforces 5-question slice, unique bird unlocks, launch validation & winner rules', () => {
  const qs = getBirdBattleQuestions();
  assert.equal(qs.length, BIRD_BATTLE_QUESTION_COUNT);
  assert.deepEqual(
    qs.map((q) => q.id),
    [1, 2, 3, 4, 5]
  );

  const pBlue: SatParticipant = {
    playerId: 'b1',
    studentName: 'Aakash',
    characterId: 'nova',
    teamId: 'BLUE',
    isHost: true,
    isReady: true,
    connected: true,
    joinedAt: 1,
    lastSeenAt: 1,
  };
  const pOrange: SatParticipant = {
    playerId: 'o1',
    studentName: 'Pranesh',
    characterId: 'zuri',
    teamId: 'ORANGE',
    isHost: false,
    isReady: true,
    connected: true,
    joinedAt: 2,
    lastSeenAt: 2,
  };

  assert.equal(createUnlockedBirdIfEligible([], pOrange, 1, false, 10), null);
  const b1 = createUnlockedBirdIfEligible([], pBlue, 1, true, 20);
  assert.ok(b1 !== null);
  assert.equal(createUnlockedBirdIfEligible([b1!], pBlue, 1, true, 30), null);

  const blocks = createInitialFortressBlocks();
  const baseRoom: BirdBattleRoom = {
    roomCode: '123456',
    hostPlayerId: 'b1',
    status: 'attack_phase',
    currentQuestionIndex: 0,
    questionStartedAt: 1000,
    attackStartedAt: 2000,
    questionDurationSeconds: 30,
    participants: [pBlue, pOrange],
    submissions: [
      {
        playerId: 'b1',
        studentName: 'Aakash',
        teamId: 'BLUE',
        questionId: 1,
        selectedOption: 'C',
        selectedText: '6',
        isCorrect: true,
        correctOption: 'C',
        correctText: '6',
        pointsAwarded: 100,
        submittedAt: 20,
        responseTimeMs: 1200,
      },
    ],
    birds: [b1!],
    launches: [],
    blocks,
    blueHealth: 100,
    orangeHealth: 100,
    blueScore: 0,
    orangeScore: 0,
    winnerTeam: null,
    eliminatedTeam: null,
    endReason: null,
    startedAt: 1000,
    finishedAt: null,
    updatedAt: 2000,
  };

  assert.equal(validateLaunchPermission(baseRoom, 'b1', b1!.id).valid, true);
  assert.equal(validateLaunchPermission(baseRoom, 'o1', b1!.id).valid, false);
  assert.equal(
    validateLaunchPermission({ ...baseRoom, birds: [{ ...b1!, used: true }] }, 'b1', b1!.id).valid,
    false
  );
  assert.equal(
    validateLaunchPermission({ ...baseRoom, blueHealth: 0 }, 'b1', b1!.id).valid,
    false
  );

  // Outcome rules
  assert.deepEqual(evaluateBirdBattleOutcome(100, 0, 1, false), {
    finished: true,
    winnerTeam: 'BLUE',
    eliminatedTeam: 'ORANGE',
    endReason: 'destruction',
  });
  assert.deepEqual(evaluateBirdBattleOutcome(0, 0, 2, false), {
    finished: true,
    winnerTeam: 'TIE',
    eliminatedTeam: 'BOTH',
    endReason: 'destruction',
  });
  assert.deepEqual(evaluateBirdBattleOutcome(72, 48, 4, true), {
    finished: true,
    winnerTeam: 'BLUE',
    eliminatedTeam: null,
    endReason: 'five_questions',
  });
  assert.deepEqual(evaluateBirdBattleOutcome(55, 55, 4, true), {
    finished: true,
    winnerTeam: 'TIE',
    eliminatedTeam: null,
    endReason: 'five_questions',
  });
});

test('BirdPhysicsSimulation calculates real cannon-es collisions & structural damage', () => {
  const initialBlocks = createInitialFortressBlocks();
  assert.equal(computeBuildingHealthPercent(initialBlocks, 'BLUE'), 100);
  assert.equal(computeBuildingHealthPercent(initialBlocks, 'ORANGE'), 100);

  let impactCount = 0;
  const sim = new BirdPhysicsSimulation(initialBlocks, () => {
    impactCount += 1;
  });

  // Step resting stack 0.5s to ensure fortresses remain 100% stable before shot
  for (let i = 0; i < 30; i++) {
    sim.step(1 / 60);
  }
  const stableSnaps = sim.getSnapshots();
  assert.equal(computeBuildingHealthPercent(stableSnaps, 'BLUE'), 100);
  assert.equal(computeBuildingHealthPercent(stableSnaps, 'ORANGE'), 100);

  // Fire projectile straight from Blue slingshot toward Orange fortress (+17, ~1.8)
  sim.spawnBirdProjectile(BLUE_SLINGSHOT_ORIGIN, [21.5, 8.2, 0], 'ORANGE');
  for (let i = 0; i < 180; i++) {
    sim.step(1 / 60);
  }

  const afterSnaps = sim.getSnapshots();
  const blueHpAfter = computeBuildingHealthPercent(afterSnaps, 'BLUE');
  const orangeHpAfter = computeBuildingHealthPercent(afterSnaps, 'ORANGE');

  assert.ok(impactCount > 0, 'Expected real physics impacts on target fortress');
  assert.equal(blueHpAfter, 100);
  assert.ok(orangeHpAfter < 100, `Expected Orange building health < 100, got ${orangeHpAfter}`);

  // Regression: 2nd consecutive shot after syncFromSnapshots must ALSO hit & damage the remaining lower piers
  sim.clearBirdProjectile();
  sim.syncFromSnapshots(afterSnaps);
  const impactsBeforeSecond = impactCount;
  sim.spawnBirdProjectile(BLUE_SLINGSHOT_ORIGIN, [21.0, 7.6, 0], 'ORANGE');
  for (let i = 0; i < 180; i++) {
    sim.step(1 / 60);
  }
  const afterSecondSnaps = sim.getSnapshots();
  const orangeHpAfterSecond = computeBuildingHealthPercent(afterSecondSnaps, 'ORANGE');
  assert.ok(impactCount > impactsBeforeSecond, 'Expected 2nd consecutive bird shot to register physics impact');
  assert.ok(
    orangeHpAfterSecond < orangeHpAfter,
    `Expected 2nd shot to deal additional damage (${orangeHpAfterSecond} < ${orangeHpAfter})`
  );
});

test('Supports 40 concurrent players across team balancing, scoring, and Bird Strike unlocks without degradation', () => {
  const players: SatParticipant[] = Array.from({ length: 40 }, (_, idx) => ({
    playerId: `p_${idx + 1}`,
    studentName: `Student_${idx + 1}`,
    characterId: idx % 3 === 0 ? 'nova' : idx % 3 === 1 ? 'kael' : 'zuri',
    teamId: idx % 2 === 0 ? 'BLUE' : 'ORANGE',
    isHost: idx === 0,
    isReady: true,
    connected: true,
    joinedAt: 1000 + idx,
    lastSeenAt: 1000 + idx,
  }));

  const balanced = balanceTeams(players);
  assert.equal(balanced.filter((p) => p.teamId === 'BLUE').length, 20);
  assert.equal(balanced.filter((p) => p.teamId === 'ORANGE').length, 20);

  const birds = players
    .map((p, idx) => createUnlockedBirdIfEligible([], p, 1, idx % 4 !== 0, 2000 + idx))
    .filter((b): b is NonNullable<typeof b> => b !== null);
  assert.equal(birds.length, 30);

  const subs: SatRoomSubmission[] = players.map((p, idx) => ({
    playerId: p.playerId,
    studentName: p.studentName,
    teamId: p.teamId,
    questionId: 1,
    selectedOption: idx % 4 !== 0 ? 'C' : 'A',
    selectedText: '6',
    isCorrect: idx % 4 !== 0,
    correctOption: 'C',
    correctText: '6',
    pointsAwarded: idx % 4 !== 0 ? 100 : 0,
    submittedAt: 2000 + idx,
    responseTimeMs: 900 + idx,
  }));

  const blueStanding = computeTeamStanding('BLUE', balanced, subs);
  const orangeStanding = computeTeamStanding('ORANGE', balanced, subs);
  assert.ok(blueStanding.normalizedScore >= 0 && orangeStanding.normalizedScore >= 0);
  assert.equal(computeAllPlayerStandings(balanced, subs).length, 40);
});

test('Load-balanced batch queue delivers all 27 users across 15 teams without drops or duplicates', async () => {
  const { apiService } = await import('../src/services/apiService.ts');

  const deliveredScores: unknown[] = [];
  const deliveredAnswers: unknown[] = [];
  let batchCalls = 0;

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    batchCalls += 1;
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const bodyText =
      init?.body !== undefined
        ? String(init.body)
        : input instanceof Request
        ? await input.clone().text()
        : '{}';
    const rawBody = bodyText ? JSON.parse(bodyText) : {};
    if (urlStr.includes('/rest/v1/game_scores') && Array.isArray(rawBody)) {
      deliveredScores.push(...rawBody);
      return new Response(JSON.stringify([]), { status: 201, headers: { 'Content-Type': 'application/json' } });
    }
    if (urlStr.includes('/rest/v1/game_question_answers') && Array.isArray(rawBody)) {
      deliveredAnswers.push(...rawBody);
      return new Response(JSON.stringify([]), { status: 201, headers: { 'Content-Type': 'application/json' } });
    }
    const body = rawBody as { scores?: unknown[]; answers?: unknown[] };
    if (Array.isArray(body.scores)) deliveredScores.push(...body.scores);
    if (Array.isArray(body.answers)) deliveredAnswers.push(...body.answers);
    return new Response(
      JSON.stringify({
        ok: true,
        scoresInserted: body.scores?.length ?? 0,
        answersInserted: body.answers?.length ?? 0,
      }),
      { status: 201, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  try {
    const scorePayloads = Array.from({ length: 27 }, (_, idx) => {
      const roomCode = String(100001 + (idx % 15));
      return {
        gameId: 'sat_challenge' as const,
        playerId: `p_load_${idx + 1}`,
        studentName: `Student ${idx % 9 === 0 ? 'SharedName' : idx + 1}`,
        teamId: (idx % 2 === 0 ? 'BLUE' : 'ORANGE') as 'BLUE' | 'ORANGE',
        score: 300 + idx * 10,
        correctCount: 3,
        totalQuestions: 5,
        won: idx % 2 === 0,
        details: { roomCode },
        idempotencyKey: `sat_score:${roomCode}:p_load_${idx + 1}`,
      };
    });

    // Queue all 27 scores across 15 rooms + duplicate batch to verify idempotency
    await Promise.all([
      apiService.recordGameScoresBatch(scorePayloads),
      apiService.recordGameScoresBatch(scorePayloads),
      ...scorePayloads.map((s, idx) =>
        apiService.recordQuestionAnswer({
          gameId: 'sat_challenge',
          playerId: s.playerId,
          studentName: s.studentName,
          teamId: s.teamId,
          questionId: 1,
          questionText: 'Solve 2x - 5 = 7',
          selectedOption: 'C',
          selectedText: '6',
          correctOption: 'C',
          correctText: '6',
          isCorrect: true,
          pointsAwarded: 100,
          idempotencyKey: `sat_ans:${100001 + (idx % 15)}:${s.playerId}`,
        })
      ),
    ]);
    await apiService.flushPendingTelemetry();

    assert.equal(deliveredScores.length, 27);
    assert.equal(deliveredAnswers.length, 27);
    assert.ok(batchCalls >= 2, 'Expected chunked batching (<=25 items/request)');
    const distinctRooms = new Set(
      (deliveredScores as { details?: { roomCode?: string } }[]).map((s) => s.details?.roomCode)
    );
    assert.equal(distinctRooms.size, 15);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('reconcileSatRoom enforces ACID monotonicity and dynamic question counts (10/15/20 + Previous Question)', () => {
  const baseRoom: SatBattleRoom = {
    roomCode: '777888',
    hostPlayerId: 'p1',
    status: 'finished',
    currentQuestionIndex: 9,
    questionStartedAt: 1000,
    questionDurationSeconds: 30,
    countdownEndsAt: null,
    participants: [],
    submissions: [],
    blueEnergy: 80,
    orangeEnergy: 60,
    blueScore: 800,
    orangeScore: 600,
    winnerTeam: 'BLUE',
    startedAt: 500,
    finishedAt: 2000,
    updatedAt: 2000,
  };

  // Delayed out-of-order Q10 review event must NOT revert finished match
  const staleReview: SatBattleRoom = {
    ...baseRoom,
    status: 'question_review',
    winnerTeam: null,
    finishedAt: null,
    updatedAt: 1900,
  };
  const reconciled1 = reconcileSatRoom(baseRoom, staleReview);
  assert.equal(reconciled1.status, 'finished');
  assert.equal(reconciled1.winnerTeam, 'BLUE');

  // Clamps any out-of-range Q11 (index 10) when totalQuestions is 10
  const q11Leak: SatBattleRoom = {
    ...baseRoom,
    totalQuestions: 10,
    status: 'playing',
    currentQuestionIndex: 10,
    updatedAt: 2500,
  };
  const activeBase: SatBattleRoom = { ...staleReview, totalQuestions: 10, currentQuestionIndex: 9 };
  const clamped = reconcileSatRoom(activeBase, q11Leak);
  assert.equal(clamped.currentQuestionIndex, 9);

  // Supports 15- and 20-question assessments dynamically & creator Previous Question via stateVersion
  const fifteenActive: SatBattleRoom = {
    ...staleReview,
    totalQuestions: 15,
    currentQuestionIndex: 9,
    stateVersion: 12,
  };
  const q11Valid = reconcileSatRoom(fifteenActive, {
    ...fifteenActive,
    currentQuestionIndex: 10,
    status: 'playing',
    stateVersion: 13,
  });
  assert.equal(q11Valid.currentQuestionIndex, 10, 'Q11 must be allowed when totalQuestions=15');

  const q15Valid = reconcileSatRoom(q11Valid, {
    ...q11Valid,
    currentQuestionIndex: 14,
    stateVersion: 20,
  });
  assert.equal(q15Valid.currentQuestionIndex, 14);
  const q16Blocked = reconcileSatRoom(q15Valid, {
    ...q15Valid,
    currentQuestionIndex: 15,
    stateVersion: 21,
  });
  assert.equal(q16Blocked.currentQuestionIndex, 14, 'Q16 must never appear for a 15-question assessment');

  // Creator Previous Question bumps stateVersion while moving index backward
  const creatorPrev = reconcileSatRoom(q15Valid, {
    ...q15Valid,
    currentQuestionIndex: 13,
    status: 'playing',
    stateVersion: 21,
  });
  assert.equal(creatorPrev.currentQuestionIndex, 13);

  // Stale lower-version event cannot roll back creator's move
  const staleLowerVer = reconcileSatRoom(creatorPrev, { ...q15Valid, stateVersion: 19 });
  assert.equal(staleLowerVer.currentQuestionIndex, 13);

  // Unanswered question detection returns missing question numbers cleanly
  const roomWithGaps: SatBattleRoom = {
    ...fifteenActive,
    participants: [
      { playerId: 'p1', studentName: 'A', characterId: 'nova', teamId: 'BLUE', isHost: true, isReady: true, connected: true, joinedAt: 1, lastSeenAt: 1 },
    ],
    submissions: [
      { playerId: 'p1', studentName: 'A', teamId: 'BLUE', questionId: 1, selectedOption: 'B', selectedText: '', isCorrect: true, correctOption: 'B', correctText: '', pointsAwarded: 150, submittedAt: 2, responseTimeMs: 500 },
      { playerId: 'p1', studentName: 'A', teamId: 'BLUE', questionId: 3, selectedOption: 'C', selectedText: '', isCorrect: true, correctOption: 'C', correctText: '', pointsAwarded: 150, submittedAt: 3, responseTimeMs: 500 },
    ],
  };
  const missing = findUnansweredQuestionNumbers(roomWithGaps, [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }]);
  assert.deepEqual(missing, [2, 4]);
});

test('Team scores stay independent and rapid/concurrent Next Question clicks advance by exactly +1', async () => {
  const { satRoomService } = await import('../src/services/satRoomService.ts');
  const { birdBattleRoomService } = await import('../src/services/birdBattleRoomService.ts');

  // 1. Independent BLUE vs ORANGE scoring
  const parts: SatParticipant[] = [
    { playerId: 'b1', studentName: 'Blue1', characterId: 'nova', teamId: 'BLUE', isHost: true, isReady: true, connected: true, joinedAt: 1, lastSeenAt: 1 },
    { playerId: 'o1', studentName: 'Orange1', characterId: 'zuri', teamId: 'ORANGE', isHost: false, isReady: true, connected: true, joinedAt: 2, lastSeenAt: 2 },
    { playerId: 'o2', studentName: 'Orange2', characterId: 'kael', teamId: 'ORANGE', isHost: false, isReady: true, connected: true, joinedAt: 3, lastSeenAt: 3 },
  ];
  const subs: SatRoomSubmission[] = [
    { playerId: 'b1', studentName: 'Blue1', teamId: 'BLUE', questionId: 1, selectedOption: 'C', selectedText: '6', isCorrect: true, correctOption: 'C', correctText: '6', pointsAwarded: 100, submittedAt: 10, responseTimeMs: 900 },
    { playerId: 'o1', studentName: 'Orange1', teamId: 'ORANGE', questionId: 1, selectedOption: 'A', selectedText: '8', isCorrect: false, correctOption: 'C', correctText: '6', pointsAwarded: 0, submittedAt: 11, responseTimeMs: 1200 },
  ];
  const blueSt = computeTeamStanding('BLUE', parts, subs);
  const orangeSt = computeTeamStanding('ORANGE', parts, subs);
  assert.equal(blueSt.normalizedScore, 100);
  assert.equal(orangeSt.normalizedScore, 0);
  assert.notEqual(blueSt.normalizedScore, orangeSt.normalizedScore);

  // 2. Rapid 10x clicks + delayed stale call advance SAT & Bird Strike by only +1
  let satIndex = 0;
  let satStatus: 'question_review' | 'playing' = 'question_review';
  let satRpcCalls = 0;

  let birdIndex = 0;
  let birdStatus: 'attack_phase' | 'playing' = 'attack_phase';
  let birdRpcCalls = 0;

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const bodyText =
      init?.body !== undefined
        ? String(init.body)
        : input instanceof Request
        ? await input.clone().text()
        : '{}';
    const body = bodyText ? JSON.parse(bodyText) : {};

    await new Promise((r) => setTimeout(r, 25));

    if (urlStr.includes('/rpc/advance_sat_battle_question')) {
      satRpcCalls += 1;
      if (satStatus === 'question_review' && satIndex === body.p_expected_index) {
        satIndex += 1;
        satStatus = 'playing';
      }
      return new Response(
        JSON.stringify({
          room_code: body.p_room_code,
          host_player_id: 'b1',
          status: satStatus,
          current_question_index: satIndex,
          question_started_at: Date.now(),
          question_duration_seconds: 30,
          countdown_ends_at: null,
          participants: parts,
          submissions: subs,
          blue_energy: 10,
          orange_energy: 0,
          blue_score: 100,
          orange_score: 0,
          winner_team: null,
          updated_at: new Date().toISOString(),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (urlStr.includes('/rpc/advance_bird_battle_question')) {
      birdRpcCalls += 1;
      if (birdStatus === 'attack_phase' && birdIndex === body.p_expected_index) {
        birdIndex += 1;
        birdStatus = 'playing';
      }
      return new Response(
        JSON.stringify({
          roomCode: body.p_room_code,
          hostPlayerId: 'b1',
          status: birdStatus,
          currentQuestionIndex: birdIndex,
          questionStartedAt: Date.now(),
          attackStartedAt: null,
          questionDurationSeconds: 30,
          participants: parts,
          submissions: [],
          birds: [],
          launches: [],
          blocks: [],
          blueHealth: 100,
          orangeHealth: 100,
          blueScore: 150,
          orangeScore: 0,
          winnerTeam: null,
          eliminatedTeam: null,
          endReason: null,
          startedAt: Date.now(),
          finishedAt: null,
          updatedAt: Date.now(),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response(JSON.stringify({}), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;

  try {
    // Fire 10 simultaneous rapid clicks for Question 0 on SAT Challenge
    const satResults = await Promise.all(
      Array.from({ length: 10 }, () => satRoomService.advanceNextQuestionOrFinish('888111', 0))
    );
    assert.equal(satRpcCalls, 1, '10 rapid clicks must coalesce into 1 backend RPC');
    for (const r of satResults) {
      assert.equal(r?.currentQuestionIndex, 1);
      assert.equal(r?.blueScore, 100);
      assert.equal(r?.orangeScore, 0);
    }
    // Delayed stale request from Question 0 must NOT advance past 1
    const staleSat = await satRoomService.advanceNextQuestionOrFinish('888111', 0);
    assert.equal(staleSat?.currentQuestionIndex, 1);

    // Fire 10 simultaneous rapid clicks for Question 0 on Bird Strike
    const birdResults = await Promise.all(
      Array.from({ length: 10 }, () => birdBattleRoomService.advanceNextQuestionOrFinish('888222', 0))
    );
    assert.equal(birdRpcCalls, 1, '10 rapid clicks must coalesce into 1 Bird Strike RPC');
    for (const r of birdResults) {
      assert.equal(r?.currentQuestionIndex, 1);
      assert.equal(r?.blueScore, 150);
      assert.equal(r?.orangeScore, 0);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Supports 20-question dynamic scoring with variable per-question marks', () => {
  const parts: SatParticipant[] = [
    { playerId: 'p1', studentName: 'Alice', characterId: 'nova', teamId: 'BLUE', isHost: true, isReady: true, connected: true, joinedAt: 1, lastSeenAt: 1 },
    { playerId: 'p2', studentName: 'Bob', characterId: 'kael', teamId: 'ORANGE', isHost: false, isReady: true, connected: true, joinedAt: 2, lastSeenAt: 2 },
  ];
  const subs: SatRoomSubmission[] = [
    { playerId: 'p1', studentName: 'Alice', teamId: 'BLUE', questionId: 1, selectedOption: 'A', selectedText: 'Ans', isCorrect: true, correctOption: 'A', correctText: 'Ans', pointsAwarded: 200, submittedAt: 10, responseTimeMs: 400 },
    { playerId: 'p2', studentName: 'Bob', teamId: 'ORANGE', questionId: 1, selectedOption: 'B', selectedText: 'Wrong', isCorrect: false, correctOption: 'A', correctText: 'Ans', pointsAwarded: 0, submittedAt: 12, responseTimeMs: 600 },
  ];
  const blue = computeTeamStanding('BLUE', parts, subs, 20);
  const orange = computeTeamStanding('ORANGE', parts, subs, 20);
  assert.equal(blue.normalizedScore, 200);
  assert.equal(orange.normalizedScore, 0);
  assert.equal(blue.energyPercent, 10);

  const twentyRoom: SatBattleRoom = {
    roomCode: '777889',
    hostPlayerId: 'p1',
    status: 'playing',
    totalQuestions: 20,
    currentQuestionIndex: 18,
    stateVersion: 25,
    questionStartedAt: 1000,
    questionDurationSeconds: 30,
    countdownEndsAt: null,
    participants: parts,
    submissions: subs,
    blueEnergy: 10,
    orangeEnergy: 0,
    blueScore: 200,
    orangeScore: 0,
    winnerTeam: null,
    startedAt: 500,
    finishedAt: null,
    updatedAt: 2000,
  };
  const q20 = reconcileSatRoom(twentyRoom, { ...twentyRoom, currentQuestionIndex: 19, stateVersion: 26 });
  assert.equal(q20.currentQuestionIndex, 19);
  const q21Blocked = reconcileSatRoom(q20, { ...q20, currentQuestionIndex: 20, stateVersion: 27 });
  assert.equal(q21Blocked.currentQuestionIndex, 19);

  // Unlimited time per question: never times out even 10 hours later until all connected players submit
  const untimedWaitRoom: SatBattleRoom = {
    ...twentyRoom,
    currentQuestionIndex: 0,
    submissions: [subs[0]],
  };
  assert.equal(
    isQuestionRoundComplete(untimedWaitRoom, untimedWaitRoom.questionStartedAt! + 36_000_000, 1),
    false,
    'Question must not expire due to elapsed time'
  );
  assert.equal(
    isQuestionRoundComplete({ ...untimedWaitRoom, submissions: subs }, untimedWaitRoom.questionStartedAt! + 36_000_000, 1),
    true,
    'Round completes only when every connected student submits'
  );
});

test('evaluateAnswerLocally grades custom bank by answer value without legacy key leakage', () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  const originalLocalStorage = (globalThis as { localStorage?: unknown }).localStorage;
  const mem = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
    removeItem: (k: string) => {
      mem.delete(k);
    },
  };
  (globalThis as { window?: unknown }).window = { localStorage: mockStorage };
  (globalThis as { localStorage?: unknown }).localStorage = mockStorage;

  try {
    setStoredCustomQuestionBank('sat_challenge', {
      fileName: 'custom-15.docx',
      uploadedAt: 1000,
      questions: [
        {
          id: 1,
          levelCode: 'LEVEL 01',
          levelTitle: 'STAGE 1',
          topicName: 'Grammar',
          biome: 'floating_islands',
          environmentTitle: 'Sector 1',
          mechanicDescription: 'Solve',
          storyPrompt: 'Q1',
          question: 'Choose the correct word.',
          options: [
            { letter: 'A', text: 'wrong' },
            { letter: 'B', text: 'clearly' },
            { letter: 'C', text: 'bad' },
            { letter: 'D', text: 'poor' },
          ],
          themeAccent: '#3b82f6',
          points: 100,
        },
        {
          id: 15,
          levelCode: 'LEVEL 15',
          levelTitle: 'STAGE 15',
          topicName: 'Syntax',
          biome: 'championship_arena',
          environmentTitle: 'Sector 15',
          mechanicDescription: 'Solve',
          storyPrompt: 'Q15',
          question: 'Choose Q15.',
          options: [
            { letter: 'A', text: 'alpha' },
            { letter: 'B', text: 'beta' },
            { letter: 'C', text: 'gamma' },
            { letter: 'D', text: 'delta' },
          ],
          themeAccent: '#3b82f6',
          points: 100,
        },
      ],
      answerKey: {
        1: { letter: 'B', correctText: 'clearly', explanation: 'Adverb needed.' },
      },
    });

    // Shuffled option where text 'clearly' moved to option D must still be graded correct
    const shuffledMatch = evaluateAnswerLocally(1, 'D', 'sat_challenge', '  CLEARLY ');
    assert.equal(shuffledMatch.isCorrect, true);
    assert.equal(shuffledMatch.correctText, 'clearly');

    // Q1 where legacy key is C must NOT treat C as correct under custom bank
    const wrongLetter = evaluateAnswerLocally(1, 'C', 'sat_challenge', 'bad');
    assert.equal(wrongLetter.isCorrect, false);

    // Q15 missing answerKey entry under custom bank must NOT throw or leak legacy keys
    const q15NoThrow = evaluateAnswerLocally(15, 'A', 'sat_challenge', 'alpha');
    assert.equal(q15NoThrow.isCorrect, false);
    assert.equal(q15NoThrow.correctText, '');
  } finally {
    (globalThis as { window?: unknown }).window = originalWindow;
    (globalThis as { localStorage?: unknown }).localStorage = originalLocalStorage;
  }
});

test('getTeamPilotCharacters returns every players chosen character per team without defaults', () => {
  const roster = [
    {
      playerId: 'p1',
      studentName: 'HostA',
      characterId: 'kael' as const,
      teamId: 'BLUE' as const,
      isHost: true,
      isReady: true,
      connected: true,
      joinedAt: 10,
      lastSeenAt: 10,
    },
    {
      playerId: 'p2',
      studentName: 'AllyB',
      characterId: 'zuri' as const,
      teamId: 'BLUE' as const,
      isHost: false,
      isReady: true,
      connected: true,
      joinedAt: 20,
      lastSeenAt: 20,
    },
    {
      playerId: 'p3',
      studentName: 'OppC',
      characterId: 'kael' as const,
      teamId: 'ORANGE' as const,
      isHost: false,
      isReady: true,
      connected: true,
      joinedAt: 30,
      lastSeenAt: 30,
    },
    {
      playerId: 'p4',
      studentName: 'OppD',
      characterId: 'nova' as const,
      teamId: 'ORANGE' as const,
      isHost: false,
      isReady: true,
      connected: true,
      joinedAt: 40,
      lastSeenAt: 40,
    },
  ];
  assert.deepEqual(getTeamPilotCharacters(roster, 'BLUE'), ['kael', 'zuri']);
  assert.deepEqual(getTeamPilotCharacters(roster, 'ORANGE'), ['kael', 'nova']);
});

test('adminLeaderboardEngine calculates podium by today date with date, maximum & extra mark filters', () => {
  assert.equal(getStudentInitials('SAMYUKTHA P V'), 'SP');
  assert.equal(getStudentInitials('GAUSHIK RAM.R'), 'GR');
  assert.equal(getStudentInitials('A.K.Shahana'), 'AS');
  assert.equal(formatAssessmentTitle('SAT_Set_B_Reference_Format.docx'), 'SAT Set B Reference Format');
  assert.equal(formatShortPlayerId('player-1796380842788-7x9kp'), 'ID · 7X9KP');

  const todayNoon = new Date(2026, 11, 4, 12, 0, 0).getTime();
  const todayKey = toLocalDateKey(todayNoon);
  const yesterdayNoon = new Date(2026, 11, 3, 12, 0, 0).getTime();
  const yesterdayKey = toLocalDateKey(yesterdayNoon);

  const scores = [
    { id: '1', gameId: 'sat_challenge' as const, playerId: 'p1', studentName: 'SAMYUKTHA P V', score: 25, maxScore: 115, recordedAt: todayNoon },
    { id: '2', gameId: 'sat_challenge' as const, playerId: 'p1', studentName: 'SAMYUKTHA P V', score: 41, maxScore: 115, recordedAt: todayNoon + 1000 },
    { id: '3', gameId: 'sat_challenge' as const, playerId: 'p2', studentName: 'GAUSHIK RAM.R', score: 39, maxScore: 115, recordedAt: todayNoon },
    { id: '4', gameId: 'sat_challenge' as const, playerId: 'p3', studentName: 'A.K.Shahana', score: 34, maxScore: 115, recordedAt: todayNoon },
    { id: '5', gameId: 'sat_challenge' as const, playerId: 'p4', studentName: 'YesterdayLeader', score: 500, maxScore: 1000, recordedAt: yesterdayNoon },
  ];

  // Today default excludes YesterdayLeader and keeps ONE top score per single student (41 for SAMYUKTHA P V, not 25+41=66)
  const todayRes = buildLeaderboardSummary(
    scores,
    [],
    {
      dateMode: 'today',
      selectedDate: todayKey,
      gameFilter: 'ALL',
      maximumMarkOverride: 115,
      extraMarkMax: 30,
      extraFilter: 'ALL',
    },
    todayNoon
  );
  assert.equal(todayRes.leaderboard.length, 3);
  assert.equal(todayRes.filteredScores.length, 3);
  assert.equal(todayRes.baseMax, 115);
  assert.equal(todayRes.totalMax, 145);
  assert.equal(todayRes.podiumTop3[0]?.studentName, 'SAMYUKTHA P V');
  assert.equal(todayRes.podiumTop3[0]?.cumulativeScore, 41);
  assert.equal(todayRes.podiumTop3[0]?.percentage, 28.3);
  assert.equal(todayRes.podiumTop3[1]?.studentName, 'GAUSHIK RAM.R');
  assert.equal(todayRes.podiumTop3[1]?.percentage, 26.9);
  assert.equal(todayRes.podiumTop3[2]?.studentName, 'A.K.Shahana');
  assert.equal(todayRes.podiumTop3[2]?.percentage, 23.4);

  // Deduplicates Live Assessment Monitoring and groups Question Answers into one score per person
  const dedupedLive = dedupeLiveAssessmentsByName([
    {
      key: '111:p1', roomCode: '111', playerId: 'p1', studentName: 'Shreshta', teamId: 'BLUE',
      assessmentName: 'SAT', status: 'finished', startedAt: todayNoon, finishedAt: todayNoon,
      currentQuestionNumber: 15, totalQuestions: 15, answeredCount: 15, remainingCount: 0,
      currentScore: 1300, maxMarks: 1500, correctCount: 13, incorrectCount: 2, submissionStatus: 'Completed', updatedAt: todayNoon,
    },
    {
      key: '222:p1', roomCode: '222', playerId: 'p1', studentName: 'Shreshta', teamId: 'BLUE',
      assessmentName: 'SAT', status: 'finished', startedAt: todayNoon, finishedAt: todayNoon + 5000,
      currentQuestionNumber: 15, totalQuestions: 15, answeredCount: 15, remainingCount: 0,
      currentScore: 1500, maxMarks: 1500, correctCount: 15, incorrectCount: 0, submissionStatus: 'Completed', updatedAt: todayNoon + 5000,
    },
  ]);
  assert.equal(dedupedLive.length, 1);
  assert.equal(dedupedLive[0].currentScore, 1500);

  const groupedAns = groupAnswersByStudent([
    { id: 'a1', gameId: 'sat_challenge', playerId: 'p1', studentName: 'Shreshta', questionId: 1, questionText: 'Q1', selectedOption: 'B', selectedText: 'clearly', correctOption: 'B', isCorrect: true, pointsAwarded: 100, submittedAt: todayNoon },
    { id: 'a2', gameId: 'sat_challenge', playerId: 'p1', studentName: 'Shreshta', questionId: 2, questionText: 'Q2', selectedOption: 'A', selectedText: 'x', correctOption: 'C', isCorrect: false, pointsAwarded: 0, submittedAt: todayNoon + 100 },
  ]);
  assert.equal(groupedAns.length, 1);
  assert.equal(groupedAns[0].totalPoints, 100);
  assert.equal(groupedAns[0].totalQuestions, 2);

  // Date filter picks yesterday cleanly
  const yestRes = buildLeaderboardSummary(
    scores,
    [],
    {
      dateMode: 'date',
      selectedDate: yesterdayKey,
      gameFilter: 'ALL',
      maximumMarkOverride: null,
      extraMarkMax: 0,
      extraFilter: 'ALL',
    },
    todayNoon
  );
  assert.equal(yestRes.leaderboard.length, 1);
  assert.equal(yestRes.leaderboard[0].studentName, 'YesterdayLeader');

  // Extra Mark per-student + WITH_EXTRA filter + WITHIN_MAX filter
  const extraOnlyRes = buildLeaderboardSummary(
    scores,
    [],
    {
      dateMode: 'today',
      selectedDate: todayKey,
      gameFilter: 'ALL',
      maximumMarkOverride: 40,
      extraMarkMax: 10,
      perStudentExtra: { 'a.k.shahana': 12 },
      extraFilter: 'WITH_EXTRA',
    },
    todayNoon
  );
  assert.equal(extraOnlyRes.leaderboard.length, 1);
  assert.equal(extraOnlyRes.leaderboard[0].studentName, 'A.K.Shahana');
  assert.equal(extraOnlyRes.leaderboard[0].cumulativeScore, 46);

  // WITHIN_MAX keeps cumulative <= baseMax (39 and 34 <= 40; excludes 41)
  const withinMaxRes = buildLeaderboardSummary(
    scores,
    [],
    {
      dateMode: 'today',
      selectedDate: todayKey,
      gameFilter: 'ALL',
      maximumMarkOverride: 40,
      extraMarkMax: 0,
      extraFilter: 'WITHIN_MAX',
    },
    todayNoon
  );
  assert.deepEqual(
    withinMaxRes.leaderboard.map((e) => e.studentName),
    ['GAUSHIK RAM.R', 'A.K.Shahana']
  );
});

function createMinimalZip(entries: Array<{ name: string; content: string }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const rawBuf = Buffer.from(entry.content, 'utf8');
    const compBuf = deflateRawSync(rawBuf);

    const lfh = Buffer.alloc(30 + nameBuf.length);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(0, 6);
    lfh.writeUInt16LE(8, 8);
    lfh.writeUInt32LE(compBuf.length, 18);
    lfh.writeUInt32LE(rawBuf.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);
    nameBuf.copy(lfh, 30);

    const cdfh = Buffer.alloc(46 + nameBuf.length);
    cdfh.writeUInt32LE(0x02014b50, 0);
    cdfh.writeUInt16LE(20, 4);
    cdfh.writeUInt16LE(20, 6);
    cdfh.writeUInt16LE(8, 10);
    cdfh.writeUInt32LE(compBuf.length, 20);
    cdfh.writeUInt32LE(rawBuf.length, 24);
    cdfh.writeUInt16LE(nameBuf.length, 28);
    cdfh.writeUInt32LE(offset, 42);
    nameBuf.copy(cdfh, 46);

    localParts.push(lfh, compBuf);
    centralParts.push(cdfh);
    offset += lfh.length + compBuf.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

test('wordPuzzleEngine enforces 18 System Design categories, single revealed clue letter, spaces, and validation', () => {
  assert.equal(SYSTEM_DESIGN_CATEGORIES.length, 18);
  assert.equal(normalizeSystemDesignCategory('Networking', 'DNS'), 'DNS');
  assert.equal(normalizeSystemDesignCategory('Load Balancing'), 'Load Balancing');

  // Single revealed clue letter on multi-word answers (never reveals space, never reveals > 1 char)
  for (let probe = 0; probe < 10; probe += 1) {
    const idx = pickSingleRevealedIndex('LOAD   balancing', () => probe / 10);
    assert.notEqual(normalizePuzzleAnswer('LOAD   balancing')[idx], ' ');
    const boxes = buildPuzzleBoxes('LOAD balancing', idx);
    assert.equal(boxes.length, 'LOAD BALANCING'.length);
    const revealed = boxes.filter((b) => b.revealed);
    assert.equal(revealed.length, 1);
    assert.equal(boxes[4].isSpace, true);
    assert.equal(boxes[4].revealed, false);
  }

  // Case & whitespace trimming validation
  assert.equal(isPuzzleAnswerMatch('  client  ', 'CLIENT'), true);
  assert.equal(isPuzzleAnswerMatch('  load   balancing ', 'LOAD BALANCING'), true);
  assert.equal(isPuzzleAnswerMatch('SERVER', 'CLIENT'), false);

  const badDraft = validateWordPuzzleDraft({
    question: 'Hi?',
    answer: 'A',
    category: 'Unknown',
    difficulty: 'Extreme',
    points: -5,
  });
  assert.equal(badDraft.valid, false);

  assert.deepEqual(validateWordPuzzleTimer(20), { valid: true, seconds: 20 });
  assert.deepEqual(validateWordPuzzleTimer(5), { valid: true, seconds: 5 });
  assert.deepEqual(validateWordPuzzleTimer(300), { valid: true, seconds: 300 });
  assert.equal(validateWordPuzzleTimer(4).valid, false);
  assert.equal(validateWordPuzzleTimer(301).valid, false);
  assert.equal(validateWordPuzzleTimer(12.5).valid, false);
});

test('wordPuzzleFileParser validates CSV & Excel (.xlsx), rejects invalid rows, and detects duplicates', () => {
  const csvSample = [
    'question,answer,category,difficulty,points',
    '"Which service converts domain names into IP addresses?","DNS","Networking","Easy",10',
    '"Which technique distributes incoming traffic across servers?","LOAD BALANCING","Load Balancing","Medium",10',
    '"Which technique distributes incoming traffic across servers?","load balancing","Load Balancing","Medium",10',
    '"Bad?","X","Caching","Easy",10',
  ].join('\n');

  const csvRows = parseCsvText(csvSample);
  const csvRes = validateAndTransformWordPuzzleRows(csvRows);
  assert.equal(csvRes.ok, true);
  assert.equal(csvRes.validRows.length, 2);
  assert.equal(csvRes.duplicateInFileCount, 1);
  assert.equal(csvRes.failedRows.length, 2);

  // Build real in-memory .xlsx ZIP binary and parse end-to-end
  const sharedStringsXml = `<?xml version="1.0" encoding="UTF-8"?>
    <sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
      <si><t>question</t></si><si><t>answer</t></si><si><t>category</t></si><si><t>difficulty</t></si><si><t>points</t></si>
      <si><t>Which mechanism stores frequently accessed data temporarily?</t></si><si><t>CACHING</t></si><si><t>Caching</t></si><si><t>Easy</t></si>
    </sst>`;
  const sheet1Xml = `<?xml version="1.0" encoding="UTF-8"?>
    <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
      <sheetData>
        <row r="1">
          <c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c><c r="E1" t="s"><v>4</v></c>
        </row>
        <row r="2">
          <c r="A2" t="s"><v>5</v></c><c r="B2" t="s"><v>6</v></c><c r="C2" t="s"><v>7</v></c><c r="D2" t="s"><v>8</v></c><c r="E2"><v>15</v></c>
        </row>
      </sheetData>
    </worksheet>`;
  const xlsxBuf = createMinimalZip([
    { name: 'xl/sharedStrings.xml', content: sharedStringsXml },
    { name: 'xl/worksheets/sheet1.xml', content: sheet1Xml },
  ]);

  const xlsxRes = parseUploadedWordPuzzleFile({
    fileName: 'system-design.xlsx',
    base64Data: xlsxBuf.toString('base64'),
  });
  assert.equal(xlsxRes.ok, true);
  assert.equal(xlsxRes.validRows.length, 1);
  assert.equal(xlsxRes.validRows[0].answer, 'CACHING');
  assert.equal(xlsxRes.validRows[0].category, 'Caching');
  assert.equal(xlsxRes.validRows[0].points, 15);
});

test('racingEngine enforces mandatory multiplayer, 5 car specs, 20s/15s breakdown-repair transitions, and endpoint completion', () => {
  // 5 distinct car specs
  assert.equal(Object.keys(CAR_SPECS).length, 7);
  assert.ok(CAR_SPECS.supercar.maxSpeedKmh > CAR_SPECS.suv.maxSpeedKmh);
  assert.ok(CAR_SPECS.muscle.massKg > CAR_SPECS.supercar.massKg);
  assert.equal(computeGearFromSpeed(0), 'N');
  assert.equal(computeGearFromSpeed(45), '2');
  assert.equal(computeGearFromSpeed(10, true), 'R');

  // Mandatory multiplayer start rules
  const hostOnly = [
    { playerId: 'h', studentName: 'Host', carType: 'sports' as const, carColor: '#2563eb', isCreator: true, isReady: true, connected: true },
  ];
  assert.equal(canStartRacingMatch(hostOnly, 'h').canStart, false);

  const twoPlayersUnready = [
    ...hostOnly,
    { playerId: 'p2', studentName: 'Racer2', carType: 'supercar' as const, carColor: '#e11d48', isCreator: false, isReady: false, connected: true },
  ];
  assert.equal(canStartRacingMatch(twoPlayersUnready, 'h').canStart, false);

  const twoPlayersReady = twoPlayersUnready.map((p) => ({ ...p, isReady: true }));
  assert.equal(canStartRacingMatch(twoPlayersReady, 'h').canStart, true);

  // Gameplay phase state machine: wrong answer does NOT skip & sets 15s recovery duration
  assert.deepEqual(
    computeNextPhaseAfterAnswer({ isCorrect: false, currentQuestionIndex: 1, totalQuestions: 5 }),
    { nextPhase: 'breakdown', nextQuestionIndex: 1, driveDurationSeconds: RACING_DRIVE_REPAIR_SECONDS }
  );
  assert.deepEqual(
    computeNextPhaseAfterAnswer({ isCorrect: true, currentQuestionIndex: 1, totalQuestions: 5 }),
    { nextPhase: 'driving', nextQuestionIndex: 2, driveDurationSeconds: RACING_DRIVE_NORMAL_SECONDS }
  );
  assert.deepEqual(
    computeNextPhaseAfterAnswer({ isCorrect: true, currentQuestionIndex: 4, totalQuestions: 5 }),
    { nextPhase: 'final_drive', nextQuestionIndex: 5, driveDurationSeconds: RACING_DRIVE_NORMAL_SECONDS }
  );

  // Endpoint & interest culling
  assert.equal(isPlayerWithinEndpoint(ENDPOINT_POSITION.x, ENDPOINT_POSITION.z), true);
  assert.equal(isPlayerWithinEndpoint(0, 240), false);

  const nearby = filterInterestedVehicles(
    { x: 0, z: 0 },
    [
      { playerId: 'me', carType: 'sports', carColor: '#000', posX: 0, posY: 0, posZ: 0, rotY: 0, speedKmh: 0, gear: 1, steeringAngle: 0, isBraking: false, isDamaged: false, repairProgress: 100, updatedAt: 1 },
      { playerId: 'close', carType: 'suv', carColor: '#0f0', posX: 50, posY: 0, posZ: 50, rotY: 0, speedKmh: 50, gear: 2, steeringAngle: 0, isBraking: false, isDamaged: false, repairProgress: 100, updatedAt: 1 },
      { playerId: 'far', carType: 'muscle', carColor: '#f00', posX: 450, posY: 0, posZ: 450, rotY: 0, speedKmh: 90, gear: 3, steeringAngle: 0, isBraking: false, isDamaged: false, repairProgress: 100, updatedAt: 1 },
    ],
    'me',
    200
  );
  assert.deepEqual(nearby.map((v) => v.playerId), ['close']);

  const ranked = computeRacingLeaderboard([
    { playerId: 'p2', studentName: 'B', carType: 'sedan', currentQuestionIndex: 5, totalQuestions: 5, correctCount: 5, wrongAttempts: 1, repairCount: 1, score: 50, phase: 'completed', reachedEndpoint: true, finishPosition: 2 },
    { playerId: 'p1', studentName: 'A', carType: 'supercar', currentQuestionIndex: 5, totalQuestions: 5, correctCount: 5, wrongAttempts: 0, repairCount: 0, score: 60, phase: 'completed', reachedEndpoint: true, finishPosition: 1 },
  ]);
  assert.equal(ranked[0].playerId, 'p1');
  assert.equal(ranked[0].rank, 1);

  assert.equal(
    validateRacingQuestionDraft({
      question: 'Which layer distributes HTTP traffic across servers?',
      optionA: 'DB',
      optionB: 'Load Balancer',
      optionC: 'Cache',
      optionD: 'DNS',
      correctAnswer: 'B',
      category: 'Load Balancing',
      difficulty: 'Medium',
      points: 10,
    }).valid,
    true
  );
});

test('racingFileParser validates CSV MCQ rows, rejects bad options, and skips duplicates', () => {
  const csvSample = [
    'question,option_a,option_b,option_c,option_d,correct_answer,category,difficulty,points',
    '"Which technique distributes network traffic across servers?","Caching","Load Balancing","Sharding","Rate Limiting","B","Load Balancing","Medium",10',
    '"Which technique distributes network traffic across servers?","Caching","Load Balancing","Sharding","Rate Limiting","B","Load Balancing","Medium",10',
    '"Bad?","A","B","C","D","Z","API","Easy",10',
  ].join('\n');

  const rows = parseCsvText(csvSample);
  const res = validateAndTransformRacingRows(rows);
  assert.equal(res.ok, true);
  assert.equal(res.validRows.length, 1);
  assert.equal(res.duplicateInFileCount, 1);
  assert.equal(res.failedRows.length, 2);

  const fileRes = parseUploadedRacingFile({ fileName: 'bad.txt', csvText: csvSample });
  // Because csvText is provided in fallback, format parses unless extension check expects .csv; test explicit binary missing:
  assert.equal(parseUploadedRacingFile({ fileName: 'bad.pdf' }).ok, false);
  assert.equal(fileRes.ok, true);
});

function buildMinimalDocxBufferFromParagraphs(paragraphs: string[]): Buffer {
  const xmlEsc = (s: string) =>
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  const docXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    paragraphs.map((p) => `<w:p><w:r><w:t>${xmlEsc(p)}</w:t></w:r></w:p>`).join('') +
    '</w:body></w:document>';

  const nameBuf = Buffer.from('word/document.xml', 'utf8');
  const rawXml = Buffer.from(docXml, 'utf8');
  const compressed = deflateRawSync(rawXml);

  // Local file header (30 bytes + name)
  const lh = Buffer.alloc(30 + nameBuf.length);
  lh.writeUInt32LE(0x04034b50, 0);
  lh.writeUInt16LE(20, 4);
  lh.writeUInt16LE(0, 6);
  lh.writeUInt16LE(8, 8); // deflate
  lh.writeUInt32LE(0, 14);
  lh.writeUInt32LE(compressed.length, 18);
  lh.writeUInt32LE(rawXml.length, 22);
  lh.writeUInt16LE(nameBuf.length, 26);
  lh.writeUInt16LE(0, 28);
  nameBuf.copy(lh, 30);

  // Central directory header (46 bytes + name)
  const cdOffset = lh.length + compressed.length;
  const cd = Buffer.alloc(46 + nameBuf.length);
  cd.writeUInt32LE(0x02014b50, 0);
  cd.writeUInt16LE(20, 4);
  cd.writeUInt16LE(20, 6);
  cd.writeUInt16LE(0, 8);
  cd.writeUInt16LE(8, 10); // deflate
  cd.writeUInt32LE(compressed.length, 20);
  cd.writeUInt32LE(rawXml.length, 24);
  cd.writeUInt16LE(nameBuf.length, 28);
  cd.writeUInt32LE(0, 42); // local header offset
  nameBuf.copy(cd, 46);

  // End of central directory (22 bytes)
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(cdOffset, 16);

  return Buffer.concat([lh, compressed, cd, eocd]);
}

test('DOCX parser extracts exact 10-question sequence B,C,D,A,B,D,C,B,A,D across formats and evaluates student answers accurately', () => {
  const docxBuf = buildMinimalDocxBufferFromParagraphs([
    'Question 1',
    'Which technology translates domain names into IP addresses?',
    'A) Database',
    'B) DNS',
    'C) Caching',
    'D) CDN',
    'Answer: B',

    '2. What is 2 + 2?',
    'A) 2',
    'B) 3',
    'C) 4',
    'D) 5',
    'Correct Answer: C',

    '3. Pick the fourth Greek letter.',
    'A) Alpha',
    'B) Beta',
    'C) Gamma',
    'D) Delta',
    'Answer Key: D',

    '4. Which number is smallest?',
    'A) 1',
    'B) 5',
    'C) 9',
    'D) 12',
    'Ans: A',

    '5. Solve 3x + 2 = 14. What is x?',
    'A) 3',
    'B) 4',
    'C) 5',
    'D) 6',
    'Correct Answer: Option B',

    '6. What is 50 + 50?',
    'A) 80',
    'B) 90',
    'C) 95',
    'D) 100',
    'Ans. D - because 50 plus 50 equals 100',

    '7. Which protocol handles secure web traffic?',
    'A) FTP',
    'B) SMTP',
    'C) HTTPS',
    'D) Telnet',
    'Correct Option: Option c',

    '8. Which value comes second? A) 1 B) 2 C) 3 D) 4 Answer: B',

    '9. Which planet is closest to the Sun?',
    'A) Mercury',
    'B) Venus',
    'C) Earth',
    'D) Mars',
    'Correct Answer: Mercury',

    '10. Compute 10 x 4.',
    '(A) 10',
    '(B) 20',
    '(C) 30',
    '(D) 40',
    'Key: (d)',
  ]);

  const parsed = parseQuestionsFromDocxBuffer(docxBuf);
  assert.equal(parsed.questions.length, 10);
  assert.equal(parsed.hasUnresolved, false);
  assert.deepEqual(parsed.unresolvedQuestionIds, []);

  const expectedSequence = ['B', 'C', 'D', 'A', 'B', 'D', 'C', 'B', 'A', 'D'] as const;
  const extractedSequence = parsed.questions.map((q) => parsed.answerKey[q.id]?.letter);
  assert.deepEqual(extractedSequence, expectedSequence);

  // Q6 explanation commentary must NOT replace option D text ("100") as correctText
  assert.equal(parsed.answerKey[6].correctText, '100');

  // Verify student evaluation & scoring against uploaded question bank in simulated browser storage
  const originalWindow = (globalThis as { window?: unknown }).window;
  const originalLocalStorage = (globalThis as { localStorage?: unknown }).localStorage;
  const mem = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
    removeItem: (k: string) => {
      mem.delete(k);
    },
  };
  (globalThis as { window?: unknown }).window = { localStorage: mockStorage };
  (globalThis as { localStorage?: unknown }).localStorage = mockStorage;

  try {
    setStoredCustomQuestionBank('sat_challenge', {
      fileName: 'mixed_test_10.docx',
      uploadedAt: Date.now(),
      questions: parsed.questions,
      answerKey: parsed.answerKey,
    });

    for (let i = 0; i < expectedSequence.length; i++) {
      const qId = i + 1;
      const expectedLetter = expectedSequence[i];
      const rightRes = evaluateAnswerLocally(qId, expectedLetter, 'sat_challenge');
      assert.equal(rightRes.isCorrect, true, `Q${qId} expected ${expectedLetter} to evaluate correct`);
      assert.equal(rightRes.correctOption, expectedLetter);

      const wrongLetter = expectedLetter === 'A' ? 'B' : 'A';
      const wrongRes = evaluateAnswerLocally(qId, wrongLetter, 'sat_challenge');
      assert.equal(wrongRes.isCorrect, false, `Q${qId} expected ${wrongLetter} to evaluate incorrect`);
      assert.equal(wrongRes.correctOption, expectedLetter);
    }
  } finally {
    setStoredCustomQuestionBank('sat_challenge', null);
    (globalThis as { window?: unknown }).window = originalWindow;
    (globalThis as { localStorage?: unknown }).localStorage = originalLocalStorage;
  }
});

test('DOCX parser supports end-of-document Answer Key list and never defaults missing/invalid keys to A', () => {
  const bottomKeyBuf = buildMinimalDocxBufferFromParagraphs([
    '1. First question?',
    'A) One',
    'B) Two',
    'C) Three',
    'D) Four',
    '2. Second question?',
    'A) Red',
    'B) Blue',
    'C) Green',
    'D) Gold',
    'Answer Key:',
    '1. B',
    'Q2: Option D',
  ]);
  const bottomParsed = parseQuestionsFromDocxBuffer(bottomKeyBuf);
  assert.deepEqual(
    bottomParsed.questions.map((q) => bottomParsed.answerKey[q.id]?.letter),
    ['B', 'D']
  );

  // Missing + invalid keys must fail strict publish parse, never default to 'A'
  const unresolvedBuf = buildMinimalDocxBufferFromParagraphs([
    'Question 1',
    'Solve 3x + 2 = 14.',
    'A) 3',
    'B) 4',
    'C) 5',
    'D) 6',
    'Answer: B',

    'Question 2',
    'Question missing answer key?',
    'A) First',
    'B) Second',
    'C) Third',
    'D) Fourth',

    'Question 3',
    'Question with invalid key?',
    'A) Up',
    'B) Down',
    'C) Left',
    'D) Right',
    'Answer: Option E',
  ]);

  assert.throws(
    () => parseQuestionsFromDocxBuffer(unresolvedBuf),
    /Missing or invalid answer keys/i
  );

  const preview = parseQuestionsFromDocxBuffer(unresolvedBuf, { allowUnresolved: true });
  assert.equal(preview.questions.length, 3);
  assert.equal(preview.answerKey[1].letter, 'B');
  assert.equal(preview.answerKey[2].letter, null);
  assert.equal(preview.answerKey[3].letter, null);
  assert.equal(preview.validation[1].status, 'valid');
  assert.equal(preview.validation[2].status, 'missing');
  assert.equal(preview.validation[3].status, 'invalid');
  assert.deepEqual(preview.unresolvedQuestionIds, [2, 3]);
});

test('racingEngine graphics presets and asphalt road surface detection behave deterministically', () => {
  assert.deepEqual(Object.keys(GRAPHICS_PRESETS), ['low', 'medium', 'high', 'ultra']);
  assert.equal(GRAPHICS_PRESETS.low.shadows, false);
  assert.equal(GRAPHICS_PRESETS.low.envReflections, false);
  assert.equal(GRAPHICS_PRESETS.high.shadows, true);
  assert.equal(GRAPHICS_PRESETS.ultra.shadows, true);
  assert.ok(GRAPHICS_PRESETS.ultra.maxDrawDist > GRAPHICS_PRESETS.high.maxDrawDist);
  assert.ok(GRAPHICS_PRESETS.high.maxDrawDist > GRAPHICS_PRESETS.low.maxDrawDist);

  // Primary London boulevards (West Ave Hyde Park Gate, Tower Bridge Crossing, Roundabout) are asphalt
  assert.equal(isOnAsphaltRoad(-502.5, -430), true);
  assert.equal(isOnAsphaltRoad(280, 392.5), true);
  assert.equal(isOnAsphaltRoad(735, 552), true);
  // Interior off-road/water coordinates return false
  assert.equal(isOnAsphaltRoad(0, 0), false);
});

test('racingEngine drift physics, multi-gear RPM, collision severity & Tokyo dynamic props work accurately', () => {
  // Multi-gear RPM shifts cleanly across speeds
  const lowGear = computeMultiGearRpm(24, 220, true, false);
  const highGear = computeMultiGearRpm(185, 220, true, false);
  assert.equal(lowGear.gear, '1');
  assert.equal(highGear.gear, '5');
  assert.ok(highGear.rpmRatio > 0.2 && highGear.rpmRatio <= 1.0);

  // Pressing handbrake while stationary must NOT trigger fake drift
  const parkedDrift = computeDriftPhysicsStep({
    dt: 0.05,
    speedKmh: 0,
    forwardSpeedMs: 0,
    lateralSpeedMs: 0,
    steerAngleRad: 0.4,
    wantThrottle: false,
    wantHandbrake: true,
    prevDriftFactor: 0,
  });
  assert.equal(parkedDrift.isDrifting, false);

  // Real slip angle + throttle handbrake initiates rear traction drop & counter-steer assist torque
  const activeDrift = computeDriftPhysicsStep({
    dt: 0.1,
    speedKmh: 68,
    forwardSpeedMs: 17.5,
    lateralSpeedMs: 5.2,
    steerAngleRad: 0.35,
    wantThrottle: true,
    wantHandbrake: true,
    prevDriftFactor: 0.5,
  });
  assert.equal(activeDrift.isDrifting, true);
  assert.ok(activeDrift.rearGripMultiplier < 0.75);
  assert.ok(activeDrift.counterSteerAssistTorque < 0);
  assert.equal(activeDrift.rearBrakeScale, 0.08);

  // Opposite-steer counter-steering adds stronger slide catch than continuing to steer into the turn
  const counterSteerCatch = computeDriftPhysicsStep({
    dt: 0.05,
    speedKmh: 62,
    forwardSpeedMs: 16,
    lateralSpeedMs: 5.5,
    steerAngleRad: -0.35,
    wantThrottle: true,
    wantHandbrake: false,
    prevDriftFactor: 0.9,
    yawRate: 2.0,
  });
  assert.ok(counterSteerCatch.counterSteerAssistTorque < activeDrift.counterSteerAssistTorque);
  assert.ok(counterSteerCatch.rearGripMultiplier < 0.45);

  // Impact classification differentiates light scuffs vs heavy front/rear structural hits
  assert.equal(classifyCollisionImpact(2.1, 1.0).damageAdded, 0);
  const frontCrash = classifyCollisionImpact(16.0, 0.9);
  assert.ok(frontCrash.damageAdded >= 20);
  assert.equal(frontCrash.heavyImpact, true);
  assert.ok(frontCrash.frontHit > frontCrash.rearHit);

  // Dynamic prop spawns & Tokyo time-of-day weather normalization
  const dynProps = getTokyoDynamicPropSpawns();
  assert.ok(dynProps.length >= 20);
  assert.ok(dynProps.some((p) => p.kind === 'traffic_cone'));
  assert.ok(dynProps.some((p) => p.kind === 'water_barrier'));
  assert.equal(normalizeWeatherMode('clear'), 'day');
  assert.equal(normalizeWeatherMode('sunset'), 'sunset');
  assert.equal(normalizeWeatherMode('night'), 'night');
});

test('DOCX upload parsers work for Open World Racing MCQs and Word Puzzle Q&As with strict answer verification', () => {
  const racingDocx = buildMinimalDocxBufferFromParagraphs([
    '1. Which layer distributes incoming HTTP traffic across backend servers?',
    'A) Database',
    'B) Load Balancer',
    'C) Cache',
    'D) CDN',
    'Answer: B',
    '2. Which protocol ensures reliable ordered packet delivery?',
    'A) UDP',
    'B) ICMP',
    'C) TCP',
    'D) ARP',
    'Correct Answer: C',
    '3. Question without answer key must be flagged instead of defaulting to A?',
    'A) Alpha',
    'B) Beta',
    'C) Gamma',
    'D) Delta',
  ]);
  const rParsed = parseUploadedRacingFile({
    fileName: 'racing-set.docx',
    base64Data: racingDocx.toString('base64'),
  });
  assert.equal(rParsed.ok, true);
  assert.equal(rParsed.validRows.length, 2);
  assert.equal(rParsed.validRows[0].correctAnswer, 'B');
  assert.equal(rParsed.validRows[1].correctAnswer, 'C');
  assert.equal(rParsed.failedRows.length, 1);
  assert.equal(rParsed.failedRows[0].rowNumber, 3);

  const wpDocx = buildMinimalDocxBufferFromParagraphs([
    '1. Which internet service translates domain names into IP addresses?',
    'Answer: DNS',
    '2. Which mechanism stores hot read data in memory for low latency?',
    'Solution: CACHING',
    '3. Which question is missing a solution?',
  ]);
  const wpParsed = parseUploadedWordPuzzleFile({
    fileName: 'word-puzzle-set.docx',
    base64Data: wpDocx.toString('base64'),
  });
  assert.equal(wpParsed.ok, true);
  assert.equal(wpParsed.validRows.length, 2);
  assert.equal(wpParsed.validRows[0].answer, 'DNS');
  assert.equal(wpParsed.validRows[1].answer, 'CACHING');
  assert.equal(wpParsed.failedRows.length, 1);
});

test('AdaptiveGraphicsGovernor and hardware tier classifier enforce hysteresis, cooldowns, and rolling stats', () => {
  assert.equal(
    classifyHardwareTier({
      isSoftwareWebGL: true,
      isIntegratedGpu: true,
      deviceMemoryGb: 8,
      hardwareConcurrency: 8,
      benchmarkMs: 2,
    }).preset,
    'low',
  );
  assert.equal(
    classifyHardwareTier({
      isSoftwareWebGL: false,
      isIntegratedGpu: false,
      deviceMemoryGb: 16,
      hardwareConcurrency: 12,
      benchmarkMs: 2.1,
    }).preset,
    'high',
  );

  const stats = computeRollingPerfStats([16, 17, 16, 18, 33, 16, 17]);
  assert.ok(stats.avgFps > 45);
  assert.ok(stats.low1Fps < stats.avgFps);

  const gov = new AdaptiveGraphicsGovernor('high', 1.0);
  let steppedDown = false;
  for (let i = 0; i < 40; i += 1) {
    const res = gov.recordFrame(42, 1000 + i * 250);
    if (res.changed) steppedDown = true;
  }
  assert.equal(steppedDown, true);
  assert.ok(gov.resolutionScale < 1.0);
});
