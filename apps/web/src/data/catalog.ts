export const EQ_BAND_LABELS = ['60Hz', '230Hz', '910Hz', '3.6k', '14k'];
export const EQ_BAND_FREQS = [60, 230, 910, 3600, 14000];
export const EQ_BAND_TYPES: BiquadFilterType[] = [
  'lowshelf',
  'peaking',
  'peaking',
  'peaking',
  'highshelf',
];

export const EQ_PRESETS: Record<string, number[]> = {
  Flat: [0, 0, 0, 0, 0],
  'Bass Boost': [7, 4, 0, 1, 1],
  Vocal: [-2, 1, 5, 4, 1],
  Electronic: [6, 3, -1, 3, 6],
  Rock: [5, 2, -1, 3, 5],
};

/** Neutral inline SVG fallback icon used only when a remote track has no artwork URL. */
export const EMPTY_ARTWORK_URL =
  "data:image/svg+xml;utf8,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 256 256'%3E%3Crect width='256' height='256' fill='%23111827'/%3E%3Ccircle cx='128' cy='128' r='68' fill='none' stroke='%23334155' stroke-width='8'/%3E%3Ccircle cx='128' cy='128' r='18' fill='%2338bdf8'/%3E%3C/svg%3E";
