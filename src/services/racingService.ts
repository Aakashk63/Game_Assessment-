import type {
  RacingCarType,
  RacingOptionLetter,
  RacingQuestionAdmin,
  RacingRoomState,
  RacingSessionState,
  RacingVehicleTelemetry,
  RacingWeatherMode,
} from '../engine/racingEngine';
import { supabase } from './roomService';

function getApiBaseUrl(): string {
  return (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');
}

function apiUrl(path: string): string {
  return `${getApiBaseUrl()}${path}`;
}

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

function adminHeaders(passcode: string): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    'x-admin-passcode': passcode.trim().toUpperCase(),
  };
}

export interface RacingAdminListResponse {
  questions: RacingQuestionAdmin[];
  summary: { total: number; active: number; inactive: number };
  categories: string[];
  storage?: string;
}

export interface RacingStateResponse {
  serverTimeMs?: number;
  room: RacingRoomState;
  session: RacingSessionState | null;
  vehicles: RacingVehicleTelemetry[];
}

export interface RacingParsedImportPreview {
  ok: boolean;
  validRows: Array<{
    question: string;
    optionA: string;
    optionB: string;
    optionC: string;
    optionD: string;
    correctAnswer: RacingOptionLetter;
    category: string;
    difficulty: 'Easy' | 'Medium' | 'Hard';
    points: number;
    isActive: boolean;
  }>;
  failedRows: Array<{ rowNumber: number; question: string; error: string }>;
  duplicateInFileCount: number;
}

