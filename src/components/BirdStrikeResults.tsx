import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { Award, Crosshair, Flame, Home, RotateCcw, ShieldAlert, Trophy, Users } from 'lucide-react';
import {
  BIRD_BATTLE_QUESTION_COUNT,
  computeBirdPlayerStats,
  getBirdBattleQuestions,
  getTeamBirdStats,
} from '../engine/birdBattleEngine';
import { TEAM_CONFIG } from '../engine/satMultiplayerEngine';
import { formatTimer } from '../engine/tugEngine';
import { audioService } from '../services/audioService';
import {
  finishPlayerSession,
  recordAssessmentResult,
  recordQuestionResponse,
} from '../services/sessionService';
import { animateBirdRig, buildStylizedBirdRig } from '../three/birdMesh';
import { disposeObject3D } from '../three/characterMesh';
import type { BirdBattleRoom, PlayerSession, SatTeamId } from '../types/game';

interface BirdStrikeResultsProps {
  room: BirdBattleRoom;
  session: PlayerSession;
  onPlayAgain: () => void;
  onReturnDashboard: () => void;
}

function VictoryBirdPreview({ winnerTeam }: { winnerTeam: SatTeamId | 'TIE' }) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      return;
    }

    const w = Math.max(120, host.clientWidth || 200);
    const h = Math.max(120, host.clientHeight || 200);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h);
    host.innerHTML = '';
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(36, w / h, 0.1, 50);
    cam.position.set(0, 0.9, 3.2);
    cam.lookAt(0, 0.15, 0);

    scene.add(new THREE.HemisphereLight(0xe0f2fe, 0x0f172a, 1.1));
    const dir = new THREE.DirectionalLight(0xffffff, 1.5);
    dir.position.set(2, 4, 3);
    scene.add(dir);

    const bird = buildStylizedBirdRig(winnerTeam === 'ORANGE' ? 'ORANGE' : 'BLUE');
    bird.root.position.y = 0.15;
    scene.add(bird.root);

    let rafId = 0;
    const clock = new THREE.Clock();
    const tick = () => {
      rafId = requestAnimationFrame(tick);
      const t = clock.getElapsedTime();
      bird.root.rotation.y = Math.sin(t * 1.4) * 0.45;
      animateBirdRig(bird, 'celebrate', t, 0, false);
      renderer.render(scene, cam);
    };
    tick();

    return () => {
      cancelAnimationFrame(rafId);
      disposeObject3D(scene);
      renderer.dispose();
    };
  }, [winnerTeam]);

  return <div ref={hostRef} className="w-full h-full min-h-[180px]" aria-label="Winner 3D Bird Celebration" />;
}

