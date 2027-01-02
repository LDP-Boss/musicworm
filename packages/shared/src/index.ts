export type TrackSource =
  | 'jiosaavn'
  | 'gaana'
  | 'youtube'
  | 'spotify'
  | 'local'
  | 'demo';

export type AudioQuality = '96kbps' | '160kbps' | '320kbps' | 'lossless';

export interface Track {
  id: string;
  sourceId?: string;
  source: TrackSource;
  title: string;
  artist: string;
  album: string;
  duration: number; // seconds
  artworkUrl: string;
  streamUrl?: string; // CORS-safe audio URL or API proxy path
  playbackMode?: 'audio' | 'youtube-iframe';
  language?: string;
  year?: number;
  genre?: string;
  explicit?: boolean;
  bpm?: number;
  key?: string;
  accentColor?: string;
  secondaryColor?: string;
  isDemoSynth?: boolean;
  synthPreset?: 'heavenly' | 'tollywood' | 'lofi' | 'midnight' | 'synthwave' | 'acoustic';
  lyricsHint?: string;
  externalUrl?: string;
  addedAt?: string;
}

export interface LyricLine {
  time: number; // seconds
  text: string;
}

export interface LyricsResponse {
  trackId?: string;
  title: string;
  artist: string;
  source: 'lrclib' | 'netease' | 'jiosaavn' | 'youtube-music' | 'lyrics-ovh' | 'genius' | 'demo' | 'none';
  synced: boolean;
  lines: LyricLine[];
  plainLyrics?: string;
  instrumental?: boolean;
  cached?: boolean;
}

export interface PlaylistSummary {
  id: string;
  title: string;
  author: string;
  artworkUrl: string;
  itemCount?: string;
  externalUrl?: string;
}

export interface SearchResponse {
  query: string;
  results: Track[];
  playlists?: PlaylistSummary[];
  sources: Record<TrackSource, number>;
  cached: boolean;
  warnings: string[];
  latencyMs: number;
}

export interface RadioResponse {
  seedTrackId: string;
  seedTitle: string;
  tracks: Track[];
  sourcesUsed: string[];
  cached: boolean;
}

export interface Playlist {
  id: string;
  name: string;
  description?: string;
  coverUrl?: string;
  trackIds: string[];
  tracks?: Track[];
  isSystem?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DownloadItem {
  id: string;
  track: Track;
  quality: AudioQuality;
  status: 'queued' | 'downloading' | 'paused' | 'completed' | 'failed';
  progress: number; // 0..100
  sizeBytes?: number;
  downloadedBytes?: number;
  error?: string;
  addedAt: string;
}

export interface ConnectedService {
  id: 'youtube' | 'spotify' | 'jiosaavn' | 'gaana' | 'lastfm';
  name: string;
  connected: boolean;
  accountLabel?: string;
  status: 'online' | 'demo' | 'limited' | 'disconnected' | 'error';
  scopes?: string[];
  note?: string;
  lastSyncedAt?: string;
}

export interface RoomParticipant {
  id: string;
  name: string;
  avatarColor: string;
  isHost: boolean;
  joinedAt: number;
  online: boolean;
}

export interface RoomChatMessage {
  id: string;
  roomCode: string;
  senderId: string;
  senderName: string;
  avatarColor: string;
  text: string;
  type: 'chat' | 'system' | 'queue-request';
  track?: Track;
  timestamp: number;
}

export interface RoomVoiceChunk {
  id: string;
  roomCode: string;
  senderId: string;
  senderName: string;
  mimeType: string;
  data: string; // base64 audio chunk
  timestamp: number;
}

export interface RoomPlaybackState {
  roomCode: string;
  track: Track | null;
  isPlaying: boolean;
  positionSec: number;
  updatedAt: number; // epoch ms for drift compensation
  serverTimestamp?: number; // server epoch ms for NTP-style drift compensation
  updatedBy: string;
  queue: Track[];
}

export type BackgroundStyle = 'solid' | 'liquid' | 'mesh' | 'dot-grid' | 'noise-grain';
export type ParticlePreset =
  | 'none'
  | 'auto'
  | 'soft-dots'
  | 'frost-snow'
  | 'fire-embers'
  | 'light-rain'
  | 'falling-leaves'
  | 'fireflies';
export type VibrationIntensity = 'off' | 'light' | 'bass-only';
export type ColorMode = 'dark' | 'light';
export type NavAnimation = 'spring' | 'slide' | 'fade' | 'off';
export type CardViewMode = 'grid' | 'stack' | 'list';
export type PlayerStyle =
  | 'classic-glow'
  | 'spinning-vinyl'
  | 'stack'
  | 'lyric-focus'
  | 'minimal-card'
  | 'immersive-full-bleed';

export type NavView =
  | 'discover'
  | 'search'
  | 'library'
  | 'queue'
  | 'now-playing'
  | 'rooms';

export type WallpaperBeatMode = 'off' | 'subtle' | 'dynamic';

export interface BeatSyncSettings {
  enabled: boolean;
  mode?: WallpaperBeatMode;
  intensity?: number; // 0..100
  shake: boolean;
  shakeIntensity: number; // 0..1 (maps to 2px..5px)
  zoom: boolean;
  zoomIntensity: number; // 0..1 (maps to 1.0..1.07)
  glow: boolean;
  glowIntensity: number; // 0..1
  blurBreathe: boolean;
  blurIntensity: number; // 0..1
}

export interface EqualizerSettings {
  enabled: boolean;
  preset: string;
  bands: number[]; // 5 bands in dB (-12..+12): 60Hz, 230Hz, 910Hz, 3.6kHz, 14kHz
}

export interface CrossfadeSettings {
  enabled: boolean;
  durationSec: number; // 0..12
}

export interface WallpaperSettings {
  enabled: boolean;
  id?: string;
  name?: string;
  mimeType?: string;
  kind?: 'image' | 'gif' | 'video';
  opacity: number; // 0..1
  dim: number; // 0..1
  blurPx: number; // 0..24
}

export interface AppearanceSettings {
  themeId: string;
  colorMode: ColorMode;
  playerStyle: PlayerStyle;
  backgroundStyle: BackgroundStyle;
  albumArtSync: boolean;
  particles: ParticlePreset;
  particleDensity: number; // 0.3..1.5
  vibration: VibrationIntensity;
  wallpaper: WallpaperSettings;
  beatSync: BeatSyncSettings;
  lyricScale: number; // 0.85..1.35
  lyricOffsetSec?: number; // configurable lead offset (default -0.25s)
  customAccent?: string; // user-selected hex accent color
  navAnimation?: NavAnimation;
}

export interface ApiDebugEntry {
  id: string;
  timestamp: string;
  method: string;
  url: string;
  status: number;
  latencyMs: number;
  cache?: string;
  requestPayload?: unknown;
  responsePreview?: unknown;
  error?: string;
}

export interface AppErrorRecord {
  id: string;
  title: string;
  userMessage: string;
  technicalDetails?: string;
  code?: string;
  timestamp: string;
}
