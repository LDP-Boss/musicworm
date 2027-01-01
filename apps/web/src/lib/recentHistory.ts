import type { Track } from '@have-n/shared';
import { cleanSongTitle, normalizeSongKey } from './format';

export const RECENT_PLAYED_IDS_KEY = 'opplayer_recent_v1';
const MAX_RECENT_ENTRIES = 40;

export interface RecentPlayedEntry {
  id: string;
  sourceId: string;
  titleKey: string;
  comboKey: string;
  title: string;
  playedAt: number;
}

export function normalizeTitleOnlyKey(raw: string): string {
  return cleanSongTitle(raw)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function stripPrefix(raw?: string): string {
  return (raw || '').replace(/^(yt-|jio-|js-)/, '').trim();
}

export function loadRecentPlayedEntries(): RecentPlayedEntry[] {
  try {
    const raw = localStorage.getItem(RECENT_PLAYED_IDS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is RecentPlayedEntry => Boolean(item && typeof item.id === 'string'))
      .slice(0, MAX_RECENT_ENTRIES);
  } catch {
    return [];
  }
}

export function recordRecentTrack(track: Track): RecentPlayedEntry[] {
  if (!track?.id || track.isDemoSynth || track.source === 'demo') {
    return loadRecentPlayedEntries();
  }
  const sourceId = stripPrefix(track.sourceId || track.id);
  const titleKey = normalizeTitleOnlyKey(track.title);
  const comboKey = normalizeSongKey(track.title, track.artist);
  const entry: RecentPlayedEntry = {
    id: track.id,
    sourceId,
    titleKey,
    comboKey,
    title: cleanSongTitle(track.title),
    playedAt: Date.now(),
  };

  const prev = loadRecentPlayedEntries();
  const next = [
    entry,
    ...prev.filter(
      (item) =>
        item.id !== entry.id &&
        !(sourceId && item.sourceId === sourceId) &&
        !(comboKey.length >= 3 && item.comboKey === comboKey),
    ),
  ].slice(0, MAX_RECENT_ENTRIES);

  try {
    localStorage.setItem(RECENT_PLAYED_IDS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export function getRecentExcludeIds(extraTracks: Track[] = []): string[] {
  const entries = loadRecentPlayedEntries();
  const set = new Set<string>();
  for (const e of entries) {
    if (e.sourceId) set.add(e.sourceId);
    if (e.id) set.add(e.id);
  }
  for (const t of extraTracks) {
    const sid = stripPrefix(t.sourceId || t.id);
    if (sid) set.add(sid);
    if (t.id) set.add(t.id);
  }
  return [...set].slice(0, 80);
}

/**
 * Strictly filters candidate tracks against:
 * 1. Same-source requirement (jiosaavn mix for jiosaavn, youtube mix for youtube)
 * 2. Current queue (by id, raw sourceId, normalized title+artist)
 * 3. Rolling 40-track history (`opplayer_recent_v1`)
 * 4. Currently playing track's normalized title (blocks live/remix/lyrical duplicates)
 */
export function filterUnseenMixTracks(
  candidates: Track[],
  seed: Track,
  existingQueue: Track[],
): Track[] {
  const recent = loadRecentPlayedEntries();
  const seedTitleKey = normalizeTitleOnlyKey(seed.title);

  const seenIds = new Set<string>();
  const seenSourceIds = new Set<string>();
  const seenComboKeys = new Set<string>();

  for (const e of recent) {
    seenIds.add(e.id);
    if (e.sourceId) seenSourceIds.add(e.sourceId);
    if (e.comboKey.length >= 3) seenComboKeys.add(e.comboKey);
  }
  for (const t of [seed, ...existingQueue]) {
    seenIds.add(t.id);
    const sid = stripPrefix(t.sourceId || t.id);
    if (sid) seenSourceIds.add(sid);
    const ck = normalizeSongKey(t.title, t.artist);
    if (ck.length >= 3) seenComboKeys.add(ck);
  }

  const out: Track[] = [];
  for (const t of candidates) {
    if (t.isDemoSynth || t.source === 'demo') continue;
    // Strict same-source consistency
    if ((seed.source === 'jiosaavn' || seed.source === 'youtube') && t.source !== seed.source) {
      continue;
    }
    const sid = stripPrefix(t.sourceId || t.id);
    const tk = normalizeTitleOnlyKey(t.title);
    const ck = normalizeSongKey(t.title, t.artist);

    if (seenIds.has(t.id) || (sid && seenSourceIds.has(sid))) continue;
    if (ck.length >= 3 && seenComboKeys.has(ck)) continue;
    // Block live / remix / lyrical variants of the currently playing song
    if (
      seedTitleKey.length >= 3 &&
      (tk === seedTitleKey || tk.includes(seedTitleKey) || seedTitleKey.includes(tk))
    ) {
      continue;
    }

    seenIds.add(t.id);
    if (sid) seenSourceIds.add(sid);
    if (ck.length >= 3) seenComboKeys.add(ck);
    out.push(t);
  }

  return out;
}
