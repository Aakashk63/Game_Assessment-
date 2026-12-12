import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { ColorBurstGame } from './components/ColorBurstGame';
import { Dashboard } from './components/Dashboard';
import { GameInstructionsModal } from './components/GameInstructionsModal';
import { Header } from './components/Header';
import { LicenseEntry } from './components/LicenseEntry';
import { MemoryArenaGame } from './components/MemoryArenaGame';
import { BirdStrikeLobby } from './components/BirdStrikeLobby';
import { OnlineTugGame } from './components/OnlineTugGame';
import { PlayerRegistration } from './components/PlayerRegistration';
import { SatMultiplayerLobby } from './components/SatMultiplayerLobby';
import { TugOfWarGame } from './components/TugOfWarGame';
import {
  MatchSetupWizard,
  SelectCurriculum,
  SelectGrade,
  SelectSubject,
} from './components/TugSetupFlow';
import { CURRICULA } from './data/curricula';
import { DEFAULT_TUG_SETTINGS } from './engine/tugEngine';
import { audioService } from './services/audioService';
import { racingAudioService } from './services/racingAudioService';
import { birdBattleRoomService } from './services/birdBattleRoomService';
import { refreshQuestionBankFromServer } from './services/questionBankService';
import { racingService } from './services/racingService';
import { satRoomService } from './services/satRoomService';
import {
  createPlayerSession,
  finishPlayerSession,
  GAME_META,
  getActiveSession,
  updateSessionCharacter,
  updateSessionRoomTeam,
} from './services/sessionService';
import {
  BirdBattleRoom,
  CharacterId,
  CurriculumId,
  GameId,
  PlayerSession,
  SatBattleRoom,
  Screen,
  SubjectId,
  TugSettings,
} from './types/game';
import type {
  RacingCarType,
  RacingRoomState,
  RacingSessionState,
} from './engine/racingEngine';

const CharacterSelection = lazy(() =>
  import('./components/CharacterSelection').then((m) => ({ default: m.CharacterSelection }))
);
const SatMultiplayerGame = lazy(() =>
  import('./components/SatMultiplayerGame').then((m) => ({ default: m.SatMultiplayerGame }))
);
const BirdStrikeGame = lazy(() =>
  import('./components/BirdStrikeGame').then((m) => ({ default: m.BirdStrikeGame }))
);
const WordPuzzleGame = lazy(() =>
  import('./components/WordPuzzleGame').then((m) => ({ default: m.WordPuzzleGame }))
);
const OpenWorldRacingLobby = lazy(() =>
  import('./components/OpenWorldRacingLobby').then((m) => ({ default: m.OpenWorldRacingLobby }))
);
const OpenWorldRacingGame = lazy(() =>
  import('./components/OpenWorldRacingGame').then((m) => ({ default: m.OpenWorldRacingGame }))
);
const AdminPanel = lazy(() =>
  import('./components/AdminPanel').then((m) => ({ default: m.AdminPanel }))
);

const GAME_ROUTE_MAP: Record<string, GameId> = {
  '/tug-of-war': 'tug_of_war',
  '/online-tug': 'online_tug',
  '/memory-arena': 'memory_arena',
  '/color-burst': 'color_burst',
  '/sat-challenge': 'sat_challenge',
  '/bird-strike': 'bird_strike',
  '/word-puzzle': 'word_puzzle',
  '/open-world-racing': 'open_world_racing',
};

const GAME_TO_PATH: Record<GameId, string> = {
  tug_of_war: '/tug-of-war',
  online_tug: '/online-tug',
  memory_arena: '/memory-arena',
  color_burst: '/color-burst',
  sat_challenge: '/sat-challenge',
  bird_strike: '/bird-strike',
  word_puzzle: '/word-puzzle',
  open_world_racing: '/open-world-racing',
};

