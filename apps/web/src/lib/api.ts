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
    const data = await fetchJsonWithLog<SearchResponse>(
      `/search?q=${encodeURIComponent(trimmed)}&limit=${limit}`,
      { signal: options?.signal, timeoutMs: 8500 },
    );
    const cleaned: SearchResponse = {
      ...data,
      results: (data.results ?? []).filter((t) => !t.isDemoSynth && t.source !== 'demo').map(normalizeTrack),
    };
    if (trimmed && cleaned.results.length > 0) {
      setCachedSearch(cacheKey, cleaned);
    }
    return cleaned;
  } catch (err) {
    if (options?.signal?.aborted) throw err;
    return {
      query: trimmed,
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

export async function resolveTrackStream(track: Track): Promise<Track> {
  const normalized = normalizeTrack(track);
  // Single source of truth: local files and JioSaavn tracks with a direct streamUrl
  // ALWAYS play their exact bound streamUrl — never cross-search another provider.
  if (normalized.source === 'local' || (normalized.source === 'jiosaavn' && normalized.streamUrl)) {
    return normalized;
  }
  if (normalized.streamUrl) {
    return normalized;
  }

  const cleanedTitle = cleanTrackTitleForLookup(normalized.title);
  const cleanedArtist = cleanArtistForLookup(normalized.artist);
  const ytVideoId = normalized.source === 'youtube' ? (normalized.sourceId || normalized.id.replace(/^yt-/, '')) : '';

  // Ask backend /stream using exact videoId first, then title + artist + duration
  try {
    const params = new URLSearchParams({
      id: normalized.sourceId || normalized.id,
      source: normalized.source,
      title: cleanedTitle || normalized.title,
      artist: cleanedArtist,
      duration: normalized.duration > 0 ? String(Math.round(normalized.duration)) : '0',
    });
    if (ytVideoId) params.set('videoId', ytVideoId);
    const res = await fetchJsonWithLog<{
      streamUrl?: string | null;
      duration?: number;
      reason?: string;
    }>(`/stream?${params.toString()}`, { timeoutMs: 9500 });
    if (res.streamUrl) {
      return {
        ...normalized,
        streamUrl: normalizeStreamUrl(res.streamUrl),
        duration: normalized.duration || res.duration || 0,
        isDemoSynth: false,
      };
    }
    console.warn('[opplayer] Stream unresolved:', {
      trackId: normalized.id,
      source: normalized.source,
      reason: res.reason || 'No playable audio URL returned',
    });
  } catch (err) {
    console.warn('[opplayer] Stream lookup failed:', {
      trackId: normalized.id,
      source: normalized.source,
      title: normalized.title,
      reason: err instanceof Error ? err.message : 'Request failed',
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
