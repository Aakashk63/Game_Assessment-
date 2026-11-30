import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Copy, Globe, Play, Trophy, Users } from 'lucide-react';
import { CURRICULA } from '../data/curricula';
import {
  buildQuestionDeck,
  DEFAULT_TUG_SETTINGS,
  validateAnswer,
} from '../engine/tugEngine';
import { audioService } from '../services/audioService';
import { apiService } from '../services/apiService';
import { getOrCreateOnlinePlayerId, roomService } from '../services/roomService';
import { MultiplayerRoom, Team, TugSettings } from '../types/game';
import { MatchReportModal } from './MatchReportModal';
import { TugArenaVisual } from './TugArenaVisual';

interface OnlineTugGameProps {
  registeredName: string;
  onBack: () => void;
}

export function OnlineTugGame({ registeredName, onBack }: OnlineTugGameProps) {
  const playerId = useMemo(() => getOrCreateOnlinePlayerId(), []);
  const [mode, setMode] = useState<'menu' | 'room'>('menu');
  const [playerName, setPlayerName] = useState(registeredName || 'Player 1');
  const [joinCode, setJoinCode] = useState('');
  const [settings, setSettings] = useState<TugSettings>({ ...DEFAULT_TUG_SETTINGS, teamAName: 'Host', teamBName: 'Guest' });
  const [room, setRoom] = useState<MultiplayerRoom | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [input, setInput] = useState('');
  const [feedback, setFeedback] = useState<'correct' | 'wrong' | null>(null);
  const [copied, setCopied] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const recordedMatchRef = useRef<string | null>(null);

  const myTeam: Team | null = useMemo(() => {
    if (!room) return null;
    if (room.host_player_id === playerId) return Team.TEAM_A;
    if (room.guest_player_id === playerId) return Team.TEAM_B;
    return null;
  }, [room, playerId]);

  useEffect(() => {
    if (!room?.room_code) return;
    const unsub = roomService.subscribeRoom(room.room_code, (updated) => {
      setRoom(updated);
    });
    return unsub;
  }, [room?.room_code]);

  useEffect(() => {
    if (!room || room.status !== 'finished' || !myTeam) return;
    const matchKey = `${room.room_code}:${playerId}`;
    if (recordedMatchRef.current === matchKey) return;
    recordedMatchRef.current = matchKey;
    const myScore = myTeam === Team.TEAM_A ? room.score_a : room.score_b;
    void apiService.recordGameScore({
      gameId: 'online_tug',
      playerId,
      studentName: playerName || 'Player',
      teamId: myTeam === Team.TEAM_A ? 'BLUE' : 'ORANGE',
      score: myScore * 100,
      correctCount: myScore,
      won: room.winner === myTeam,
      details: { roomCode: room.room_code },
      idempotencyKey: `tug_score:${room.room_code}:${playerId}`,
    });
  }, [room, myTeam, playerId, playerName]);

  const handleCreate = async () => {
    setLoading(true);
    setError(null);
    try {
      const created = await roomService.createRoom(playerId, playerName, {
        ...settings,
        teamAName: playerName.trim() || 'Player 1',
      });
      setRoom(created);
      setMode('room');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to create room.');
    } finally {
      setLoading(false);
    }
  };

  const handleJoin = async () => {
    const code = joinCode.trim();
    if (code.length !== 6) {
      setError('Enter a valid 6-digit room code.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const joined = await roomService.joinRoom(code, playerId, playerName || 'Player 2');
      setRoom(joined);
      setMode('room');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to join room.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (answerVal?: string) => {
    if (!room || room.status !== 'playing' || !myTeam || feedback) return;
    const currentQ = myTeam === Team.TEAM_A ? room.current_question_a : room.current_question_b;
    const submitted = (answerVal ?? input).trim();
    if (!currentQ || !submitted) return;

    const isCorrect = validateAnswer(currentQ, submitted);
    if (isCorrect) audioService.playCorrect();
    else audioService.playWrong();
    setFeedback(isCorrect ? 'correct' : 'wrong');

    const nextDeck = buildQuestionDeck(room.settings, 10);
    const nextQ = nextDeck[0] ?? currentQ;
    const updated = await roomService.recordAttempt(
      room.room_code,
      myTeam,
      {
        id: `${Date.now()}-${myTeam}`,
        team: myTeam,
        teamName: myTeam === Team.TEAM_A ? room.host_name : room.guest_name || 'Player 2',
        question: currentQ.prompt || '',
        selectedAnswer: submitted,
        correctAnswer: String(currentQ.answer),
        isCorrect,
        topicId: currentQ.topicId,
        topicLabel: currentQ.topicLabel,
        options: currentQ.options,
        answeredAt: Date.now(),
      },
      nextQ,
      room.settings.targetScore || 5
    );

    if (updated) {
      setRoom(updated);
      void apiService.recordQuestionAnswer({
        gameId: 'online_tug',
        playerId,
        studentName: playerName || 'Player',
        teamId: myTeam === Team.TEAM_A ? 'BLUE' : 'ORANGE',
        questionId: currentQ.topicId || 1,
        questionText: currentQ.prompt || '',
        selectedOption: submitted,
        selectedText: submitted,
        correctOption: String(currentQ.answer),
        isCorrect,
        pointsAwarded: isCorrect ? 100 : 0,
        idempotencyKey: `tug_ans:${updated.room_code}:${playerId}:${updated.attempts?.length ?? Date.now()}`,
      });
    }
    window.setTimeout(() => {
      setFeedback(null);
      setInput('');
    }, 650);
  };

  if (mode === 'menu') {
    return (
      <div className="p-4 sm:p-8 max-w-4xl mx-auto flex items-center justify-center min-h-full">
        <div className="bg-white rounded-[2rem] sm:rounded-[3rem] p-6 sm:p-10 shadow-2xl border border-slate-100 w-full space-y-6">
          <button
            type="button"
            onClick={onBack}
            className="flex items-center gap-2 text-slate-400 hover:text-sky-600 font-black text-xs uppercase tracking-[0.25em] cursor-pointer"
          >
            <ArrowLeft size={16} />
            <span>Dashboard</span>
          </button>

          <div className="text-center">
            <div className="w-14 h-14 bg-sky-50 text-sky-600 rounded-2xl flex items-center justify-center mx-auto mb-3">
              <Globe size={28} />
            </div>
            <h2 className="text-2xl sm:text-3xl font-black text-slate-800 uppercase tracking-tight">
              Online Tug Arena
            </h2>
            <p className="text-xs text-slate-400 font-bold uppercase tracking-widest mt-1">
              {roomService.isCloudEnabled()
                ? 'Supabase Realtime Sync Active'
                : 'Local Multi-Tab Sync Mode (Add Supabase env for cross-device play)'}
            </p>
          </div>

          <div className="max-w-md mx-auto">
            <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1.5">
              Your Display Name
            </label>
            <input
              type="text"
              value={playerName}
              onChange={(e) => setPlayerName(e.target.value)}
              placeholder="Enter your name"
              className="w-full px-4 py-3 rounded-xl bg-slate-50 border-2 border-slate-200 font-bold text-slate-800 focus:outline-none focus:border-sky-500"
            />
          </div>

          {error && <p className="text-center text-xs font-bold text-red-500">{error}</p>}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="p-5 rounded-2xl bg-sky-50/50 border-2 border-sky-100 space-y-4">
              <h3 className="font-black text-slate-800 uppercase text-sm flex items-center gap-2">
                <Play size={16} className="text-sky-600" /> Create Battle Room
              </h3>
              <div className="grid grid-cols-2 gap-2">
                <select
                  aria-label="Select subject"
                  value={settings.subject}
                  onChange={(e) =>
                    setSettings((s) => ({
                      ...s,
                      subject: e.target.value as TugSettings['subject'],
                      actions:
                        e.target.value === 'math'
                          ? ['addition']
                          : e.target.value === 'english'
                          ? ['vocabulary']
                          : e.target.value === 'science'
                          ? ['biology']
                          : ['yoruba'],
                    }))
                  }
                  className="p-2.5 rounded-xl border border-slate-200 bg-white text-xs font-bold"
                >
                  <option value="math">Mathematics</option>
                  <option value="english">English</option>
                  <option value="science">Science</option>
                  <option value="motherTongue">Mother Tongue</option>
                </select>
                <select
                  aria-label="Select difficulty"
                  value={settings.difficulty}
                  onChange={(e) => setSettings((s) => ({ ...s, difficulty: e.target.value as TugSettings['difficulty'] }))}
                  className="p-2.5 rounded-xl border border-slate-200 bg-white text-xs font-bold"
                >
                  <option value="easy">Easy</option>
                  <option value="medium">Medium</option>
                  <option value="difficult">Difficult</option>
                </select>
              </div>
              <button
                type="button"
                disabled={loading}
                onClick={handleCreate}
                className="w-full py-3.5 bg-sky-600 text-white rounded-xl font-black uppercase text-xs tracking-widest shadow-lg hover:brightness-105 cursor-pointer"
              >
                {loading ? 'Creating...' : 'Create Room'}
              </button>
            </div>

            <div className="p-5 rounded-2xl bg-slate-50 border-2 border-slate-200 space-y-4">
              <h3 className="font-black text-slate-800 uppercase text-sm flex items-center gap-2">
                <Users size={16} className="text-emerald-600" /> Join with Room Code
              </h3>
              <input
                type="text"
                inputMode="numeric"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="6-digit room code"
                className="w-full px-4 py-2.5 rounded-xl bg-white border border-slate-200 text-center font-black tracking-[0.25em] text-lg"
              />
              <button
                type="button"
                disabled={loading}
                onClick={handleJoin}
                className="w-full py-3.5 bg-emerald-500 text-white rounded-xl font-black uppercase text-xs tracking-widest shadow-lg hover:brightness-105 cursor-pointer"
              >
                {loading ? 'Joining...' : 'Join Room'}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!room) return null;

  const myQuestion = myTeam === Team.TEAM_A ? room.current_question_a : room.current_question_b;
  const targetScore = room.settings?.targetScore || 5;

  return (
    <div className="flex-1 p-4 sm:p-6 overflow-y-auto flex flex-col items-center justify-center gap-5">
      <div className="w-full max-w-4xl bg-white rounded-[2rem] shadow-xl border border-slate-100 p-5 sm:p-8 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              setMode('menu');
              setRoom(null);
            }}
            className="flex items-center gap-2 text-slate-400 hover:text-sky-600 font-black text-xs uppercase tracking-widest cursor-pointer"
          >
            <ArrowLeft size={16} />
            <span>Leave Room</span>
          </button>

          <div className="flex items-center gap-2 bg-sky-50 border border-sky-200 px-4 py-2 rounded-full">
            <span className="text-[10px] font-black uppercase tracking-widest text-sky-700">
              Room Code: {room.room_code}
            </span>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(room.room_code);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
              aria-label="Copy room code"
              className="text-sky-600 hover:text-sky-800 cursor-pointer"
            >
              <Copy size={14} />
            </button>
            {copied && <span className="text-[10px] font-bold text-emerald-600">Copied!</span>}
          </div>
        </div>

        <TugArenaVisual
          scoreA={room.score_a}
          scoreB={room.score_b}
          teamAName={room.host_name}
          teamBName={room.guest_name || 'Waiting...'}
          targetScore={targetScore}
          timeRemaining={300}
          isPaused={room.status !== 'playing'}
          activePull={null}
        />

        {room.status === 'waiting' && (
          <div className="text-center py-6 bg-slate-50 rounded-2xl border border-slate-200">
            <p className="text-sm font-black text-slate-700 uppercase">Waiting for Opponent to Join...</p>
            <p className="text-xs text-slate-500 mt-1">
              Share code <span className="font-black text-sky-600">{room.room_code}</span> with another player or open a second tab.
            </p>
          </div>
        )}

        {room.status === 'playing' && myQuestion && (
          <div className="p-5 bg-slate-50 rounded-2xl border border-slate-200 text-center space-y-4">
            <p className="text-xl sm:text-2xl font-black text-slate-800">{myQuestion.prompt}</p>
            {myQuestion.options ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-w-lg mx-auto">
                {myQuestion.options.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    disabled={!!feedback}
                    onClick={() => handleSubmit(opt)}
                    className="p-3 rounded-xl bg-white border-2 border-slate-200 hover:border-sky-500 font-bold text-sm cursor-pointer"
                  >
                    {opt}
                  </button>
                ))}
              </div>
            ) : (
              <div className="flex gap-2 max-w-xs mx-auto">
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSubmit()}
                  placeholder="Answer"
                  className="flex-1 px-4 py-2.5 rounded-xl border-2 border-slate-200 bg-white text-center font-black text-lg"
                />
                <button
                  type="button"
                  onClick={() => handleSubmit()}
                  className="px-5 py-2.5 bg-sky-600 text-white rounded-xl font-black uppercase text-xs cursor-pointer"
                >
                  Submit
                </button>
              </div>
            )}
            {feedback && (
              <p className={`text-xs font-black uppercase ${feedback === 'correct' ? 'text-green-600' : 'text-red-600'}`}>
                {feedback === 'correct' ? 'Great! Pulling the rope!' : 'Wrong answer!'}
              </p>
            )}
          </div>
        )}

        {room.status === 'finished' && (
          <div className="text-center p-6 bg-amber-50 rounded-2xl border-2 border-amber-200 space-y-3">
            <Trophy size={32} className="text-amber-500 mx-auto" />
            <h3 className="text-xl font-black text-slate-800 uppercase">
              {room.winner === 'DRAW'
                ? "It's a Draw!"
                : `${room.winner === 'TEAM_A' ? room.host_name : room.guest_name} Wins!`}
            </h3>
            <button
              type="button"
              onClick={() => setShowReport(true)}
              className="px-6 py-2.5 bg-blue-600 text-white rounded-xl font-black uppercase text-xs cursor-pointer"
            >
              View Match Report
            </button>
          </div>
        )}
      </div>

      {showReport && (
        <MatchReportModal
          attempts={room.attempts}
          settings={{ ...room.settings, teamAName: room.host_name, teamBName: room.guest_name || 'Guest' }}
          curriculumTitle={CURRICULA.find((c) => c.id === room.settings.curriculumId)?.title ?? 'General'}
          winnerName={room.winner === 'TEAM_A' ? room.host_name : room.guest_name || 'Guest'}
          isDraw={room.winner === 'DRAW'}
          finalScoreA={room.score_a}
          finalScoreB={room.score_b}
          onClose={() => setShowReport(false)}
        />
      )}
    </div>
  );
}

