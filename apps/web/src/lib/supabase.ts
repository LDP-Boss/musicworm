import { Capacitor } from '@capacitor/core';
import type {
  Playlist,
  RoomChatMessage,
  RoomParticipant,
  RoomPlaybackState,
  RoomVoiceChunk,
  Track,
} from '@have-n/shared';
import { API_BASE } from './api';

export interface AuthSession {
  userId: string;
  email: string;
  displayName: string;
  mode: 'guest' | 'supabase';
  avatarColor: string;
  avatarUrl?: string;
  provider?: string;
  accessToken?: string;
  providerToken?: string; // Google OAuth token (youtube.readonly)
  refreshToken?: string;
  expiresAt?: number;
}

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim().replace(/\/$/, '') || '';
const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() || '';

export const SUPABASE_CONFIGURED = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

const AVATAR_COLORS = ['#67e8f9', '#a78bfa', '#f472b6', '#34d399', '#fbbf24', '#fb923c'];

function pickAvatarColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

export function createGuestSession(): AuthSession {
  return {
    userId: `guest-${Math.random().toString(36).slice(2, 8)}`,
    email: 'Guest browsing',
    displayName: 'Guest',
    mode: 'guest',
    avatarColor: '#38bdf8',
  };
}

interface SupabaseAuthResponse {
  access_token?: string;
  provider_token?: string;
  refresh_token?: string;
  expires_in?: number;
  user?: {
    id: string;
    email?: string;
    user_metadata?: {
      full_name?: string;
      name?: string;
      avatar_url?: string;
    };
    app_metadata?: {
      provider?: string;
    };
  };
  error_description?: string;
  msg?: string;
  message?: string;
}

function toAuthSession(data: SupabaseAuthResponse): AuthSession {
  const user = data.user;
  if (!user || !data.access_token) {
    throw new Error('Supabase did not return an active session. Confirm your email if required.');
  }
  const email = user.email || 'listener@opplayer.app';
  const displayName =
    user.user_metadata?.full_name ||
    user.user_metadata?.name ||
    email.split('@')[0] ||
    'Listener';

  return {
    userId: user.id,
    email,
    displayName,
    mode: 'supabase',
    avatarColor: pickAvatarColor(user.id),
    avatarUrl: user.user_metadata?.avatar_url,
    provider: user.app_metadata?.provider || 'email',
    accessToken: data.access_token,
    providerToken: data.provider_token,
    refreshToken: data.refresh_token,
    expiresAt: data.expires_in ? Date.now() + data.expires_in * 1000 : undefined,
  };
}

function authHeaders(accessToken?: string): HeadersInit {
  const headers: Record<string, string> = {
    apikey: SUPABASE_ANON_KEY,
    'Content-Type': 'application/json',
  };
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  return headers;
}

function assertConfigured() {
  if (!SUPABASE_CONFIGURED) {
    throw new Error(
      'Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your environment.',
    );
  }
}

export async function signInWithEmailPassword(email: string, password: string): Promise<AuthSession> {
  assertConfigured();
  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ email, password }),
  });
  const data = (await res.json()) as SupabaseAuthResponse;
  if (!res.ok) {
    throw new Error(data.error_description || data.msg || data.message || `Sign in failed (${res.status})`);
  }
  return toAuthSession(data);
}

export async function signUpWithEmailPassword(email: string, password: string): Promise<AuthSession | null> {
  assertConfigured();
  const res = await fetch(`${SUPABASE_URL}/auth/v1/signup`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ email, password }),
  });
  const data = (await res.json()) as SupabaseAuthResponse;
  if (!res.ok) {
    throw new Error(data.error_description || data.msg || data.message || `Sign up failed (${res.status})`);
  }
  if (!data.access_token) return null; // email verification required
  return toAuthSession(data);
}

export async function sendEmailOtp(email: string): Promise<void> {
  assertConfigured();
  const res = await fetch(`${SUPABASE_URL}/auth/v1/otp`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ email, create_user: true }),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as SupabaseAuthResponse;
    throw new Error(data.error_description || data.msg || data.message || `Could not send OTP (${res.status})`);
  }
}

