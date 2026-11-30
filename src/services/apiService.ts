import type { GameId, SatOptionLetter, SatQuestion, SatTeamId } from '../types/game.ts';
import {
  setStoredCustomQuestionBank,
  type QuestionBankGameId,
  type StoredQuestionBank,
} from './questionBankService.ts';
import { supabase } from './roomService.ts';

export interface ScoreRecordPayload {
  gameId: GameId;
  playerId: string;
  studentName: string;
  teamId?: SatTeamId;
  score: number;
  maxScore?: number;
  correctCount?: number;
  totalQuestions?: number;
  won?: boolean;
  details?: Record<string, unknown>;
}

export interface AnswerRecordPayload {
  gameId: GameId;
  playerId: string;
  studentName: string;
  teamId?: SatTeamId;
  questionId: number | string;
  questionText: string;
  selectedOption: string;
  selectedText: string;
  correctOption: string;
  correctText?: string;
  isCorrect: boolean;
  pointsAwarded: number;
}

export interface AdminMemberSummary {
  key: string;
  studentName: string;
  playerId: string;
  highestScore: number;
  totalPoints: number;
  gamesPlayed: number;
  correctAnswers: number;
  totalAnswers: number;
  byGame: Record<string, { highScore: number; plays: number; lastScore: number }>;
}

export interface AdminScoreEntry extends ScoreRecordPayload {
  id: string;
  recordedAt: number;
}

export interface AdminAnswerEntry extends AnswerRecordPayload {
  id: string;
  submittedAt: number;
}

export interface AdminOverviewData {
  storage?: 'supabase' | 'local';
  members: AdminMemberSummary[];
  scores: AdminScoreEntry[];
  answers: AdminAnswerEntry[];
  topByGame: Record<string, AdminScoreEntry | null>;
  customQuestions: {
    sat_challenge: (StoredQuestionBank & { count: number }) | null;
    bird_strike: (StoredQuestionBank & { count: number }) | null;
  };
}

const ADMIN_SYNC_CHANNEL = 'edugames_admin_realtime';

function notifyRealtimeSubscribers() {
  if (typeof BroadcastChannel !== 'undefined') {
    const bc = new BroadcastChannel(ADMIN_SYNC_CHANNEL);
    bc.postMessage({ type: 'refresh', at: Date.now() });
    bc.close();
  }
}

