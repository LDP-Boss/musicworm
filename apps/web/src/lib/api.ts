import type {
  ApiDebugEntry,
  LyricsResponse,
  RadioResponse,
  SearchResponse,
  Track,
} from '@have-n/shared';
import { DEMO_TRACKS, getDemoLyricsForTrack } from '../data/catalog';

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
  return normalizedStream !== track.streamUrl
    ? { ...track, streamUrl: normalizedStream }
    : track;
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
  const timeoutMs = init?.timeoutMs ?? 8000;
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
      { signal: options?.signal, timeoutMs: 8000 },
    );
    return {
      ...data,
      results: (data.results ?? []).map(normalizeTrack),
    };
  } catch (err) {
    if (options?.signal?.aborted) throw err;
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
      results,
      sources: {
        jiosaavn: 0,
        gaana: 0,
        youtube: 0,
        spotify: 0,
        local: 0,
        demo: results.length,
      },
      cached: false,
      warnings: ['API router offline — serving matching built-in opplayer catalog.'],
      latencyMs: 0,
    };
  }
}

/**
 * Ensures any selected non-demo track has a real, full backend streamUrl
 * before playback. Queries /stream first, then falls back to /search lookup
 * by title + artist (e.g. for YouTube/Spotify/album tracks without direct audio URLs).
 */
export async function resolveTrackStream(track: Track): Promise<Track> {
  const normalized = normalizeTrack(track);
  if (normalized.isDemoSynth || normalized.source === 'local' || normalized.streamUrl) {
    return normalized;
  }

  // 1. Try /stream endpoint
  try {
    const res = await fetchJsonWithLog<{
      streamUrl?: string | null;
      isDemoSynth?: boolean;
      synthPreset?: Track['synthPreset'];
    }>(`/stream?id=${encodeURIComponent(normalized.sourceId || normalized.id)}`, {
      timeoutMs: 6500,
    });
    if (res.streamUrl) {
      return {
        ...normalized,
        streamUrl: normalizeStreamUrl(res.streamUrl),
        isDemoSynth: false,
      };
    }
    if (res.isDemoSynth) {
      return {
        ...normalized,
        isDemoSynth: true,
        synthPreset: res.synthPreset ?? normalized.synthPreset,
      };
    }
  } catch {
    // Continue to /search resolution below
  }

  // 2. Fallback: search for a playable stream matching this track's title & artist
  try {
    const lookup = `${normalized.title} ${normalized.artist}`.trim();
    const res = await fetchJsonWithLog<SearchResponse>(
      `/search?q=${encodeURIComponent(lookup)}&limit=8`,
      { timeoutMs: 7500 },
    );
    const titleLower = normalized.title.toLowerCase();
    const playable = (res.results ?? []).map(normalizeTrack).filter((t) => Boolean(t.streamUrl));
    const exact = playable.find((t) => t.title.toLowerCase() === titleLower);
    const match = exact ?? playable[0];
    if (match?.streamUrl) {
      return {
        ...normalized,
        streamUrl: match.streamUrl,
        duration: normalized.duration || match.duration,
        isDemoSynth: false,
      };
    }
  } catch {
    // No live stream found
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
    const res = await fetchJsonWithLog<RadioResponse>(`/radio?${params.toString()}`);
    return {
      ...res,
      tracks: (res.tracks ?? []).map(normalizeTrack),
    };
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
