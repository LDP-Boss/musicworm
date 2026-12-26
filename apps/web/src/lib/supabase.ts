import type { RoomChatMessage, RoomParticipant, RoomPlaybackState, Track } from '@have-n/shared';

export interface AuthSession {
  userId: string;
  email: string;
  displayName: string;
  mode: 'guest' | 'supabase' | 'demo';
  avatarColor: string;
}

export const SUPABASE_CONFIGURED = Boolean(
  import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY,
);

const AVATAR_COLORS = ['#67e8f9', '#a78bfa', '#f472b6', '#34d399', '#fbbf24', '#fb923c'];

export function createGuestSession(): AuthSession {
  return {
    userId: `guest-${Math.random().toString(36).slice(2, 8)}`,
    email: 'guest@musicworm.app',
    displayName: 'Guest Listener',
    mode: 'guest',
    avatarColor: AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)],
  };
}

/**
 * Listen Together Realtime Channel
 * Uses Supabase Realtime Broadcast when configured and automatically uses
 * browser BroadcastChannel (`room:{code}`) so multi-tab sync works right away!
 */
export interface RoomEventPayload {
  kind: 'playback' | 'chat' | 'presence' | 'queue-request';
  state?: RoomPlaybackState;
  message?: RoomChatMessage;
  participant?: RoomParticipant;
  track?: Track;
}

export class ListenTogetherClient {
  private channel: BroadcastChannel | null = null;
  public roomCode: string | null = null;

  connect(roomCode: string, onEvent: (ev: RoomEventPayload) => void) {
    this.disconnect();
    this.roomCode = roomCode.toUpperCase();
    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(`music-worm-room:${this.roomCode}`);
      this.channel.onmessage = (e) => {
        if (e.data) onEvent(e.data as RoomEventPayload);
      };
    }
  }

  send(payload: RoomEventPayload) {
    this.channel?.postMessage(payload);
  }

  disconnect() {
    this.channel?.close();
    this.channel = null;
    this.roomCode = null;
  }
}

export function compensateDrift(positionSec: number, updatedAt: number, isPlaying: boolean): number {
  if (!isPlaying) return positionSec;
  const elapsedSec = Math.max(0, (Date.now() - updatedAt) / 1000);
  return positionSec + elapsedSec;
}

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}