export const racingService = {
  async getQuestionSets(): Promise<{
    totalActive: number;
    categories: string[];
    countsByCategory: Record<string, number>;
  }> {
    const res = await fetch(apiUrl('/api/racing/question-sets'));
    return parseJsonOrThrow(res);
  },

  async createRoom(params: {
    playerId: string;
    studentName: string;
    carType: RacingCarType;
    carColor: string;
    questionCount?: number;
    category?: string;
    weatherMode?: RacingWeatherMode;
  }): Promise<{ room: RacingRoomState }> {
    const res = await fetch(apiUrl('/api/racing/room/create'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    return parseJsonOrThrow(res);
  },

  async joinRoom(params: {
    roomCode: string;
    playerId: string;
    studentName: string;
    carType: RacingCarType;
    carColor: string;
  }): Promise<RacingStateResponse> {
    const res = await fetch(apiUrl('/api/racing/room/join'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    return parseJsonOrThrow(res);
  },

  async setReady(params: {
    roomCode: string;
    playerId: string;
    carType: RacingCarType;
    carColor: string;
    isReady: boolean;
  }): Promise<{ room: RacingRoomState }> {
    const res = await fetch(apiUrl('/api/racing/room/ready'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    return parseJsonOrThrow(res);
  },

  async configureRoom(params: {
    roomCode: string;
    playerId: string;
    questionCount?: number;
    category?: string;
    weatherMode?: RacingWeatherMode;
  }): Promise<{ room: RacingRoomState }> {
    const res = await fetch(apiUrl('/api/racing/room/configure'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    return parseJsonOrThrow(res);
  },

  async startRoom(params: { roomCode: string; playerId: string }): Promise<RacingStateResponse> {
    const res = await fetch(apiUrl('/api/racing/room/start'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    return parseJsonOrThrow(res);
  },

  async getRoomState(roomCode: string, playerId: string): Promise<RacingStateResponse> {
    const res = await fetch(
      apiUrl(`/api/racing/room/${encodeURIComponent(roomCode)}/state?playerId=${encodeURIComponent(playerId)}`),
    );
    return parseJsonOrThrow(res);
  },

  async recoverRoom(params: {
    playerId: string;
    room: RacingRoomState;
    session: RacingSessionState | null;
    vehicle?: RacingVehicleTelemetry;
  }): Promise<RacingStateResponse> {
    const res = await fetch(apiUrl('/api/racing/room/recover'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    return parseJsonOrThrow(res);
  },

  async sendTelemetry(params: {
    roomCode: string;
    playerId: string;
    posX: number;
    posY: number;
    posZ: number;
    rotY: number;
    velX?: number;
    velZ?: number;
    yawRate?: number;
    speedKmh: number;
    gear: number;
    rpmRatio?: number;
    steeringAngle: number;
    isBraking: boolean;
    isDrifting?: boolean;
    collisionDamage?: number;
    frontDamage?: number;
    rearDamage?: number;
  }): Promise<{ ok: boolean; vehicles: RacingVehicleTelemetry[] }> {
    const res = await fetch(apiUrl('/api/racing/telemetry'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    return parseJsonOrThrow(res);
  },

  async advancePhase(params: {
    roomCode: string;
    playerId: string;
  }): Promise<{ room: RacingRoomState; session: RacingSessionState }> {
    const res = await fetch(apiUrl('/api/racing/phase-advance'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    return parseJsonOrThrow(res);
  },

  async submitAnswer(params: {
    roomCode: string;
    playerId: string;
    questionId: number;
    selectedOption: RacingOptionLetter;
    selectedText?: string;
  }): Promise<{
    alreadySolved: boolean;
    isCorrect: boolean;
    correctOption?: RacingOptionLetter;
    pointsAwarded: number;
    session: RacingSessionState;
    room: RacingRoomState;
  }> {
    const res = await fetch(apiUrl('/api/racing/answer'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    return parseJsonOrThrow(res);
  },

  async completeRepair(params: {
    roomCode: string;
    playerId: string;
  }): Promise<{
    repaired: boolean;
    nextDriveSeconds: number;
    session: RacingSessionState;
    room: RacingRoomState;
  }> {
    const res = await fetch(apiUrl('/api/racing/repair'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    return parseJsonOrThrow(res);
  },

  async completeEndpoint(params: {
    roomCode: string;
    playerId: string;
    posX: number;
    posZ: number;
  }): Promise<{
    completed?: boolean;
    alreadyCompleted?: boolean;
    finishPosition?: number;
    session: RacingSessionState;
    room: RacingRoomState;
  }> {
    const res = await fetch(apiUrl('/api/racing/complete'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    return parseJsonOrThrow(res);
  },

  // Real-time vehicle transform broadcast + room event wakeup via Supabase Realtime & BroadcastChannel
  subscribeRealtimeRoom(
    roomCode: string,
    playerId: string,
    handlers: {
      onTelemetry: (telemetry: RacingVehicleTelemetry) => void;
      onRoomEvent: () => void;
    },
  ): {
    isRealtimeSubscribed: () => boolean;
    broadcastTelemetry: (telemetry: RacingVehicleTelemetry) => void;
    broadcastRoomEvent: () => void;
    unsubscribe: () => void;
  } {
    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel(`owr_local_${roomCode}`);
      bc.onmessage = (ev) => {
        const msg = ev.data as { kind?: string; sender?: string; telemetry?: RacingVehicleTelemetry };
        if (msg?.sender === playerId) return;
        if (msg?.kind === 'telemetry' && msg.telemetry) {
          handlers.onTelemetry(msg.telemetry);
        } else if (msg?.kind === 'room_event') {
          handlers.onRoomEvent();
        }
      };
    }

    const channel = supabase
      ? supabase.channel(`owr_room_${roomCode}`, {
          config: { broadcast: { self: false } },
        })
      : null;

    let realtimeSubscribed = false;
    if (channel) {
      channel
        .on('broadcast', { event: 'vehicle' }, ({ payload }) => {
          if (payload && (payload as RacingVehicleTelemetry).playerId !== playerId) {
            handlers.onTelemetry(payload as RacingVehicleTelemetry);
          }
        })
        .on('broadcast', { event: 'room_event' }, () => {
          handlers.onRoomEvent();
        })
        .subscribe((status) => {
          realtimeSubscribed = status === 'SUBSCRIBED';
        });
    }

    return {
      isRealtimeSubscribed() {
        return realtimeSubscribed;
      },
      broadcastTelemetry(telemetry: RacingVehicleTelemetry) {
        bc?.postMessage({ kind: 'telemetry', sender: playerId, telemetry });
        if (channel) {
          void channel.send({ type: 'broadcast', event: 'vehicle', payload: telemetry });
        }
      },
      broadcastRoomEvent() {
        bc?.postMessage({ kind: 'room_event', sender: playerId });
        if (channel) {
          void channel.send({ type: 'broadcast', event: 'room_event', payload: { playerId } });
        }
      },
      unsubscribe() {
        realtimeSubscribed = false;
        bc?.close();
        if (channel && supabase) {
          void supabase.removeChannel(channel);
        }
      },
    };
  },

  // -------------------- ADMIN MANAGER ROUTES --------------------
  async adminListQuestions(passcode: string): Promise<RacingAdminListResponse> {
    const res = await fetch(apiUrl('/api/racing/admin/questions'), {
      headers: adminHeaders(passcode),
    });
    return parseJsonOrThrow(res);
  },

  async adminCreateQuestion(
    passcode: string,
    payload: Omit<RacingQuestionAdmin, 'id' | 'createdAt' | 'updatedAt'>,
  ): Promise<{ question: RacingQuestionAdmin }> {
    const res = await fetch(apiUrl('/api/racing/admin/questions'), {
      method: 'POST',
      headers: adminHeaders(passcode),
      body: JSON.stringify(payload),
    });
    return parseJsonOrThrow(res);
  },

  async adminUpdateQuestion(
    passcode: string,
    id: number,
    payload: Omit<RacingQuestionAdmin, 'id' | 'createdAt' | 'updatedAt'>,
  ): Promise<{ question: RacingQuestionAdmin }> {
    const res = await fetch(apiUrl(`/api/racing/admin/questions/${id}`), {
      method: 'PUT',
      headers: adminHeaders(passcode),
      body: JSON.stringify(payload),
    });
    return parseJsonOrThrow(res);
  },

  async adminToggleQuestion(passcode: string, id: number, isActive: boolean): Promise<{ question: RacingQuestionAdmin }> {
    const res = await fetch(apiUrl(`/api/racing/admin/questions/${id}`), {
      method: 'PATCH',
      headers: adminHeaders(passcode),
      body: JSON.stringify({ isActive }),
    });
    return parseJsonOrThrow(res);
  },

  async adminDeleteQuestion(passcode: string, id: number): Promise<{ deleted: boolean; id: number }> {
    const res = await fetch(apiUrl(`/api/racing/admin/questions/${id}`), {
      method: 'DELETE',
      headers: adminHeaders(passcode),
    });
    return parseJsonOrThrow(res);
  },

  async adminParseImportFile(
    passcode: string,
    payload: { fileName: string; base64Data?: string; csvText?: string },
  ): Promise<RacingParsedImportPreview> {
    const res = await fetch(apiUrl('/api/racing/admin/parse-file'), {
      method: 'POST',
      headers: adminHeaders(passcode),
      body: JSON.stringify(payload),
    });
    return parseJsonOrThrow(res);
  },

  async adminImportQuestions(
    passcode: string,
    rows: RacingParsedImportPreview['validRows'],
  ): Promise<{ inserted: number; duplicates: number; failed: number; errors?: Array<{ error: string }> }> {
    const res = await fetch(apiUrl('/api/racing/admin/import'), {
      method: 'POST',
      headers: adminHeaders(passcode),
      body: JSON.stringify({ rows }),
    });
    return parseJsonOrThrow(res);
  },
};
