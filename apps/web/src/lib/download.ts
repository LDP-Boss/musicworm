import type { Track } from '@have-n/shared';
import { normalizeStreamUrl, resolveTrackStream } from './api';

export const DOWNLOADED_IDS_KEY = 'opplayer_downloaded_ids';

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

export function markTrackDownloaded(trackId: string): string[] {
  const current = loadDownloadedIds();
  if (current.includes(trackId)) return current;
  const next = [trackId, ...current].slice(0, 500);
  try {
    localStorage.setItem(DOWNLOADED_IDS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

export function sanitizeFilename(value: string): string {
  return value.replace(/[<>:"/\\|?*\x00-\x1F]/g, '').replace(/\s+/g, ' ').trim();
}

export function buildTrackFilename(track: Track, mimeType?: string): string {
  const artist = sanitizeFilename(track.artist || 'Unknown Artist');
  const title = sanitizeFilename(track.title || 'Track');
  const ext =
    mimeType?.includes('mp4') || mimeType?.includes('m4a') || track.streamUrl?.includes('.m4a')
      ? 'm4a'
      : mimeType?.includes('flac')
        ? 'flac'
        : 'mp3';
  return `${artist} - ${title}.${ext}`;
}

export interface DownloadResult {
  ok: boolean;
  mode: 'blob' | 'attachment';
  filename?: string;
  error?: string;
}

export async function downloadTrackFile(track: Track): Promise<DownloadResult> {
  const resolved = track.streamUrl ? track : await resolveTrackStream(track);
  const fullUrl = normalizeStreamUrl(resolved.streamUrl);

  if (!fullUrl) {
    return {
      ok: false,
      mode: 'blob',
      error: 'No downloadable audio stream URL found for this track.',
    };
  }

  const baseFilename = buildTrackFilename(resolved);

  try {
    const res = await fetch(fullUrl, { mode: 'cors' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    const filename = buildTrackFilename(resolved, blob.type);
    const objectUrl = URL.createObjectURL(blob);

    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = filename;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 15_000);

    markTrackDownloaded(track.id);
    return { ok: true, mode: 'blob', filename };
  } catch {
    const sep = fullUrl.includes('?') ? '&' : '?';
    const attachUrl = `${fullUrl}${sep}download=1&filename=${encodeURIComponent(baseFilename)}`;
    window.open(attachUrl, '_blank', 'noopener,noreferrer');
    markTrackDownloaded(track.id);
    return { ok: true, mode: 'attachment', filename: baseFilename };
  }
}