export async function verifyEmailOtp(email: string, token: string): Promise<AuthSession> {
  assertConfigured();
  const res = await fetch(`${SUPABASE_URL}/auth/v1/verify`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ email, token, type: 'email' }),
  });
  const data = (await res.json()) as SupabaseAuthResponse;
  if (!res.ok) {
    throw new Error(data.error_description || data.msg || data.message || `Invalid OTP (${res.status})`);
  }
  return toAuthSession(data);
}

export const NATIVE_OAUTH_REDIRECT = 'com.opplayer.app://auth/callback';

export function isNativePlatform(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function getOAuthRedirectUrl(): string {
  if (isNativePlatform()) return NATIVE_OAUTH_REDIRECT;
  return window.location.origin;
}

export function startGoogleOAuth(): void {
  assertConfigured();
  const redirectTo = getOAuthRedirectUrl();
  const scope = 'https://www.googleapis.com/auth/youtube.readonly';
  const url = `${SUPABASE_URL}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(
    redirectTo,
  )}&scopes=${encodeURIComponent(scope)}&access_type=offline&prompt=consent`;
  window.location.href = url;
}

/** Recovers session + Google provider_token from an OAuth callback URL (web hash or native deep link). */
export async function recoverOAuthSessionFromCallbackUrl(
  rawUrl: string,
): Promise<AuthSession | null> {
  if (!SUPABASE_CONFIGURED || !rawUrl) return null;

  const hashIdx = rawUrl.indexOf('#');
  const queryIdx = rawUrl.indexOf('?');
  const hashPart = hashIdx >= 0 ? rawUrl.slice(hashIdx + 1) : '';
  const queryPart =
    queryIdx >= 0 ? rawUrl.slice(queryIdx + 1, hashIdx >= 0 ? hashIdx : undefined) : '';

  const paramSource = hashPart.includes('access_token=')
    ? hashPart
    : queryPart.includes('access_token=')
      ? queryPart
      : '';
  if (!paramSource) return null;

  const params = new URLSearchParams(paramSource);
  const accessToken = params.get('access_token');
  const providerToken = params.get('provider_token') || undefined;
  const refreshToken = params.get('refresh_token') || undefined;
  const expiresIn = Number(params.get('expires_in') || 3600);
  if (!accessToken) return null;

  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: authHeaders(accessToken),
  });
  if (!res.ok) return null;
  const user = (await res.json()) as SupabaseAuthResponse['user'];
  if (!user) return null;

  return toAuthSession({
    access_token: accessToken,
    provider_token: providerToken,
    refresh_token: refreshToken,
    expires_in: expiresIn,
    user,
  });
}

/** Recovers session + Google provider_token returned in URL hash after OAuth redirect. */
export async function recoverOAuthSessionFromUrl(): Promise<AuthSession | null> {
  if (!SUPABASE_CONFIGURED || typeof window === 'undefined') return null;
  if (!window.location.hash || !window.location.hash.includes('access_token=')) return null;

  const oauthSession = await recoverOAuthSessionFromCallbackUrl(window.location.href);
  if (!oauthSession) return null;

  // Clean hash tokens from URL
  window.history.replaceState({}, document.title, window.location.pathname + window.location.search);
  return oauthSession;
}

export interface YouTubeInterests {
  queries: string[];
  likedCount: number;
  playlistCount: number;
  subscriptionCount: number;
}

/**
 * Uses the user's Google OAuth provider_token (youtube.readonly scope)
 * to read liked music videos (categoryId === "10"), playlists, and subscriptions
 * directly from YouTube Data API v3. Never exposes or hardcodes secrets.
 */
