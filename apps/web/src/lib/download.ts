import type { Track } from '@have-n/shared';
import { normalizeStreamUrl, resolveTrackStream } from './api';
import { deleteDownloadedBlob, loadDownloadedBlob, saveDownloadedBlob } from './storage';

export const DOWNLOADED_IDS_KEY = 'opplayer_downloaded_ids';
export const DOWNLOADED_TRACKS_KEY = 'opplayer_downloaded_tracks';

export interface SavedDownloadedTrack {
  track: Track;
  filename: string;
  sizeBytes?: number;
  cachedOffline: boolean;
  downloadedAt: string;
}

export function loadDownloadedIds(): string[] {
  try {
    const raw = localStorage.getItem(DOWNLOADED_IDS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function loadDownloadedTracks(): SavedDownloadedTrack[] {
  try {
    const raw = localStorage.getItem(DOWNLOADED_TRACKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is SavedDownloadedTrack => Boolean(item?.track?.id));
  } catch {
    return [];
  }
}

function saveDownloadedTracks(list: SavedDownloadedTrack[]): void {
  try {
    localStorage.setItem(DOWNLOADED_TRACKS_KEY, JSON.stringify(list.slice(0, 300)));
  } catch {
    // ignore storage errors
  }
}

export function markTrackDownloaded(
  trackId: string,
  meta?: { track: Track; filename: string; sizeBytes?: number; cachedOffline: boolean },
): string[] {
  const current = loadDownloadedIds();
  const next = current.includes(trackId) ? current : [trackId, ...current].slice(0, 500);
  try {
    localStorage.setItem(DOWNLOADED_IDS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  if (meta) {
    const tracks = loadDownloadedTracks().filter((item) => item.track.id !== trackId);
    saveDownloadedTracks([
      {
        track: meta.track,
        filename: meta.filename,
        sizeBytes: meta.sizeBytes,
        cachedOffline: meta.cachedOffline,
        downloadedAt: new Date().toISOString(),
      },
      ...tracks,
    ]);
  }
  return next;
}

export async function removeDownloadedTrack(trackId: string): Promise<{
  ids: string[];
  tracks: SavedDownloadedTrack[];
}> {
  await deleteDownloadedBlob(trackId);
  const nextIds = loadDownloadedIds().filter((id) => id !== trackId);
  const nextTracks = loadDownloadedTracks().filter((item) => item.track.id !== trackId);
  try {
    localStorage.setItem(DOWNLOADED_IDS_KEY, JSON.stringify(nextIds));
  } catch {
    // ignore
  }
  saveDownloadedTracks(nextTracks);
  return { ids: nextIds, tracks: nextTracks };
}

export async function getOfflinePlaybackUrl(trackId: string): Promise<string | null> {
  const rec = await loadDownloadedBlob(trackId);
  if (!rec?.blob) return null;
  return URL.createObjectURL(rec.blob);
}

export function sanitizeFilename(value: string): string {
  return value.replace(/[<>:"/\\|?*\x00-\x1F]/g, '').replace(/\s+/g, ' ').trim();
}

export function buildTrackFilename(track: Track): string {
  const artist = sanitizeFilename(track.artist || 'Unknown Artist');
  const title = sanitizeFilename(track.title || 'Track');
  return `${artist} - ${title}.mp3`;
}

export interface DownloadResult {
  ok: boolean;
  mode: 'blob' | 'attachment';
  filename?: string;
  sizeBytes?: number;
  cachedOffline?: boolean;
  error?: string;
}

export async function downloadTrackFile(track: Track): Promise<DownloadResult> {
  const resolved = track.streamUrl ? track : await resolveTrackStream(track);
  const fullUrl = normalizeStreamUrl(resolved.streamUrl);

  if (!fullUrl) {
    return {
      ok: false,
      mode: 'blob',
      error: 'No downloadable MP3 stream URL found for this track.',
    };
  }

  const filename = buildTrackFilename(resolved);

  try {
    const res = await fetch(fullUrl, { mode: 'cors' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rawBlob = await res.blob();
    // Wrap as audio/mpeg so browsers & Android download manager save cleanly as .mp3
    const mp3Blob = new Blob([rawBlob], { type: 'audio/mpeg' });
    const objectUrl = URL.createObjectURL(mp3Blob);

    // Cache offline in IndexedDB (best-effort)
    let cachedOffline = false;
    try {
      await saveDownloadedBlob({
        id: track.id,
        filename,
        mimeType: 'audio/mpeg',
        sizeBytes: mp3Blob.size,
        blob: mp3Blob,
        savedAt: Date.now(),
      });
      cachedOffline = true;
    } catch {
      // quota exceeded or unavailable; still complete browser file download
    }

    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = filename;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 15_000);

    markTrackDownloaded(track.id, {
      track: resolved,
      filename,
      sizeBytes: mp3Blob.size,
      cachedOffline,
    });
    return { ok: true, mode: 'blob', filename, sizeBytes: mp3Blob.size, cachedOffline };
  } catch {
    const sep = fullUrl.includes('?') ? '&' : '?';
    const attachUrl = `${fullUrl}${sep}download=1&filename=${encodeURIComponent(filename)}`;
    window.open(attachUrl, '_blank', 'noopener,noreferrer');
    markTrackDownloaded(track.id, {
      track: resolved,
      filename,
      cachedOffline: false,
    });
    return { ok: true, mode: 'attachment', filename, cachedOffline: false };
  }
}
