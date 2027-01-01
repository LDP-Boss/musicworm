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

export function stripSourcePrefix(rawId?: string): string {
  return (rawId || '').replace(/^(yt-|jio-|js-)/, '').trim();
}

function upgradeArtworkQuality(url?: string): string {
  const raw = (url || '').trim();
  if (!raw) return EMPTY_ARTWORK_URL;
  return raw
    .replace(/-(50x50|150x150)\.(jpg|jpeg|png|webp)/i, '-500x500.$2')
    .replace(/_(50x50|150x150)\.(jpg|jpeg|png|webp)/i, '_500x500.$2');
}

export function normalizeTrack(track: Track): Track {
  const normalizedStream = normalizeStreamUrl(track.streamUrl);
  const artworkUrl = upgradeArtworkQuality(track.artworkUrl);
  const sourceId = stripSourcePrefix(track.sourceId || track.id);
  return {
    ...track,
    sourceId: sourceId || track.sourceId,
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

export function isAbortError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof DOMException && err.name === 'AbortError') return true;
  if (err instanceof Error) {
    return err.name === 'AbortError' || err.message.toLowerCase().includes('signal is aborted');
  }
  return false;
}

export class ApiHttpError extends Error {
  public readonly status: number;
  public readonly body: unknown;

  constructor(status: number, body: unknown, message?: string) {
    super(message || `HTTP ${status}`);
    this.name = 'ApiHttpError';
    this.status = status;
    this.body = body;
  }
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
  const timer = setTimeout(() => controller.abort(new Error(`Timeout after ${timeoutMs}ms`)), timeoutMs);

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
    if (!res.ok) throw new ApiHttpError(res.status, json);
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

/* ==========================================================================
   Frontend In-Memory + sessionStorage Search Cache (Instant Repeat / Prefix)
   ========================================================================== */
const SEARCH_CACHE_KEY = 'opplayer_search_cache_v1';
const SEARCH_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CACHE_ENTRIES = 60;

interface CachedSearchEntry {
  data: SearchResponse;
  expiresAt: number;
}

const memSearchCache = new Map<string, CachedSearchEntry>();

function readSessionCache(): Record<string, CachedSearchEntry> {
  try {
    const raw = sessionStorage.getItem(SEARCH_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, CachedSearchEntry>) : {};
  } catch {
    return {};
  }
}

function getCachedSearch(key: string): SearchResponse | null {
  const now = Date.now();
  const mem = memSearchCache.get(key);
  if (mem && mem.expiresAt > now) return mem.data;
  if (mem) memSearchCache.delete(key);

  const sessionMap = readSessionCache();
  const stored = sessionMap[key];
  if (stored && stored.expiresAt > now) {
    memSearchCache.set(key, stored);
    return stored.data;
  }
  return null;
}

function setCachedSearch(key: string, data: SearchResponse): void {
  const entry: CachedSearchEntry = { data, expiresAt: Date.now() + SEARCH_CACHE_TTL_MS };
  memSearchCache.set(key, entry);
  if (memSearchCache.size > MAX_CACHE_ENTRIES) {
    const firstKey = memSearchCache.keys().next().value;
    if (firstKey) memSearchCache.delete(firstKey);
  }
  try {
    const sessionMap = readSessionCache();
    sessionMap[key] = entry;
    const entries = Object.entries(sessionMap)
      .sort((a, b) => b[1].expiresAt - a[1].expiresAt)
      .slice(0, MAX_CACHE_ENTRIES);
    sessionStorage.setItem(SEARCH_CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // ignore storage quota errors
  }
}

export async function searchTracks(
  query: string,
  options?: { limit?: number; signal?: AbortSignal },
): Promise<SearchResponse> {
  const trimmed = query.trim();
  const limit = options?.limit ?? 18;
  const cacheKey = `${trimmed.toLowerCase()}::${limit}`;
  const cached = trimmed ? getCachedSearch(cacheKey) : null;
  if (cached) {
    return { ...cached, cached: true, latencyMs: 1 };
  }

  try {
    const data = await fetchJsonWithLog<
      SearchResponse & { songs?: Track[]; tracks?: Track[]; items?: Track[] }
    >(`/search?q=${encodeURIComponent(trimmed)}&limit=${limit}`, {
      signal: options?.signal,
      timeoutMs: 15_000,
    });
    const rawList =
      (Array.isArray(data.results) && data.results) ||
      (Array.isArray(data.songs) && data.songs) ||
      (Array.isArray(data.tracks) && data.tracks) ||
      (Array.isArray(data.items) && data.items) ||
      [];
    const cleaned: SearchResponse = {
      ...data,
      results: rawList.filter((t) => !t.isDemoSynth && t.source !== 'demo').map(normalizeTrack),
      playlists: Array.isArray(data.playlists) ? data.playlists : [],
    };
    if (trimmed && cleaned.results.length > 0) {
      setCachedSearch(cacheKey, cleaned);
    }
    return cleaned;
  } catch (err) {
    if (options?.signal?.aborted || isAbortError(err)) throw err;
    const apiErr = err instanceof ApiHttpError ? err : null;
    const detail = apiErr
      ? apiErr.status === 429
        ? 'Too many requests (HTTP 429) — please retry in a moment.'
        : `Search request failed (HTTP ${apiErr.status}).`
      : err instanceof Error
        ? err.message
        : 'Could not reach the opplayer API server.';
    console.warn('[opplayer] /search failed:', {
      query: trimmed,
      status: apiErr?.status ?? 0,
      reason: detail,
    });
    return {
      query: trimmed,
      results: [],
      playlists: [],
      sources: { jiosaavn: 0, gaana: 0, youtube: 0, spotify: 0, local: 0, demo: 0 },
      cached: false,
      warnings: [detail],
      latencyMs: 0,
    };
  }
}

export async function fetchHomeRecommendations(options?: {
  interests?: string[];
  artists?: string[];
  excludeIds?: string[];
  limit?: number;
  seedOffset?: number;
  signal?: AbortSignal;
}): Promise<{ results: Track[]; seedsUsed: string[]; pagesUsed: number[] }> {
  const params = new URLSearchParams();
  params.set('limit', String(options?.limit ?? 24));
  if (options?.seedOffset) params.set('seed', String(options.seedOffset));
  if (options?.interests?.length) params.set('interests', options.interests.slice(0, 10).join(','));
  if (options?.artists?.length) params.set('artists', options.artists.slice(0, 8).join(','));
  if (options?.excludeIds?.length) params.set('excludeIds', options.excludeIds.slice(0, 50).join(','));

  try {
    const res = await fetchJsonWithLog<{
      results?: Track[];
      seedsUsed?: string[];
      pagesUsed?: number[];
    }>(`/recommendations?${params.toString()}`, {
      signal: options?.signal,
      timeoutMs: 12_000,
    });
    return {
      results: (res.results ?? []).filter((t) => !t.isDemoSynth && t.source !== 'demo').map(normalizeTrack),
      seedsUsed: Array.isArray(res.seedsUsed) ? res.seedsUsed : [],
      pagesUsed: Array.isArray(res.pagesUsed) ? res.pagesUsed : [],
    };
  } catch (err) {
    if (options?.signal?.aborted) throw err;
    return { results: [], seedsUsed: [], pagesUsed: [] };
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

/**
 * Strips noisy YouTube / video metadata suffixes so title lookups match JioSaavn accurately.
 * e.g. "Ruku Ruku Rukmini - Video Song | Alias Rukmini..." -> "Ruku Ruku Rukmini"
 */
export function cleanTrackTitleForLookup(raw: string): string {
  return raw
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#039;/g, "'")
    .split('|')[0]
    .split('#')[0]
    .replace(
      /[\[(][^\]\)]*(official|video|audio|lyric|lyrics|lyrical|4k|hd|uhd|full song|promo|teaser|trailer|status|whatsapp|song|music video|visualizer|remastered|jukebox|ost|bgm|ft\.|feat\.)[^\]\)]*[\])]/gi,
      ' ',
    )
    .replace(
      /\s[-–—]\s*(official|full|video|audio|lyric|lyrical|music|promo|teaser|4k|hd|song).*$/i,
      '',
    )
    .replace(
      /\s+(official\s+video|video\s+song|lyrical\s+video|full\s+video\s+song|full\s+song|official\s+audio|audio\s+song|music\s+video)$/i,
      '',
    )
    .replace(/["'`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanArtistForLookup(raw: string): string {
  return raw
    .replace(/\s*-\s*Topic$/i, '')
    .replace(
      /\s*(official|vevo|music|records|entertainment|audio|t-series|aditya\s+music|lahari\s+music|sony\s+music|saregama|zee\s+music).*$/i,
      '',
    )
    .replace(/\s+/g, ' ')
    .trim();
}

export async function fetchSearchSuggestions(
  query: string,
  signal?: AbortSignal,
): Promise<string[]> {
  const q = query.trim();
  if (!q) return [];
  try {
    const res = await fetchJsonWithLog<{ suggestions?: string[] }>(
      `/suggestions?q=${encodeURIComponent(q)}`,
      { signal, timeoutMs: 4000 },
    );
    return Array.isArray(res.suggestions) ? res.suggestions : [];
  } catch {
    return [];
  }
}

export async function resolveTrackStream(track: Track, signal?: AbortSignal): Promise<Track> {
  const normalized = normalizeTrack(track);
  const rawSourceId = stripSourcePrefix(normalized.sourceId || normalized.id);

  // Local tracks and tracks that already carry their own origin streamUrl play directly
  if (normalized.source === 'local' || normalized.streamUrl) {
    return normalized;
  }

  // Bypass Render's 25s YouTube datacenter block (HTTP 403 / timeout):
  // Route YouTube tracks directly into the client-side YouTube IFrame Player API
  // using the exact videoId so playback starts in ~1s from the user's own IP.
  if (normalized.source === 'youtube' && rawSourceId) {
    return {
      ...normalized,
      sourceId: rawSourceId,
      streamUrl: undefined,
      playbackMode: 'youtube-iframe',
      isDemoSynth: false,
    };
  }

  // Strict same-source resolution — NEVER cross-search another provider!
  try {
    const params = new URLSearchParams({ source: normalized.source });
    if (normalized.source === 'jiosaavn') {
      params.set('id', rawSourceId);
      params.set('title', normalized.title);
    } else {
      params.set('id', rawSourceId);
      params.set('title', normalized.title);
    }

    const res = await fetchJsonWithLog<{
      streamUrl?: string | null;
      duration?: number;
      error?: string;
      code?: string;
      fallback?: string;
    }>(`/stream?${params.toString()}`, { signal, timeoutMs: 12_000 });

    if (res.streamUrl) {
      return {
        ...normalized,
        sourceId: rawSourceId,
        streamUrl: normalizeStreamUrl(res.streamUrl),
        playbackMode: 'audio',
        duration: normalized.duration || res.duration || 0,
        isDemoSynth: false,
      };
    }
    if (signal?.aborted) {
      const abortErr = new DOMException('Aborted', 'AbortError');
      throw abortErr;
    }
    if (
      normalized.source === 'youtube' &&
      rawSourceId &&
      (res.code === 'YT_403' || res.fallback === 'youtube-iframe')
    ) {
      return {
        ...normalized,
        sourceId: rawSourceId,
        streamUrl: undefined,
        playbackMode: 'youtube-iframe',
        isDemoSynth: false,
      };
    }
    console.warn('[opplayer] Same-source stream unavailable:', {
      source: normalized.source,
      sourceId: rawSourceId,
      error: res.error || 'No playable audio URL returned',
    });
  } catch (err) {
    // Silently ignore aborted requests from rapid track switches or re-renders
    if (isAbortError(err) || signal?.aborted) {
      throw err;
    }
    // Render datacenter IP blocked by YouTube (HTTP 403 / YT_403 or 502):
    // Seamlessly switch to the client-side YouTube IFrame Player API using the exact videoId!
    if (normalized.source === 'youtube' && rawSourceId) {
      const apiErr = err instanceof ApiHttpError ? err : null;
      const bodyCode =
        apiErr?.body && typeof apiErr.body === 'object'
          ? (apiErr.body as { code?: string; fallback?: string }).code
          : undefined;
      const bodyFallback =
        apiErr?.body && typeof apiErr.body === 'object'
          ? (apiErr.body as { fallback?: string }).fallback
          : undefined;
      if (
        !apiErr ||
        apiErr.status === 403 ||
        apiErr.status === 502 ||
        bodyCode === 'YT_403' ||
        bodyFallback === 'youtube-iframe'
      ) {
        console.info('[opplayer] YouTube datacenter stream blocked — falling back to IFrame player:', {
          videoId: rawSourceId,
          status: apiErr?.status ?? 'network/timeout',
          code: bodyCode ?? 'YT_403',
        });
        return {
          ...normalized,
          sourceId: rawSourceId,
          streamUrl: undefined,
          playbackMode: 'youtube-iframe',
          isDemoSynth: false,
        };
      }
    }
    console.warn('[opplayer] Same-source stream failed:', {
      source: normalized.source,
      sourceId: rawSourceId,
      error: err instanceof Error ? err.message : 'Request failed',
    });
  }

  return normalized;
}

export async function fetchTrackLyrics(track: Track): Promise<LyricsResponse> {
  try {
    const ytVideoId = track.source === 'youtube' ? (track.sourceId || track.id.replace(/^yt-/, '')) : '';
    const params = new URLSearchParams({
      title: track.title,
      artist: track.artist,
      track_name: track.title,
      artist_name: track.artist,
      duration: String(Math.round(track.duration)),
      track_id: track.id,
    });
    if (ytVideoId) params.set('videoId', ytVideoId);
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

export async function fetchMixRecommendations(
  seed: Track,
  excludeIds: string[],
  limit = 12,
): Promise<Track[]> {
  const source = seed.source === 'youtube' ? 'youtube' : 'jiosaavn';
  const rawSourceId = stripSourcePrefix(seed.sourceId || seed.id);
  const params = new URLSearchParams({
    source,
    sourceId: rawSourceId,
    title: seed.title,
    artist: seed.artist,
    limit: String(limit),
  });
  if (excludeIds.length > 0) {
    params.set('exclude', excludeIds.slice(0, 80).join(','));
  }
  try {
    const res = await fetchJsonWithLog<{ tracks?: Track[] }>(`/mix?${params.toString()}`, {
      timeoutMs: 12_000,
    });
    return (res.tracks ?? [])
      .filter((t) => !t.isDemoSynth && t.source === source)
      .map(normalizeTrack);
  } catch {
    return [];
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
