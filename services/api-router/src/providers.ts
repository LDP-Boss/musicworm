import type { LyricLine, LyricsResponse, Track } from '@have-n/shared';
import { FALLBACK_CATALOG } from './catalog.js';
import { deduplicateTracks, parseLrc } from './cache.js';
import { getYtmLyrics } from './innertube.js';

const env = process.env;
const PUBLIC_BASE = (process.env.PUBLIC_API_URL || "https://musicworm.onrender.com").replace(/\/$/, "");

const DEFAULT_FETCH_HEADERS: Record<string, string> = {
  Connection: 'keep-alive',
  'Accept-Encoding': 'gzip, deflate, br',
};

async function safeFetch(
  url: string,
  init: RequestInit = {},
  timeoutMs = 5500,
  retries = 1,
): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        ...init,
        headers: {
          ...DEFAULT_FETCH_HEADERS,
          ...(init.headers as Record<string, string> | undefined),
        },
        signal: controller.signal,
      });
      if (res.status >= 500 && attempt < retries) {
        await new Promise((r) => setTimeout(r, 180 * (attempt + 1)));
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 180 * (attempt + 1)));
        continue;
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Upstream request failed');
}

function parseIsoDuration(iso?: string): number {
  if (!iso) return 0;
  const match = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return 0;
  const h = Number(match[1] || 0);
  const m = Number(match[2] || 0);
  const s = Number(match[3] || 0);
  return h * 3600 + m * 60 + s;
}

const NOISE_VERSION_TAGS = [
  'remix',
  'lofi',
  'lo-fi',
  'slowed',
  'reverb',
  'karaoke',
  'instrumental',
  'cover',
  'live',
  '8d',
  'mashup',
  'unplugged',
  'acoustic',
  'sped up',
  'nightcore',
  'dj ',
  'bass boosted',
];

function tokenizeNormalized(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !['the', 'and', 'from', 'feat', 'song', 'video', 'audio', 'official'].includes(w));
}

