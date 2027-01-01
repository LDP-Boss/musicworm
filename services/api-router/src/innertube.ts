import { Innertube } from 'youtubei.js';
import type { PlaylistSummary, Track } from '@have-n/shared';

let innertubePromise: Promise<Innertube> | null = null;

/**
 * Reuses a single Innertube instance across all requests (initialized once lazily on startup).
 */
export function getInnertube(): Promise<Innertube> {
  if (!innertubePromise) {
    innertubePromise = Innertube.create({
      generate_session_locally: true,
    }).catch((err) => {
      innertubePromise = null;
      throw err;
    });
  }
  return innertubePromise;
}

export function warmInnertube(): void {
  void getInnertube().catch((err) => {
    console.warn('[api-router] InnerTube warmup deferred:', (err as Error)?.message ?? err);
  });
}

function pickBestThumb(thumbs: unknown): string {
  if (!Array.isArray(thumbs) || thumbs.length === 0) return '';
  const sorted = [...thumbs]
    .filter((t): t is { url?: string; width?: number } => Boolean(t && typeof (t as { url?: string }).url === 'string'))
    .sort((a, b) => (b.width || 0) - (a.width || 0));
  return sorted[0]?.url || '';
}

function extractText(val: unknown): string {
  if (!val) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof (val as { toString?: () => string }).toString === 'function') {
    const s = String((val as { text?: string }).text ?? val).trim();
    return s === '[object Object]' ? '' : s;
  }
  return '';
}

