import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Delete, Trophy } from 'lucide-react';
import { CURRICULA, GRADES } from '../data/curricula';
import {
  buildQuestionDeck,
  evaluateTugOutcome,
  getAiDelayMs,
  pickAiAnswer,
  validateAnswer,
} from '../engine/tugEngine';
import { audioService } from '../services/audioService';
import { apiService } from '../services/apiService';
import { AttemptRecord, GamePhase, Question, Team, TeamState, TugSettings } from '../types/game';
import { MatchReportModal } from './MatchReportModal';
import { TugArenaVisual } from './TugArenaVisual';

interface TugOfWarGameProps {
  settings: TugSettings;
  isPaused: boolean;
  onExit: () => void;
}

function MathKeypad({
  value,
  onChange,
  onClear,
  onSubmit,
  colorClass,
  disabled,
}: {
  value: string;
  onChange: (next: string) => void;
  onClear: () => void;
  onSubmit: () => void;
  colorClass: string;
  disabled: boolean;
}) {
  const digits = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
  return (
    <div className="grid grid-cols-3 gap-1.5 sm:gap-2 w-full max-w-[250px] mx-auto">
      {digits.map((d) => (
        <button
          key={d}
          type="button"
          disabled={disabled}
          onClick={() => onChange(value.length < 6 ? value + d : value)}
          className="h-10 sm:h-12 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl font-black text-lg text-slate-700 active:scale-95 transition-all disabled:opacity-50 cursor-pointer"
        >
          {d}
        </button>
      ))}
      <button
        type="button"
        disabled={disabled}
        onClick={onClear}
        aria-label="Clear input"
        className="h-10 sm:h-12 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-xl font-black text-xs text-slate-600 flex items-center justify-center active:scale-95 transition-all disabled:opacity-50 cursor-pointer"
      >
        <Delete size={16} />
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={() => onChange(value.length < 6 ? value + '0' : value)}
        className="h-10 sm:h-12 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl font-black text-lg text-slate-700 active:scale-95 transition-all disabled:opacity-50 cursor-pointer"
      >
        0
      </button>
      <button
        type="button"
        disabled={disabled || !value}
        onClick={onSubmit}
        className={`h-10 sm:h-12 ${colorClass} text-white rounded-xl font-black text-xs uppercase tracking-wider shadow-md active:scale-95 transition-all disabled:opacity-50 cursor-pointer`}
      >
        Go
      </button>
    </div>
  );
}

