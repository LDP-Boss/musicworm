import type {
  ApiDebugEntry,
  LyricsResponse,
  RadioResponse,
  SearchResponse,
  Track,
} from '@have-n/shared';
import { EMPTY_ARTWORK_URL } from '../data/catalog';

const DEFAULT_PUBLIC_API = 'https://musicworm.onrender.com';

export const API_BASE = (
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() ||
  (import.meta.env.DEV ? '/api' : DEFAULT_PUBLIC_API)
).replace(/\/$/, '');

const PUBLIC_STREAM_BASE = (
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() || DEFAULT_PUBLIC_API
).replace(/\/$/, '');

export function normalizeStreamUrl(url?: string): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('/proxy/audio')) {
    return `${PUBLIC_STREAM_BASE}${trimmed}`;
  }
  if (trimmed.startsWith('/api/proxy/audio')) {
    return `${PUBLIC_STREAM_BASE}${trimmed.replace(/^\/api/, '')}`;
  }
  return trimmed;
}

export function normalizeTrack(track: Track): Track {
  const normalizedStream = normalizeStreamUrl(track.streamUrl);
  const artworkUrl = track.artworkUrl?.trim() ? track.artworkUrl : EMPTY_ARTWORK_URL;
  return {
    ...track,
    artworkUrl,
    streamUrl: normalizedStream,
  };
}

type DebugListener = (entry: ApiDebugEntry) => void;
const debugListeners = new Set<DebugListener>();

export function subscribeApiDebug(fn: DebugListener): () => void {
  debugListeners.add(fn);
  return () => debugListeners.delete(fn);
}

function emitDebug(entry: ApiDebugEntry) {
  for (const fn of debugListeners) fn(entry);
}

async function fetchJsonWithLog<T>(
  path: string,
  init?: RequestInit & { timeoutMs?: number },
): Promise<T> {
  const url = `${API_BASE}${path}`;
  const start = performance.now();
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const timeoutMs = init?.timeoutMs ?? 9000;
  const externalSignal = init?.signal;

  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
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
    if (!externalSignal?.aborted) {
      emitDebug({
        id,
        timestamp: new Date().toLocaleTimeString(),
        method: init?.method ?? 'GET',
        url,
        status: 0,
        latencyMs,
        error: (err as Error).message,
      });
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
  }
}

export async function searchTracks(
  query: string,
  options?: { limit?: number; signal?: AbortSignal },
): Promise<SearchResponse> {
  const limit = options?.limit ?? 18;
  try {
    const data = await fetchJsonWithLog<SearchResponse>(
      `/search?q=${encodeURIComponent(query)}&limit=${limit}`,
      { signal: options?.signal, timeoutMs: 9000 },
    );
    return {
      ...data,
      results: (data.results ?? []).filter((t) => !t.isDemoSynth && t.source !== 'demo').map(normalizeTrack),
    };
  } catch (err) {
    if (options?.signal?.aborted) throw err;
    return {
      query,
      results: [],
      sources: { jiosaavn: 0, gaana: 0, youtube: 0, spotify: 0, local: 0, demo: 0 },
      cached: false,
      warnings: ['Could not reach the opplayer API server. Please try again shortly.'],
      latencyMs: 0,
    };
  }
}

export async function fetchYouTubeMusic(query: string, limit = 10): Promise<Track[]> {
  try {
    const res = await fetchJsonWithLog<{ results?: Track[] }>(
      `/youtube-music?q=${encodeURIComponent(query)}&limit=${limit}`,
      { timeoutMs: 9000 },
    );
    return (res.results ?? []).filter((t) => !t.isDemoSynth && t.source !== 'demo').map(normalizeTrack);
  } catch {
    return [];
  }
}

export async function resolveTrackStream(track: Track): Promise<Track> {
  const normalized = normalizeTrack(track);
  if (normalized.source === 'local' || normalized.streamUrl) {
    return normalized;
  }

  // 1. Try /stream endpoint
  try {
    const res = await fetchJsonWithLog<{ streamUrl?: string | null }>(
      `/stream?id=${encodeURIComponent(normalized.sourceId || normalized.id)}`,
      { timeoutMs: 7000 },
    );
    if (res.streamUrl) {
      return {
        ...normalized,
        streamUrl: normalizeStreamUrl(res.streamUrl),
        isDemoSynth: false,
      };
    }
  } catch {
    // Continue to /search resolution
  }

  // 2. Fallback: search by title + artist for a real playable stream
  try {
    const lookup = `${normalized.title} ${normalized.artist}`.trim();
    const res = await fetchJsonWithLog<SearchResponse>(
      `/search?q=${encodeURIComponent(lookup)}&limit=8`,
      { timeoutMs: 8500 },
    );
    const titleLower = normalized.title.toLowerCase();
    const playable = (res.results ?? [])
      .filter((t) => !t.isDemoSynth && t.source !== 'demo')
      .map(normalizeTrack)
      .filter((t) => Boolean(t.streamUrl));
    const match = playable.find((t) => t.title.toLowerCase() === titleLower) ?? playable[0];
    if (match?.streamUrl) {
      return {
        ...normalized,
        streamUrl: match.streamUrl,
        duration: normalized.duration || match.duration,
        isDemoSynth: false,
      };
    }
  } catch {
    // No live stream resolved
  }

  return normalized;
}

export async function fetchTrackLyrics(track: Track): Promise<LyricsResponse> {
  try {
    const params = new URLSearchParams({
      track_name: track.title,
      artist_name: track.artist,
      duration: String(Math.round(track.duration)),
      track_id: track.id,
    });
    const res = await fetchJsonWithLog<LyricsResponse>(`/lyrics?${params.toString()}`);
    if (res.source === 'demo') {
      return {
        trackId: track.id,
        title: track.title,
        artist: track.artist,
        source: 'none',
        synced: false,
        lines: [],
      };
    }
    return res;
  } catch {
    return {
      trackId: track.id,
      title: track.title,
      artist: track.artist,
      source: 'none',
      synced: false,
      lines: [],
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
    const res = await fetchJsonWithLog<RadioResponse>(`/radio?${params.toString()}`);
    return {
      ...res,
      tracks: (res.tracks ?? []).filter((t) => !t.isDemoSynth && t.source !== 'demo').map(normalizeTrack),
    };
  } catch {
    return {
      seedTrackId: seed.id,
      seedTitle: seed.title,
      tracks: [],
      sourcesUsed: [],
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
    return { matches: [] };
  }
}

export async function checkApiHealth() {
  return fetchJsonWithLog<Record<string, unknown>>('/health');
}