function parseDurationSec(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(0, Math.round(raw));
  if (raw && typeof (raw as { seconds?: number }).seconds === 'number') {
    return Math.max(0, Math.round((raw as { seconds: number }).seconds));
  }
  const str = extractText((raw as { text?: string })?.text ?? raw);
  if (!str || !str.includes(':')) return 0;
  const parts = str.split(':').map((p) => Number(p.trim()));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

interface RawShelfItem {
  id?: string;
  title?: unknown;
  name?: unknown;
  video_id?: string;
  artists?: Array<{ name?: string }>;
  author?: { name?: string } | unknown;
  album?: { name?: string };
  duration?: unknown;
  thumbnails?: unknown;
  thumbnail?: { contents?: unknown } | unknown;
  item_count?: unknown;
}

function extractMusicShelfItems(searchResult: unknown): RawShelfItem[] {
  const out: RawShelfItem[] = [];
  const res = searchResult as {
    songs?: { contents?: RawShelfItem[] };
    playlists?: { contents?: RawShelfItem[] };
    contents?: Array<{ contents?: RawShelfItem[] }>;
  };

  if (Array.isArray(res?.songs?.contents)) out.push(...res.songs.contents);
  if (Array.isArray(res?.playlists?.contents)) out.push(...res.playlists.contents);
  if (!out.length && Array.isArray(res?.contents)) {
    for (const shelf of res.contents) {
      if (Array.isArray(shelf?.contents)) out.push(...shelf.contents);
    }
  }
  return out;
}

export async function searchYtmSongs(query: string, limit = 12): Promise<Track[]> {
  const yt = await getInnertube();
  const res = await yt.music.search(query, { type: 'song' });
  const items = extractMusicShelfItems(res);

  const tracks: Track[] = [];
  for (const item of items) {
    const videoId = item.id || item.video_id;
    if (!videoId || typeof videoId !== 'string') continue;

    const title = extractText(item.title ?? item.name);
    if (!title) continue;

    const artistList = Array.isArray(item.artists)
      ? item.artists.map((a) => extractText(a?.name)).filter(Boolean).join(', ')
      : '';
    const artist = artistList || extractText((item.author as { name?: string })?.name ?? item.author) || 'YouTube Music';
    const album = extractText(item.album?.name) || 'Single';
    const duration = parseDurationSec(item.duration);
    // Filter out overly long jukebox / compilation mixes (> 15 min) from single-track song queues
    if (duration > 900) continue;
    const thumbList =
      (item.thumbnail as { contents?: unknown })?.contents ?? item.thumbnails ?? item.thumbnail;
    const artworkUrl = pickBestThumb(thumbList);

    tracks.push({
      id: `yt-${videoId}`,
      sourceId: videoId,
      source: 'youtube',
      title,
      artist,
      album,
      duration,
      artworkUrl,
      externalUrl: `https://music.youtube.com/watch?v=${videoId}`,
    });
    if (tracks.length >= limit) break;
  }
  return tracks;
}

export async function searchYtmPlaylists(query: string, limit = 8): Promise<PlaylistSummary[]> {
  const yt = await getInnertube();
  const res = await yt.music.search(query, { type: 'playlist' });
  const items = extractMusicShelfItems(res);

  const playlists: PlaylistSummary[] = [];
  for (const item of items) {
    const id = item.id;
    const title = extractText(item.title ?? item.name);
    if (!id || !title) continue;
    const author =
      extractText((item.author as { name?: string })?.name ?? item.author) || 'YouTube Music';
    const thumbList =
      (item.thumbnail as { contents?: unknown })?.contents ?? item.thumbnails ?? item.thumbnail;
    const artworkUrl = pickBestThumb(thumbList);
    const itemCount = extractText(item.item_count) || undefined;

    playlists.push({
      id,
      title,
      author,
      artworkUrl,
      itemCount,
      externalUrl: `https://music.youtube.com/playlist?list=${id.replace(/^VL/, '')}`,
    });
    if (playlists.length >= limit) break;
  }
  return playlists;
}

export async function getYtmSuggestions(query: string): Promise<string[]> {
  const q = query.trim();
  if (!q) return [];
  const yt = await getInnertube();
  const raw = await yt.music.getSearchSuggestions(q);
  const out: string[] = [];

  if (Array.isArray(raw)) {
    for (const section of raw) {
      const contents = (section as { contents?: Array<unknown> })?.contents;
      if (Array.isArray(contents)) {
        for (const item of contents) {
          const sugg =
            extractText((item as { suggestion?: unknown })?.suggestion) ||
            extractText((item as { title?: unknown })?.title) ||
            extractText(item);
          if (sugg && !out.includes(sugg)) out.push(sugg);
        }
      } else {
        const direct = extractText(section);
        if (direct && !out.includes(direct)) out.push(direct);
      }
      if (out.length >= 10) break;
    }
  }
  return out.slice(0, 10);
}

/**
 * Fetches plain lyrics from YouTube Music using the exact playing videoId.
 */
export async function getYtmLyrics(videoId: string): Promise<string | null> {
  const cleanId = videoId.replace(/^yt-/, '').trim();
  if (!cleanId) return null;
  try {
    const yt = await getInnertube();
    const lyrics = await yt.music.getLyrics(cleanId);
    const text = extractText(lyrics?.description ?? lyrics);
    if (text && text.length > 10) return text;
    return null;
  } catch {
    return null;
  }
}

/**
 * Resolves the exact audio-only stream URL strictly from the given YouTube videoId.
 * Reuses the singleton Innertube instance first; if it fails or returns no usable format,
 * retries once with lightweight ANDROID / TV_EMBEDDED clients (strict same-source videoId).
 */
export async function getYtmAudioStream(
  videoId: string,
): Promise<{
  url: string;
  mimeType: string;
  duration: number;
  resolvedTitle: string;
  clientUsed: string;
} | { error: string; clientUsed: string; code?: string }> {
  const cleanId = videoId.replace(/^(yt-|js-|jio-)/, '').trim();
  if (!cleanId) return { error: 'Missing YouTube videoId', clientUsed: 'none' };

  const extractBestAudio = (info: {
    streaming_data?: { adaptive_formats?: Array<{ url?: string; mime_type?: string; bitrate?: number }> };
    basic_info?: { duration?: number; title?: string };
  }) => {
    const adaptive = info.streaming_data?.adaptive_formats ?? [];
    const audioOnly = adaptive
      .filter((f) => Boolean(f.url) && (f.mime_type || '').startsWith('audio/'))
      .sort((a, b) => {
        const aMp4 = (a.mime_type || '').includes('mp4') ? 1 : 0;
        const bMp4 = (b.mime_type || '').includes('mp4') ? 1 : 0;
        if (aMp4 !== bMp4) return bMp4 - aMp4;
        return (b.bitrate || 0) - (a.bitrate || 0);
      });
    const best = audioOnly[0];
    if (!best?.url) return null;
    const duration = Number(info.basic_info?.duration || 0);
    return {
      url: best.url,
      mimeType: best.mime_type?.split(';')[0] || 'audio/mp4',
      duration: Number.isFinite(duration) ? duration : 0,
      resolvedTitle: String(info.basic_info?.title || '').trim(),
    };
  };

  let lastError = 'No usable audio format returned';

  // Attempt 1: singleton WEB/default Innertube instance
  try {
    const yt = await getInnertube();
    const info = await yt.getInfo(cleanId);
    const extracted = extractBestAudio(info);
    if (extracted) return { ...extracted, clientUsed: 'WEB' };
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err);
  }

  // Attempt 2: lightweight ANDROID client fallback, then TV_EMBEDDED
  for (const clientType of ['ANDROID', 'TV_EMBEDDED'] as const) {
    try {
      const yt = await getInnertube();
      const info = await yt.getBasicInfo(cleanId, { client: clientType });
      const extracted = extractBestAudio(info);
      if (extracted) return { ...extracted, clientUsed: clientType };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  return {
    error: lastError,
    clientUsed: 'WEB->ANDROID->TV_EMBEDDED',
    code: /403|forbidden|sign in|bot|confirm|unplayable|unavailable|login/i.test(lastError)
      ? 'YT_403'
      : 'YT_STREAM_FAILED',
  };
}

/**
 * Fetches YouTube Music "Up Next" radio mix for the exact videoId.
 * Filters out long jukebox/compilation mixes (> 900s).
 */
export async function getYtmUpNext(videoId: string, limit = 16): Promise<Track[]> {
  const cleanId = videoId.replace(/^yt-/, '').trim();
  if (!cleanId) return [];
  try {
    const yt = await getInnertube();
    const raw = (await yt.music.getUpNext(cleanId)) as {
      contents?: Array<{
        video_id?: string;
        id?: string;
        title?: unknown;
        artists?: Array<{ name?: string }>;
        author?: { name?: string } | unknown;
        album?: { name?: string };
        duration?: unknown;
        thumbnail?: { contents?: unknown } | unknown;
        thumbnails?: unknown;
      }>;
    };
    const items = Array.isArray(raw?.contents) ? raw.contents : [];
    const out: Track[] = [];
    for (const item of items) {
      const vid = (item.video_id || item.id || '').trim();
      if (!vid || vid === cleanId) continue;
      const title = extractText(item.title);
      if (!title) continue;
      const duration = parseDurationSec(item.duration);
      if (duration > 900) continue; // skip long jukebox mixes
      const artistList = Array.isArray(item.artists)
        ? item.artists.map((a) => extractText(a?.name)).filter(Boolean).join(', ')
        : '';
      const artist =
        artistList ||
        extractText((item.author as { name?: string })?.name ?? item.author) ||
        'YouTube Music';
      const album = extractText(item.album?.name) || 'YouTube Music';
      const thumbList =
        (item.thumbnail as { contents?: unknown })?.contents ?? item.thumbnails ?? item.thumbnail;
      const artworkUrl = pickBestThumb(thumbList);

      out.push({
        id: `yt-${vid}`,
        sourceId: vid,
        source: 'youtube',
        title,
        artist,
        album,
        duration,
        artworkUrl,
        externalUrl: `https://music.youtube.com/watch?v=${vid}`,
      });
      if (out.length >= limit) break;
    }
    return out;
  } catch (err) {
    console.warn('[api-router] InnerTube getUpNext failed:', (err as Error)?.message ?? err);
    return [];
  }
}
