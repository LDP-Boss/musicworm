import type { Track } from '@have-n/shared';
import { API_BASE } from './api';
import { cleanArtistLabel } from './format';

export const PROFILE_STORAGE_KEY = 'opplayer_profile';
export const STATS_STORAGE_KEY = 'opplayer_stats_v1';

export interface UserProfile {
  device_id: string;
  display_name: string;
  favorite_genres: string[];
  created_at: string;
}

export interface ListeningStats {
  device_id: string;
  display_name: string;
  total_listen_seconds: number;
  songs_played_count: number;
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
      const parsed = JSON.parse(raw) as Partial<ListeningStats>;
      return {
        device_id: parsed.device_id || fallbackId,
        display_name: parsed.display_name || fallbackName,
        total_listen_seconds:
          typeof parsed.total_listen_seconds === 'number' && Number.isFinite(parsed.total_listen_seconds)
            ? parsed.total_listen_seconds
            : 0,
        songs_played_count:
          typeof parsed.songs_played_count === 'number' && Number.isFinite(parsed.songs_played_count)
            ? parsed.songs_played_count
            : 0,
        interests: Array.isArray(parsed.interests) ? parsed.interests : fallbackGenres,
        artist_counts:
          parsed.artist_counts && typeof parsed.artist_counts === 'object' ? parsed.artist_counts : {},
        last_active_at: parsed.last_active_at || new Date().toISOString(),
      };
    }
  } catch {
    // ignore malformed json
  }

  return {
    device_id: fallbackId,
    display_name: fallbackName,
    total_listen_seconds: 0,
    songs_played_count: 0,
    interests: [...fallbackGenres],
    artist_counts: {},
    last_active_at: new Date().toISOString(),
  };
}

export function saveListeningStats(stats: ListeningStats): void {
  try {
    localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify(stats));
  } catch {
    // ignore storage errors
  }
}

export function recordListeningSeconds(deltaSeconds: number): ListeningStats {
  const stats = loadListeningStats();
  const next: ListeningStats = {
    ...stats,
    total_listen_seconds: stats.total_listen_seconds + Math.max(0, Math.round(deltaSeconds)),
    last_active_at: new Date().toISOString(),
  };
  saveListeningStats(next);
  return next;
}

export function recordSongPlayCompleted(track: Track): ListeningStats {
  const profile = loadUserProfile();
  const stats = loadListeningStats(profile);
  const primaryArtist = cleanArtistLabel(track.artist.split(',')[0] || track.artist);
  const artistCounts = { ...stats.artist_counts };
  if (primaryArtist && primaryArtist !== 'Unknown Artist') {
    artistCounts[primaryArtist] = (artistCounts[primaryArtist] || 0) + 1;
  }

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
    songs_played_count: stats.songs_played_count + 1,
    artist_counts: artistCounts,
    interests,
    last_active_at: new Date().toISOString(),
  };
  saveListeningStats(next);
  void syncAnalyticsToBackend(next);
  return next;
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
        total_listen_seconds: stats.total_listen_seconds,
        songs_played_count: stats.songs_played_count,
        interests: stats.interests,
        last_active_at: stats.last_active_at,
      }),
    });
  } catch {
    // non-blocking best-effort sync
  }
}

export function formatListenTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return `${hrs}h ${rem}m`;
}
