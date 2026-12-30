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
      this.store.delete(key);
      return null;
    }
    return entry.value as T;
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

export function deduplicateTracks<T extends { id: string; title: string; artist: string }>(
  tracks: T[],
): T[] {
  const normalize = (value: string) =>
    value.toLocaleLowerCase().normalize('NFKC').replace(/[^\\p{L}\\p{N}]/gu, '');
  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();
  const out: T[] = [];
  for (const t of tracks) {
    const key = normalize(t.title) + '::' + normalize(t.artist.split(',')[0]);
    if (seenIds.has(t.id) || seenKeys.has(key)) continue;
    seenIds.add(t.id);
    seenKeys.add(key);
    out.push(t);
  }
  return out;
}
