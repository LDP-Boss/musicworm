import type {
  ApiDebugEntry,
  LyricsResponse,
  RadioResponse,
  SearchResponse,
  Track,
} from '@have-n/shared';
import { DEMO_TRACKS, getDemoLyricsForTrack } from '../data/catalog';

const API_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') || '/api';

type DebugListener = (entry: ApiDebugEntry) => void;
const debugListeners = new Set<DebugListener>();

export function subscribeApiDebug(fn: DebugListener): () => void {
  debugListeners.add(fn);
  return () => debugListeners.delete(fn);
}

function emitDebug(entry: ApiDebugEntry) {
  for (const fn of debugListeners) fn(entry);
}

async function fetchJsonWithLog<T>(path: string, init?: RequestInit): Promise<T> {
  const url = `${API_BASE}${path}`;
  const start = performance.now();
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(url, { ...init, signal: controller.signal }).finally(() =>
      clearTimeout(timer),
    );
    const latencyMs = Math.round(performance.now() - start);
    const cache = res.headers.get('X-Cache') ?? undefined;
    const json = (await res.json()) as T;
    emitDebug({
      id,
      timestamp: new Date().toLocaleTimeString(),
      method: init?.method ?? 'GET',
      url,
      status: res.status,
      latencyMs,
      cache,
      responsePreview: json,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return json;
  } catch (err) {
    const latencyMs = Math.round(performance.now() - start);
    emitDebug({
      id,
      timestamp: new Date().toLocaleTimeString(),
      method: init?.method ?? 'GET',
      url,
      status: 0,
      latencyMs,
      error: (err as Error).message,
    });
    throw err;
  }
}

export async function searchTracks(query: string): Promise<SearchResponse> {
  try {
    return await fetchJsonWithLog<SearchResponse>(
      `/search?q=${encodeURIComponent(query)}&limit=18`,
    );
  } catch {
    const q = query.trim().toLowerCase();
    const results = q
      ? DEMO_TRACKS.filter(
          (t) =>
            t.title.toLowerCase().includes(q) ||
            t.artist.toLowerCase().includes(q) ||
            t.album.toLowerCase().includes(q) ||
            (t.language ?? '').toLowerCase().includes(q) ||
            (t.genre ?? '').toLowerCase().includes(q),
        )
      : DEMO_TRACKS;
    return {
      query,
      results: results.length ? results : DEMO_TRACKS,
      sources: {
        jiosaavn: 0,
        gaana: 0,
        youtube: 0,
        spotify: 0,
        local: 0,
        demo: results.length || DEMO_TRACKS.length,
      },
      cached: false,
      warnings: ['API router offline — serving built-in Music Worm demo catalog.'],
      latencyMs: 0,
    };
  }
}

export async function fetchTrackLyrics(track: Track): Promise<LyricsResponse> {
  try {
    const params = new URLSearchParams({
      track_name: track.title,
      artist_name: track.artist,
      duration: String(Math.round(track.duration)),
      track_id: track.id,
    });
    return await fetchJsonWithLog<LyricsResponse>(`/lyrics?${params.toString()}`);
  } catch {
    return {
      trackId: track.id,
      title: track.title,
      artist: track.artist,
      source: 'demo',
      synced: true,
      lines: getDemoLyricsForTrack(track),
      cached: false,
    };
  }
}

export async function fetchRadioRecommendations(seed: Track, limit = 8): Promise<RadioResponse> {
  try {
    const params = new URLSearchParams({
      seedId: seed.id,
      title: seed.title,
      artist: seed.artist,
      limit: String(limit),
    });
    return await fetchJsonWithLog<RadioResponse>(`/radio?${params.toString()}`);
  } catch {
    const others = DEMO_TRACKS.filter((t) => t.id !== seed.id);
    const sameLang = others.filter((t) => t.language === seed.language);
    const rest = others.filter((t) => t.language !== seed.language);
    return {
      seedTrackId: seed.id,
      seedTitle: seed.title,
      tracks: [...sameLang, ...rest].slice(0, limit),
      sourcesUsed: ['local-radio'],
      cached: false,
    };
  }
}

export async function fixLocalMetadata(title: string, artist: string) {
  try {
    return await fetchJsonWithLog<{
      matches: Array<{
        recordingId: string;
        title: string;
        artist: string;
        album: string;
        year?: number;
        artworkUrl?: string;
      }>;
    }>(`/musicbrainz/lookup?title=${encodeURIComponent(title)}&artist=${encodeURIComponent(artist)}`);
  } catch {
    return {
      matches: [
        {
          recordingId: `local-mb-${Date.now()}`,
          title,
          artist: artist || 'Independent Artist',
          album: 'Recovered Album Metadata',
          year: new Date().getFullYear(),
        },
      ],
    };
  }
}

export async function checkApiHealth() {
  return fetchJsonWithLog<Record<string, unknown>>('/health');
}