function getPathForScreen(screen: Screen, gameId: GameId | null): string {
  switch (screen) {
    case Screen.LICENSE_ENTRY:
      return '/';
    case Screen.ADMIN_PANEL:
      return '/admin';
    case Screen.DASHBOARD:
      return '/homepage';
    case Screen.TUG_CURRICULUM:
    case Screen.TUG_GRADE:
    case Screen.TUG_SUBJECTS:
    case Screen.GAME_TUG:
      return '/tug-of-war';
    case Screen.ONLINE_TUG:
      return '/online-tug';
    case Screen.MEMORY_ARENA:
      return '/memory-arena';
    case Screen.COLOR_BURST:
      return '/color-burst';
    case Screen.CHARACTER_SELECT:
    case Screen.SAT_MULTIPLAYER_LOBBY:
    case Screen.SAT_MULTIPLAYER_GAME:
      return '/sat-challenge';
    case Screen.BIRD_STRIKE_LOBBY:
    case Screen.BIRD_STRIKE_GAME:
      return '/bird-strike';
    case Screen.WORD_PUZZLE:
      return '/word-puzzle';
    case Screen.OPEN_WORLD_RACING_LOBBY:
    case Screen.OPEN_WORLD_RACING_GAME:
      return '/open-world-racing';
    case Screen.PLAYER_REGISTRATION:
    case Screen.GAME_INSTRUCTIONS:
      return gameId ? GAME_TO_PATH[gameId] : '/homepage';
    default:
      return '/homepage';
  }
}

function normalizePath(): string {
  if (typeof window === 'undefined') return '/';
  const raw = window.location.pathname.toLowerCase().replace(/\/+$/, '');
  return raw || '/';
}

function resolveInitialScreen(hasLicense: boolean, session: PlayerSession | null): Screen {
  const path = normalizePath();
  if (path === '/admin') return Screen.ADMIN_PANEL;
  if (path === '/homepage' || path === '/dashboard') {
    if (!hasLicense && typeof window !== 'undefined') {
      localStorage.setItem('edugames_active_key', 'DEMO2026');
    }
    return Screen.DASHBOARD;
  }
  const routeGame = GAME_ROUTE_MAP[path];
  if (routeGame) {
    if (!hasLicense && typeof window !== 'undefined') {
      localStorage.setItem('edugames_active_key', 'DEMO2026');
    }
    if (
      session &&
      (session.status === 'active' || (session.status === 'completed' && Boolean(session.roomId))) &&
      session.selectedGame === routeGame
    ) {
      return resolveScreenForActiveSession(session);
    }
    return Screen.PLAYER_REGISTRATION;
  }

  if (!hasLicense) return Screen.LICENSE_ENTRY;
  if (!session || session.status !== 'active') return Screen.DASHBOARD;
  return resolveScreenForActiveSession(session);
}

function resolveScreenForActiveSession(session: PlayerSession): Screen {
  switch (session.selectedGame) {
    case 'sat_challenge':
      if (!session.characterId) return Screen.CHARACTER_SELECT;
      return session.roomId ? Screen.SAT_MULTIPLAYER_GAME : Screen.SAT_MULTIPLAYER_LOBBY;
    case 'bird_strike':
      return session.roomId ? Screen.BIRD_STRIKE_GAME : Screen.BIRD_STRIKE_LOBBY;
    case 'word_puzzle':
      return Screen.WORD_PUZZLE;
    case 'open_world_racing':
      return session.roomId ? Screen.OPEN_WORLD_RACING_GAME : Screen.OPEN_WORLD_RACING_LOBBY;
    case 'tug_of_war':
      return Screen.TUG_CURRICULUM;
    case 'online_tug':
      return Screen.ONLINE_TUG;
    case 'memory_arena':
      return Screen.MEMORY_ARENA;
    case 'color_burst':
      return Screen.COLOR_BURST;
    default:
      return Screen.DASHBOARD;
  }
}

