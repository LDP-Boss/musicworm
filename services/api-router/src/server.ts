import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { RadioResponse, SearchResponse, Track, TrackSource } from '@have-n/shared';
import { deduplicateTracks, TtlCache } from './cache.js';
import { FALLBACK_CATALOG } from './catalog.js';
import {
  buildRadioQueue,
  cleanMatchArtist,
  cleanMatchTitle,
  fetchJioSaavnSongById,
  fetchLyrics,
  isRecommendationQuery,
  lookupMusicBrainz,
  scoreStreamCandidate,
  searchJioSaavn,
  searchYouTubeMusic,
} from './providers.js';
import {
  getSupabaseCache,
  getSupabaseStaleCache,
  isSupabaseCacheEnabled,
  pruneExpiredSupabaseCache,
  setSupabaseCache,
} from './supabaseCache.js';

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const inFlightSearches = new Map<string, Promise<SearchResponse>>();

const app = new Hono();
const PUBLIC_BASE = (process.env.PUBLIC_API_URL || "https://musicworm.onrender.com").replace(/\/$/, "");
const cache = new TtlCache(Number(process.env.CACHE_TTL_MS || 300_000));

const allowedOrigins = (
  process.env.CORS_ORIGINS ||
  'http://localhost:5173,http://127.0.0.1:5173,tauri://localhost,capacitor://localhost'
)
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

