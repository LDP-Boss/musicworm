const DB_NAME = 'have-n-offline-v1';
const DB_VERSION = 2;
const STORE_WALLPAPERS = 'wallpapers';
const STORE_LOCAL_FILES = 'local_files';
const STORE_DOWNLOADS = 'downloads';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_WALLPAPERS)) {
        db.createObjectStore(STORE_WALLPAPERS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_LOCAL_FILES)) {
        db.createObjectStore(STORE_LOCAL_FILES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_DOWNLOADS)) {
        db.createObjectStore(STORE_DOWNLOADS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export interface StoredDownloadBlob {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  blob: Blob;
  savedAt: number;
}

export async function saveDownloadedBlob(record: StoredDownloadBlob): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_DOWNLOADS, 'readwrite');
    tx.objectStore(STORE_DOWNLOADS).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadDownloadedBlob(id: string): Promise<StoredDownloadBlob | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_DOWNLOADS, 'readonly');
      const req = tx.objectStore(STORE_DOWNLOADS).get(id);
      req.onsuccess = () => resolve((req.result as StoredDownloadBlob) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function deleteDownloadedBlob(id: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_DOWNLOADS, 'readwrite');
      tx.objectStore(STORE_DOWNLOADS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

export interface StoredWallpaperRecord {
  id: string;
  name: string;
  mimeType: string;
  kind: 'image' | 'gif' | 'video';
  blob: Blob;
  createdAt: number;
}

export async function saveWallpaperBlob(record: StoredWallpaperRecord): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_WALLPAPERS, 'readwrite');
    tx.objectStore(STORE_WALLPAPERS).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadWallpaperBlob(id: string): Promise<StoredWallpaperRecord | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_WALLPAPERS, 'readonly');
    const req = tx.objectStore(STORE_WALLPAPERS).get(id);
    req.onsuccess = () => resolve((req.result as StoredWallpaperRecord) ?? null);
    req.onerror = () => reject(req.error);
  });
}

export async function clearWallpaperBlobs(): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_WALLPAPERS, 'readwrite');
    tx.objectStore(STORE_WALLPAPERS).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function estimateStorageUsage(): Promise<{ usedBytes: number; quotaBytes: number }> {
  try {
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      return { usedBytes: est.usage ?? 0, quotaBytes: est.quota ?? 0 };
    }
  } catch {
    // ignore
  }
  return { usedBytes: 0, quotaBytes: 0 };
}

export function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeJson<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // quota full or private mode
  }
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}
