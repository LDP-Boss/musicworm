import type { LyricLine, Track } from '@have-n/shared';

function makeArt(title: string, c1: string, c2: string, accent: string, ring = 'rgba(255,255,255,0.22)'): string {
  const initials = title
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 640">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${c1}"/>
        <stop offset="100%" stop-color="${c2}"/>
      </linearGradient>
      <radialGradient id="orb1" cx="76%" cy="24%" r="52%">
        <stop offset="0%" stop-color="${accent}" stop-opacity="0.9"/>
        <stop offset="100%" stop-color="${accent}" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="orb2" cx="22%" cy="82%" r="48%">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.22"/>
        <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="640" height="640" fill="url(#bg)"/>
    <rect width="640" height="640" fill="url(#orb1)"/>
    <rect width="640" height="640" fill="url(#orb2)"/>
    <circle cx="320" cy="320" r="218" fill="none" stroke="${ring}" stroke-width="1.5"/>
    <circle cx="320" cy="320" r="154" fill="rgba(255,255,255,0.06)" stroke="${ring}" stroke-width="1.5"/>
    <circle cx="320" cy="320" r="88" fill="rgba(0,0,0,0.18)" stroke="rgba(255,255,255,0.35)" stroke-width="1.5"/>
    <text x="320" y="346" text-anchor="middle" font-family="Inter,system-ui,sans-serif" font-size="78" font-weight="700" fill="rgba(255,255,255,0.95)" letter-spacing="6">${initials}</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export const DEMO_TRACKS: Track[] = [
  {
    id: 'demo-cloud-sanctuary',
    source: 'demo',
    title: 'Cloud Sanctuary',
    artist: 'Music Worm Collective',
    album: 'Atmospheres Vol. I',
    duration: 214,
    artworkUrl: makeArt('Cloud Sanctuary', '#0b1024', '#312e81', '#67e8f9'),
    language: 'English',
    year: 2026,
    genre: 'Ambient Electronic',
    bpm: 98,
    key: 'Fmaj',
    accentColor: '#67e8f9',
    secondaryColor: '#818cf8',
    isDemoSynth: true,
    synthPreset: 'heavenly',
  },
  {
    id: 'jio-velugu-rain',
    source: 'jiosaavn',
    title: 'Velugu Varsham',
    artist: 'Anirudh & Shreya Ensemble',
    album: 'Deccan Skies (OST)',
    duration: 242,
    artworkUrl: makeArt('Velugu Varsham', '#1e1b4b', '#831843', '#fbbf24'),
    language: 'Telugu',
    year: 2025,
    genre: 'Tollywood Melody',
    bpm: 106,
    key: 'Dmin',
    accentColor: '#fbbf24',
    secondaryColor: '#f472b6',
    isDemoSynth: true,
    synthPreset: 'tollywood',
  },
  {
    id: 'demo-velvet-horizon',
    source: 'demo',
    title: 'Velvet Horizon',
    artist: 'Mira & Glass Echoes',
    album: 'Midnight Glass',
    duration: 198,
    artworkUrl: makeArt('Velvet Horizon', '#172554', '#581c87', '#e879f9'),
    language: 'English',
    year: 2026,
    genre: 'Dream Pop',
    bpm: 112,
    key: 'Amin',
    accentColor: '#e879f9',
    secondaryColor: '#60a5fa',
    isDemoSynth: true,
    synthPreset: 'midnight',
  },
  {
    id: 'jio-ninnu-kori-breeze',
    source: 'jiosaavn',
    title: 'Ninnu Kori Gaali',
    artist: 'Sid Sriram Sessions',
    album: 'Monsoon Letters',
    duration: 229,
    artworkUrl: makeArt('Ninnu Kori', '#064e3b', '#134e4a', '#34d399'),
    language: 'Telugu',
    year: 2025,
    genre: 'Telugu Acoustic',
    bpm: 92,
    key: 'Gmaj',
    accentColor: '#34d399',
    secondaryColor: '#2dd4bf',
    isDemoSynth: true,
    synthPreset: 'acoustic',
  },
  {
    id: 'gaana-hyderabad-midnight',
    source: 'gaana',
    title: 'Hyderabad Midnight Drive',
    artist: 'Karthik Rao x DJ Nizam',
    album: 'Neon Charminar',
    duration: 206,
    artworkUrl: makeArt('Hyderabad Midnight', '#111827', '#7c2d12', '#fb923c'),
    language: 'Telugu',
    year: 2026,
    genre: 'Tollywood Synth',
    bpm: 122,
    key: 'Emin',
    accentColor: '#fb923c',
    secondaryColor: '#f43f5e',
    isDemoSynth: true,
    synthPreset: 'synthwave',
  },
  {
    id: 'demo-rain-on-vinyl',
    source: 'demo',
    title: 'Rain on Vinyl',
    artist: 'Kuroda Lo-Fi Lab',
    album: 'Study Windows',
    duration: 184,
    artworkUrl: makeArt('Rain Vinyl', '#1c1917', '#334155', '#93c5fd'),
    language: 'Instrumental',
    year: 2026,
    genre: 'Lo-Fi Chill',
    bpm: 84,
    key: 'Cmaj',
    accentColor: '#93c5fd',
    secondaryColor: '#a78bfa',
    isDemoSynth: true,
    synthPreset: 'lofi',
  },
  {
    id: 'yt-aurora-cathedral',
    source: 'youtube',
    title: 'Aurora Cathedral (Live)',
    artist: 'Sora Takahashi',
    album: 'Glass Hall Sessions',
    duration: 256,
    artworkUrl: makeArt('Aurora Cathedral', '#022c22', '#1e3a8a', '#5eead4'),
    language: 'Instrumental',
    year: 2025,
    genre: 'Ambient Piano',
    bpm: 78,
    key: 'Ebmaj',
    accentColor: '#5eead4',
    secondaryColor: '#38bdf8',
    isDemoSynth: true,
    synthPreset: 'heavenly',
  },
  {
    id: 'spotify-silver-tide',
    source: 'spotify',
    title: 'Silver Tide',
    artist: 'Aanya Verma',
    album: 'Coastal Frequencies',
    duration: 219,
    artworkUrl: makeArt('Silver Tide', '#1e293b', '#0369a1', '#7dd3fc'),
    language: 'Hindi',
    year: 2025,
    genre: 'Indie Pop',
    bpm: 104,
    key: 'Bmin',
    accentColor: '#7dd3fc',
    secondaryColor: '#c084fc',
    isDemoSynth: true,
    synthPreset: 'acoustic',
  },
  {
    id: 'jio-araku-mist',
    source: 'jiosaavn',
    title: 'Araku Valley Mist',
    artist: 'Devi Sri Acoustic',
    album: 'Eastern Ghats',
    duration: 233,
    artworkUrl: makeArt('Araku Mist', '#14532d', '#3f6212', '#bef264'),
    language: 'Telugu',
    year: 2024,
    genre: 'Telugu Indie',
    bpm: 96,
    key: 'Amaj',
    accentColor: '#bef264',
    secondaryColor: '#4ade80',
    isDemoSynth: true,
    synthPreset: 'tollywood',
  },
  {
    id: 'demo-starlight-pulse',
    source: 'demo',
    title: 'Starlight Pulse',
    artist: 'Kinetix Noir',
    album: 'Bass Geometry',
    duration: 202,
    artworkUrl: makeArt('Starlight Pulse', '#0a0a16', '#4c1d95', '#22d3ee'),
    language: 'English',
    year: 2026,
    genre: 'Future Bass',
    bpm: 128,
    key: 'F#min',
    accentColor: '#22d3ee',
    secondaryColor: '#a855f7',
    isDemoSynth: true,
    synthPreset: 'synthwave',
  },
];

export const DEMO_LYRICS: Record<string, LyricLine[]> = {
  'demo-cloud-sanctuary': [
    { time: 0, text: 'Soft light pouring through the window pane' },
    { time: 7, text: 'Silver ripples dancing in the quiet rain' },
    { time: 14, text: 'Leave the heavy noise behind the door' },
    { time: 21, text: 'Let the low bass lift you off the floor' },
    { time: 29, text: 'We are floating in a cloud sanctuary' },
    { time: 37, text: 'Every frequency turning warm and airy' },
    { time: 46, text: 'Sound like heaven, slow the turning night' },
    { time: 55, text: 'Colors breathing with the fading light' },
    { time: 65, text: 'Your music, your atmosphere, your space' },
    { time: 75, text: 'A quiet halo falling into place' },
    { time: 86, text: 'Hold the rhythm while the shadows drift' },
    { time: 98, text: 'Every heartbeat is a sudden gift' },
    { time: 112, text: 'Drift a little deeper into glowing blue' },
    { time: 126, text: 'Every chord is made to carry you' },
    { time: 142, text: 'Sound like heaven — stay until the dawn' },
    { time: 158, text: 'Even after all the static has gone' },
  ],
  'jio-velugu-rain': [
    { time: 0, text: 'Velugu vaana jallulo nee navve' },
    { time: 8, text: 'Chilipi gaali paataga vinipinche' },
    { time: 16, text: 'Mabbu thera chaatu nundi merupu laaga' },
    { time: 24, text: 'Gundelona cheripoyindi ee raagam' },
    { time: 34, text: 'Ninnu chusina aa kshanam, lokam aagipoyindi' },
    { time: 44, text: 'Prathi swaramlo nee peru, madhuramaina sangeetham' },
    { time: 56, text: 'Raindrops shimmer on the Deccan sky' },
    { time: 68, text: 'Every echo lifting us up high' },
    { time: 80, text: 'Nee jatha lo ee raathiri velugulatho nindindi' },
    { time: 94, text: 'Sound like heaven across the midnight rain' },
    { time: 108, text: 'Kaalam kadhalani ee chiru kshanam' },
    { time: 122, text: 'Manasu lo migilina nee maata madhuram' },
  ],
  'demo-velvet-horizon': [
    { time: 0, text: 'Neon ribbons folded in the evening haze' },
    { time: 7, text: 'Tracing constellations through a violet maze' },
    { time: 15, text: 'Velvet horizon pulling us close' },
    { time: 23, text: 'Softest resonance is the one we chose' },
    { time: 32, text: 'Turn the bass up just enough to feel the air' },
    { time: 42, text: 'Every glowing line suspended everywhere' },
    { time: 54, text: 'Nothing left to hurry, nowhere left to be' },
    { time: 66, text: 'Only glass echoes and this melody' },
  ],
};

export function getDemoLyricsForTrack(track: Track): LyricLine[] {
  if (DEMO_LYRICS[track.id]) return DEMO_LYRICS[track.id];
  return [
    { time: 0, text: `♪ ${track.title}` },
    { time: 6, text: `${track.artist} — ${track.album}` },
    { time: 13, text: 'Tap any lyric line to jump straight to that moment' },
    { time: 21, text: 'Live bass frequencies animate your wallpaper & haptics' },
    { time: 30, text: 'Sound like heaven. Your music. Your atmosphere.' },
    { time: 40, text: 'Switch across 30 full-page UI themes inside Settings' },
    { time: 52, text: 'Five-band Web Audio EQ tuned to your headphones' },
    { time: 65, text: 'Invite friends with Listen Together & live chat' },
  ];
}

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