export const apiService = {
  async recordGameScore(payload: ScoreRecordPayload): Promise<void> {
    try {
      if (supabase) {
        const { error } = await supabase.from('game_scores').insert({
          game_id: payload.gameId,
          player_id: payload.playerId,
          student_name: payload.studentName,
          team_id: payload.teamId ?? null,
          score: payload.score,
          max_score: payload.maxScore ?? null,
          correct_count: payload.correctCount ?? null,
          total_questions: payload.totalQuestions ?? null,
          won: payload.won ?? null,
          details: payload.details ?? null,
        });
        if (!error) {
          notifyRealtimeSubscribers();
          return;
        }
      }
    } catch {
      // fallback to REST API
    }

    if (typeof fetch === 'undefined') return;
    try {
      await fetch(`/api/games/${payload.gameId}/scores`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      notifyRealtimeSubscribers();
    } catch {
      // network offline
    }
  },

  async recordQuestionAnswer(payload: AnswerRecordPayload): Promise<void> {
    try {
      if (supabase) {
        const { error } = await supabase.from('game_question_answers').insert({
          game_id: payload.gameId,
          player_id: payload.playerId,
          student_name: payload.studentName,
          team_id: payload.teamId ?? null,
          question_id: String(payload.questionId),
          question_text: payload.questionText,
          selected_option: payload.selectedOption,
          selected_text: payload.selectedText,
          correct_option: payload.correctOption,
          correct_text: payload.correctText ?? '',
          is_correct: payload.isCorrect,
          points_awarded: payload.pointsAwarded,
        });
        if (!error) {
          notifyRealtimeSubscribers();
          return;
        }
      }
    } catch {
      // fallback to REST API
    }

    if (typeof fetch === 'undefined') return;
    try {
      await fetch(`/api/games/${payload.gameId}/answers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      notifyRealtimeSubscribers();
    } catch {
      // network offline
    }
  },

  async fetchAdminOverview(): Promise<AdminOverviewData> {
    if (supabase) {
      try {
        const [scoresRes, ansRes, banksRes] = await Promise.all([
          supabase.from('game_scores').select('*').order('recorded_at', { ascending: false }).limit(1000),
          supabase.from('game_question_answers').select('*').order('submitted_at', { ascending: false }).limit(2000),
          supabase.from('custom_question_banks').select('*'),
        ]);
        if (!scoresRes.error && !ansRes.error && !banksRes.error) {
          const scores: AdminScoreEntry[] = (scoresRes.data ?? []).map((r) => ({
            id: String(r.id),
            gameId: r.game_id as GameId,
            playerId: String(r.player_id),
            studentName: String(r.student_name),
            teamId: (r.team_id as SatTeamId | null) ?? undefined,
            score: Number(r.score || 0),
            maxScore: r.max_score ?? undefined,
            correctCount: r.correct_count ?? undefined,
            totalQuestions: r.total_questions ?? undefined,
            won: typeof r.won === 'boolean' ? r.won : undefined,
            details: (r.details as Record<string, unknown>) ?? undefined,
            recordedAt: r.recorded_at ? new Date(String(r.recorded_at)).getTime() : Date.now(),
          }));

          const answers: AdminAnswerEntry[] = (ansRes.data ?? []).map((r) => ({
            id: String(r.id),
            gameId: r.game_id as GameId,
            playerId: String(r.player_id),
            studentName: String(r.student_name),
            teamId: (r.team_id as SatTeamId | null) ?? undefined,
            questionId: String(r.question_id),
            questionText: String(r.question_text ?? ''),
            selectedOption: String(r.selected_option ?? ''),
            selectedText: String(r.selected_text ?? ''),
            correctOption: String(r.correct_option ?? ''),
            correctText: String(r.correct_text ?? ''),
            isCorrect: Boolean(r.is_correct),
            pointsAwarded: Number(r.points_awarded || 0),
            submittedAt: r.submitted_at ? new Date(String(r.submitted_at)).getTime() : Date.now(),
          }));

          const membersMap = new Map<string, AdminMemberSummary>();
          const ensure = (studentName: string, playerId: string) => {
            const key = studentName.trim().toLowerCase() || playerId;
            if (!membersMap.has(key)) {
              membersMap.set(key, {
                key,
                studentName: studentName.trim() || 'Student',
                playerId,
                highestScore: 0,
                totalPoints: 0,
                gamesPlayed: 0,
                correctAnswers: 0,
                totalAnswers: 0,
                byGame: {},
              });
            }
            return membersMap.get(key)!;
          };

          for (const s of scores) {
            const m = ensure(s.studentName, s.playerId);
            m.gamesPlayed += 1;
            m.totalPoints += s.score;
            if (s.score > m.highestScore) m.highestScore = s.score;
            const g = m.byGame[s.gameId] ?? { highScore: 0, plays: 0, lastScore: 0 };
            g.plays += 1;
            g.lastScore = s.score;
            if (s.score > g.highScore) g.highScore = s.score;
            m.byGame[s.gameId] = g;
          }
          for (const a of answers) {
            const m = ensure(a.studentName, a.playerId);
            m.totalAnswers += 1;
            if (a.isCorrect) m.correctAnswers += 1;
          }

          const topByGame: Record<string, AdminScoreEntry | null> = {};
          const gameIds: GameId[] = [
            'tug_of_war',
            'online_tug',
            'memory_arena',
            'color_burst',
            'sat_challenge',
            'bird_strike',
          ];
          for (const gid of gameIds) {
            topByGame[gid] =
              scores.filter((s) => s.gameId === gid).sort((a, b) => b.score - a.score)[0] ?? null;
          }

          const customQuestions: AdminOverviewData['customQuestions'] = {
            sat_challenge: null,
            bird_strike: null,
          };
          for (const row of banksRes.data ?? []) {
            if (row.game_id === 'sat_challenge' || row.game_id === 'bird_strike') {
              const gid = row.game_id as 'sat_challenge' | 'bird_strike';
              const qs = (row.questions as SatQuestion[]) ?? [];
              const bank: StoredQuestionBank & { count: number } = {
                fileName: String(row.file_name),
                uploadedAt: row.uploaded_at ? new Date(String(row.uploaded_at)).getTime() : Date.now(),
                questions: qs,
                answerKey: (row.answer_key as StoredQuestionBank['answerKey']) ?? {},
                count: qs.length,
              };
              customQuestions[gid] = bank;
              setStoredCustomQuestionBank(gid, bank);
            }
          }

          return {
            storage: 'supabase',
            members: Array.from(membersMap.values()).sort(
              (a, b) =>
                b.highestScore - a.highestScore ||
                b.totalPoints - a.totalPoints ||
                b.correctAnswers - a.correctAnswers
            ),
            scores,
            answers,
            topByGame,
            customQuestions,
          };
        }
      } catch {
        // fallback to REST API
      }
    }

    const res = await fetch('/api/admin/overview');
    if (!res.ok) {
      throw new Error('Failed to load Admin Overview from server.');
    }
    const data = (await res.json()) as AdminOverviewData;

    if (data.customQuestions?.sat_challenge) {
      setStoredCustomQuestionBank('sat_challenge', data.customQuestions.sat_challenge);
    } else {
      setStoredCustomQuestionBank('sat_challenge', null);
    }
    if (data.customQuestions?.bird_strike) {
      setStoredCustomQuestionBank('bird_strike', data.customQuestions.bird_strike);
    } else {
      setStoredCustomQuestionBank('bird_strike', null);
    }
    return data;
  },

  subscribeAdminUpdates(onRefresh: () => void): () => void {
    const bc =
      typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(ADMIN_SYNC_CHANNEL) : null;
    if (bc) {
      bc.onmessage = () => onRefresh();
    }

    let sbUnsub: (() => void) | null = null;
    if (supabase) {
      const sb = supabase;
      const channel = sb
        .channel('admin-realtime-feed')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'game_scores' }, onRefresh)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'game_question_answers' },
          onRefresh
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'custom_question_banks' },
          onRefresh
        )
        .subscribe();
      sbUnsub = () => {
        sb.removeChannel(channel);
      };
    }

    return () => {
      bc?.close();
      sbUnsub?.();
    };
  },

  async uploadDocxQuestions(
    targetGame: QuestionBankGameId | 'both',
    fileName: string,
    dataBase64: string
  ): Promise<{
    fileName: string;
    count: number;
    questions: SatQuestion[];
    answerKey: Record<number, { letter: SatOptionLetter; explanation: string }>;
  }> {
    const res = await fetch('/api/admin/questions/upload-docx', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetGame, fileName, dataBase64 }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to parse uploaded .docx file.');
    }

    const bank: StoredQuestionBank = {
      fileName: data.fileName,
      uploadedAt: Date.now(),
      questions: data.questions,
      answerKey: data.answerKey,
    };
    const targets: QuestionBankGameId[] =
      targetGame === 'both' ? ['sat_challenge', 'bird_strike'] : [targetGame];

    for (const gid of targets) {
      setStoredCustomQuestionBank(gid, bank);
      if (supabase) {
        await supabase.from('custom_question_banks').upsert({
          game_id: gid,
          file_name: data.fileName,
          questions: data.questions,
          answer_key: data.answerKey,
          uploaded_at: new Date().toISOString(),
        });
      }
    }
    notifyRealtimeSubscribers();
    return data;
  },

  async clearDocxQuestions(targetGame: QuestionBankGameId | 'both'): Promise<void> {
    const res = await fetch(`/api/admin/questions/${targetGame}`, { method: 'DELETE' });
    if (!res.ok) {
      throw new Error('Failed to reset questions.');
    }
    const targets: QuestionBankGameId[] =
      targetGame === 'both' ? ['sat_challenge', 'bird_strike'] : [targetGame];

    for (const gid of targets) {
      setStoredCustomQuestionBank(gid, null);
      if (supabase) {
        await supabase.from('custom_question_banks').delete().eq('game_id', gid);
      }
    }
    notifyRealtimeSubscribers();
  },
};
