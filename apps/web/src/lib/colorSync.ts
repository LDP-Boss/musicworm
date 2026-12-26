import type { Track } from '@have-n/shared';

/**
 * Album Art Sync:
 * Tints ONLY the subtle ambient accent tint variables without clobbering the
 * active theme's data-theme palette when disabled or switched.
 */
export function applyAlbumArtSync(enabled: boolean, track: Track | null) {
  const root = document.documentElement;
  if (!enabled || !track || !track.accentColor) {
    root.style.removeProperty('--art-accent');
    root.style.removeProperty('--art-accent-2');
    root.style.removeProperty('--bg-accent');
    root.style.removeProperty('--bg-accent-2');
    return;
  }
  root.style.setProperty('--art-accent', track.accentColor);
  root.style.setProperty('--art-accent-2', track.secondaryColor ?? track.accentColor);
  // Blend softly so theme character remains recognizable
  root.style.setProperty('--bg-accent', track.accentColor);
  if (track.secondaryColor) {
    root.style.setProperty('--bg-accent-2', track.secondaryColor);
  }
}