export function cleanMatchTitle(raw: string): string {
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

export function cleanMatchArtist(raw: string): string {
  return raw
    .replace(/\s*-\s*Topic$/i, '')
    .replace(
      /\s*(official|vevo|music|records|entertainment|audio|t-series|aditya\s+music|lahari\s+music|sony\s+music|saregama|zee\s+music).*$/i,
      '',
    )
    .replace(/\s+/g, ' ')
    .trim();
}

export function scoreStreamCandidate(
  candidate: Track,
  targetTitle: string,
  targetArtist: string,
  targetDurationSec: number,
): number {
  const cTitleClean = cleanMatchTitle(candidate.title).toLowerCase();
  const tTitleClean = cleanMatchTitle(targetTitle).toLowerCase();
  const cArtistClean = cleanMatchArtist(candidate.artist).toLowerCase();
  const tArtistClean = cleanMatchArtist(targetArtist).toLowerCase();

  let score = 0;

  // Title similarity
  if (tTitleClean && cTitleClean === tTitleClean) {
    score += 55;
  } else if (
    tTitleClean.length >= 3 &&
    (cTitleClean.startsWith(tTitleClean) || tTitleClean.startsWith(cTitleClean))
  ) {
    score += 38;
  } else if (
    tTitleClean.length >= 3 &&
    (cTitleClean.includes(tTitleClean) || tTitleClean.includes(cTitleClean))
  ) {
    score += 28;
  }

  const tTokens = tokenizeNormalized(tTitleClean);
  const cTokens = tokenizeNormalized(cTitleClean);
  if (tTokens.length && cTokens.length) {
    const cSet = new Set(cTokens);
    const hits = tTokens.filter((tok) => cSet.has(tok)).length;
    score += Math.round((hits / Math.max(tTokens.length, cTokens.length)) * 32);
    // Strong penalty if zero title words overlap
    if (hits === 0) score -= 35;
  }

  // Artist similarity
  if (tArtistClean && cArtistClean) {
    if (cArtistClean.includes(tArtistClean) || tArtistClean.includes(cArtistClean)) {
      score += 24;
    } else {
      const taTokens = tokenizeNormalized(tArtistClean);
      const caSet = new Set(tokenizeNormalized(cArtistClean));
      const aHits = taTokens.filter((tok) => caSet.has(tok)).length;
      if (aHits > 0) score += Math.min(20, aHits * 10);
    }
  }

  // Duration similarity (prevents covers, shorts, 1-hour loops, wrong edits)
  if (targetDurationSec > 30 && candidate.duration > 30) {
    const diff = Math.abs(candidate.duration - targetDurationSec);
    if (diff <= 5) score += 22;
    else if (diff <= 12) score += 14;
    else if (diff <= 25) score += 6;
    else if (diff > 45) score -= 24;
  }

  // Penalize mismatched alternate version tags (remix, slowed, karaoke, etc.)
  const targetLower = targetTitle.toLowerCase();
  const candLower = `${candidate.title} ${candidate.album}`.toLowerCase();
  for (const tag of NOISE_VERSION_TAGS) {
    const inTarget = targetLower.includes(tag);
    const inCand = candLower.includes(tag);
    if (inCand && !inTarget) score -= 18;
  }

  return score;
}

function decodeHtml(str: string): string {
  return str
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#039;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

// Per-host JioSaavn rate limiting queue (~260ms minimum spacing) + in-flight request deduplication
const JIOSAAVN_MIN_GAP_MS = 260;
const JIOSAAVN_CACHE_FRESH_MS = 15 * 60 * 1000;
const JIOSAAVN_REC_CACHE_MS = 45 * 60 * 1000;

let jioNextSlotMs = 0;
let jioQueueChain: Promise<void> = Promise.resolve();
const jioInFlight = new Map<string, Promise<Track[]>>();
const jioLocalCache = new Map<string, { tracks: Track[]; expiresAt: number }>();

const BROWSER_JIOSAAVN_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*',
  'Accept-Language': 'en-US,en;q=0.9,te;q=0.8,hi;q=0.7',
};

export function isRecommendationQuery(query: string): boolean {
  const q = query.trim().toLowerCase();
  return (
    q.includes('trending') ||
    q.includes('recommended') ||
    q.includes('hits') ||
    q.includes('popular') ||
    q.includes('top ') ||
    q.includes('2025') ||
    q.includes('2026')
  );
}

function enqueueJioSaavnSlot(): Promise<void> {
  const run = async () => {
    const now = Date.now();
    const waitMs = Math.max(0, jioNextSlotMs - now);
    jioNextSlotMs = Math.max(now, jioNextSlotMs) + JIOSAAVN_MIN_GAP_MS;
    if (waitMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  };
  jioQueueChain = jioQueueChain.then(run, run);
  return jioQueueChain;
}

function upgradeJioSaavnArtwork(rawUrl?: string): string {
  if (!rawUrl) return '';
  return rawUrl
    .replace(/-(50x50|150x150)\.(jpg|jpeg|png|webp)/i, '-500x500.$2')
    .replace(/_(50x50|150x150)\.(jpg|jpeg|png|webp)/i, '_500x500.$2');
}

function pickBestJioImage(images?: Array<{ quality?: string; url?: string }>): string {
  if (!Array.isArray(images) || images.length === 0) return '';
  const best =
    images.find((i) => i.quality === '500x500' && i.url) ||
    images[images.length - 1];
  return upgradeJioSaavnArtwork(best?.url ?? '');
}

function normalizeDedupTitleKey(raw: string): string {
  return cleanMatchTitle(raw)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function normalizeDedupArtistKey(raw: string): string {
  return cleanMatchArtist(raw.split(',')[0] || raw)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function shuffleTracks<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export async function searchJioSaavn(query: string, limit = 10, page = 1): Promise<Track[]> {
  const normalized = query.trim().toLowerCase();
  const safePage = Math.max(1, Math.min(4, Math.floor(page) || 1));
  const key = `${normalized}::${limit}::p${safePage}`;
  const now = Date.now();

  const cached = jioLocalCache.get(key);
  if (cached && cached.expiresAt > now) {
    return cached.tracks;
  }

  // Deduplicate concurrent identical requests so bursts never hit HTTP 429
  const pending = jioInFlight.get(key);
  if (pending) return pending;

  const work = (async (): Promise<Track[]> => {
    await enqueueJioSaavnSlot();
    const base = env.JIOSAAVN_API_BASE || 'https://saavn.dev/api';
    const url = `${base}/search/songs?query=${encodeURIComponent(query)}&limit=${limit}&page=${safePage}`;
    try {
      const res = await safeFetch(url, { headers: BROWSER_JIOSAAVN_HEADERS }, 5500, 0);
      if (res.status === 429) {
        console.warn(`[api-router] JioSaavn HTTP 429 for "${query}" p${safePage} — serving stale cache if available`);
        return cached?.tracks ?? [];
      }
      if (!res.ok) {
        console.warn(`[api-router] JioSaavn HTTP ${res.status} for "${query}" p${safePage}`);
        return cached?.tracks ?? [];
      }
      const data = (await res.json()) as {
        data?: {
          results?: Array<{
            id: string;
            name: string;
            album?: { name?: string };
            duration?: number;
            language?: string;
            year?: string;
            explicitContent?: boolean;
            url?: string;
            artists?: { primary?: Array<{ name: string }> };
            image?: Array<{ quality?: string; url?: string }>;
            downloadUrl?: Array<{ quality?: string; url?: string }>;
          }>;
        };
      };
      const items = data.data?.results ?? [];
      const mapped: Track[] = items
        .filter((item) => Number(item.duration ?? 0) <= 900)
        .map((item) => {
        const img = pickBestJioImage(item.image);
        const dl =
          item.downloadUrl?.find((d) => d.quality === '320kbps')?.url ??
          item.downloadUrl?.[item.downloadUrl.length - 1]?.url;
        return {
          id: `jio-${item.id}`,
          sourceId: item.id,
          source: 'jiosaavn',
          title: decodeHtml(item.name || 'Untitled'),
          artist:
            item.artists?.primary?.map((a) => decodeHtml(a.name)).join(', ') || 'Unknown Artist',
          album: decodeHtml(item.album?.name || 'Single'),
          duration: Number(item.duration ?? 0),
          artworkUrl: img,
          streamUrl: dl ? `${PUBLIC_BASE}/proxy/audio?url=${encodeURIComponent(dl)}` : undefined,
          language: item.language,
          year: item.year ? Number(item.year) : undefined,
          explicit: item.explicitContent,
          externalUrl: item.url,
        };
      });
      if (mapped.length > 0) {
        const ttlMs = isRecommendationQuery(query) ? JIOSAAVN_REC_CACHE_MS : JIOSAAVN_CACHE_FRESH_MS;
        jioLocalCache.set(key, { tracks: mapped, expiresAt: Date.now() + ttlMs });
      }
      return mapped;
    } catch (err) {
      console.warn(`[api-router] JioSaavn request failed for "${query}" p${safePage}: ${(err as Error).message}`);
      return cached?.tracks ?? [];
    } finally {
      jioInFlight.delete(key);
    }
  })();

  jioInFlight.set(key, work);
  return work;
}

const DEFAULT_REC_SEED_POOL: string[] = [
  'Telugu melody hits',
  'latest Telugu songs',
  'Telugu mass beats',
  'Hindi romantic hits',
  'Bollywood latest songs',
  'Arijit Singh hits',
  'Tamil Anirudh hits',
  'Tamil melody classics',
  'Ilaiyaraaja evergreen hits',
  'AR Rahman classics',
  'English pop hits',
  'global indie chill',
  'Lo-Fi chill beats',
  'late night acoustic vibes',
  '90s retro classics',
  'trending party hits',
];

export async function fetchDiversifiedRecommendations(options: {
  interests?: string[];
  artists?: string[];
  excludeIds?: string[];
  limit?: number;
  seedOffset?: number;
}): Promise<{ tracks: Track[]; seedsUsed: string[]; pagesUsed: number[] }> {
  const limit = Math.min(36, Math.max(6, options.limit ?? 20));
  const rotation = Math.abs(Math.floor(options.seedOffset ?? 0)) + Math.floor(Date.now() / (10 * 60 * 1000));

  const personalSeeds = [
    ...(options.artists ?? []).map((a) => `${a.trim()} hits`).filter((s) => s.length > 5),
    ...(options.interests ?? [])
      .map((i) => i.trim())
      .filter((s) => s.length >= 3)
      .map((i) => (i.toLowerCase().includes('hit') || i.toLowerCase().includes('lofi') || i.toLowerCase().includes('lo-fi') ? i : `${i} songs`)),
  ];

  // Pick up to 2 rotating personal seeds + 3 diverse language/mood/classic seeds
  const selectedSeeds: string[] = [];
  const usedLower = new Set<string>();
  const addUniqueSeed = (q: string) => {
    const clean = q.trim();
    const low = clean.toLowerCase();
    if (!clean || usedLower.has(low)) return;
    usedLower.add(low);
    selectedSeeds.push(clean);
  };

  if (personalSeeds.length > 0) {
    for (let i = 0; i < Math.min(2, personalSeeds.length); i++) {
      addUniqueSeed(personalSeeds[(rotation + i) % personalSeeds.length]);
    }
  }

  let cursor = rotation * 3;
  let guard = 0;
  while (selectedSeeds.length < 5 && guard < DEFAULT_REC_SEED_POOL.length) {
    addUniqueSeed(DEFAULT_REC_SEED_POOL[cursor % DEFAULT_REC_SEED_POOL.length]);
    cursor += 1;
    guard += 1;
  }

  // Rotate page numbers strictly across 1..4 so every cycle explores fresh catalog pages
  const pagesUsed = selectedSeeds.map((_, i) => ((rotation + i) % 4) + 1);

  const settled = await Promise.allSettled(
    selectedSeeds.map((seed, idx) => searchJioSaavn(seed, 10, pagesUsed[idx])),
  );

  const rawPool: Track[] = [];
  for (const r of settled) {
    if (r.status === 'fulfilled' && r.value.length > 0) {
      rawPool.push(...r.value);
    }
  }

  const excludeRawIds = new Set(
    (options.excludeIds ?? [])
      .map((id) => id.trim())
      .filter(Boolean)
      .flatMap((id) => [id, id.replace(/^(yt-|jio-|js-)/, '')]),
  );

  const seenSourceIds = new Set<string>();
  const seenTitleArtist = new Set<string>();
  const filtered: Track[] = [];

  for (const t of shuffleTracks(rawPool)) {
    const rawSourceId = (t.sourceId || t.id).replace(/^(yt-|jio-|js-)/, '').trim();
    const titleKey = normalizeDedupTitleKey(t.title);
    const artistKey = normalizeDedupArtistKey(t.artist);
    const comboKey = `${titleKey}::${artistKey}`;

    if (excludeRawIds.has(t.id) || (rawSourceId && excludeRawIds.has(rawSourceId))) continue;
    if (rawSourceId && seenSourceIds.has(rawSourceId)) continue;
    if (titleKey.length >= 2 && seenTitleArtist.has(comboKey)) continue;

    if (rawSourceId) seenSourceIds.add(rawSourceId);
    if (titleKey.length >= 2) seenTitleArtist.add(comboKey);

    filtered.push({
      ...t,
      sourceId: rawSourceId || t.sourceId,
      artworkUrl: upgradeJioSaavnArtwork(t.artworkUrl),
    });
  }

  return {
    tracks: filtered.slice(0, limit),
    seedsUsed: selectedSeeds,
    pagesUsed,
  };
}

/**
 * Generates a same-source JioSaavn related mix based on the currently playing track's
 * primary artist and vibe/mood keywords across rotated pages, upgrading art to 500x500
 * and strictly filtering out the seed title + any excluded IDs.
 */
export async function buildJioSaavnMix(options: {
  sourceId?: string;
  title: string;
  artist: string;
  excludeIds?: string[];
  limit?: number;
}): Promise<Track[]> {
  const limit = Math.min(20, Math.max(5, options.limit ?? 14));
  const primaryArtist = cleanMatchArtist(options.artist.split(',')[0] || options.artist).trim();
  const seedTitleNorm = normalizeDedupTitleKey(options.title);
  const cleanSeedId = (options.sourceId || '').replace(/^(jio-|js-|yt-)/, '').trim();

  const pageA = (Math.floor(Date.now() / (8 * 60 * 1000)) % 3) + 1;
  const pageB = (pageA % 4) + 1;
  const queries = [
    primaryArtist ? `${primaryArtist} hits` : '',
    primaryArtist ? `${primaryArtist} melody songs` : '',
    cleanMatchTitle(options.title) ? `${cleanMatchTitle(options.title)} radio` : '',
    'melody trending hits',
  ].filter(Boolean);

  const settled = await Promise.allSettled([
    ...queries.slice(0, 2).map((q, i) => searchJioSaavn(q, 10, i === 0 ? pageA : pageB)),
    queries[2] ? searchJioSaavn(queries[2], 8, 1) : Promise.resolve([]),
  ]);

  const raw: Track[] = [];
  for (const r of settled) {
    if (r.status === 'fulfilled' && r.value.length > 0) {
      raw.push(...r.value);
    }
  }

  const excludeRawIds = new Set(
    [
      ...(options.excludeIds ?? []),
      cleanSeedId,
    ]
      .map((id) => id.trim())
      .filter(Boolean)
      .flatMap((id) => [id, id.replace(/^(yt-|jio-|js-)/, '')]),
  );

  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();
  const out: Track[] = [];

  for (const t of raw) {
    if (t.source !== 'jiosaavn') continue;
    const rawId = (t.sourceId || t.id).replace(/^(jio-|js-|yt-)/, '').trim();
    const tKey = normalizeDedupTitleKey(t.title);
    const aKey = normalizeDedupArtistKey(t.artist);
    const combo = `${tKey}::${aKey}`;

    if (excludeRawIds.has(t.id) || (rawId && excludeRawIds.has(rawId))) continue;
    // Prevent live/remix/lyrical duplicates of the exact same seed song
    if (
      seedTitleNorm.length >= 3 &&
      (tKey === seedTitleNorm || tKey.includes(seedTitleNorm) || seedTitleNorm.includes(tKey))
    ) {
      continue;
    }
    if ((rawId && seenIds.has(rawId)) || (tKey.length >= 2 && seenKeys.has(combo))) continue;

    if (rawId) seenIds.add(rawId);
    if (tKey.length >= 2) seenKeys.add(combo);

    out.push({
      ...t,
      sourceId: rawId || t.sourceId,
      artworkUrl: upgradeJioSaavnArtwork(t.artworkUrl),
    });
  }

  // Keep top 3 most relevant artist matches at the front; lightly shuffle the rest
  const head = out.slice(0, 3);
  const tail = shuffleTracks(out.slice(3));
  return [...head, ...tail].slice(0, limit);
}

export async function fetchJioSaavnSongById(songId: string): Promise<Track | null> {
  const cleanId = songId.replace(/^jio-/, '').trim();
  if (!cleanId) return null;
  await enqueueJioSaavnSlot();
  const base = env.JIOSAAVN_API_BASE || 'https://saavn.dev/api';
  try {
    const res = await safeFetch(
      `${base}/songs/${encodeURIComponent(cleanId)}`,
      { headers: BROWSER_JIOSAAVN_HEADERS },
      5500,
      0,
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      data?: Array<{
        id: string;
        name: string;
        album?: { name?: string };
        duration?: number;
        language?: string;
        year?: string;
        explicitContent?: boolean;
        url?: string;
        artists?: { primary?: Array<{ name: string }> };
        image?: Array<{ quality?: string; url?: string }>;
        downloadUrl?: Array<{ quality?: string; url?: string }>;
      }>;
    };
    const item = data.data?.[0];
    if (!item?.id) return null;
    const img = pickBestJioImage(item.image);
    const dl =
      item.downloadUrl?.find((d) => d.quality === '320kbps')?.url ??
      item.downloadUrl?.[item.downloadUrl.length - 1]?.url;
    return {
      id: `jio-${item.id}`,
      sourceId: item.id,
      source: 'jiosaavn',
      title: decodeHtml(item.name || 'Untitled'),
      artist:
        item.artists?.primary?.map((a) => decodeHtml(a.name)).join(', ') || 'Unknown Artist',
      album: decodeHtml(item.album?.name || 'Single'),
      duration: Number(item.duration ?? 0),
      artworkUrl: img,
      streamUrl: dl ? `${PUBLIC_BASE}/proxy/audio?url=${encodeURIComponent(dl)}` : undefined,
      language: item.language,
      year: item.year ? Number(item.year) : undefined,
      explicit: item.explicitContent,
      externalUrl: item.url,
    };
  } catch {
    return null;
  }
}

export async function searchGaana(query: string, limit = 8): Promise<Track[]> {
  const base = env.GAANA_API_BASE;
  if (!base) return [];
  const res = await safeFetch(`${base}/search?query=${encodeURIComponent(query)}&limit=${limit}`);
  if (!res.ok) throw new Error(`Gaana HTTP ${res.status}`);
  const data = (await res.json()) as {
    tracks?: Array<{
      id: string;
      title: string;
      artists?: string;
      album?: string;
      duration?: number;
      artwork?: string;
      stream_url?: string;
      language?: string;
    }>;
  };
  return (data.tracks ?? []).map((t) => ({
    id: `gaana-${t.id}`,
    sourceId: t.id,
    source: 'gaana',
    title: t.title,
    artist: t.artists ?? 'Unknown Artist',
    album: t.album ?? 'Single',
    duration: Number(t.duration ?? 0),
    artworkUrl: t.artwork ?? '',
    streamUrl: t.stream_url ? `${PUBLIC_BASE}/proxy/audio?url=${encodeURIComponent(t.stream_url)}` : undefined,
    language: t.language,
  }));
}

export async function searchYouTubeMusic(query: string, limit = 12): Promise<Track[]> {
  const key = env.YOUTUBE_API_KEY;
  if (!key) return [];
  // Strict music-only search: type=video & videoCategoryId=10
  const params = new URLSearchParams({
    part: 'snippet',
    type: 'video',
    videoCategoryId: '10',
    maxResults: String(Math.min(25, Math.max(1, limit))),
    q: query,
    key,
  });
  const res = await safeFetch(`https://www.googleapis.com/youtube/v3/search?${params.toString()}`, {}, 6000, 1);
  if (!res.ok) throw new Error(`YouTube HTTP ${res.status}`);
  const data = (await res.json()) as {
    items?: Array<{
      id?: { videoId?: string };
      snippet?: {
        title?: string;
        channelTitle?: string;
        publishedAt?: string;
        thumbnails?: {
          maxres?: { url?: string };
          high?: { url?: string };
          medium?: { url?: string };
        };
      };
    }>;
  };
  const validItems = (data.items ?? []).filter((i) => Boolean(i.id?.videoId));
  const ids = validItems.map((i) => i.id!.videoId!).slice(0, 25);

  // Batch fetch exact ISO 8601 durations so stream resolution matches the exact song
  const durationMap = new Map<string, number>();
  if (ids.length) {
    try {
      const detailsParams = new URLSearchParams({
        part: 'contentDetails',
        id: ids.join(','),
        key,
      });
      const detailsRes = await safeFetch(
        `https://www.googleapis.com/youtube/v3/videos?${detailsParams.toString()}`,
        {},
        4500,
        1,
      );
      if (detailsRes.ok) {
        const detailsJson = (await detailsRes.json()) as {
          items?: Array<{ id?: string; contentDetails?: { duration?: string } }>;
        };
        for (const item of detailsJson.items ?? []) {
          if (item.id && item.contentDetails?.duration) {
            durationMap.set(item.id, parseIsoDuration(item.contentDetails.duration));
          }
        }
      }
    } catch {
      // Continue with fallback duration if contentDetails fails
    }
  }

  return validItems
    .filter((i) => {
      const dur = durationMap.get(i.id!.videoId!) || 0;
      return dur === 0 || dur <= 900;
    })
    .map((i) => {
    const videoId = i.id!.videoId!;
    const rawTitle = decodeHtml(i.snippet?.title ?? 'YouTube Track');
    const rawChannel = decodeHtml(i.snippet?.channelTitle ?? 'YouTube Music');
    const publishedYear = i.snippet?.publishedAt ? Number(i.snippet.publishedAt.slice(0, 4)) : undefined;
    const duration = durationMap.get(videoId) || 0;
    return {
      id: `yt-${videoId}`,
      sourceId: videoId,
      source: 'youtube',
      title: rawTitle,
      artist: rawChannel.replace(/\s*-\s*Topic$/i, '').trim() || 'YouTube Music',
      album: 'YouTube Music',
      duration,
      year: publishedYear && Number.isFinite(publishedYear) ? publishedYear : undefined,
      artworkUrl:
        i.snippet?.thumbnails?.maxres?.url ??
        i.snippet?.thumbnails?.high?.url ??
        i.snippet?.thumbnails?.medium?.url ??
        '',
      externalUrl: `https://music.youtube.com/watch?v=${videoId}`,
    };
  });
}

let spotifyTokenCache: { token: string; expiresAt: number } | null = null;

async function getSpotifyAppToken(): Promise<string | null> {
  const id = env.SPOTIFY_CLIENT_ID;
  const secret = env.SPOTIFY_CLIENT_SECRET;
  if (!id || !secret) return null;
  if (spotifyTokenCache && Date.now() < spotifyTokenCache.expiresAt) {
    return spotifyTokenCache.token;
  }
  const creds = Buffer.from(`${id}:${secret}`).toString('base64');
  const res = await safeFetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${creds}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { access_token: string; expires_in: number };
  spotifyTokenCache = {
    token: data.access_token,
    expiresAt: Date.now() + (data.expires_in - 60) * 1000,
  };
  return data.access_token;
}

export async function searchSpotifyMetadata(query: string, limit = 6): Promise<Track[]> {
  const token = await getSpotifyAppToken();
  if (!token) return [];
  const res = await safeFetch(
    `https://api.spotify.com/v1/search?q=${encodeURIComponent(query)}&type=track&limit=${limit}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!res.ok) {
    // Gracefully handle Development Mode / rate-limit errors
    throw new Error(`Spotify HTTP ${res.status} (check Development Mode allowlist)`);
  }
  const data = (await res.json()) as {
    tracks?: {
      items?: Array<{
        id: string;
        name: string;
        duration_ms: number;
        explicit?: boolean;
        external_urls?: { spotify?: string };
        artists?: Array<{ name: string }>;
        album?: { name: string; release_date?: string; images?: Array<{ url: string }> };
      }>;
    };
  };
  return (data.tracks?.items ?? []).map((t) => ({
    id: `sp-${t.id}`,
    sourceId: t.id,
    source: 'spotify',
    title: t.name,
    artist: t.artists?.map((a) => a.name).join(', ') ?? 'Unknown Artist',
    album: t.album?.name ?? 'Single',
    duration: Math.round((t.duration_ms ?? 0) / 1000),
    artworkUrl: t.album?.images?.[0]?.url ?? '',
    year: t.album?.release_date ? Number(t.album.release_date.slice(0, 4)) : undefined,
    explicit: t.explicit,
    externalUrl: t.external_urls?.spotify,
  }));
}

export async function fetchLastFmSimilar(title: string, artist: string, limit = 6): Promise<string[]> {
  const key = env.LASTFM_API_KEY;
  if (!key) return [];
  const url = `https://ws.audioscrobbler.com/2.0/?method=track.getSimilar&artist=${encodeURIComponent(
    artist,
  )}&track=${encodeURIComponent(title)}&api_key=${encodeURIComponent(key)}&format=json&limit=${limit}`;
  const res = await safeFetch(url);
  if (!res.ok) return [];
  const data = (await res.json()) as {
    similartracks?: { track?: Array<{ name: string; artist?: { name?: string } }> };
  };
  return (data.similartracks?.track ?? []).map((t) => `${t.name} ${t.artist?.name ?? ''}`.trim());
}

function plainTextToLines(text: string): LyricLine[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l, idx, arr) => l.length > 0 || (idx > 0 && arr[idx - 1].length > 0))
    .map((line) => ({ time: -1, text: line }));
}

export async function fetchLyrics(
  title: string,
  artist: string,
  duration?: number,
  trackId?: string,
  videoId?: string,
): Promise<LyricsResponse> {
  const cleanedTitle = cleanMatchTitle(title) || title;
  const cleanedArtist = cleanMatchArtist(artist.split(',')[0] || artist) || artist;
  const lrcHeaders = { 'User-Agent': 'OPPlayer/1.2.0 (https://opplayer.vercel.app)' };

  // 1a. LRCLIB exact /api/get (prefer syncedLyrics)
  try {
    const params = new URLSearchParams({
      track_name: cleanedTitle,
      artist_name: cleanedArtist,
    });
    if (duration && duration > 0) params.set('duration', String(Math.round(duration)));
    const res = await safeFetch(`https://lrclib.net/api/get?${params.toString()}`, { headers: lrcHeaders }, 4500, 0);
    if (res.ok) {
      const data = (await res.json()) as {
        syncedLyrics?: string;
        plainLyrics?: string;
        instrumental?: boolean;
      };
      if (data.syncedLyrics) {
        const parsed = parseLrc(data.syncedLyrics);
        if (parsed.length) {
          return {
            trackId,
            title,
            artist,
            source: 'lrclib',
            synced: true,
            lines: parsed,
            plainLyrics: data.plainLyrics,
            instrumental: Boolean(data.instrumental),
          };
        }
      }
      if (data.plainLyrics) {
        return {
          trackId,
          title,
          artist,
          source: 'lrclib',
          synced: false,
          lines: plainTextToLines(data.plainLyrics),
          plainLyrics: data.plainLyrics,
        };
      }
    }
  } catch {
    // Continue to LRCLIB /api/search
  }

  // 1b. LRCLIB fuzzy /api/search fallback
  try {
    const searchQuery = `${cleanedTitle} ${cleanedArtist}`.trim();
    const sRes = await safeFetch(
      `https://lrclib.net/api/search?q=${encodeURIComponent(searchQuery)}`,
      { headers: lrcHeaders },
      4500,
      0,
    );
    if (sRes.ok) {
      const hits = (await sRes.json()) as Array<{
        syncedLyrics?: string;
        plainLyrics?: string;
        duration?: number;
      }>;
      if (Array.isArray(hits) && hits.length > 0) {
        const bestSynced = hits.find((h) => Boolean(h.syncedLyrics));
        if (bestSynced?.syncedLyrics) {
          const parsed = parseLrc(bestSynced.syncedLyrics);
          if (parsed.length) {
            return {
              trackId,
              title,
              artist,
              source: 'lrclib',
              synced: true,
              lines: parsed,
              plainLyrics: bestSynced.plainLyrics,
            };
          }
        }
        const bestPlain = hits.find((h) => Boolean(h.plainLyrics));
        if (bestPlain?.plainLyrics) {
          return {
            trackId,
            title,
            artist,
            source: 'lrclib',
            synced: false,
            lines: plainTextToLines(bestPlain.plainLyrics),
            plainLyrics: bestPlain.plainLyrics,
          };
        }
      }
    }
  } catch {
    // Continue to YouTube Music InnerTube
  }

  // 2a. NetEase Cloud Music fallback (often carries time-synced LRC for tracks missing on LRCLIB!)
  try {
    const neQuery = `${cleanedTitle} ${cleanedArtist}`.trim();
    const neSearchRes = await safeFetch(
      `https://music.163.com/api/search/get?s=${encodeURIComponent(neQuery)}&type=1&limit=3`,
      { headers: { 'User-Agent': 'Mozilla/5.0', Referer: 'https://music.163.com/' } },
      4000,
      0,
    );
    if (neSearchRes.ok) {
      const neJson = (await neSearchRes.json()) as {
        result?: { songs?: Array<{ id?: number }> };
      };
      const neSongId = neJson.result?.songs?.[0]?.id;
      if (neSongId) {
        const neLrcRes = await safeFetch(
          `https://music.163.com/api/song/lyric?id=${neSongId}&lv=1&tv=-1`,
          { headers: { 'User-Agent': 'Mozilla/5.0', Referer: 'https://music.163.com/' } },
          4000,
          0,
        );
        if (neLrcRes.ok) {
          const lrcJson = (await neLrcRes.json()) as { lrc?: { lyric?: string } };
          const rawLrc = lrcJson.lrc?.lyric || '';
          if (rawLrc) {
            const parsed = parseLrc(rawLrc);
            if (parsed.length > 0) {
              return {
                trackId,
                title,
                artist,
                source: 'netease',
                synced: true,
                lines: parsed,
              };
            }
          }
        }
      }
    }
  } catch {
    // Continue to JioSaavn lyrics fallback
  }

  // 2b. JioSaavn lyrics fallback (when playing a JioSaavn trackId)
  if (trackId?.startsWith('jio-') || trackId?.startsWith('js-')) {
    try {
      const rawJioId = trackId.replace(/^(jio-|js-)/, '').trim();
      const base = env.JIOSAAVN_API_BASE || 'https://saavn.dev/api';
      const jioRes = await safeFetch(
        `${base}/songs/${encodeURIComponent(rawJioId)}/lyrics`,
        { headers: BROWSER_JIOSAAVN_HEADERS },
        3500,
        0,
      );
      if (jioRes.ok) {
        const jioJson = (await jioRes.json()) as { data?: { lyrics?: string } };
        const txt = decodeHtml((jioJson.data?.lyrics || '').replace(/<br\s*\/?>/gi, '\n')).trim();
        if (txt.length > 20) {
          return {
            trackId,
            title,
            artist,
            source: 'jiosaavn',
            synced: false,
            lines: plainTextToLines(txt),
            plainLyrics: txt,
          };
        }
      }
    } catch {
      // Continue to YouTube Music
    }
  }

  // 3. YouTube Music InnerTube lyrics using exact playing videoId
  const exactYtId = videoId || (trackId?.startsWith('yt-') ? trackId.replace(/^yt-/, '') : '');
  if (exactYtId) {
    const ytmText = await getYtmLyrics(exactYtId);
    if (ytmText) {
      return {
        trackId,
        title,
        artist,
        source: 'youtube-music',
        synced: false,
        lines: plainTextToLines(ytmText),
        plainLyrics: ytmText,
      };
    }
  }

  // 3. lyrics.ovh final plain-lyrics fallback
  if (cleanedArtist && cleanedTitle) {
    try {
      const ovhRes = await safeFetch(
        `https://api.lyrics.ovh/v1/${encodeURIComponent(cleanedArtist)}/${encodeURIComponent(cleanedTitle)}`,
        {},
        4500,
        0,
      );
      if (ovhRes.ok) {
        const ovhJson = (await ovhRes.json()) as { lyrics?: string };
        if (ovhJson.lyrics && ovhJson.lyrics.trim().length > 10) {
          return {
            trackId,
            title,
            artist,
            source: 'lyrics-ovh',
            synced: false,
            lines: plainTextToLines(ovhJson.lyrics),
            plainLyrics: ovhJson.lyrics,
          };
        }
      }
    } catch {
      // Fall through to none
    }
  }

  return {
    trackId,
    title,
    artist,
    source: 'none',
    synced: false,
    lines: [],
  };
}

export function searchFallbackCatalog(query: string): Track[] {
  const q = query.trim().toLowerCase();
  if (!q) return FALLBACK_CATALOG;
  const matched = FALLBACK_CATALOG.filter(
    (t) =>
      t.title.toLowerCase().includes(q) ||
      t.artist.toLowerCase().includes(q) ||
      t.album.toLowerCase().includes(q) ||
      (t.language ?? '').toLowerCase().includes(q) ||
      (t.genre ?? '').toLowerCase().includes(q),
  );
  return matched.length ? matched : FALLBACK_CATALOG.slice(0, 6);
}

export async function lookupMusicBrainz(title: string, artist: string) {
  const ua = env.MUSICBRAINZ_USER_AGENT || 'opplayer/1.2.0 (contact@opplayer.app)';
  const query = encodeURIComponent(`recording:"${title}" AND artist:"${artist}"`);
  const res = await safeFetch(
    `https://musicbrainz.org/ws/2/recording/?query=${query}&fmt=json&limit=3`,
    { headers: { 'User-Agent': ua } },
  );
  if (!res.ok) throw new Error(`MusicBrainz HTTP ${res.status}`);
  const data = (await res.json()) as {
    recordings?: Array<{
      id: string;
      title: string;
      length?: number;
      'artist-credit'?: Array<{ name: string }>;
      releases?: Array<{ id: string; title: string; date?: string }>;
    }>;
  };
  return (data.recordings ?? []).map((r) => {
    const release = r.releases?.[0];
    return {
      recordingId: r.id,
      title: r.title,
      artist: r['artist-credit']?.map((a) => a.name).join(', ') ?? artist,
      album: release?.title ?? 'Unknown Album',
      year: release?.date ? Number(release.date.slice(0, 4)) : undefined,
      duration: r.length ? Math.round(r.length / 1000) : undefined,
      artworkUrl: release
        ? `https://coverartarchive.org/release/${release.id}/front-500`
        : undefined,
    };
  });
}

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export async function buildRadioQueue(
  seedTitle: string,
  seedArtist: string,
  seedId: string,
  limit = 12,
): Promise<{ tracks: Track[]; sourcesUsed: string[] }> {
  const sourcesUsed: string[] = [];
  const candidates: Track[] = [];
  const primaryArtist = cleanMatchArtist(seedArtist.split(',')[0].trim() || seedArtist);
  const cleanedSeedTitle = cleanMatchTitle(seedTitle);
  const seedKey = `${cleanedSeedTitle.toLowerCase().replace(/[^a-z0-9]/g, '')}::${primaryArtist.toLowerCase().replace(/[^a-z0-9]/g, '')}`;

  // Blend JioSaavn (primary direct streams) + Last.fm similarity + YouTube Music (cached)
  const [jioArtistHits, jioMixHits, similarNames, ytArtistHits] = await Promise.allSettled([
    primaryArtist ? searchJioSaavn(`${primaryArtist} hits`, 12) : Promise.resolve([]),
    searchJioSaavn(`${cleanedSeedTitle || primaryArtist}`, 8),
    fetchLastFmSimilar(cleanedSeedTitle || seedTitle, primaryArtist, 6),
    primaryArtist ? searchYouTubeMusic(`${primaryArtist} songs`, 6) : Promise.resolve([]),
  ]);

  if (jioArtistHits.status === 'fulfilled' && jioArtistHits.value.length) {
    sourcesUsed.push('jiosaavn-artist');
    candidates.push(...jioArtistHits.value);
  }
  if (jioMixHits.status === 'fulfilled' && jioMixHits.value.length) {
    sourcesUsed.push('jiosaavn-mix');
    candidates.push(...jioMixHits.value);
  }
  if (similarNames.status === 'fulfilled' && similarNames.value.length) {
    sourcesUsed.push('lastfm');
    const resolved = await Promise.allSettled(
      similarNames.value.slice(0, 5).map((q) => searchJioSaavn(q, 2)),
    );
    for (const r of resolved) {
      if (r.status === 'fulfilled') candidates.push(...r.value);
    }
  }
  if (ytArtistHits.status === 'fulfilled' && ytArtistHits.value.length) {
    sourcesUsed.push('youtube-artist');
    candidates.push(...ytArtistHits.value);
  }

  const deduped = deduplicateTracks(candidates).filter((t) => {
    if (t.id === seedId) return false;
    const tKey = `${cleanMatchTitle(t.title).toLowerCase().replace(/[^a-z0-9]/g, '')}::${cleanMatchArtist(t.artist.split(',')[0]).toLowerCase().replace(/[^a-z0-9]/g, '')}`;
    return tKey !== seedKey;
  });

  if (deduped.length < limit) {
    sourcesUsed.push('catalog-radio');
    const fallback = FALLBACK_CATALOG.filter((t) => t.id !== seedId);
    return {
      tracks: deduplicateTracks([...shuffleArray(deduped), ...shuffleArray(fallback)]).slice(0, limit),
      sourcesUsed,
    };
  }

  return { tracks: shuffleArray(deduped).slice(0, limit), sourcesUsed };
}
