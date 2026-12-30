interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export class TtlCache {
  private store = new Map<string, CacheEntry<unknown>>();
  private defaultTtlMs: number;
  private maxEntries: number;

  constructor(defaultTtlMs = 5 * 60 * 1000, maxEntries = 500) {
    this.defaultTtlMs = defaultTtlMs;
    this.maxEntries = maxEntries;
  }

  get<T>(key: string): T | null {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      return null;
    }
    return entry.value as T;
  }

  /** Returns last cached value even if TTL expired — useful for graceful 429/outage fallback. */
  getStale<T>(key: string): T | null {
    const entry = this.store.get(key);
    return entry ? (entry.value as T) : null;
  }

  set<T>(key: string, value: T, ttlMs = this.defaultTtlMs): void {
    if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) this.store.delete(oldestKey);
    }
    this.store.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  clear(): void {
    this.store.clear();
  }

  get size(): number {
    return this.store.size;
  }
}

export function parseLrc(lrcText: string): Array<{ time: number; text: string }> {
  const lines: Array<{ time: number; text: string }> = [];
  const timeTag = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
  for (const raw of lrcText.split(/\r?\n/)) {
    const matches = [...raw.matchAll(timeTag)];
    if (!matches.length) continue;
    const text = raw.replace(timeTag, '').trim();
    if (!text) continue;
    for (const m of matches) {
      const min = Number(m[1]);
      const sec = Number(m[2]);
      const msRaw = m[3] ?? '0';
      const ms = Number(msRaw.padEnd(3, '0'));
      lines.push({ time: min * 60 + sec + ms / 1000, text });
    }
  }
  return lines.sort((a, b) => a.time - b.time);
}

function cleanDedupTitle(raw: string): string {
  return raw
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#039;/g, "'")
    .split('|')[0]
    .split('#')[0]
    .replace(
      /\s*[\[(][^\]\)]*(from\s|official|video|audio|lyric|lyrics|lyrical|4k|hd|full\s+song|promo|teaser|trailer|music\s+video|visualizer|remastered|jukebox|ft\.|feat\.)[^\]\)]*[\])]/gi,
      ' ',
    )
    .replace(/\s+[-–—]\s*(official|full|video|audio|lyric|lyrical|music|promo|4k|hd|song).*$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function cleanDedupArtist(raw: string): string {
  return (raw.split(',')[0] || raw)
    .replace(/\s*-\s*Topic$/i, '')
    .replace(
      /\s*(official|vevo|aditya\s+music|lahari\s+music|t-series|sony\s+music|saregama|zee\s+music|records|entertainment).*$/i,
      '',
    )
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export function deduplicateTracks<T extends { id: string; title: string; artist: string }>(
  tracks: T[],
): T[] {
  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();
  const out: T[] = [];
  for (const t of tracks) {
    const titleKey = cleanDedupTitle(t.title);
    const artistKey = cleanDedupArtist(t.artist);
    const fullKey = `${titleKey}::${artistKey}`;
    if (seenIds.has(t.id) || (titleKey.length >= 3 && seenKeys.has(fullKey))) continue;
    seenIds.add(t.id);
    if (titleKey.length >= 3) seenKeys.add(fullKey);
    out.push(t);
  }
  return out;
}
