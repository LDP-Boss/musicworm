import type { Track } from '@have-n/shared';

export interface ArtworkPalette {
  primary: string;
  secondary: string;
  mood: 'warm' | 'cool-light' | 'cool-deep' | 'vibrant';
}

const FALLBACK_PALETTES: ArtworkPalette[] = [
  { primary: '#38bdf8', secondary: '#6366f1', mood: 'cool-deep' },
  { primary: '#f97316', secondary: '#e11d48', mood: 'warm' },
  { primary: '#a855f7', secondary: '#ec4899', mood: 'vibrant' },
  { primary: '#14b8a6', secondary: '#3b82f6', mood: 'cool-deep' },
  { primary: '#eab308', secondary: '#f97316', mood: 'warm' },
];

function hashPalette(seed: string): ArtworkPalette {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return FALLBACK_PALETTES[h % FALLBACK_PALETTES.length];
}

function rgbToHex(r: number, g: number, b: number): string {
  const c = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

function classifyMood(r: number, g: number, b: number): ArtworkPalette['mood'] {
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  if (r > b + 36 && r > 120) return 'warm';
  if (lum > 0.62 && b >= r - 10) return 'cool-light';
  if (b > r + 24) return 'cool-deep';
  return 'vibrant';
}

/**
 * Extracts dominant & secondary colors from album artwork using a small offscreen canvas.
 * Gracefully falls back to a deterministic vibrant palette if CORS blocks pixel reads.
 */
export function extractArtworkPalette(track: Track | null): Promise<ArtworkPalette> {
  if (!track) return Promise.resolve(FALLBACK_PALETTES[0]);
  const fallback = track.accentColor
    ? {
        primary: track.accentColor,
        secondary: track.secondaryColor ?? track.accentColor,
        mood: 'vibrant' as const,
      }
    : hashPalette(track.id + track.title);

  if (!track.artworkUrl) return Promise.resolve(fallback);

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const size = 40;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(fallback);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;

        let r1 = 0, g1 = 0, b1 = 0, n1 = 0;
        let r2 = 0, g2 = 0, b2 = 0, n2 = 0;
        for (let i = 0; i < data.length; i += 16) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const sat = Math.max(r, g, b) - Math.min(r, g, b);
          if (sat < 18) continue;
          if ((i / 16) % 2 === 0) {
            r1 += r; g1 += g; b1 += b; n1++;
          } else {
            r2 += r; g2 += g; b2 += b; n2++;
          }
        }
        if (n1 === 0) {
          resolve(fallback);
          return;
        }
        const pr = r1 / n1, pg = g1 / n1, pb = b1 / n1;
        const sr = n2 > 0 ? r2 / n2 : pr * 0.75;
        const sg = n2 > 0 ? g2 / n2 : pg * 0.75;
        const sb = n2 > 0 ? b2 / n2 : pb * 1.1;

        resolve({
          primary: rgbToHex(pr, pg, pb),
          secondary: rgbToHex(sr, sg, sb),
          mood: classifyMood(pr, pg, pb),
        });
      } catch {
        // CORS tainted canvas — use smooth fallback palette
        resolve(fallback);
      }
    };
    img.onerror = () => resolve(fallback);
    img.src = track.artworkUrl;
  });
}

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
  root.style.setProperty('--bg-accent', track.accentColor);
  if (track.secondaryColor) {
    root.style.setProperty('--bg-accent-2', track.secondaryColor);
  }
}