app.use(
  '*',
  cors({
    origin: (origin) => {
      if (!origin) return '*';
      if (allowedOrigins.includes('*') || allowedOrigins.includes(origin)) return origin;
      if (origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:')) {
        return origin;
      }
      return allowedOrigins[0] || '*';
    },
    allowMethods: ['GET', 'POST', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization', 'Range'],
    exposeHeaders: ['Content-Length', 'Content-Range', 'Accept-Ranges', 'X-Cache', 'X-Latency-Ms'],
    maxAge: 86400,
  }),
);

// Health & provider configuration diagnostics
app.get('/health', (c) => {
  return c.json({
    ok: true,
    service: 'music-worm-api-router',
    version: '1.0.0',
    cacheEntries: cache.size,
    supabaseCache: { configured: isSupabaseCacheEnabled(), table: 'public.api_cache' },
    providers: {
      jiosaavn: { configured: true, base: process.env.JIOSAAVN_API_BASE || 'https://saavn.dev/api' },
      gaana: { configured: Boolean(process.env.GAANA_API_BASE) },
      youtube: { configured: Boolean(process.env.YOUTUBE_API_KEY), musicCategoryId: '10' },
      spotify: {
        configured: Boolean(process.env.SPOTIFY_CLIENT_ID && process.env.SPOTIFY_CLIENT_SECRET),
        note: 'Metadata & playlist import only (no deprecated recommendation endpoints)',
      },
      lastfm: { configured: Boolean(process.env.LASTFM_API_KEY) },
      lrclib: { configured: true },
      genius: { configured: Boolean(process.env.GENIUS_ACCESS_TOKEN) },
      musicbrainz: { configured: true },
    },
  });
});

// Combined JioSaavn + YouTube search aggregator
// - Home / Recommended queries: cached 45m in memory & 60m in Supabase
// - Search queries: cached 15m in memory & Supabase
// - Deduplicates concurrent identical requests & gracefully returns stale cache / fallback on HTTP 429
app.get('/search', async (c) => {
  const start = Date.now();
  const q = (c.req.query('q') || '').trim();
  const limit = Math.min(25, Math.max(1, Number(c.req.query('limit') || 18)));
  const isRec = isRecommendationQuery(q);
  const memTtlMs = isRec ? 45 * MINUTE_MS : 15 * MINUTE_MS;
  const dbTtlMs = isRec ? 60 * MINUTE_MS : 15 * MINUTE_MS;
  const cacheKey = `search:combo:${q.toLowerCase()}:${limit}`;

  const cached = cache.get<SearchResponse>(cacheKey);
  if (cached) {
    c.header('X-Cache', 'HIT');
    c.header('X-Latency-Ms', String(Date.now() - start));
    return c.json({ ...cached, cached: true, latencyMs: Date.now() - start });
  }

  if (q) {
    const dbCached = await getSupabaseCache<SearchResponse>(cacheKey);
    if (dbCached && Array.isArray(dbCached.results) && dbCached.results.length > 0) {
      cache.set(cacheKey, dbCached, memTtlMs);
      c.header('X-Cache', 'HIT-SUPABASE');
      c.header('X-Latency-Ms', String(Date.now() - start));
      return c.json({ ...dbCached, cached: true, latencyMs: Date.now() - start });
    }
  }

  let pending = inFlightSearches.get(cacheKey);
  if (!pending) {
    pending = (async (): Promise<SearchResponse> => {
      const allTracks: Track[] = [];
      const sources: Record<TrackSource, number> = {
        jiosaavn: 0,
        gaana: 0,
        youtube: 0,
        spotify: 0,
        local: 0,
        demo: 0,
      };

      if (q) {
        const [jio, yt] = await Promise.allSettled([
          searchJioSaavn(q, Math.min(12, limit)),
          searchYouTubeMusic(q, Math.min(8, limit)),
        ]);

        if (jio.status === 'fulfilled' && jio.value.length > 0) {
          allTracks.push(...jio.value);
        }
        if (yt.status === 'fulfilled' && yt.value.length > 0) {
          allTracks.push(...yt.value);
        }
      }

      // If upstream returned nothing (e.g., JioSaavn 429 + YouTube quota), fall back silently to stale cache / curated list
      if (allTracks.length === 0) {
        const staleMem = cache.getStale<SearchResponse>(cacheKey);
        if (staleMem?.results?.length) {
          return { ...staleMem, cached: true, warnings: [], latencyMs: Date.now() - start };
        }
        const staleDb = await getSupabaseStaleCache<SearchResponse>(cacheKey);
        if (staleDb?.results?.length) {
          cache.set(cacheKey, staleDb, 10 * MINUTE_MS);
          return { ...staleDb, cached: true, warnings: [], latencyMs: Date.now() - start };
        }
        // Fallback cleanly to curated starter catalog if completely cold
        const starter = FALLBACK_CATALOG.slice(0, Math.min(limit, 8));
        for (const t of starter) sources[t.source] = (sources[t.source] || 0) + 1;
        return {
          query: q,
          results: starter,
          sources,
          cached: true,
          warnings: [],
          latencyMs: Date.now() - start,
        };
      }

      const results = deduplicateTracks(allTracks).slice(0, limit);
      for (const t of results) {
        sources[t.source] = (sources[t.source] || 0) + 1;
      }

      const payload: SearchResponse = {
        query: q,
        results,
        sources,
        cached: false,
        warnings: [],
        latencyMs: Date.now() - start,
      };

      cache.set(cacheKey, payload, memTtlMs);
      void setSupabaseCache(cacheKey, payload, dbTtlMs);
      return payload;
    })().finally(() => {
      inFlightSearches.delete(cacheKey);
    });
    inFlightSearches.set(cacheKey, pending);
  }

  const payload = await pending;
  c.header('X-Cache', payload.cached ? 'STALE-FALLBACK' : 'MISS');
  c.header('X-Latency-Ms', String(Date.now() - start));
  return c.json({ ...payload, latencyMs: Date.now() - start });
});

// Strict YouTube Music-only search (videoCategoryId=10) + OAuth seed notes
app.get('/youtube-music', async (c) => {
  const q = (c.req.query('q') || 'Telugu indie acoustic').trim();
  const limit = Math.min(20, Math.max(1, Number(c.req.query('limit') || 10)));
  const cacheKey = `ytm:${q.toLowerCase()}:${limit}`;
  const cached = cache.get<Track[]>(cacheKey);
  if (cached) {
    c.header('X-Cache', 'HIT');
    return c.json({ query: q, videoCategoryId: '10', results: cached, cached: true });
  }
  const dbCached = await getSupabaseCache<Track[]>(cacheKey);
  if (Array.isArray(dbCached) && dbCached.length > 0) {
    cache.set(cacheKey, dbCached, 10 * 60 * 1000);
    c.header('X-Cache', 'HIT-SUPABASE');
    return c.json({ query: q, videoCategoryId: '10', results: dbCached, cached: true });
  }
  try {
    const results = await searchYouTubeMusic(q, limit);
    if (results.length) {
      cache.set(cacheKey, results, 10 * 60 * 1000);
      void setSupabaseCache(cacheKey, results, DAY_MS);
      c.header('X-Cache', 'MISS');
      return c.json({ query: q, videoCategoryId: '10', results, cached: false });
    }
  } catch (err) {
    return c.json({
      query: q,
      videoCategoryId: '10',
      results: FALLBACK_CATALOG.filter((t) => t.source === 'youtube' || t.source === 'demo'),
      warning: (err as Error).message,
      oauthNote: 'Connect Google OAuth (youtube.readonly) to seed likes/playlists/subscriptions.',
    });
  }
  return c.json({
    query: q,
    videoCategoryId: '10',
    results: FALLBACK_CATALOG.filter((t) => t.source === 'youtube' || t.language === 'Telugu'),
    warning: 'YOUTUBE_API_KEY not set — returning demo music-only results.',
  });
});

// Stream URL resolver — strict single-source-of-truth per track
// - JioSaavn tracks resolve ONLY by exact JioSaavn track ID (never cross-search YouTube)
// - YouTube tracks cache & look up by videoId first, then strict title + artist + duration match
app.get('/stream', async (c) => {
  const trackId = c.req.query('id') || '';
  const rawUrl = c.req.query('url') || '';
  const source = (c.req.query('source') || '').toLowerCase();
  const title = (c.req.query('title') || '').trim();
  const artist = (c.req.query('artist') || '').trim();
  const targetDuration = Number(c.req.query('duration') || 0);

  if (rawUrl) {
    return c.json({
      trackId,
      source: source || 'direct',
      streamUrl: `${PUBLIC_BASE}/proxy/audio?url=${encodeURIComponent(rawUrl)}`,
      corsMode: 'anonymous',
      acceptRanges: true,
    });
  }

  // 1. JioSaavn exact track ID lookup (never falls through to YouTube)
  if (source === 'jiosaavn' || trackId.startsWith('jio-')) {
    const jioCacheKey = `stream:jio:${trackId.replace(/^jio-/, '')}`;
    const cachedJio = cache.get<Record<string, unknown>>(jioCacheKey);
    if (cachedJio) {
      c.header('X-Cache', 'HIT');
      return c.json(cachedJio);
    }
    const exact = await fetchJioSaavnSongById(trackId);
    if (exact?.streamUrl) {
      const payload = {
        trackId: exact.id,
        source: 'jiosaavn',
        resolvedSource: 'jiosaavn',
        resolvedTitle: exact.title,
        resolvedArtist: exact.artist,
        duration: exact.duration,
        streamUrl: exact.streamUrl,
        corsMode: 'anonymous',
        acceptRanges: true,
      };
      cache.set(jioCacheKey, payload, 30 * MINUTE_MS);
      void setSupabaseCache(jioCacheKey, payload, 6 * HOUR_MS);
      c.header('X-Cache', 'MISS');
      return c.json(payload);
    }
    return c.json(
      {
        error: 'JioSaavn exact track stream unavailable',
        reason: `No playable audio URL returned for JioSaavn ID ${trackId}`,
        trackId,
        source: 'jiosaavn',
        streamUrl: null,
      },
      404,
    );
  }

  // 2. YouTube resolution: check videoId-keyed cache FIRST, then strict title + artist + duration match
  const ytVideoId = trackId.replace(/^yt-/, '');
  const streamCacheKey = ytVideoId
    ? `stream:yt:${ytVideoId}`
    : `stream:${title.toLowerCase()}:${artist.toLowerCase()}:${Math.round(targetDuration)}`;

  const cachedStream = cache.get<Record<string, unknown>>(streamCacheKey);
  if (cachedStream) {
    c.header('X-Cache', 'HIT');
    return c.json(cachedStream);
  }
  const dbCachedStream = await getSupabaseCache<Record<string, unknown>>(streamCacheKey);
  if (dbCachedStream && dbCachedStream.streamUrl) {
    cache.set(streamCacheKey, dbCachedStream, 30 * MINUTE_MS);
    c.header('X-Cache', 'HIT-SUPABASE');
    return c.json(dbCachedStream);
  }

  if (title && (source === 'youtube' || trackId.startsWith('yt-') || !source)) {
    const cleanedTitle = cleanMatchTitle(title);
    const cleanedArtist = cleanMatchArtist(artist);
    const queries = [
      `${cleanedTitle} ${cleanedArtist}`.trim(),
      cleanedTitle,
      title.split('|')[0].trim(),
    ].filter((q, idx, arr) => q.length >= 2 && arr.indexOf(q) === idx);

    let bestCandidate: Track | null = null;
    let bestScore = -Infinity;

    for (const q of queries) {
      try {
        const matches = await searchJioSaavn(q, 8);
        const playable = matches.filter((m) => Boolean(m.streamUrl));
        for (const cand of playable) {
          const score = scoreStreamCandidate(cand, title, artist, targetDuration);
          if (score > bestScore) {
            bestScore = score;
            bestCandidate = cand;
          }
        }
        if (bestCandidate && bestScore >= 72) break;
      } catch {
        // try next cleaned query
      }
    }

    const minConfidence = targetDuration > 30 ? 32 : 28;
    if (bestCandidate?.streamUrl && bestScore >= minConfidence) {
      const resolvedPayload = {
        trackId,
        videoId: ytVideoId || undefined,
        resolvedFrom: source || 'youtube',
        resolvedSource: 'jiosaavn',
        resolvedTitle: bestCandidate.title,
        resolvedArtist: bestCandidate.artist,
        matchScore: bestScore,
        duration: bestCandidate.duration,
        streamUrl: bestCandidate.streamUrl,
        corsMode: 'anonymous',
        acceptRanges: true,
      };
      cache.set(streamCacheKey, resolvedPayload, 30 * MINUTE_MS);
      void setSupabaseCache(streamCacheKey, resolvedPayload, 6 * HOUR_MS);
      c.header('X-Cache', 'MISS');
      return c.json(resolvedPayload);
    }

    return c.json(
      {
        error: 'No exact playable audio match found',
        reason: bestCandidate
          ? `Best candidate "${bestCandidate.title}" scored ${bestScore} (min ${minConfidence})`
          : `No playable audio match found for "${cleanedTitle}"`,
        trackId,
        source: source || 'youtube',
        bestScore,
        streamUrl: null,
      },
      404,
    );
  }

  return c.json(
    {
      error: 'Track stream not found',
      reason: 'Missing title or track source identifier',
      trackId,
      streamUrl: null,
    },
    404,
  );
});

// Audio CORS proxy with Range request forwarding for Web Audio API beat analysis
const ALLOWED_AUDIO_HOSTS = [
  'aac.saavncdn.com',
  'saavncdn.com',
  'a10.gaanacdn.com',
  'cdn.gaanacdn.com',
  'p.scdn.co',
];

app.get('/proxy/audio', async (c) => {
  const target = c.req.query('url');
  if (!target) return c.json({ error: 'Missing url parameter' }, 400);

  let parsed: URL;
  try {
    parsed = new URL(target);
  } catch {
    return c.json({ error: 'Invalid audio URL' }, 400);
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return c.json({ error: 'Unsupported URL protocol' }, 400);
  }

  const hostAllowed = ALLOWED_AUDIO_HOSTS.some(
    (h) => parsed.hostname === h || parsed.hostname.endsWith(`.${h}`),
  );
  if (!hostAllowed) {
    return c.json({ error: `Host ${parsed.hostname} is not on the audio CORS allowlist` }, 403);
  }

  const rangeHeader = c.req.header('range');
  const upstream = await fetch(parsed.toString(), {
    headers: rangeHeader ? { Range: rangeHeader } : undefined,
  });

  const headers = new Headers();
  headers.set('Access-Control-Allow-Origin', '*');
  headers.set('Cross-Origin-Resource-Policy', 'cross-origin');
  headers.set('Accept-Ranges', 'bytes');
  const contentType = c.req.query('download') === '1'
    ? 'audio/mpeg'
    : (upstream.headers.get('content-type') || 'audio/mpeg');
  headers.set('Content-Type', contentType);
  if (c.req.query('download') === '1') {
    const rawName = (c.req.query('filename') || 'opplayer-track.mp3').replace(/["\r\n\\/:*?<>|]/g, '_');
    const mp3Name = rawName.toLowerCase().endsWith('.mp3') ? rawName : `${rawName.replace(/\.[^.]+$/, '')}.mp3`;
    headers.set('Content-Disposition', `attachment; filename="${mp3Name}"`);
  }
  const contentRange = upstream.headers.get('content-range');
  if (contentRange) headers.set('Content-Range', contentRange);
  const contentLength = upstream.headers.get('content-length');
  if (contentLength) headers.set('Content-Length', contentLength);

  return new Response(upstream.body, {
    status: upstream.status,
    headers,
  });
});

// Time-synced lyrics (LRCLIB -> Genius -> built-in demo)
app.get('/lyrics', async (c) => {
  const title = (c.req.query('track_name') || c.req.query('title') || '').trim();
  const artist = (c.req.query('artist_name') || c.req.query('artist') || '').trim();
  const duration = Number(c.req.query('duration') || 0);
  const trackId = c.req.query('track_id') || '';

  if (!title) return c.json({ error: 'track_name is required' }, 400);

  const cacheKey = `lyrics:${title.toLowerCase()}:${artist.toLowerCase()}:${Math.round(duration)}`;
  const cached = cache.get(cacheKey);
  if (cached) {
    c.header('X-Cache', 'HIT');
    return c.json({ ...(cached as object), cached: true });
  }

  const lyrics = await fetchLyrics(title, artist || 'Unknown Artist', duration || undefined, trackId);
  cache.set(cacheKey, lyrics, 60 * 60 * 1000);
  c.header('X-Cache', 'MISS');
  return c.json({ ...lyrics, cached: false });
});

// Autoplay Radio (Last.fm similar + JioSaavn radio, deduplicated)
app.get('/radio', async (c) => {
  const seedId = (c.req.query('seedId') || '').trim();
  const seedTitle = (c.req.query('title') || '').trim();
  const seedArtist = (c.req.query('artist') || '').trim();
  const limit = Math.min(20, Math.max(3, Number(c.req.query('limit') || 10)));

  if (!seedTitle && !seedId) {
    return c.json({ error: 'seedId or title is required' }, 400);
  }

  const cacheKey = `radio:${seedId}:${seedTitle.toLowerCase()}:${limit}`;
  const cached = cache.get<RadioResponse>(cacheKey);
  if (cached) {
    c.header('X-Cache', 'HIT');
    return c.json({ ...cached, cached: true });
  }
  const dbCached = await getSupabaseCache<RadioResponse>(cacheKey);
  if (dbCached && Array.isArray(dbCached.tracks) && dbCached.tracks.length > 0) {
    cache.set(cacheKey, dbCached, 10 * 60 * 1000);
    c.header('X-Cache', 'HIT-SUPABASE');
    return c.json({ ...dbCached, cached: true });
  }

  const { tracks, sourcesUsed } = await buildRadioQueue(seedTitle, seedArtist, seedId, limit);
  const payload: RadioResponse = {
    seedTrackId: seedId,
    seedTitle,
    tracks,
    sourcesUsed,
    cached: false,
  };
  if (tracks.length > 0) {
    cache.set(cacheKey, payload, 10 * 60 * 1000);
    void setSupabaseCache(cacheKey, payload, 12 * HOUR_MS);
  }
  c.header('X-Cache', 'MISS');
  return c.json(payload);
});

// Spotify playlist import (Development Mode safe; does NOT use deprecated recommendation endpoints)
app.post('/spotify/import', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { playlistUrl?: string; accessToken?: string };
  if (!body.playlistUrl) return c.json({ error: 'playlistUrl is required' }, 400);
  const match = body.playlistUrl.match(/playlist\/([a-zA-Z0-9]+)/);
  if (!match) return c.json({ error: 'Invalid Spotify playlist URL' }, 400);
  if (!body.accessToken) {
    return c.json({
      playlistId: match[1],
      mode: 'development-safe',
      tracks: FALLBACK_CATALOG.filter((t) => t.source === 'spotify' || t.source === 'demo'),
      note: 'Connect Spotify OAuth to import private/user playlists. Development Mode limits apply.',
    });
  }
  const res = await fetch(`https://api.spotify.com/v1/playlists/${match[1]}/tracks?limit=50`, {
    headers: { Authorization: `Bearer ${body.accessToken}` },
  });
  if (!res.ok) {
    return c.json(
      { error: `Spotify API returned ${res.status}`, note: 'Check Spotify Development Mode user allowlist.' },
      res.status as 400,
    );
  }
  const data = (await res.json()) as {
    items?: Array<{
      track?: {
        id: string;
        name: string;
        duration_ms: number;
        artists?: Array<{ name: string }>;
        album?: { name: string; images?: Array<{ url: string }> };
      };
    }>;
  };
  const tracks: Track[] = (data.items ?? [])
    .filter((i) => i.track)
    .map((i) => ({
      id: `sp-${i.track!.id}`,
      sourceId: i.track!.id,
      source: 'spotify',
      title: i.track!.name,
      artist: i.track!.artists?.map((a) => a.name).join(', ') ?? 'Unknown Artist',
      album: i.track!.album?.name ?? 'Single',
      duration: Math.round((i.track!.duration_ms ?? 0) / 1000),
      artworkUrl: i.track!.album?.images?.[0]?.url ?? '',
    }));
  return c.json({ playlistId: match[1], tracks });
});

// MusicBrainz ID3 / Cover Art metadata fixer for local MP3/FLAC files
app.get('/musicbrainz/lookup', async (c) => {
  const title = (c.req.query('title') || '').trim();
  const artist = (c.req.query('artist') || '').trim();
  if (!title) return c.json({ error: 'title is required' }, 400);
  try {
    const matches = await lookupMusicBrainz(title, artist);
    return c.json({ query: { title, artist }, matches });
  } catch (err) {
    return c.json({ query: { title, artist }, matches: [], warning: (err as Error).message });
  }
});

// Listen Together Rooms (in-memory cross-device sync hub on api-router)
interface RoomMember {
  id: string;
  name: string;
  avatarColor: string;
  isHost: boolean;
  joinedAt: number;
  lastSeen: number;
}
interface RoomState {
  code: string;
  track: Track | null;
  isPlaying: boolean;
  positionSec: number;
  updatedAt: number;
  updatedBy: string;
  participants: Map<string, RoomMember>;
  messages: Array<{
    id: string;
    roomCode: string;
    senderId: string;
    senderName: string;
    avatarColor: string;
    text: string;
    type: 'chat' | 'system' | 'queue-request';
    track?: Track;
    timestamp: number;
  }>;
}
const rooms = new Map<string, RoomState>();

function pruneRoom(room: RoomState) {
  const cutoff = Date.now() - 40_000;
  for (const [id, m] of room.participants.entries()) {
    if (m.lastSeen < cutoff) room.participants.delete(id);
  }
}

function serializeRoom(room: RoomState) {
  pruneRoom(room);
  return {
    code: room.code,
    state: {
      roomCode: room.code,
      track: room.track,
      isPlaying: room.isPlaying,
      positionSec: room.positionSec,
      updatedAt: room.updatedAt,
      updatedBy: room.updatedBy,
      queue: [],
    },
    participants: [...room.participants.values()].map((p) => ({
      id: p.id,
      name: p.name,
      avatarColor: p.avatarColor,
      isHost: p.isHost,
      joinedAt: p.joinedAt,
      online: true,
    })),
    messages: room.messages.slice(-80),
  };
}

function getOrCreateRoom(code: string): RoomState {
  const normalized = code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  let room = rooms.get(normalized);
  if (!room) {
    room = {
      code: normalized,
      track: null,
      isPlaying: false,
      positionSec: 0,
      updatedAt: Date.now(),
      updatedBy: 'opplayer',
      participants: new Map(),
      messages: [
        {
          id: `sys-${Date.now()}`,
          roomCode: normalized,
          senderId: 'system',
          senderName: 'opplayer',
          avatarColor: '#22d3ee',
          text: `Room ${normalized} is live. Share the code to listen together!`,
          type: 'system',
          timestamp: Date.now(),
        },
      ],
    };
    rooms.set(normalized, room);
  }
  return room;
}

app.post('/rooms', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as {
    code?: string;
    participant?: RoomMember;
    track?: Track | null;
    isPlaying?: boolean;
    positionSec?: number;
  };
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const gen = Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  const code = (body.code || gen).toUpperCase();
  const room = getOrCreateRoom(code);
  if (body.participant?.id) {
    room.participants.set(body.participant.id, {
      ...body.participant,
      isHost: true,
      joinedAt: Date.now(),
      lastSeen: Date.now(),
    });
  }
  if (body.track !== undefined) {
    room.track = body.track;
    room.isPlaying = Boolean(body.isPlaying);
    room.positionSec = Number(body.positionSec || 0);
    room.updatedAt = Date.now();
    room.updatedBy = body.participant?.name || 'Host';
  }
  return c.json(serializeRoom(room));
});

app.get('/rooms/:code', (c) => {
  const code = c.req.param('code').toUpperCase();
  const room = rooms.get(code);
  if (!room) return c.json({ error: 'Room not found', code }, 404);
  return c.json(serializeRoom(room));
});

app.post('/rooms/:code/join', async (c) => {
  const code = c.req.param('code').toUpperCase();
  const body = (await c.req.json().catch(() => ({}))) as { participant?: RoomMember };
  const room = getOrCreateRoom(code);
  if (body.participant?.id) {
    room.participants.set(body.participant.id, {
      ...body.participant,
      joinedAt: room.participants.get(body.participant.id)?.joinedAt ?? Date.now(),
      lastSeen: Date.now(),
    });
  }
  return c.json(serializeRoom(room));
});

app.post('/rooms/:code/state', async (c) => {
  const code = c.req.param('code').toUpperCase();
  const body = (await c.req.json().catch(() => ({}))) as {
    track?: Track | null;
    isPlaying?: boolean;
    positionSec?: number;
    updatedBy?: string;
    participantId?: string;
  };
  const room = getOrCreateRoom(code);
  if (body.participantId && room.participants.has(body.participantId)) {
    room.participants.get(body.participantId)!.lastSeen = Date.now();
  }
  if (body.track !== undefined) room.track = body.track;
  if (body.isPlaying !== undefined) room.isPlaying = Boolean(body.isPlaying);
  if (body.positionSec !== undefined) room.positionSec = Number(body.positionSec || 0);
  room.updatedAt = Date.now();
  if (body.updatedBy) room.updatedBy = body.updatedBy;
  return c.json(serializeRoom(room));
});

app.post('/rooms/:code/chat', async (c) => {
  const code = c.req.param('code').toUpperCase();
  const body = (await c.req.json().catch(() => ({}))) as {
    message?: RoomState['messages'][number];
    participantId?: string;
  };
  const room = getOrCreateRoom(code);
  if (body.participantId && room.participants.has(body.participantId)) {
    room.participants.get(body.participantId)!.lastSeen = Date.now();
  }
  if (body.message?.text) {
    if (!room.messages.some((m) => m.id === body.message!.id)) {
      room.messages.push(body.message);
      if (room.messages.length > 100) room.messages.splice(0, room.messages.length - 100);
    }
  }
  return c.json(serializeRoom(room));
});

app.post('/rooms/:code/heartbeat', async (c) => {
  const code = c.req.param('code').toUpperCase();
  const body = (await c.req.json().catch(() => ({}))) as { participant?: RoomMember };
  const room = rooms.get(code);
  if (!room) return c.json({ error: 'Room not found' }, 404);
  if (body.participant?.id) {
    room.participants.set(body.participant.id, {
      ...body.participant,
      joinedAt: room.participants.get(body.participant.id)?.joinedAt ?? Date.now(),
      lastSeen: Date.now(),
    });
  }
  return c.json({ ok: true, count: room.participants.size });
});

// Custom JSON 404
app.notFound((c) => {
  return c.json(
    {
      error: 'Route not found',
      path: c.req.path,
      available: [
        '/health',
        '/search',
        '/youtube-music',
        '/stream',
        '/proxy/audio',
        '/lyrics',
        '/radio',
        '/spotify/import',
        '/musicbrainz/lookup',
      ],
    },
    404,
  );
});

const port = Number(process.env.PORT || 8787);
if (isSupabaseCacheEnabled()) {
  const pruneTimer = setInterval(() => void pruneExpiredSupabaseCache(), 6 * HOUR_MS);
  pruneTimer.unref?.();
}
serve({ fetch: app.fetch, port }, (info) => {
  console.log(
    `opplayer api-router listening on http://localhost:${info.port} (supabaseCache=${isSupabaseCacheEnabled() ? 'on' : 'off'})`,
  );
});