export function App() {
  const [activeSession, setActiveSession] = useState<PlayerSession | null>(() => getActiveSession());
  const [pendingGame, setPendingGame] = useState<GameId | null>(() => {
    const routeGame = GAME_ROUTE_MAP[normalizePath()];
    return routeGame ?? getActiveSession()?.selectedGame ?? null;
  });
  const [activeSatRoom, setActiveSatRoom] = useState<SatBattleRoom | null>(null);
  const [activeBirdRoom, setActiveBirdRoom] = useState<BirdBattleRoom | null>(null);
  const [activeRacingRoom, setActiveRacingRoom] = useState<RacingRoomState | null>(null);
  const [activeRacingSession, setActiveRacingSession] = useState<RacingSessionState | null>(null);
  const [activeRacingCar, setActiveRacingCar] = useState<RacingCarType>('sports');
  const [activeRacingColor, setActiveRacingColor] = useState<string>('#2563eb');
  const [screen, setScreen] = useState<Screen>(() => {
    const savedKey = localStorage.getItem('edugames_active_key');
    return resolveInitialScreen(Boolean(savedKey), getActiveSession());
  });
  const [schoolName, setSchoolName] = useState(() =>
    localStorage.getItem('edugames_active_key') ? 'EduGames Arena' : ''
  );
  const [tugSettings, setTugSettings] = useState<TugSettings>(() => ({
    ...DEFAULT_TUG_SETTINGS,
    teamAName: getActiveSession()?.studentName || DEFAULT_TUG_SETTINGS.teamAName,
  }));
  const [subjectStep, setSubjectStep] = useState<'subject' | 'wizard'>('subject');
  const [isMuted, setIsMuted] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  // Keep browser URL synced with current route (/admin, /homepage, /bird-strike, etc.)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const targetPath = getPathForScreen(screen, pendingGame ?? activeSession?.selectedGame ?? null);
    if (window.location.pathname !== targetPath) {
      window.history.pushState({ screen }, '', targetPath);
    }
  }, [screen, pendingGame, activeSession]);

  useEffect(() => {
    const onPopState = () => {
      const savedKey = localStorage.getItem('edugames_active_key');
      const sess = getActiveSession();
      const routeGame = GAME_ROUTE_MAP[normalizePath()];
      if (routeGame) setPendingGame(routeGame);
      setScreen(resolveInitialScreen(Boolean(savedKey), sess));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Pre-warm SAT question bank early when entering SAT Challenge flow
  useEffect(() => {
    if (pendingGame === 'sat_challenge' || activeSession?.selectedGame === 'sat_challenge') {
      void refreshQuestionBankFromServer('sat_challenge');
    }
  }, [pendingGame, activeSession?.selectedGame]);

  // Recover active Skybound multiplayer room across browser refresh
  useEffect(() => {
    if (screen === Screen.ADMIN_PANEL || screen === Screen.DASHBOARD) return;
    let cancelled = false;
    if (
      activeSession?.selectedGame === 'sat_challenge' &&
      activeSession.roomId &&
      !activeSatRoom
    ) {
      Promise.all([
        refreshQuestionBankFromServer('sat_challenge').catch(() => null),
        satRoomService.getRoom(activeSession.roomId),
      ]).then(([, room]) => {
        if (cancelled) return;
        if (room && room.status !== 'abandoned') {
          setActiveSatRoom(room);
          if (room.status === 'lobby') {
            setScreen(Screen.SAT_MULTIPLAYER_LOBBY);
          } else {
            setScreen(Screen.SAT_MULTIPLAYER_GAME);
          }
        } else {
          setScreen(Screen.SAT_MULTIPLAYER_LOBBY);
        }
      });
    } else if (
      activeSession?.selectedGame === 'bird_strike' &&
      activeSession.roomId &&
      !activeBirdRoom
    ) {
      birdBattleRoomService.getRoom(activeSession.roomId).then((room) => {
        if (cancelled) return;
        if (room && room.status !== 'abandoned') {
          setActiveBirdRoom(room);
          if (room.status === 'lobby') {
            setScreen(Screen.BIRD_STRIKE_LOBBY);
          } else {
            setScreen(Screen.BIRD_STRIKE_GAME);
          }
        } else {
          setScreen(Screen.BIRD_STRIKE_LOBBY);
        }
      });
    } else if (
      activeSession?.selectedGame === 'open_world_racing' &&
      activeSession.roomId &&
      !activeRacingRoom
    ) {
      racingService.getRoomState(activeSession.roomId, activeSession.playerId).then((res) => {
        if (cancelled) return;
        if (res.room && res.room.status !== 'abandoned') {
          setActiveRacingRoom(res.room);
          setActiveRacingSession(res.session);
          if (res.room.status === 'lobby') {
            setScreen(Screen.OPEN_WORLD_RACING_LOBBY);
          } else {
            setScreen(Screen.OPEN_WORLD_RACING_GAME);
          }
        } else {
          setScreen(Screen.OPEN_WORLD_RACING_LOBBY);
        }
      }).catch(() => {
        if (!cancelled) setScreen(Screen.OPEN_WORLD_RACING_LOBBY);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [activeSession, activeSatRoom, activeBirdRoom, activeRacingRoom, screen]);

  useEffect(() => {
    const onFs = () => setIsFullscreen(document.fullscreenElement === rootRef.current);
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const handleToggleMute = () => {
    const next = !isMuted;
    setIsMuted(next);
    audioService.setMuted(next);
    racingAudioService.setMuted(next);
  };

  const handleToggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement && rootRef.current?.requestFullscreen) {
        await rootRef.current.requestFullscreen();
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen denial
    }
  };

  const handleVerifyKey = async (key: string): Promise<boolean> => {
    if (key.length !== 8) return false;
    localStorage.setItem('edugames_active_key', key);
    setSchoolName(key === 'DEMO2026' ? 'EduGames Demo School' : `School · ${key}`);
    setScreen(Screen.DASHBOARD);
    return true;
  };

  const startRegistrationForGame = (gameId: GameId) => {
    if (activeSession && activeSession.status === 'active') {
      finishPlayerSession(activeSession, 'abandoned');
    }
    setActiveSession(null);
    setActiveSatRoom(null);
    setActiveBirdRoom(null);
    setPendingGame(gameId);
    setScreen(Screen.PLAYER_REGISTRATION);
  };

  const handleCompleteRegistration = (studentName: string) => {
    if (!pendingGame) return;
    const session =
      activeSession &&
      activeSession.status === 'active' &&
      activeSession.selectedGame === pendingGame &&
      activeSession.studentName === studentName
        ? activeSession
        : createPlayerSession(studentName, pendingGame);

    setActiveSession(session);
    setTugSettings((prev) => ({ ...prev, teamAName: studentName }));

    if (GAME_META[pendingGame].requiresCharacterSelection) {
      setScreen(Screen.CHARACTER_SELECT);
    } else {
      setScreen(Screen.GAME_INSTRUCTIONS);
    }
  };

  const handleConfirmCharacter = (characterId: CharacterId) => {
    if (!activeSession) return;
    void refreshQuestionBankFromServer('sat_challenge');
    const updated = updateSessionCharacter(activeSession, characterId);
    setActiveSession(updated);
    // Multiplayer-only entry for SAT Challenge Arena
    setScreen(Screen.SAT_MULTIPLAYER_LOBBY);
  };

  const launchRegisteredGame = () => {
    if (!activeSession) {
      setScreen(Screen.DASHBOARD);
      return;
    }
    switch (activeSession.selectedGame) {
      case 'tug_of_war':
        setScreen(Screen.TUG_CURRICULUM);
        break;
      case 'online_tug':
        setScreen(Screen.ONLINE_TUG);
        break;
      case 'memory_arena':
        setScreen(Screen.MEMORY_ARENA);
        break;
      case 'color_burst':
        setScreen(Screen.COLOR_BURST);
        break;
      case 'sat_challenge':
        setScreen(Screen.SAT_MULTIPLAYER_LOBBY);
        break;
      case 'bird_strike':
        setScreen(Screen.BIRD_STRIKE_LOBBY);
        break;
      case 'word_puzzle':
        setScreen(Screen.WORD_PUZZLE);
        break;
      case 'open_world_racing':
        setScreen(Screen.OPEN_WORLD_RACING_LOBBY);
        break;
    }
  };

  const returnToDashboard = () => {
    if (activeSession && activeSession.status === 'active') {
      finishPlayerSession(activeSession, 'abandoned');
    }
    setActiveSession(null);
    setActiveSatRoom(null);
    setActiveBirdRoom(null);
    setActiveRacingRoom(null);
    setActiveRacingSession(null);
    setPendingGame(null);
    setIsPaused(false);
    setScreen(Screen.DASHBOARD);
  };

  const handleSelectCurriculum = (curriculumId: CurriculumId) => {
    setTugSettings((s) => ({
      ...s,
      curriculumId,
      grade: curriculumId === 'nerdc' ? 'pri1' : undefined,
    }));
    setScreen(curriculumId === 'nerdc' ? Screen.TUG_GRADE : Screen.TUG_SUBJECTS);
    setSubjectStep('subject');
  };

  const handleSelectSubject = (subject: SubjectId) => {
    const curr = CURRICULA.find((c) => c.id === tugSettings.curriculumId) ?? CURRICULA[0];
    const sub = curr.subjects.find((s) => s.id === subject);
    setTugSettings((s) => ({
      ...s,
      subject,
      actions: sub?.defaultActions ?? ['addition'],
    }));
    setSubjectStep('wizard');
  };

  const isInGameScreen =
    screen !== Screen.LICENSE_ENTRY &&
    screen !== Screen.DASHBOARD &&
    screen !== Screen.PLAYER_REGISTRATION &&
    screen !== Screen.CHARACTER_SELECT &&
    screen !== Screen.GAME_INSTRUCTIONS;

  return (
    <div ref={rootRef} className="h-screen w-screen flex flex-col bg-slate-100 select-none text-slate-700 overflow-hidden">
      {screen !== Screen.LICENSE_ENTRY && (
        <Header
          schoolName={schoolName}
          playerName={activeSession?.studentName}
          daysLeft="Unlimited"
          isMuted={isMuted}
          onToggleMute={handleToggleMute}
          showMatchControls={screen === Screen.GAME_TUG}
          showHomeButton={isInGameScreen}
          isPaused={isPaused}
          onTogglePause={() => setIsPaused((p) => !p)}
          onExitMatch={returnToDashboard}
          isFullscreen={isFullscreen}
          onToggleFullscreen={handleToggleFullscreen}
        />
      )}

      <main className="flex-1 flex flex-col min-h-0 overflow-hidden">
        {screen === Screen.LICENSE_ENTRY && <LicenseEntry onVerify={handleVerifyKey} />}

        {screen === Screen.DASHBOARD && (
          <Dashboard
            onSelectTugOfWar={() => startRegistrationForGame('tug_of_war')}
            onSelectOnlineTugOfWar={() => startRegistrationForGame('online_tug')}
            onSelectMemoryArena={() => startRegistrationForGame('memory_arena')}
            onSelectColorBurst={() => startRegistrationForGame('color_burst')}
            onSelectSatChallenge={() => startRegistrationForGame('sat_challenge')}
            onSelectBirdStrike={() => startRegistrationForGame('bird_strike')}
            onSelectWordPuzzle={() => startRegistrationForGame('word_puzzle')}
            onSelectOpenWorldRacing={() => startRegistrationForGame('open_world_racing')}
          />
        )}

        {screen === Screen.PLAYER_REGISTRATION && pendingGame && (
          <PlayerRegistration
            gameId={pendingGame}
            onConfirm={handleCompleteRegistration}
            onBack={returnToDashboard}
          />
        )}

        {screen === Screen.CHARACTER_SELECT && activeSession && (
          <Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center bg-[#0b1120] text-sm font-black uppercase tracking-widest text-cyan-400">
                Loading 3D Pilot Inspector...
              </div>
            }
          >
            <CharacterSelection
              studentName={activeSession.studentName}
              initialCharacter={activeSession.characterId ?? 'nova'}
              onConfirm={handleConfirmCharacter}
              onBack={() => setScreen(Screen.PLAYER_REGISTRATION)}
            />
          </Suspense>
        )}

        {screen === Screen.GAME_INSTRUCTIONS && activeSession && (
          <GameInstructionsModal
            gameId={activeSession.selectedGame}
            studentName={activeSession.studentName}
            characterId={activeSession.characterId}
            onStartGame={launchRegisteredGame}
            onBack={() =>
              setScreen(
                GAME_META[activeSession.selectedGame].requiresCharacterSelection
                  ? Screen.CHARACTER_SELECT
                  : Screen.PLAYER_REGISTRATION
              )
            }
          />
        )}

        {screen === Screen.SAT_MULTIPLAYER_LOBBY && activeSession && (
          <SatMultiplayerLobby
            session={activeSession}
            initialRoom={activeSatRoom}
            onRoomJoined={(room) => {
              const me = room.participants.find((p) => p.playerId === activeSession.playerId);
              if (
                activeSession.roomId !== room.roomCode ||
                activeSession.teamId !== me?.teamId
              ) {
                const updatedSession = updateSessionRoomTeam(
                  activeSession,
                  room.roomCode,
                  me?.teamId
                );
                setActiveSession(updatedSession);
              }
              setActiveSatRoom(room);
            }}
            onEnterBattle={(room) => {
              const me = room.participants.find((p) => p.playerId === activeSession.playerId);
              const updatedSession = updateSessionRoomTeam(activeSession, room.roomCode, me?.teamId);
              setActiveSession(updatedSession);
              setActiveSatRoom(room);
              setScreen(Screen.SAT_MULTIPLAYER_GAME);
            }}
            onBack={() => setScreen(Screen.CHARACTER_SELECT)}
          />
        )}

        {screen === Screen.SAT_MULTIPLAYER_GAME && activeSession && !activeSatRoom && (
        <div className="flex-1 bg-[#0b1120] text-white flex flex-col items-center justify-center p-6 text-center space-y-3">
          <div className="w-10 h-10 rounded-full border-4 border-cyan-400 border-t-transparent animate-spin" />
          <p className="text-sm font-black uppercase tracking-widest text-cyan-300">
            Restoring battle room...
          </p>
        </div>
      )}

      {screen === Screen.SAT_MULTIPLAYER_GAME && activeSession && activeSatRoom && (
          <Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center bg-[#0b1120] text-sm font-black uppercase tracking-widest text-cyan-400">
                Launching Skybound 3D Arena...
              </div>
            }
          >
            <SatMultiplayerGame
              initialRoom={activeSatRoom}
              session={activeSession}
              isMuted={isMuted}
              onToggleMute={handleToggleMute}
              onPlayAgain={() => {
                const fresh = createPlayerSession(
                  activeSession.studentName,
                  'sat_challenge',
                  activeSession.characterId ?? 'nova'
                );
                setActiveSession(fresh);
                setActiveSatRoom(null);
                setScreen(Screen.SAT_MULTIPLAYER_LOBBY);
              }}
              onReturnDashboard={returnToDashboard}
            />
          </Suspense>
        )}

        {screen === Screen.BIRD_STRIKE_LOBBY && activeSession && (
          <BirdStrikeLobby
            session={activeSession}
            initialRoom={activeBirdRoom}
            onEnterBattle={(room) => {
              const me = room.participants.find((p) => p.playerId === activeSession.playerId);
              const updatedSession = updateSessionRoomTeam(activeSession, room.roomCode, me?.teamId);
              setActiveSession(updatedSession);
              setActiveBirdRoom(room);
              setScreen(Screen.BIRD_STRIKE_GAME);
            }}
            onBack={returnToDashboard}
          />
        )}

        {screen === Screen.BIRD_STRIKE_GAME && activeSession && activeBirdRoom && (
          <Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center bg-[#0b1120] text-sm font-black uppercase tracking-widest text-amber-400">
                Loading Bird Strike 3D Arena...
              </div>
            }
          >
            <BirdStrikeGame
              initialRoom={activeBirdRoom}
              session={activeSession}
              isMuted={isMuted}
              onToggleMute={handleToggleMute}
              onPlayAgain={() => {
                const fresh = createPlayerSession(
                  activeSession.studentName,
                  'bird_strike',
                  activeSession.characterId ?? 'nova'
                );
                setActiveSession(fresh);
                setActiveBirdRoom(null);
                setScreen(Screen.BIRD_STRIKE_LOBBY);
              }}
              onReturnDashboard={returnToDashboard}
            />
          </Suspense>
        )}

        {screen === Screen.TUG_CURRICULUM && (
          <SelectCurriculum
            onBack={returnToDashboard}
            onSelectCurriculum={handleSelectCurriculum}
          />
        )}

        {screen === Screen.TUG_GRADE && (
          <SelectGrade
            onBack={() => setScreen(Screen.TUG_CURRICULUM)}
            onSelectGrade={(grade) => {
              setTugSettings((s) => ({ ...s, grade }));
              setSubjectStep('subject');
              setScreen(Screen.TUG_SUBJECTS);
            }}
          />
        )}

        {screen === Screen.TUG_SUBJECTS && subjectStep === 'subject' && (
          <SelectSubject
            curriculumId={tugSettings.curriculumId}
            selectedGrade={tugSettings.grade}
            onBack={() =>
              setScreen(tugSettings.curriculumId === 'nerdc' ? Screen.TUG_GRADE : Screen.TUG_CURRICULUM)
            }
            onSelectSubject={handleSelectSubject}
          />
        )}

        {screen === Screen.TUG_SUBJECTS && subjectStep === 'wizard' && (
          <MatchSetupWizard
            settings={tugSettings}
            onChange={setTugSettings}
            onBack={() => setSubjectStep('subject')}
            onStart={(finalSettings) => {
              setTugSettings(finalSettings);
              setIsPaused(false);
              setScreen(Screen.GAME_TUG);
            }}
          />
        )}

        {screen === Screen.GAME_TUG && (
          <TugOfWarGame
            settings={tugSettings}
            isPaused={isPaused}
            onExit={returnToDashboard}
          />
        )}

        {screen === Screen.ONLINE_TUG && (
          <OnlineTugGame
            registeredName={activeSession?.studentName || 'Player 1'}
            onBack={returnToDashboard}
          />
        )}

        {screen === Screen.MEMORY_ARENA && (
          <MemoryArenaGame
            registeredName={activeSession?.studentName || 'Player'}
            onBack={returnToDashboard}
          />
        )}

        {screen === Screen.COLOR_BURST && (
          <ColorBurstGame
            registeredName={activeSession?.studentName || 'Player'}
            onBack={returnToDashboard}
          />
        )}

        {screen === Screen.WORD_PUZZLE && activeSession && (
          <Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center bg-slate-50 text-sm font-black uppercase tracking-widest text-indigo-600">
                Loading System Design Word Puzzle...
              </div>
            }
          >
            <WordPuzzleGame session={activeSession} onExit={returnToDashboard} />
          </Suspense>
        )}

        {screen === Screen.OPEN_WORLD_RACING_LOBBY && activeSession && (
          <Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center bg-slate-950 text-sm font-black uppercase tracking-widest text-cyan-400">
                Loading Open World Garage &amp; Multiplayer Lobby...
              </div>
            }
          >
            <OpenWorldRacingLobby
              session={activeSession}
              initialRoom={activeRacingRoom}
              onEnterRace={(room, rSess, car, col) => {
                const updated = updateSessionRoomTeam(activeSession, room.roomCode, activeSession.teamId);
                setActiveSession(updated);
                setActiveRacingRoom(room);
                setActiveRacingSession(rSess);
                setActiveRacingCar(car);
                setActiveRacingColor(col);
                setScreen(Screen.OPEN_WORLD_RACING_GAME);
              }}
              onBack={returnToDashboard}
            />
          </Suspense>
        )}

        {screen === Screen.OPEN_WORLD_RACING_GAME && activeSession && !activeRacingRoom && (
          <div className="flex-1 bg-slate-950 text-white flex flex-col items-center justify-center p-6 text-center space-y-3">
            <div className="w-10 h-10 rounded-full border-4 border-cyan-400 border-t-transparent animate-spin" />
            <p className="text-sm font-black uppercase tracking-widest text-cyan-300">
              Restoring open-world racing session...
            </p>
          </div>
        )}

        {screen === Screen.OPEN_WORLD_RACING_GAME && activeSession && activeRacingRoom && (
          <Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center bg-slate-950 text-sm font-black uppercase tracking-widest text-cyan-400">
                Launching 3D Open World Metropolis...
              </div>
            }
          >
            <OpenWorldRacingGame
              initialRoom={activeRacingRoom}
              initialSession={activeRacingSession}
              playerSession={activeSession}
              initialCar={activeRacingCar}
              initialColor={activeRacingColor}
              onExit={returnToDashboard}
            />
          </Suspense>
        )}

        {screen === Screen.ADMIN_PANEL && (
          <Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center bg-slate-950 text-sm font-black uppercase tracking-widest text-indigo-400">
                Loading Admin Console...
              </div>
            }
          >
            <AdminPanel onBackToDashboard={returnToDashboard} />
          </Suspense>
        )}
      </main>
    </div>
  );
}
export default App;