export async function fetchYouTubeMusicInterests(
  providerToken?: string,
): Promise<YouTubeInterests | null> {
  if (!providerToken) return null;
  const headers = { Authorization: `Bearer ${providerToken}` };
  try {
    const [likesRes, plRes, subRes] = await Promise.allSettled([
      fetch(
        'https://www.googleapis.com/youtube/v3/videos?myRating=like&part=snippet&maxResults=20',
        { headers },
      ),
      fetch(
        'https://www.googleapis.com/youtube/v3/playlists?mine=true&part=snippet&maxResults=10',
        { headers },
      ),
      fetch(
        'https://www.googleapis.com/youtube/v3/subscriptions?mine=true&part=snippet&maxResults=12',
        { headers },
      ),
    ]);

    const seeds: string[] = [];
    let likedCount = 0;
    let playlistCount = 0;
    let subscriptionCount = 0;

    if (likesRes.status === 'fulfilled' && likesRes.value.ok) {
      const json = (await likesRes.value.json()) as {
        items?: Array<{ snippet?: { categoryId?: string; title?: string; channelTitle?: string } }>;
      };
      const musicLikes = (json.items ?? []).filter((i) => i.snippet?.categoryId === '10');
      likedCount = musicLikes.length;
      for (const item of musicLikes.slice(0, 6)) {
        const cleanTitle = (item.snippet?.title ?? '').split('|')[0].split('(')[0].trim();
        if (cleanTitle) seeds.push(cleanTitle);
        else if (item.snippet?.channelTitle) seeds.push(item.snippet.channelTitle);
      }
    }

    if (plRes.status === 'fulfilled' && plRes.value.ok) {
      const json = (await plRes.value.json()) as {
        items?: Array<{ snippet?: { title?: string } }>;
      };
      playlistCount = (json.items ?? []).length;
      for (const p of (json.items ?? []).slice(0, 3)) {
        if (p.snippet?.title) seeds.push(p.snippet.title);
      }
    }

    if (subRes.status === 'fulfilled' && subRes.value.ok) {
      const json = (await subRes.value.json()) as {
        items?: Array<{ snippet?: { title?: string } }>;
      };
      subscriptionCount = (json.items ?? []).length;
      for (const s of (json.items ?? []).slice(0, 4)) {
        if (s.snippet?.title) seeds.push(s.snippet.title.replace(/ - Topic$/i, ''));
      }
    }

    const uniqueSeeds = [...new Set(seeds.map((s) => s.trim()).filter(Boolean))];
    if (!uniqueSeeds.length && !likedCount && !playlistCount && !subscriptionCount) {
      return null;
    }

    return { queries: uniqueSeeds, likedCount, playlistCount, subscriptionCount };
  } catch {
    return null;
  }
}

export async function signOutSupabase(session: AuthSession): Promise<void> {
  if (!SUPABASE_CONFIGURED || session.mode !== 'supabase' || !session.accessToken) return;
  try {
    await fetch(`${SUPABASE_URL}/auth/v1/logout`, {
      method: 'POST',
      headers: authHeaders(session.accessToken),
    });
  } catch {
    // ignore network errors during sign out
  }
}

/* ==========================================================================
   Cloud Library Sync (Favorites, Playlists, Recently Played)
   ========================================================================== */
export interface CloudLibrarySnapshot {
  favorites: Track[];
  playlists: Playlist[];
  recentlyPlayed: Track[];
}

export async function pullCloudLibrary(session: AuthSession): Promise<CloudLibrarySnapshot | null> {
  if (!SUPABASE_CONFIGURED || session.mode !== 'supabase' || !session.accessToken) return null;
  const headers = authHeaders(session.accessToken);
  try {
    const [favRes, plRes, profRes] = await Promise.all([
      fetch(`${SUPABASE_URL}/rest/v1/favorites?user_id=eq.${session.userId}&select=metadata`, { headers }),
      fetch(`${SUPABASE_URL}/rest/v1/playlists?user_id=eq.${session.userId}&select=id,name,description,created_at,updated_at`, { headers }),
      fetch(`${SUPABASE_URL}/rest/v1/profiles?id=eq.${session.userId}&select=settings`, { headers }),
    ]);

    const favRows = favRes.ok ? ((await favRes.json()) as Array<{ metadata?: Track }>) : [];
    const plRows = plRes.ok
      ? ((await plRes.json()) as Array<{
          id: string;
          name: string;
          description?: string;
          created_at: string;
          updated_at: string;
        }>)
      : [];
    const profRows = profRes.ok
      ? ((await profRes.json()) as Array<{ settings?: { recentlyPlayed?: Track[] } }>)
      : [];

    const favorites = favRows.map((r) => r.metadata).filter((t): t is Track => Boolean(t?.id));
    const playlists: Playlist[] = plRows.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      trackIds: [],
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
    const recentlyPlayed = Array.isArray(profRows[0]?.settings?.recentlyPlayed)
      ? profRows[0]!.settings!.recentlyPlayed!
      : [];

    return { favorites, playlists, recentlyPlayed };
  } catch {
    return null;
  }
}

