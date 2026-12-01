import { useEffect } from 'react';
import { Award, CheckCircle2, Home, RotateCcw, Trophy, Users, XCircle } from 'lucide-react';
import { CHARACTERS } from '../data/characters';
import { SAT_ASSESSMENT_NAME } from '../engine/satEngine';
import { getActiveSatQuestions } from '../services/questionBankService';
import {
  computeAllPlayerStandings,
  computeTeamStanding,
  determineWinningTeam,
  TEAM_CONFIG,
} from '../engine/satMultiplayerEngine';
import { formatTimer } from '../engine/tugEngine';
import {
  finishPlayerSession,
  recordAssessmentResult,
  recordQuestionResponse,
} from '../services/sessionService';
import { PlayerSession, SatBattleRoom } from '../types/game';
import { Character3DCanvas } from './Character3DCanvas';

interface SatTeamResultsProps {
  room: SatBattleRoom;
  session: PlayerSession;
  onPlayAgain: () => void;
  onReturnDashboard: () => void;
}

export function SatTeamResults({
  room,
  session,
  onPlayAgain,
  onReturnDashboard,
}: SatTeamResultsProps) {
  const activeQuestions = getActiveSatQuestions('sat_challenge');
  const totalQuestionsCount = Math.max(
    1,
    room.totalQuestions ?? activeQuestions.length
  );
  const displayQuestions = activeQuestions.slice(0, totalQuestionsCount);
  const computedBlue = computeTeamStanding('BLUE', room.participants, room.submissions, totalQuestionsCount);
  const computedOrange = computeTeamStanding('ORANGE', room.participants, room.submissions, totalQuestionsCount);
  const blueStanding = {
    ...computedBlue,
    normalizedScore: typeof room.blueScore === 'number' ? room.blueScore : computedBlue.normalizedScore,
    energyPercent: typeof room.blueEnergy === 'number' ? room.blueEnergy : computedBlue.energyPercent,
  };
  const orangeStanding = {
    ...computedOrange,
    normalizedScore: typeof room.orangeScore === 'number' ? room.orangeScore : computedOrange.normalizedScore,
    energyPercent: typeof room.orangeEnergy === 'number' ? room.orangeEnergy : computedOrange.energyPercent,
  };
  const winner = room.winnerTeam ?? determineWinningTeam(blueStanding, orangeStanding);
  const playerStandings = computeAllPlayerStandings(room.participants, room.submissions);
  const mySubmissions = room.submissions.filter((s) => s.playerId === session.playerId);
  const myAttemptedCount = new Set(mySubmissions.map((s) => s.questionId)).size;
  const myCorrectCount = mySubmissions.filter((s) => s.isCorrect).length;
  const myIncorrectCount = Math.max(0, myAttemptedCount - myCorrectCount);
  const myTotalScore = mySubmissions.reduce((sum, s) => sum + (s.pointsAwarded || 0), 0);

  const completionSeconds =
    room.startedAt && room.finishedAt
      ? Math.max(1, Math.round((room.finishedAt - room.startedAt) / 1000))
      : 60;

  useEffect(() => {
    if (session.status === 'completed') return;
    const myCorrect = mySubmissions.filter((s) => s.isCorrect).length;
    const myTotal = totalQuestionsCount;
    const myPoints = mySubmissions.reduce((sum, s) => sum + (s.pointsAwarded || 0), 0);
    const maxPoints =
      displayQuestions.reduce((sum, q) => sum + (q.points ?? 100), 0) || myTotal * 100;
    const accuracy = Math.round((myCorrect / myTotal) * 100);

    for (const sub of mySubmissions) {
      recordQuestionResponse({
        questionId: sub.questionId,
        sessionId: session.sessionId,
        selectedOption: sub.selectedOption,
        selectedText: sub.selectedText,
        correctOption: sub.correctOption,
        correctText: sub.correctText,
        isCorrect: sub.isCorrect,
        submittedAt: sub.submittedAt,
        timeSpentSeconds: Math.max(1, Math.round(sub.responseTimeMs / 1000)),
      });
    }

    recordAssessmentResult({
      sessionId: session.sessionId,
      studentName: session.studentName,
      characterId: session.characterId ?? 'nova',
      assessmentName: `${room.assessmentName || SAT_ASSESSMENT_NAME} (Skybound Room ${room.roomCode})`,
      totalQuestions: myTotal,
      correctAnswers: myCorrect,
      incorrectAnswers: myTotal - myCorrect,
      totalScore: myPoints,
      maxScore: maxPoints,
      accuracy,
      completionTimeSeconds: completionSeconds,
      achievementTitle:
        winner === 'TIE'
          ? 'Co-Champions'
          : mySubmissions[0]?.teamId === winner
          ? 'Skybound Team Champion'
          : 'Skybound Arena Contender',
      submittedAt: Date.now(),
      responses: [],
    });

    finishPlayerSession(session, 'completed');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const winningTeamCfg = winner === 'TIE' ? null : TEAM_CONFIG[winner];
  const winnerStanding = winner === 'ORANGE' ? orangeStanding : blueStanding;
  const runnerStanding = winner === 'ORANGE' ? blueStanding : orangeStanding;

  const meStanding = playerStandings.find((p) => p.playerId === session.playerId);
  const didIWin = winner === 'TIE' || meStanding?.teamId === winner;

  return (
    <div className="flex-1 overflow-y-auto bg-[#0b1120] text-white p-4 sm:p-8">
      <div className="max-w-6xl mx-auto space-y-6 pb-12">
        {/* Championship Hero Banner */}
        <div className="bg-slate-900/95 border border-slate-800 rounded-3xl p-6 sm:p-10 shadow-2xl grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-4 h-[230px] flex items-center justify-center gap-2 bg-slate-950/60 rounded-2xl border border-slate-800 p-2">
            <div className="w-1/2 h-full">
              <Character3DCanvas
                characterId={session.characterId ?? 'nova'}
                variant="player"
                animationState={didIWin ? 'victory' : 'celebrate'}
              />
            </div>
            <div className="w-1/2 h-full">
              <Character3DCanvas
                characterId={session.characterId ?? 'nova'}
                variant="victory"
                animationState="victory"
              />
            </div>
          </div>

          <div className="lg:col-span-8 space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black uppercase tracking-widest">
                <Trophy size={13} />
                <span>Skybound Championship Complete</span>
              </span>
              <span className="text-xs font-bold text-cyan-300 uppercase tracking-wider">
                Room {room.roomCode} · Time {formatTimer(completionSeconds)}
              </span>
            </div>

            <div>
              <h2 className="text-2xl sm:text-4xl font-black uppercase tracking-tight">
                {winner === 'TIE'
                  ? "Dead Heat — Both Teams Tied!"
                  : `${winningTeamCfg?.name} Win!`}
              </h2>
              <p className="text-xs sm:text-sm text-slate-300 font-semibold mt-1">
                {didIWin
                  ? 'Outstanding teamwork! Your Skybound Energy Race squad conquered the Championship Arena.'
                  : 'Great effort! Every challenge solved powered your team forward—review your answers and race again!'}
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 pt-1">
              <div className="rounded-xl bg-slate-950/70 border border-slate-800 px-3 py-2">
                <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Questions</p>
                <p className="text-sm font-black text-white">{totalQuestionsCount}</p>
              </div>
              <div className="rounded-xl bg-slate-950/70 border border-slate-800 px-3 py-2">
                <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Attempted</p>
                <p className="text-sm font-black text-cyan-300">
                  {myAttemptedCount}/{totalQuestionsCount}
                </p>
              </div>
              <div className="rounded-xl bg-slate-950/70 border border-slate-800 px-3 py-2">
                <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Correct</p>
                <p className="text-sm font-black text-emerald-400">{myCorrectCount}</p>
              </div>
              <div className="rounded-xl bg-slate-950/70 border border-slate-800 px-3 py-2">
                <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Incorrect</p>
                <p className="text-sm font-black text-rose-400">{myIncorrectCount}</p>
              </div>
              <div className="rounded-xl bg-slate-950/70 border border-slate-800 px-3 py-2">
                <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Your Score</p>
                <p className="text-sm font-black text-amber-300">{myTotalScore} pts</p>
              </div>
              <div className="rounded-xl bg-emerald-950/40 border border-emerald-500/40 px-3 py-2">
                <p className="text-[9px] font-black uppercase tracking-widest text-emerald-300">Status</p>
                <p className="text-sm font-black text-white uppercase">Completed</p>
              </div>
            </div>

            {/* Winning & Runner-up Team Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              {[winnerStanding, runnerStanding].map((team, idx) => {
                const isBlue = team.teamId === 'BLUE';
                const isChamp = winner !== 'TIE' && idx === 0;
                return (
                  <div
                    key={team.teamId}
                    className={`rounded-2xl p-4 border ${
                      isBlue
                        ? 'bg-blue-950/40 border-blue-500/40'
                        : 'bg-orange-950/30 border-orange-500/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span
                        className={`text-[10px] font-black uppercase tracking-widest ${
                          isBlue ? 'text-cyan-300' : 'text-orange-300'
                        }`}
                      >
                        {isChamp ? '1st Place · Winner' : winner === 'TIE' ? 'Co-Leader' : 'Runner-Up'}
                      </span>
                      <span className="text-xs font-black text-white">
                        {team.normalizedScore} pts
                      </span>
                    </div>
                    <p className="font-black text-sm uppercase">{team.teamName}</p>
                    <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-300">
                      <span>Energy: <strong className="text-white">{team.energyPercent}%</strong></span>
                      <span>Accuracy: <strong className="text-white">{team.accuracyPercent}%</strong></span>
                      <span>Players: <strong className="text-white">{team.memberCount}</strong></span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="button"
                onClick={onPlayAgain}
                className="px-6 py-3.5 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 text-white font-black text-xs uppercase tracking-widest flex items-center gap-2 shadow-lg cursor-pointer"
              >
                <RotateCcw size={15} />
                <span>New Multiplayer Room</span>
              </button>
              <button
                type="button"
                onClick={onReturnDashboard}
                className="px-6 py-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-black text-xs uppercase tracking-widest flex items-center gap-2 cursor-pointer"
              >
                <Home size={15} />
                <span>Return to Dashboard</span>
              </button>
            </div>
          </div>
        </div>

        {/* Individual Student Standings */}
        <div className="bg-slate-900/95 border border-slate-800 rounded-3xl p-6 shadow-xl">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-black uppercase tracking-tight flex items-center gap-2">
              <Users size={18} className="text-cyan-400" />
              <span>Individual Student Standings</span>
            </h3>
            <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">
              {playerStandings.length} Participants
            </span>
          </div>
          <div className="overflow-x-auto rounded-2xl border border-slate-800">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-slate-950 text-slate-400 uppercase font-black text-[11px]">
                <tr>
                  <th className="p-3">#</th>
                  <th className="p-3">Student</th>
                  <th className="p-3">Team</th>
                  <th className="p-3">Score</th>
                  <th className="p-3">Correct</th>
                  <th className="p-3">Incorrect</th>
                  <th className="p-3">Accuracy</th>
                </tr>
              </thead>
              <tbody>
                {playerStandings.map((ps, idx) => {
                  const char = CHARACTERS.find((c) => c.id === ps.characterId) ?? CHARACTERS[0];
                  const isBlue = ps.teamId === 'BLUE';
                  return (
                    <tr key={ps.playerId} className="border-t border-slate-800 bg-slate-900/50">
                      <td className="p-3 font-black text-slate-400">#{idx + 1}</td>
                      <td className="p-3 font-bold text-white">
                        {ps.studentName} {ps.playerId === session.playerId ? '(You)' : ''}
                        <span className="block text-[10px] text-slate-400 font-semibold">{char.name}</span>
                      </td>
                      <td className="p-3">
                        <span
                          className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase ${
                            isBlue ? 'bg-blue-500/20 text-cyan-300' : 'bg-orange-500/20 text-orange-300'
                          }`}
                        >
                          {TEAM_CONFIG[ps.teamId].shortName}
                        </span>
                      </td>
                      <td className="p-3 font-black text-amber-300">{ps.totalScore}</td>
                      <td className="p-3 font-bold text-emerald-400">{ps.correctCount}</td>
                      <td className="p-3 font-bold text-rose-400">{ps.incorrectCount}</td>
                      <td className="p-3 font-bold text-cyan-300">{ps.accuracyPercent}%</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Question-Wise Review for Current Student */}
        <div className="bg-slate-900/95 border border-slate-800 rounded-3xl p-6 shadow-xl">
          <h3 className="text-base font-black uppercase tracking-tight mb-4 flex items-center gap-2">
            <Award size={18} className="text-amber-400" />
            <span>Your Question-Wise Review ({session.studentName})</span>
          </h3>
          <div className="overflow-x-auto rounded-2xl border border-slate-800">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-slate-950 text-slate-400 uppercase font-black text-[11px]">
                <tr>
                  <th className="p-3">#</th>
                  <th className="p-3">SAT Question</th>
                  <th className="p-3">Your Answer</th>
                  <th className="p-3">Verified Answer</th>
                  <th className="p-3">Result</th>
                </tr>
              </thead>
              <tbody>
                {displayQuestions.map((q, idx) => {
                  const sub = mySubmissions.find((s) => s.questionId === q.id);
                  return (
                    <tr key={q.id} className="border-t border-slate-800">
                      <td className="p-3 font-black text-slate-400">{idx + 1}</td>
                      <td className="p-3 font-semibold text-slate-200 min-w-[230px]">{q.question}</td>
                      <td className="p-3 text-slate-300 font-bold">
                        {sub ? `${sub.selectedOption}) ${sub.selectedText}` : 'Unanswered'}
                      </td>
                      <td className="p-3 text-emerald-300 font-bold">
                        {sub ? `${sub.correctOption}) ${sub.correctText}` : '—'}
                      </td>
                      <td className="p-3">
                        {sub?.isCorrect ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-300 font-black text-xs">
                            <CheckCircle2 size={13} /> +{sub.pointsAwarded ?? q.points ?? 100}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-500/20 text-rose-300 font-black text-xs">
                            <XCircle size={13} /> 0
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