export function TugOfWarGame({ settings, isPaused, onExit }: TugOfWarGameProps) {
  const [deck, setDeck] = useState<Question[]>(() => buildQuestionDeck(settings));
  const [, setIndexA] = useState(0);
  const [, setIndexB] = useState(() => Math.floor(deck.length / 2));
  const [teamA, setTeamA] = useState<TeamState>(() => ({
    question: deck[0] ?? null,
    input: '',
    feedback: null,
    score: 0,
  }));
  const [teamB, setTeamB] = useState<TeamState>(() => ({
    question: deck[Math.floor(deck.length / 2)] ?? deck[0] ?? null,
    input: '',
    feedback: null,
    score: 0,
  }));
  const [phase, setPhase] = useState<GamePhase>(GamePhase.PLAYING);
  const [winner, setWinner] = useState<Team | null>(null);
  const [isDraw, setIsDraw] = useState(false);
  const [timeRemaining, setTimeRemaining] = useState((settings.pullDistance || 5) * 60);
  const [activePull, setActivePull] = useState<'A' | 'B' | null>(null);
  const [attempts, setAttempts] = useState<AttemptRecord[]>([]);
  const [showReport, setShowReport] = useState(false);

  const timeoutARef = useRef<number | null>(null);
  const timeoutBRef = useRef<number | null>(null);

  useEffect(() => {
    if (phase === GamePhase.PLAYING && !isPaused) {
      audioService.startLoop();
    } else {
      audioService.stopLoop();
    }
    return () => audioService.stopLoop();
  }, [phase, isPaused]);

  useEffect(() => {
    if (phase !== GamePhase.PLAYING || isPaused) return;
    const id = window.setInterval(() => {
      setTimeRemaining((t) => Math.max(0, t - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [phase, isPaused]);

  useEffect(() => {
    if (phase !== GamePhase.PLAYING) return;
    const outcome = evaluateTugOutcome(teamA.score, teamB.score, settings.targetScore, timeRemaining);
    if (outcome.finished) {
      setWinner(outcome.winner);
      setIsDraw(outcome.isDraw);
      setPhase(GamePhase.WIN);
      if (outcome.winner) {
        audioService.playVictory();
      }
      void apiService.recordGameScore({
        gameId: 'tug_of_war',
        playerId: settings.teamAName,
        studentName: settings.teamAName,
        score: teamA.score * 100,
        correctCount: teamA.score,
        won: outcome.winner === Team.TEAM_A,
      });
      if (settings.opponent !== 'computer') {
        void apiService.recordGameScore({
          gameId: 'tug_of_war',
          playerId: settings.teamBName,
          studentName: settings.teamBName,
          score: teamB.score * 100,
          correctCount: teamB.score,
          won: outcome.winner === Team.TEAM_B,
        });
      }
    }
  }, [teamA.score, teamB.score, settings.targetScore, settings.teamAName, settings.teamBName, settings.opponent, timeRemaining, phase]);

  const advanceTeamQuestion = useCallback(
    (team: Team) => {
      if (team === Team.TEAM_A) {
        setIndexA((prev) => {
          const nextIdx = (prev + 1) % deck.length;
          setTeamA((s) => ({ ...s, question: deck[nextIdx], input: '', feedback: null }));
          return nextIdx;
        });
      } else {
        setIndexB((prev) => {
          const nextIdx = (prev + 1) % deck.length;
          setTeamB((s) => ({ ...s, question: deck[nextIdx], input: '', feedback: null }));
          return nextIdx;
        });
      }
    },
    [deck]
  );

  const submitAnswer = useCallback(
    (team: Team, explicitAnswer?: string, isAi = false) => {
      if (phase !== GamePhase.PLAYING || isPaused) return;
      if (settings.opponent === 'computer' && team === Team.TEAM_B && !isAi) return;

      const state = team === Team.TEAM_A ? teamA : teamB;
      const submitted = explicitAnswer ?? state.input;
      if (!submitted || !state.question || state.feedback) return;

      const isCorrect = validateAnswer(state.question, submitted);
      const teamName = team === Team.TEAM_A ? settings.teamAName : settings.teamBName;

      setAttempts((prev) => [
        ...prev,
        {
          id: `${Date.now()}-${team}-${prev.length}`,
          team,
          teamName,
          question: state.question?.prompt ?? '',
          selectedAnswer: submitted,
          correctAnswer: String(state.question?.answer ?? ''),
          isCorrect,
          topicId: state.question?.topicId,
          topicLabel: state.question?.topicLabel,
          options: state.question?.options,
          answeredAt: Date.now(),
        },
      ]);

      if (isCorrect) {
        audioService.playCorrect();
        setActivePull(team === Team.TEAM_A ? 'A' : 'B');
      } else {
        audioService.playWrong();
      }

      const updater = team === Team.TEAM_A ? setTeamA : setTeamB;
      updater((s) => ({
        ...s,
        input: submitted,
        feedback: { type: isCorrect ? 'correct' : 'wrong', text: isCorrect ? 'GREAT!' : 'WRONG' },
        score: isCorrect ? s.score + 1 : s.score,
      }));

      const ref = team === Team.TEAM_A ? timeoutARef : timeoutBRef;
      if (ref.current) window.clearTimeout(ref.current);
      ref.current = window.setTimeout(() => {
        setActivePull(null);
        advanceTeamQuestion(team);
      }, 950);
    },
    [phase, isPaused, settings.opponent, settings.teamAName, settings.teamBName, teamA, teamB, advanceTeamQuestion]
  );

  useEffect(() => {
    if (
      settings.opponent !== 'computer' ||
      phase !== GamePhase.PLAYING ||
      isPaused ||
      !teamB.question ||
      teamB.feedback
    ) {
      return;
    }
    const q = teamB.question;
    const delay = getAiDelayMs(settings.difficulty);
    const id = window.setTimeout(() => {
      submitAnswer(Team.TEAM_B, pickAiAnswer(q, settings.difficulty), true);
    }, delay);
    return () => window.clearTimeout(id);
  }, [settings.opponent, settings.difficulty, phase, isPaused, teamB.question, teamB.feedback, submitAnswer]);

  const handleRetry = () => {
    const freshDeck = buildQuestionDeck(settings);
    const mid = Math.floor(freshDeck.length / 2);
    setDeck(freshDeck);
    setIndexA(0);
    setIndexB(mid);
    setTeamA({ question: freshDeck[0] ?? null, input: '', feedback: null, score: 0 });
    setTeamB({ question: freshDeck[mid] ?? freshDeck[0] ?? null, input: '', feedback: null, score: 0 });
    setTimeRemaining((settings.pullDistance || 5) * 60);
    setWinner(null);
    setIsDraw(false);
    setAttempts([]);
    setShowReport(false);
    setActivePull(null);
    setPhase(GamePhase.PLAYING);
  };

  const confetti = useMemo(() => {
    if (!winner) return [];
    const colors = ['#f43f5e', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7', '#14b8a6'];
    return Array.from({ length: 64 }, (_, id) => ({
      id,
      left: (id * 17) % 100,
      delay: (id % 8) * 0.2,
      duration: 2.2 + (id % 4) * 0.4,
      size: 7 + (id % 5),
      drift: ((id % 7) - 3) * 18,
      color: colors[id % colors.length],
    }));
  }, [winner]);

  const curriculumTitle = CURRICULA.find((c) => c.id === settings.curriculumId)?.title ?? 'General';
  const gradeLabel = GRADES.find((g) => g.id === settings.grade)?.label;
  const winnerName = winner === Team.TEAM_A ? settings.teamAName : settings.teamBName;

  const renderTeamCard = (team: Team, state: TeamState, name: string, isBlue: boolean) => {
    const isAiPanel = settings.opponent === 'computer' && team === Team.TEAM_B;
    const hasOptions = Boolean(state.question?.options && state.question.options.length > 0);
    const locked = Boolean(state.feedback) || isPaused || phase !== GamePhase.PLAYING || isAiPanel;

    return (
      <div className="bg-white rounded-[1.5rem] sm:rounded-[2rem] shadow-xl border border-slate-200 overflow-hidden flex flex-col min-h-[340px]">
        <div
          className={`${
            isBlue ? 'bg-[#0284c7]' : 'bg-red-600'
          } py-2 px-4 flex justify-between items-center shrink-0`}
        >
          <span className="text-white text-xs sm:text-sm font-black truncate uppercase tracking-tight">{name}</span>
          <div className="w-8 h-8 bg-white rounded-full flex items-center justify-center text-slate-800 font-black text-sm shadow">
            {state.score}
          </div>
        </div>

        <div className="p-4 flex-1 flex flex-col justify-between gap-3 text-center">
          <div className="flex-1 flex flex-col justify-center">
            {state.question?.topicLabel && (
              <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1">
                {state.question.topicLabel}
              </span>
            )}
            <p
              className={`text-lg sm:text-2xl font-black leading-snug ${
                isBlue ? 'text-[#0284c7]' : 'text-red-600'
              }`}
            >
              {state.question?.prompt}
            </p>
          </div>

          {hasOptions ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {state.question?.options?.map((opt) => {
                const isSelected = state.input === opt;
                let btnClass = 'bg-slate-50 border-slate-200 text-slate-700 hover:border-blue-400';
                if (state.feedback && isSelected) {
                  btnClass =
                    state.feedback.type === 'correct'
                      ? 'bg-green-50 border-green-500 text-green-700'
                      : 'bg-red-50 border-red-500 text-red-700';
                }
                return (
                  <button
                    key={opt}
                    type="button"
                    disabled={locked}
                    onClick={() => submitAnswer(team, opt)}
                    className={`p-3 rounded-xl border-2 font-bold text-xs sm:text-sm transition-all cursor-pointer disabled:cursor-default ${btnClass}`}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="space-y-2.5">
              <div
                className={`h-12 rounded-xl border-2 flex items-center justify-center font-black text-2xl transition-colors ${
                  state.feedback?.type === 'correct'
                    ? 'bg-green-50 border-green-500 text-green-600'
                    : state.feedback?.type === 'wrong'
                    ? 'bg-red-50 border-red-500 text-red-600'
                    : 'bg-slate-50 border-slate-200 text-slate-500'
                }`}
              >
                {state.feedback ? state.feedback.text : state.input || '0'}
              </div>
              {!isAiPanel && (
                <MathKeypad
                  value={state.input}
                  onChange={(val) =>
                    (team === Team.TEAM_A ? setTeamA : setTeamB)((s) => (s.feedback ? s : { ...s, input: val }))
                  }
                  onClear={() =>
                    (team === Team.TEAM_A ? setTeamA : setTeamB)((s) => (s.feedback ? s : { ...s, input: '' }))
                  }
                  onSubmit={() => submitAnswer(team)}
                  colorClass={isBlue ? 'bg-blue-600' : 'bg-red-600'}
                  disabled={locked}
                />
              )}
              {isAiPanel && (
                <p className="text-xs font-bold text-slate-400 uppercase tracking-widest py-4">
                  Computer is thinking...
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="relative flex-1 p-3 sm:p-5 overflow-y-auto flex flex-col justify-center">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 max-w-[1400px] w-full mx-auto items-stretch">
        {renderTeamCard(Team.TEAM_A, teamA, settings.teamAName, true)}
        <TugArenaVisual
          scoreA={teamA.score}
          scoreB={teamB.score}
          teamAName={settings.teamAName}
          teamBName={settings.teamBName}
          targetScore={settings.targetScore}
          timeRemaining={timeRemaining}
          isPaused={isPaused}
          activePull={activePull}
          teamAFeedback={teamA.feedback?.type ?? null}
          teamBFeedback={teamB.feedback?.type ?? null}
          winner={winner}
        />
        {renderTeamCard(Team.TEAM_B, teamB, settings.teamBName, false)}
      </div>

      {isPaused && phase === GamePhase.PLAYING && (
        <div className="absolute inset-0 z-40 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-8 text-center shadow-2xl max-w-xs w-full">
            <h3 className="text-xl font-black text-slate-800 uppercase mb-2">Match Paused</h3>
            <p className="text-xs text-slate-500 font-semibold">Click Play in the header to resume.</p>
          </div>
        </div>
      )}

      {phase === GamePhase.WIN && (
        <div className="fixed inset-0 z-[150] bg-slate-900/60 backdrop-blur-md flex items-center justify-center p-4">
          {winner && (
            <div className="pointer-events-none fixed inset-0 overflow-hidden">
              {confetti.map((c) => (
                <span
                  key={c.id}
                  className="absolute top-0 rounded-sm"
                  style={
                    {
                      left: `${c.left}%`,
                      width: `${c.size}px`,
                      height: `${Math.max(4, c.size * 0.5)}px`,
                      backgroundColor: c.color,
                      animation: `confetti-fall ${c.duration}s linear ${c.delay}s infinite`,
                      '--drift': `${c.drift}px`,
                    } as React.CSSProperties
                  }
                />
              ))}
            </div>
          )}

          <div className="relative z-10 bg-white p-8 md:p-10 rounded-[2.5rem] shadow-2xl flex flex-col items-center text-center max-w-sm w-full border-4 border-yellow-400">
            <Trophy size={40} className="text-yellow-400 mb-4 animate-bounce" />
            <h2 className="text-2xl font-black text-slate-800 mb-1 uppercase">
              {isDraw ? "It's a Draw!" : 'Victory!'}
            </h2>
            <p className="text-base font-bold text-blue-600 mb-6 uppercase">
              {isDraw ? `Both teams scored ${teamA.score} points` : `${winnerName} Wins!`}
            </p>
            <div className="flex flex-col gap-2.5 w-full">
              <button
                type="button"
                onClick={handleRetry}
                className="w-full py-3 bg-orange-500 text-white rounded-xl font-black uppercase shadow-lg hover:brightness-105 cursor-pointer"
              >
                Retry Match
              </button>
              <button
                type="button"
                onClick={() => setShowReport(true)}
                className="w-full py-3 bg-blue-600 text-white rounded-xl font-black uppercase shadow-lg hover:brightness-105 cursor-pointer"
              >
                View Report
              </button>
              <button
                type="button"
                onClick={onExit}
                className="w-full py-3 bg-slate-100 text-slate-700 rounded-xl font-black uppercase hover:bg-slate-200 cursor-pointer"
              >
                Back to Arena
              </button>
            </div>
          </div>
        </div>
      )}

      {showReport && (
        <MatchReportModal
          attempts={attempts}
          settings={settings}
          curriculumTitle={curriculumTitle}
          gradeLabel={gradeLabel}
          winnerName={winnerName}
          isDraw={isDraw}
          finalScoreA={teamA.score}
          finalScoreB={teamB.score}
          onClose={() => setShowReport(false)}
        />
      )}
    </div>
  );
}
