export const HAPTICS_STORAGE_KEY = 'opplayer:haptics-enabled';

export function isHapticsEnabled(): boolean {
  try {
    return localStorage.getItem(HAPTICS_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setHapticsEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(HAPTICS_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage errors
  }
}

function trigger(pattern: number | number[]): void {
  if (!isHapticsEnabled()) return;
  if (typeof document !== 'undefined' && document.hidden) return;
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(pattern);
  } catch {
    // safely no-op on unsupported browsers/devices
  }
}

/** Light tap (10ms) for nav tabs, song selection, and toggle switches. */
export function hapticLight(): void {
  trigger(10);
}

/** Medium tap (18ms) for play/pause, skip, like/favorite, and opening fullscreen player. */
export function hapticMedium(): void {
  trigger(18);
}

/** Soft double pulse ([10, 30, 10]) for adding to queue/playlist or saving settings. */
export function hapticDouble(): void {
  trigger([10, 30, 10]);
}