export function BirdStrikeResults({
  room,
  session,
  onPlayAgain,
  onReturnDashboard,
}: BirdStrikeResultsProps) {
  const winner = room.winnerTeam ?? 'TIE';
  const playerStats = computeBirdPlayerStats(
    room.participants,
    room.submissions,
    room.birds,
    room.launches
  );

  const blueBirds = getTeamBirdStats(room.birds, 'BLUE');
  const orangeBirds = getTeamBirdStats(room.birds, 'ORANGE');
  const blueDestruction = Math.max(0, Math.min(100, 100 - room.blueHealth));
  const orangeDestruction = Math.max(0, Math.min(100, 100 - room.orangeHealth));

  const completedQuestions = Math.min(
    BIRD_BATTLE_QUESTION_COUNT,
    Math.max(
      room.currentQuestionIndex + 1,
      new Set(room.submissions.map((s) => s.questionId)).size
    )
  );

  const durationSeconds =
    room.startedAt && room.finishedAt
      ? Math.max(1, Math.round((room.finishedAt - room.startedAt) / 1000))
      : 60;

  useEffect(() => {
    audioService.playVictory();
    const questions = getBirdBattleQuestions();
    const mySubs = room.submissions.filter((s) => s.playerId === session.playerId);
    const myCorrect = mySubs.filter((s) => s.isCorrect).length;
    const totalQ = questions.length;
    const acc = Math.round((myCorrect / Math.max(1, totalQ)) * 100);

    for (const s of mySubs) {
      recordQuestionResponse({
        questionId: s.questionId,
        sessionId: session.sessionId,
        selectedOption: s.selectedOption,
        selectedText: s.selectedText,
        correctOption: s.correctOption,
        correctText: s.correctText,
        isCorrect: s.isCorrect,
        submittedAt: s.submittedAt,
        timeSpentSeconds: Math.max(1, Math.round(s.responseTimeMs / 1000)),
      });
    }

    const me = room.participants.find((p) => p.playerId === session.playerId);
    const didWin = winner === 'TIE' || me?.teamId === winner;
    recordAssessmentResult({
      sessionId: session.sessionId,
      studentName: session.studentName,
      characterId: session.characterId ?? 'nova',
      assessmentName: `Bird Strike · SAT Battle (Room ${room.roomCode})`,
      totalQuestions: totalQ,
      correctAnswers: myCorrect,
      incorrectAnswers: Math.max(0, mySubs.length - myCorrect),
      totalScore: myCorrect * 100,
      maxScore: totalQ * 100,
      accuracy: acc,
      completionTimeSeconds: durationSeconds,
      achievementTitle:
        winner === 'TIE'
          ? 'Siege Co-Champions'
          : didWin
          ? 'Bird Strike Fortress Victor'
          : 'Fortress Defender',
      submittedAt: Date.now(),
      responses: [],
    });

    finishPlayerSession(session, 'completed');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="flex-1 overflow-y-auto bg-[#0b1120] text-white p-4 sm:p-8">
      <div className="max-w-6xl mx-auto space-y-6 pb-12">
        <div className="bg-slate-900/95 border border-slate-800 rounded-3xl p-6 sm:p-10 shadow-2xl grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-4 h-[210px] bg-slate-950/70 rounded-2xl border border-slate-800 flex flex-col items-center justify-center p-2">
            <VictoryBirdPreview winnerTeam={winner} />
          </div>

          <div className="lg:col-span-8 space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black uppercase tracking-widest">
                <Trophy size={13} />
                <span>
                  {room.endReason === 'destruction'
                    ? 'Fortress Eliminated · Siege Complete'
                    : '5-Question Siege Complete'}
                </span>
              </span>
              <span className="text-xs font-bold text-cyan-300 uppercase tracking-wider">
                Room {room.roomCode} · Questions {completedQuestions}/{BIRD_BATTLE_QUESTION_COUNT} ·{' '}
                {formatTimer(durationSeconds)}
              </span>
            </div>

            <div>
              <h2 className="text-2xl sm:text-4xl font-black uppercase tracking-tight">
                {winner === 'TIE'
                  ? 'Siege Draw — Equal Fortress Standing!'
                  : `${TEAM_CONFIG[winner].name} Wins!`}
              </h2>
              {room.eliminatedTeam && (
                <p className="mt-1 inline-flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-rose-300">
                  <ShieldAlert size={14} />
                  <span>
                    Eliminated Team:{' '}
                    {room.eliminatedTeam === 'BOTH'
                      ? 'Both Fortresses Destroyed'
                      : TEAM_CONFIG[room.eliminatedTeam].name}
                  </span>
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {(['BLUE', 'ORANGE'] as const).map((tid) => {
                const isBlue = tid === 'BLUE';
                const health = isBlue ? room.blueHealth : room.orangeHealth;
                const destruction = isBlue ? blueDestruction : orangeDestruction;
                const birdStats = isBlue ? blueBirds : orangeBirds;
                const isElim = room.eliminatedTeam === tid || room.eliminatedTeam === 'BOTH';
                return (
                  <div
                    key={tid}
                    className={`rounded-2xl p-4 border ${
                      isBlue
                        ? 'bg-blue-950/35 border-blue-500/40'
                        : 'bg-orange-950/30 border-orange-500/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span
                        className={`text-[10px] font-black uppercase tracking-widest ${
                          isBlue ? 'text-cyan-300' : 'text-orange-300'
                        }`}
                      >
                        {isBlue ? 'TEAM BLUE BUILDING' : 'TEAM ORANGE BUILDING'}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${
                          isElim
                            ? 'bg-rose-500/25 text-rose-300'
                            : winner === tid
                            ? 'bg-emerald-500/25 text-emerald-300'
                            : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {isElim ? 'ELIMINATED' : winner === tid ? 'SURVIVING VICTOR' : 'SURVIVED'}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs text-slate-300 mt-2">
                      <div>
                        Remaining Health: <strong className="text-white">{health}%</strong>
                      </div>
                      <div>
                        Destroyed: <strong className="text-amber-300">{destruction}%</strong>
                      </div>
                      <div>
                        Birds Unlocked: <strong className="text-white">{birdStats.unlocked}</strong>
                      </div>
                      <div>
                        Birds Launched: <strong className="text-white">{birdStats.launched}</strong>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap gap-3 pt-1">
              <button
                type="button"
                onClick={onPlayAgain}
                className="px-6 py-3.5 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 text-slate-950 font-black text-xs uppercase tracking-widest flex items-center gap-2 shadow-lg cursor-pointer"
              >
                <RotateCcw size={15} />
                <span>New Siege Room</span>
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

        {/* Individual Student Participation & Accuracy */}
        <div className="bg-slate-900/95 border border-slate-800 rounded-3xl p-6 shadow-xl">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-black uppercase tracking-tight flex items-center gap-2">
              <Users size={18} className="text-amber-400" />
              <span>Student SAT Accuracy & Bird Launch Participation</span>
            </h3>
            <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 flex items-center gap-1.5">
              <Award size={13} className="text-cyan-400" /> {playerStats.length} Participants
            </span>
          </div>
          <div className="overflow-x-auto rounded-2xl border border-slate-800">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-slate-950 text-slate-400 uppercase font-black text-[11px]">
                <tr>
                  <th className="p-3">#</th>
                  <th className="p-3">Student</th>
                  <th className="p-3">Team</th>
                  <th className="p-3">SAT Accuracy</th>
                  <th className="p-3">Birds Unlocked</th>
                  <th className="p-3">Birds Launched</th>
                  <th className="p-3">Damage Dealt</th>
                </tr>
              </thead>
              <tbody>
                {playerStats.map((ps, idx) => {
                  const isBlue = ps.teamId === 'BLUE';
                  return (
                    <tr key={ps.playerId} className="border-t border-slate-800 bg-slate-900/50">
                      <td className="p-3 font-black text-slate-400">#{idx + 1}</td>
                      <td className="p-3 font-bold text-white">
                        {ps.studentName} {ps.playerId === session.playerId ? '(You)' : ''}
                      </td>
                      <td className="p-3">
                        <span
                          className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase ${
                            isBlue
                              ? 'bg-blue-500/20 text-cyan-300'
                              : 'bg-orange-500/20 text-orange-300'
                          }`}
                        >
                          {TEAM_CONFIG[ps.teamId].shortName}
                        </span>
                      </td>
                      <td className="p-3 font-bold text-emerald-400">
                        {ps.accuracyPercent}% ({ps.correctCount}/{ps.correctCount + ps.incorrectCount})
                      </td>
                      <td className="p-3 font-bold text-amber-300 inline-flex items-center gap-1">
                        <Crosshair size={13} /> {ps.birdsUnlocked}
                      </td>
                      <td className="p-3 font-bold text-cyan-300">{ps.birdsLaunched}</td>
                      <td className="p-3 font-black text-orange-300">
                        <span className="inline-flex items-center gap-1">
                          <Flame size={13} /> {ps.damageDealt}%
                        </span>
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

