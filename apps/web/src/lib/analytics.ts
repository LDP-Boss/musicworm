import type { Track, TrackSource } from '@have-n/shared';
import { API_BASE } from './api';
import { cleanArtistLabel } from './format';

export const PROFILE_STORAGE_KEY = 'opplayer_profile';
export const STATS_STORAGE_KEY = 'opplayer_stats_v1';
export const LAST_GREETED_DATE_KEY = 'opplayer_last_greeted_date';

export interface UserProfile {
  device_id: string;
  display_name: string;
  favorite_genres: string[];
  created_at: string;
}

export interface SongPlayStat {
  trackId: string;
  sourceId?: string;
  title: string;
  artist: string;
  artwork: string;
  source: TrackSource;
  streamUrl?: string;
  duration: number;
  playCount: number;
  totalSeconds: number;
}

export interface ListeningStats {
  device_id: string;
  display_name: string;
  totalPlaytimeSeconds: number;
  songsCompletedCount: number;
  songPlayCounts: Record<string, SongPlayStat>;
  interests: string[];
  artist_counts: Record<string, number>;
  last_active_at: string;
}

function generateDeviceId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    // fallback below
  }
  return `dev-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function getTodayDateString(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getDailyGreeting(displayName: string): string | null {
  try {
    const today = getTodayDateString();
    if (localStorage.getItem(LAST_GREETED_DATE_KEY) === today) return null;
    localStorage.setItem(LAST_GREETED_DATE_KEY, today);
  } catch {
    return null;
  }

  const name = displayName.trim() || 'Listener';
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return `Good morning, ${name}`;
  if (hour >= 12 && hour < 17) return `Good afternoon, ${name}`;
  if (hour >= 17 && hour < 22) return `Good evening, ${name}`;
  return `Late night vibes, ${name}`;
}

export function loadUserProfile(): UserProfile | null {
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<UserProfile>;
    if (!parsed.device_id || !parsed.display_name) return null;
    return {
      device_id: parsed.device_id,
      display_name: parsed.display_name,
      favorite_genres: Array.isArray(parsed.favorite_genres) ? parsed.favorite_genres : [],
      created_at: parsed.created_at || new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveUserProfile(displayName: string, favoriteGenres: string[]): UserProfile {
  const existing = loadUserProfile();
  const profile: UserProfile = {
    device_id: existing?.device_id || generateDeviceId(),
    display_name: displayName.trim() || 'Listener',
    favorite_genres: [...new Set(favoriteGenres.map((g) => g.trim()).filter(Boolean))],
    created_at: existing?.created_at || new Date().toISOString(),
  };
  try {
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // ignore storage errors
  }
  const currentStats = loadListeningStats(profile);
  const nextStats: ListeningStats = {
    ...currentStats,
    device_id: profile.device_id,
    display_name: profile.display_name,
    interests: [...new Set([...profile.favorite_genres, ...currentStats.interests])].slice(0, 20),
    last_active_at: new Date().toISOString(),
  };
  saveListeningStats(nextStats);
  void syncAnalyticsToBackend(nextStats);
  return profile;
}

export function loadListeningStats(profile?: UserProfile | null): ListeningStats {
  const activeProfile = profile ?? loadUserProfile();
  const fallbackId = activeProfile?.device_id || generateDeviceId();
  const fallbackName = activeProfile?.display_name || 'Listener';
  const fallbackGenres = activeProfile?.favorite_genres || [];

  try {
    const raw = localStorage.getItem(STATS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      // Migrate seamlessly from earlier total_listen_seconds / songs_played_count keys
      const totalPlaytimeSeconds =
        typeof parsed.totalPlaytimeSeconds === 'number' && Number.isFinite(parsed.totalPlaytimeSeconds)
          ? parsed.totalPlaytimeSeconds
          : typeof parsed.total_listen_seconds === 'number' && Number.isFinite(parsed.total_listen_seconds)
            ? parsed.total_listen_seconds
            : 0;
      const songsCompletedCount =
        typeof parsed.songsCompletedCount === 'number' && Number.isFinite(parsed.songsCompletedCount)
          ? parsed.songsCompletedCount
          : typeof parsed.songs_played_count === 'number' && Number.isFinite(parsed.songs_played_count)
            ? parsed.songs_played_count
            : 0;

      return {
        device_id: typeof parsed.device_id === 'string' ? parsed.device_id : fallbackId,
        display_name: typeof parsed.display_name === 'string' ? parsed.display_name : fallbackName,
        totalPlaytimeSeconds,
        songsCompletedCount,
        songPlayCounts:
          parsed.songPlayCounts && typeof parsed.songPlayCounts === 'object'
            ? (parsed.songPlayCounts as Record<string, SongPlayStat>)
            : {},
        interests: Array.isArray(parsed.interests) ? (parsed.interests as string[]) : fallbackGenres,
        artist_counts:
          parsed.artist_counts && typeof parsed.artist_counts === 'object'
            ? (parsed.artist_counts as Record<string, number>)
            : {},
        last_active_at:
          typeof parsed.last_active_at === 'string' ? parsed.last_active_at : new Date().toISOString(),
      };
    }
  } catch {
    // ignore malformed json
  }

  return {
    device_id: fallbackId,
    display_name: fallbackName,
    totalPlaytimeSeconds: 0,
    songsCompletedCount: 0,
    songPlayCounts: {},
    interests: [...fallbackGenres],
    artist_counts: {},
    last_active_at: new Date().toISOString(),
  };
}

// In-memory write batching so mobile flash storage & cellular/Wi-Fi radios can sleep.
// Efficiency Mode stretches flushes to 60s local / 5m remote Supabase sync.
const NORMAL_LOCAL_FLUSH_MS = 30_000;
const ECO_LOCAL_FLUSH_MS = 60_000;
const NORMAL_REMOTE_SYNC_MS = 150_000; // 2.5 minutes
const ECO_REMOTE_SYNC_MS = 300_000; // 5 minutes

let analyticsEfficiencyMode = false;
let memStatsCache: ListeningStats | null = null;
let lastLocalFlushMs = 0;
let lastRemoteSyncMs = 0;
let dirtyLocal = false;
let dirtyRemote = false;

export function setAnalyticsEfficiencyMode(enabled: boolean): void {
  analyticsEfficiencyMode = enabled;
}

export function saveListeningStats(stats: ListeningStats): void {
  memStatsCache = stats;
  dirtyLocal = true;
  dirtyRemote = true;
  lastLocalFlushMs = Date.now();
  try {
    localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify(stats));
    dirtyLocal = false;
  } catch {
    // ignore storage errors
  }
}

export function flushListeningStats(forceRemoteSync = false): ListeningStats {
  const stats = memStatsCache ?? loadListeningStats();
  const now = Date.now();
  if (dirtyLocal) {
    lastLocalFlushMs = now;
    try {
      localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify(stats));
      dirtyLocal = false;
    } catch {
      // ignore storage errors
    }
  }
  const remoteDebounceMs = analyticsEfficiencyMode ? ECO_REMOTE_SYNC_MS : NORMAL_REMOTE_SYNC_MS;
  if (dirtyRemote && (forceRemoteSync || now - lastRemoteSyncMs >= remoteDebounceMs)) {
    lastRemoteSyncMs = now;
    dirtyRemote = false;
    void syncAnalyticsToBackend(stats);
  }
  return stats;
}

export function recordListeningSeconds(deltaSeconds: number, track?: Track | null): ListeningStats {
  const stats = memStatsCache ?? loadListeningStats();
  const delta = Math.max(0, Math.round(deltaSeconds));
  const songPlayCounts = { ...stats.songPlayCounts };

  if (track?.id && delta > 0) {
    const prev = songPlayCounts[track.id];
    songPlayCounts[track.id] = {
      trackId: track.id,
      sourceId: track.sourceId,
      title: track.title,
      artist: track.artist,
      artwork: track.artworkUrl || prev?.artwork || '',
      source: track.source,
      streamUrl: track.streamUrl || prev?.streamUrl,
      duration: track.duration || prev?.duration || 0,
      playCount: prev?.playCount || 0,
      totalSeconds: (prev?.totalSeconds || 0) + delta,
    };
  }

  const next: ListeningStats = {
    ...stats,
    totalPlaytimeSeconds: stats.totalPlaytimeSeconds + delta,
    songPlayCounts,
    last_active_at: new Date().toISOString(),
  };
  memStatsCache = next;
  dirtyLocal = true;
  dirtyRemote = true;

  const now = Date.now();
  const localFlushMs = analyticsEfficiencyMode ? ECO_LOCAL_FLUSH_MS : NORMAL_LOCAL_FLUSH_MS;
  if (now - lastLocalFlushMs >= localFlushMs) {
    return flushListeningStats(false);
  }
  return next;
}

export function recordSongPlayCompleted(track: Track): ListeningStats {
  const profile = loadUserProfile();
  const stats = memStatsCache ?? loadListeningStats(profile);
  const primaryArtist = cleanArtistLabel(track.artist.split(',')[0] || track.artist);
  const artistCounts = { ...stats.artist_counts };
  if (primaryArtist && primaryArtist !== 'Unknown Artist') {
    artistCounts[primaryArtist] = (artistCounts[primaryArtist] || 0) + 1;
  }

  const songPlayCounts = { ...stats.songPlayCounts };
  const prev = songPlayCounts[track.id];
  songPlayCounts[track.id] = {
    trackId: track.id,
    sourceId: track.sourceId,
    title: track.title,
    artist: track.artist,
    artwork: track.artworkUrl || prev?.artwork || '',
    source: track.source,
    streamUrl: track.streamUrl || prev?.streamUrl,
    duration: track.duration || prev?.duration || 0,
    playCount: (prev?.playCount || 0) + 1,
    totalSeconds: prev?.totalSeconds || 0,
  };

  const topArtists = Object.entries(artistCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([name]) => name);

  const genreHint = track.genre || track.language;
  const interests = [
    ...new Set([
      ...(profile?.favorite_genres ?? []),
      ...(genreHint ? [genreHint] : []),
      ...topArtists,
    ]),
  ].slice(0, 18);

  const next: ListeningStats = {
    ...stats,
    songsCompletedCount: stats.songsCompletedCount + 1,
    songPlayCounts,
    artist_counts: artistCounts,
    interests,
    last_active_at: new Date().toISOString(),
  };
  saveListeningStats(next);
  // Song completion triggers a debounced sync (or immediate if >= 2.5m since last sync)
  lastRemoteSyncMs = Date.now();
  dirtyRemote = false;
  void syncAnalyticsToBackend(next);
  return next;
}

export function getTopSongs(stats: ListeningStats, limit = 5): SongPlayStat[] {
  return Object.values(stats.songPlayCounts || {})
    .filter((s) => s && s.trackId && (s.playCount > 0 || s.totalSeconds >= 20))
    .sort((a, b) => {
      if (b.playCount !== a.playCount) return b.playCount - a.playCount;
      return b.totalSeconds - a.totalSeconds;
    })
    .slice(0, limit);
}

export async function syncAnalyticsToBackend(stats: ListeningStats): Promise<void> {
  if (!stats.device_id || !stats.display_name) return;
  try {
    await fetch(`${API_BASE}/analytics/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        device_id: stats.device_id,
        display_name: stats.display_name,
        total_listen_seconds: stats.totalPlaytimeSeconds,
        songs_played_count: stats.songsCompletedCount,
        interests: stats.interests,
        last_active_at: stats.last_active_at,
      }),
    });
  } catch {
    // non-blocking best-effort sync
  }
}

export function formatListenTime(seconds: number): string {
  const mins = Math.floor(Math.max(0, seconds) / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return `${hrs}h ${rem}m`;
}