export async function syncFavoriteToCloud(
  session: AuthSession,
  track: Track,
  added: boolean,
): Promise<void> {
  if (!SUPABASE_CONFIGURED || session.mode !== 'supabase' || !session.accessToken) return;
  const headers = authHeaders(session.accessToken);
  try {
    if (added) {
      await fetch(`${SUPABASE_URL}/rest/v1/favorites?on_conflict=user_id,track_id`, {
        method: 'POST',
        headers: { ...headers, Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({
          user_id: session.userId,
          track_id: track.id,
          source: track.source,
          metadata: track,
        }),
      });
    } else {
      await fetch(
        `${SUPABASE_URL}/rest/v1/favorites?user_id=eq.${session.userId}&track_id=eq.${encodeURIComponent(track.id)}`,
        { method: 'DELETE', headers },
      );
    }
  } catch {
    // keep local state intact
  }
}

export async function syncRecentlyPlayedToCloud(
  session: AuthSession,
  recentlyPlayed: Track[],
): Promise<void> {
  if (!SUPABASE_CONFIGURED || session.mode !== 'supabase' || !session.accessToken) return;
  const headers = authHeaders(session.accessToken);
  try {
    await fetch(`${SUPABASE_URL}/rest/v1/profiles?on_conflict=id`, {
      method: 'POST',
      headers: { ...headers, Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({
        id: session.userId,
        display_name: session.displayName,
        settings: { recentlyPlayed: recentlyPlayed.slice(0, 24) },
        updated_at: new Date().toISOString(),
      }),
    });
  } catch {
    // keep local state intact
  }
}

export async function syncPlaylistToCloud(
  session: AuthSession,
  playlist: Playlist,
): Promise<void> {
  if (!SUPABASE_CONFIGURED || session.mode !== 'supabase' || !session.accessToken) return;
  const headers = authHeaders(session.accessToken);
  try {
    await fetch(`${SUPABASE_URL}/rest/v1/playlists?on_conflict=id`, {
      method: 'POST',
      headers: { ...headers, Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({
        id: playlist.id,
        user_id: session.userId,
        name: playlist.name,
        description: playlist.description ?? null,
        updated_at: playlist.updatedAt,
      }),
    });
  } catch {
    // keep local state intact
  }
}

export async function deletePlaylistFromCloud(
  session: AuthSession,
  playlistId: string,
): Promise<void> {
  if (!SUPABASE_CONFIGURED || session.mode !== 'supabase' || !session.accessToken) return;
  const headers = authHeaders(session.accessToken);
  try {
    await fetch(
      `${SUPABASE_URL}/rest/v1/playlists?user_id=eq.${session.userId}&id=eq.${encodeURIComponent(playlistId)}`,
      { method: 'DELETE', headers },
    );
  } catch {
    // keep local state intact
  }
}

/**
 * Listen Together Cross-Device Sync Client
 * Uses the live backend API_BASE (https://musicworm.onrender.com in prod)
 * for cross-device room creation, join, playback sync, presence, and chat,
 * paired with BroadcastChannel for zero-latency same-device tabs.
 */
export type RoomConnectionStatus = 'connected' | 'reconnecting' | 'disconnected';

export interface RoomEventPayload {
  kind: 'playback' | 'chat' | 'presence' | 'queue-request' | 'snapshot' | 'status' | 'voice';
  state?: RoomPlaybackState;
  message?: RoomChatMessage;
  messages?: RoomChatMessage[];
  participants?: RoomParticipant[];
  participant?: RoomParticipant;
  voiceChunks?: RoomVoiceChunk[];
  voiceChunk?: RoomVoiceChunk;
  serverTimeOffsetMs?: number;
  track?: Track;
  status?: RoomConnectionStatus;
}

export class ListenTogetherClient {
  private channel: BroadcastChannel | null = null;
  private pollTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private lastUpdatedAt = 0;
  private selfParticipant: RoomParticipant | null = null;
  private serverTimeOffsetMs = 0;
  private seenVoiceIds = new Set<string>();
  public roomCode: string | null = null;

  public getServerTimeOffsetMs(): number {
    return this.serverTimeOffsetMs;
  }

  /** NTP-style ping/pong measuring serverTimeOffset & round-trip latency (rtt / 2). */
  public async syncServerClock(): Promise<number> {
    try {
      const t0 = Date.now();
      const res = await fetch(`${API_BASE}/time`);
      const t1 = Date.now();
      if (!res.ok) return this.serverTimeOffsetMs;
      const { serverTime } = (await res.json()) as { serverTime?: number };
      if (typeof serverTime === 'number' && Number.isFinite(serverTime)) {
        const rttHalf = (t1 - t0) / 2;
        this.serverTimeOffsetMs = Math.round(serverTime + rttHalf - t1);
      }
    } catch {
      // keep previous offset
    }
    return this.serverTimeOffsetMs;
  }

  async createRoom(
    participant: RoomParticipant,
    initial: { track: Track | null; isPlaying: boolean; positionSec: number },
    onEvent: (ev: RoomEventPayload) => void,
  ): Promise<string> {
    const fallbackCode = generateRoomCode();
    await this.syncServerClock();
    try {
      const res = await fetch(`${API_BASE}/rooms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: fallbackCode,
          participant,
          track: initial.track,
          isPlaying: initial.isPlaying,
          positionSec: initial.positionSec,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          code: string;
          state: RoomPlaybackState;
          participants: RoomParticipant[];
          messages: RoomChatMessage[];
        };
        this.startSession(data.code, participant, onEvent, 'connected');
        onEvent({
          kind: 'snapshot',
          state: data.state,
          participants: data.participants,
          messages: data.messages,
        });
        return data.code;
      }
    } catch {
      // Fall back to local multi-tab room if backend is unreachable
    }
    this.startSession(fallbackCode, participant, onEvent, 'reconnecting');
    return fallbackCode;
  }

  async joinRoom(
    code: string,
    participant: RoomParticipant,
    onEvent: (ev: RoomEventPayload) => void,
  ): Promise<string> {
    const normalized = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
    await this.syncServerClock();
    try {
      const res = await fetch(`${API_BASE}/rooms/${encodeURIComponent(normalized)}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ participant }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          code: string;
          state: RoomPlaybackState;
          participants: RoomParticipant[];
          messages: RoomChatMessage[];
        };
        this.lastUpdatedAt = data.state?.updatedAt ?? 0;
        this.startSession(data.code, participant, onEvent, 'connected');
        onEvent({
          kind: 'snapshot',
          state: data.state,
          participants: data.participants,
          messages: data.messages,
        });
        return data.code;
      }
    } catch {
      // Fall back gracefully
    }
    this.startSession(normalized, participant, onEvent, 'reconnecting');
    return normalized;
  }

  private startSession(
    roomCode: string,
    participant: RoomParticipant,
    onEvent: (ev: RoomEventPayload) => void,
    initialStatus: RoomConnectionStatus,
  ) {
    this.disconnect();
    this.roomCode = roomCode.toUpperCase();
    this.selfParticipant = participant;
    onEvent({ kind: 'status', status: initialStatus });

    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(`opplayer-room:${this.roomCode}`);
      this.channel.onmessage = (e) => {
        if (e.data) onEvent(e.data as RoomEventPayload);
      };
    }

    // Poll backend room state cleanly for cross-device sync
    const poll = async () => {
      if (!this.roomCode) return;
      try {
        const res = await fetch(`${API_BASE}/rooms/${encodeURIComponent(this.roomCode)}`);
        if (!res.ok) {
          onEvent({ kind: 'status', status: 'reconnecting' });
          return;
        }
        const data = (await res.json()) as {
          serverTime?: number;
          state: RoomPlaybackState;
          participants: RoomParticipant[];
          messages: RoomChatMessage[];
          voiceChunks?: RoomVoiceChunk[];
        };
        onEvent({ kind: 'status', status: 'connected' });
        const remoteUpdated = data.state?.updatedAt ?? 0;
        const shouldApplyPlayback =
          remoteUpdated > this.lastUpdatedAt && data.state?.updatedBy !== this.selfParticipant?.name;
        if (remoteUpdated > this.lastUpdatedAt) {
          this.lastUpdatedAt = remoteUpdated;
        }
        if (Array.isArray(data.voiceChunks)) {
          for (const vc of data.voiceChunks) {
            if (
              !this.seenVoiceIds.has(vc.id) &&
              vc.senderId !== this.selfParticipant?.id &&
              Date.now() - vc.timestamp < 8000
            ) {
              this.seenVoiceIds.add(vc.id);
              onEvent({ kind: 'voice', voiceChunk: vc });
            }
          }
          if (this.seenVoiceIds.size > 60) {
            const arr = [...this.seenVoiceIds].slice(-30);
            this.seenVoiceIds = new Set(arr);
          }
        }
        onEvent({
          kind: 'snapshot',
          state: shouldApplyPlayback ? data.state : undefined,
          participants: data.participants,
          messages: data.messages,
          serverTimeOffsetMs: this.serverTimeOffsetMs,
        });
      } catch {
        onEvent({ kind: 'status', status: 'reconnecting' });
      }
    };

    this.pollTimer = window.setInterval(() => void poll(), 1200);
    this.heartbeatTimer = window.setInterval(() => {
      if (!this.roomCode || !this.selfParticipant) return;
      void fetch(`${API_BASE}/rooms/${encodeURIComponent(this.roomCode)}/heartbeat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ participant: this.selfParticipant }),
      }).catch(() => undefined);
    }, 15_000);
  }

  sendPlayback(state: RoomPlaybackState) {
    this.lastUpdatedAt = state.updatedAt;
    this.channel?.postMessage({ kind: 'playback', state });
    if (!this.roomCode) return;
    void fetch(`${API_BASE}/rooms/${encodeURIComponent(this.roomCode)}/state`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        track: state.track,
        isPlaying: state.isPlaying,
        positionSec: state.positionSec,
        updatedBy: state.updatedBy,
        participantId: this.selfParticipant?.id,
      }),
    }).catch(() => undefined);
  }

  sendChat(message: RoomChatMessage) {
    this.channel?.postMessage({ kind: 'chat', message });
    if (!this.roomCode) return;
    void fetch(`${API_BASE}/rooms/${encodeURIComponent(this.roomCode)}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message,
        participantId: this.selfParticipant?.id,
      }),
    }).catch(() => undefined);
  }

  sendVoiceChunk(chunk: Omit<RoomVoiceChunk, 'roomCode' | 'timestamp'>) {
    if (!this.roomCode) return;
    const payload: RoomVoiceChunk = {
      ...chunk,
      roomCode: this.roomCode,
      timestamp: Date.now(),
    };
    this.channel?.postMessage({ kind: 'voice', voiceChunk: payload });
    void fetch(`${API_BASE}/rooms/${encodeURIComponent(this.roomCode)}/voice`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).catch(() => undefined);
  }

  send(payload: RoomEventPayload) {
    if (payload.kind === 'playback' && payload.state) {
      this.sendPlayback(payload.state);
    } else if (payload.kind === 'chat' && payload.message) {
      this.sendChat(payload.message);
    } else {
      this.channel?.postMessage(payload);
    }
  }

  disconnect() {
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.heartbeatTimer !== null) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    this.channel?.close();
    this.channel = null;
    this.roomCode = null;
    this.selfParticipant = null;
  }
}

export function compensateDrift(
  positionSec: number,
  updatedAt: number,
  isPlaying: boolean,
  serverTimeOffsetMs = 0,
): number {
  if (!isPlaying) return positionSec;
  const nowServerTime = Date.now() + serverTimeOffsetMs;
  const elapsedSec = Math.max(0, (nowServerTime - updatedAt) / 1000);
  return positionSec + elapsedSec;
}

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}
