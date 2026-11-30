import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { buildQuestionDeck } from '../engine/tugEngine.ts';
import type { AttemptRecord, MultiplayerRoom, TugSettings } from '../types/game.ts';

const DEFAULT_SUPABASE_URL = 'https://iridkxcusdcwqgtytspg.supabase.co';
const DEFAULT_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_E8QXnrStdwmwIAFtt_c2RQ_We3OAfRx';

const envUrl = (import.meta.env?.VITE_SUPABASE_URL as string | undefined)?.trim();
const envKey = (import.meta.env?.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim();

const supabaseUrl = envUrl && !envUrl.includes('your-project') ? envUrl : DEFAULT_SUPABASE_URL;
const supabaseAnonKey = envKey && !envKey.includes('your-anon-key') ? envKey : DEFAULT_SUPABASE_PUBLISHABLE_KEY;

export const supabase: SupabaseClient | null =
  supabaseUrl && supabaseAnonKey ? createClient(supabaseUrl, supabaseAnonKey) : null;

export function sanitizeRoomCode(raw: string): string {
  return raw.replace(/\D/g, '').trim().slice(0, 6);
}

const ROOM_STORAGE_PREFIX = 'edugames_room_';
const CHANNEL_NAME = 'edugames_multiplayer_sync';

export function getOrCreateOnlinePlayerId(): string {
  const key = 'edugames_online_player_id';
  const store = typeof window !== 'undefined' && window.sessionStorage ? window.sessionStorage : localStorage;
  const existing = store.getItem(key);
  if (existing) return existing;
  const id = `player-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  store.setItem(key, id);
  return id;
}

export function generateRoomCode(): string {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    const arr = new Uint32Array(1);
    globalThis.crypto.getRandomValues(arr);
    return String(100000 + (arr[0] % 900000));
  }
  return String(Math.floor(100000 + Math.random() * 900000));
}

export function isDuplicateRoomError(
  error: { code?: string; message?: string; status?: number } | null | undefined
): boolean {
  if (!error) return false;
  return (
    error.code === '23505' ||
    error.status === 409 ||
    /duplicate|already exists|unique/i.test(error.message ?? '')
  );
}

export function generateUnusedLocalCode(storagePrefix: string, exclude: Set<string>): string {
  for (let i = 0; i < 20; i++) {
    const candidate = generateRoomCode();
    if (exclude.has(candidate)) continue;
    if (typeof localStorage !== 'undefined' && localStorage.getItem(`${storagePrefix}${candidate}`)) {
      exclude.add(candidate);
      continue;
    }
    return candidate;
  }
  return generateRoomCode();
}

function saveLocalRoom(room: MultiplayerRoom) {
  localStorage.setItem(`${ROOM_STORAGE_PREFIX}${room.room_code}`, JSON.stringify(room));
  if (typeof BroadcastChannel !== 'undefined') {
    const bc = new BroadcastChannel(CHANNEL_NAME);
    bc.postMessage(room);
    bc.close();
  }
}

function loadLocalRoom(roomCode: string): MultiplayerRoom | null {
  const raw = localStorage.getItem(`${ROOM_STORAGE_PREFIX}${roomCode}`);
  return raw ? (JSON.parse(raw) as MultiplayerRoom) : null;
}

export const roomService = {
  isCloudEnabled(): boolean {
    return supabase !== null;
  },

  async createRoom(hostId: string, hostName: string, settings: TugSettings): Promise<MultiplayerRoom> {
    const deck = buildQuestionDeck(settings, 40);
    const triedCodes = new Set<string>();

    for (let attempt = 0; attempt < 12; attempt++) {
      const roomCode = generateUnusedLocalCode(ROOM_STORAGE_PREFIX, triedCodes);
      triedCodes.add(roomCode);

      const room: MultiplayerRoom = {
        room_code: roomCode,
        host_player_id: hostId,
        guest_player_id: null,
        host_name: hostName.trim() || 'Player 1',
        guest_name: null,
        status: 'waiting',
        score_a: 0,
        score_b: 0,
        winner: null,
        settings,
        current_question_a: deck[0] ?? null,
        current_question_b: deck[1] ?? deck[0] ?? null,
        attempts: [],
        started_at: null,
        updated_at: new Date().toISOString(),
      };

      let duplicate = false;

      if (supabase) {
        const { data, error } = await supabase
          .from('multiplayer_rooms')
          .insert(room)
          .select()
          .single();
        if (!error && data) return data as MultiplayerRoom;
        if (isDuplicateRoomError(error)) {
          duplicate = true;
        }
      }

      if (!duplicate && typeof fetch !== 'undefined') {
        try {
          const res = await fetch('/api/rooms/tug?mode=create', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(room),
          });
          if (res.status === 409) {
            duplicate = true;
          } else if (res.ok) {
            const json = (await res.json()) as { room?: MultiplayerRoom };
            if (json.room) return json.room;
          }
        } catch {
          // fallback to local
        }
      }

      if (duplicate) continue;

      saveLocalRoom(room);
      return room;
    }

    throw new Error('Could not allocate a unique room code. Please try again.');
  },

  async getRoom(roomCode: string): Promise<MultiplayerRoom | null> {
    const clean = sanitizeRoomCode(roomCode);
    if (!clean) return null;
    if (supabase) {
      const { data, error } = await supabase
        .from('multiplayer_rooms')
        .select('*')
        .eq('room_code', clean)
        .maybeSingle();
      if (!error && data) return data as MultiplayerRoom;
    }
    if (typeof fetch !== 'undefined') {
      try {
        const res = await fetch(`/api/rooms/tug/${clean}`);
        if (res.ok) {
          const json = (await res.json()) as { room?: MultiplayerRoom | null };
          if (json.room) return json.room;
        }
      } catch {
        // fallback to local
      }
    }
    return loadLocalRoom(clean);
  },

  async joinRoom(roomCode: string, guestId: string, guestName: string): Promise<MultiplayerRoom> {
    const clean = sanitizeRoomCode(roomCode);
    const existing = await this.getRoom(clean);
    if (!existing) throw new Error('Room not found. Check the 6-digit code.');
    if (existing.status === 'abandoned') throw new Error('This room has been closed.');
    if (existing.guest_player_id && existing.guest_player_id !== guestId && existing.host_player_id !== guestId) {
      throw new Error('Room is already full.');
    }

    const updated: MultiplayerRoom = {
      ...existing,
      guest_player_id: existing.host_player_id === guestId ? existing.guest_player_id : guestId,
      guest_name: existing.host_player_id === guestId ? existing.guest_name : guestName.trim() || 'Player 2',
      status: existing.host_player_id === guestId ? existing.status : 'playing',
      started_at: existing.started_at ?? new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    if (supabase) {
      const { data, error } = await supabase
        .from('multiplayer_rooms')
        .update(updated)
        .eq('room_code', roomCode)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data as MultiplayerRoom;
    }

    saveLocalRoom(updated);
    return updated;
  },

  async updateRoom(roomCode: string, patch: Partial<MultiplayerRoom>): Promise<MultiplayerRoom | null> {
    const clean = sanitizeRoomCode(roomCode);
    const current = await this.getRoom(clean);
    if (!current) return null;
    const next: MultiplayerRoom = {
      ...current,
      ...patch,
      updated_at: new Date().toISOString(),
    };

    if (supabase) {
      const { data, error } = await supabase
        .from('multiplayer_rooms')
        .update(next)
        .eq('room_code', clean)
        .select()
        .single();
      if (!error && data) return data as MultiplayerRoom;
    }

    if (typeof fetch !== 'undefined') {
      try {
        const res = await fetch('/api/rooms/tug', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(next),
        });
        if (res.ok) {
          const json = (await res.json()) as { room?: MultiplayerRoom };
          if (json.room) return json.room;
        }
      } catch {
        // fallback to local
      }
    }

    saveLocalRoom(next);
    return next;
  },

  async recordAttempt(
    roomCode: string,
    team: 'TEAM_A' | 'TEAM_B',
    attempt: AttemptRecord,
    nextQuestion: MultiplayerRoom['current_question_a'],
    targetScore: number
  ): Promise<MultiplayerRoom | null> {
    const clean = sanitizeRoomCode(roomCode);
    if (supabase && clean.length === 6) {
      try {
        const { data, error } = await supabase.rpc('record_online_tug_attempt', {
          p_room_code: clean,
          p_team: team,
          p_attempt: attempt,
          p_next_question: nextQuestion,
          p_target_score: targetScore,
        });
        if (!error && data) return data as MultiplayerRoom;
      } catch {
        // fallback to read-update
      }
    }

    const current = await this.getRoom(clean);
    if (!current || current.status !== 'playing') return current;

    const scoreA = team === 'TEAM_A' && attempt.isCorrect ? current.score_a + 1 : current.score_a;
    const scoreB = team === 'TEAM_B' && attempt.isCorrect ? current.score_b + 1 : current.score_b;

    let winner: MultiplayerRoom['winner'] = null;
    let status: MultiplayerRoom['status'] = current.status;
    if (scoreA - scoreB >= targetScore) {
      winner = 'TEAM_A';
      status = 'finished';
    } else if (scoreB - scoreA >= targetScore) {
      winner = 'TEAM_B';
      status = 'finished';
    }

    return this.updateRoom(roomCode, {
      score_a: scoreA,
      score_b: scoreB,
      winner,
      status,
      attempts: [...current.attempts, attempt],
      ...(team === 'TEAM_A' ? { current_question_a: nextQuestion } : { current_question_b: nextQuestion }),
    });
  },

  subscribeRoom(roomCode: string, onUpdate: (room: MultiplayerRoom) => void): () => void {
    if (supabase) {
      const channel = supabase
        .channel(`room-${roomCode}`)
        .on(
          'postgres_changes',
          { event: 'UPDATE', schema: 'public', table: 'multiplayer_rooms', filter: `room_code=eq.${roomCode}` },
          (payload) => onUpdate(payload.new as MultiplayerRoom)
        )
        .subscribe();
      return () => {
        supabase.removeChannel(channel);
      };
    }

    const onStorage = (e: StorageEvent) => {
      if (e.key === `${ROOM_STORAGE_PREFIX}${roomCode}` && e.newValue) {
        onUpdate(JSON.parse(e.newValue) as MultiplayerRoom);
      }
    };
    window.addEventListener('storage', onStorage);

    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel(CHANNEL_NAME);
      bc.onmessage = (e: MessageEvent<MultiplayerRoom>) => {
        if (e.data?.room_code === roomCode) onUpdate(e.data);
      };
    }

    return () => {
      window.removeEventListener('storage', onStorage);
      bc?.close();
    };
  },
};
