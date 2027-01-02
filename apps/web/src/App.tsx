import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bug,
  CheckCircle2,
  Compass,
  Disc3,
  Download,
  Heart,
  Leaf,
  Library,
  ListMusic,
  Loader2,
  Pause,
  Play,
  Search,
  Settings,
  SkipBack,
  SkipForward,
  Users,
  Volume2,
} from 'lucide-react';
import type {
  ApiDebugEntry,
  AppearanceSettings,
  AppErrorRecord,
  AudioQuality,
  ConnectedService,
  CrossfadeSettings,
  DownloadItem,
  EqualizerSettings,
  LyricsResponse,
  NavView,
  Playlist,
  RoomChatMessage,
  RoomParticipant,
  Track,
} from '@have-n/shared';
import { BackgroundLayer } from './components/BackgroundLayer';
import { DebugDrawer, ErrorModal, NotFoundGlass } from './components/DebugAndErrorOverlays';
import {
  DiscoverView,
  LibraryView,
  SearchView,
} from './components/MainViews';
import { MiniSpectrumCanvas } from './components/MiniSpectrumCanvas';
import { NeonProgressLine } from './components/NeonProgressLine';
import { NowPlayingView } from './components/NowPlayingView';
import { ParticleCanvas } from './components/ParticleCanvas';
import { ProfileStatsModal } from './components/ProfileStatsCard';
import { SettingsDrawer, type SettingsTab } from './components/SettingsDrawer';
import { WelcomeModal } from './components/WelcomeModal';
import {
  getNextVisualizerStyle,
  loadVisualizerStyle,
  saveVisualizerStyle,
  VISUALIZER_STYLE_LABELS,
  type VisualizerStyle,
} from './hooks/useAudioSpectrum';
import { useEfficiencyMode } from './hooks/useEfficiencyMode';
import {
  flushListeningStats,
  formatListenTime,
  getDailyGreeting,
  type ListeningStats,
  loadListeningStats,
  loadUserProfile,
  recordListeningSeconds,
  recordSongPlayCompleted,
  saveUserProfile,
  type UserProfile,
} from './lib/analytics';
import { EQ_PRESETS } from './data/catalog';
import { DEFAULT_THEME_ID, normalizeThemeId } from './data/themes';
import {
  fetchMixRecommendations,
  fetchTrackLyrics,
  isAbortError,
  normalizeTrack,
  resolveTrackStream,
  subscribeApiDebug,
} from './lib/api';
import {
  filterUnseenMixTracks,
  getRecentExcludeIds,
  recordRecentTrack,
} from './lib/recentHistory';
import { audioEngine, type AudioFrameStats } from './lib/audioEngine';
import { applyAlbumArtSync, type ArtworkPalette, extractArtworkPalette } from './lib/colorSync';
import {
  downloadTrackFile,
  getOfflinePlaybackUrl,
  loadDownloadedIds,
  loadDownloadedTracks,
  removeDownloadedTrack,
  type SavedDownloadedTrack,
} from './lib/download';
import { cleanArtistLabel, cleanSongTitle, normalizeSongKey } from './lib/format';
import {
  hapticDouble,
  hapticLight,
  hapticMedium,
  isHapticsEnabled,
  setHapticsEnabled,
} from './lib/haptics';
import { loadWallpaperBlob, readJson, writeJson } from './lib/storage';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import {
  type AuthSession,
  compensateDrift,
  createGuestSession,
  deletePlaylistFromCloud,
  fetchYouTubeMusicInterests,
  generateRoomCode,
  ListenTogetherClient,
  NATIVE_OAUTH_REDIRECT,
  pullCloudLibrary,
  recoverOAuthSessionFromCallbackUrl,
  recoverOAuthSessionFromUrl,
  type RoomConnectionStatus,
  syncFavoriteToCloud,
  syncPlaylistToCloud,
  syncRecentlyPlayedToCloud,
} from './lib/supabase';

const DEFAULT_APPEARANCE: AppearanceSettings = {
  themeId: DEFAULT_THEME_ID,
  colorMode: 'dark',
  playerStyle: 'classic-glow',
  backgroundStyle: 'mesh',
  albumArtSync: false,
  particles: 'fireflies',
  particleDensity: 0.85,
  vibration: 'off', // Haptics default OFF
  wallpaper: {
    enabled: false,
    opacity: 0.55,
    dim: 0.35,
    blurPx: 2,
  },
  beatSync: {
    enabled: true,
    mode: 'subtle',
    intensity: 55,
    shake: false,
    shakeIntensity: 0.4,
    zoom: true,
    zoomIntensity: 0.55,
    glow: true,
    glowIntensity: 0.55,
    blurBreathe: true,
    blurIntensity: 0.45,
  },
  lyricScale: 1,
  lyricOffsetSec: -0.25,
  navAnimation: 'spring',
};

const DEFAULT_EQUALIZER: EqualizerSettings = {
  enabled: true,
  preset: 'Flat',
  bands: [...EQ_PRESETS.Flat],
};

const DEFAULT_CROSSFADE: CrossfadeSettings = {
  enabled: false,
  durationSec: 4,
};

const INITIAL_SERVICES: ConnectedService[] = [
  {
    id: 'jiosaavn',
    name: 'JioSaavn',
    connected: true,
    status: 'online',
    note: 'Primary direct audio streams & regional catalog',
  },
  {
    id: 'youtube',
    name: 'YouTube Music',
    connected: true,
    status: 'online',
    note: 'Music-only discovery & recommendations (cached in Supabase to prevent 429)',
  },
];

const DESKTOP_NAV: Array<{ id: NavView; label: string; icon: React.ReactNode }> = [
  { id: 'discover', label: 'Home', icon: <Compass size={19} /> },
  { id: 'search', label: 'Search', icon: <Search size={19} /> },
  { id: 'library', label: 'Library', icon: <Library size={19} /> },
  { id: 'now-playing', label: 'Now Playing', icon: <Disc3 size={19} /> },
];

const MOBILE_NAV: Array<{ id: NavView; label: string; icon: React.ReactNode }> = [
  { id: 'discover', label: 'Home', icon: <Compass size={19} /> },
  { id: 'search', label: 'Search', icon: <Search size={19} /> },
  { id: 'library', label: 'Library', icon: <Library size={19} /> },
];

function readWithFallback<T>(key: string, legacyKey: string, fallback: T): T {
  const raw = localStorage.getItem(key);
  if (raw) return readJson(key, fallback);
  return readJson(legacyKey, fallback);
}

const PLAYBACK_STATE_KEY = 'opplayer_playback_state_v1';

interface SavedPlaybackState {
  currentTrack: Track | null;
  queue: Track[];
  queueIndex: number;
  currentTime: number;
  volume: number;
  isMuted: boolean;
  shuffle: boolean;
  repeat: boolean;
  savedAt: number;
}

function readSavedPlaybackState(): SavedPlaybackState | null {
  try {
    const raw = localStorage.getItem(PLAYBACK_STATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedPlaybackState>;
    if (!Array.isArray(parsed.queue) || parsed.queue.length === 0) return null;
    return {
      currentTrack: parsed.currentTrack ?? parsed.queue[parsed.queueIndex ?? 0] ?? null,
      queue: parsed.queue.filter((t) => t && !t.isDemoSynth && t.source !== 'demo'),
      queueIndex: typeof parsed.queueIndex === 'number' ? parsed.queueIndex : 0,
      currentTime: typeof parsed.currentTime === 'number' && Number.isFinite(parsed.currentTime) ? parsed.currentTime : 0,
      volume: typeof parsed.volume === 'number' ? Math.max(0, Math.min(1, parsed.volume)) : 0.78,
      isMuted: Boolean(parsed.isMuted),
      shuffle: Boolean(parsed.shuffle),
      repeat: Boolean(parsed.repeat),
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export default function App() {
  const isNotFound =
    typeof window !== 'undefined' &&
    window.location.pathname !== '/' &&
    !window.location.pathname.startsWith('/index.html');

  const [activeView, setActiveView] = useState<NavView>('discover');

  const [appearance, setAppearance] = useState<AppearanceSettings>(() => {
    const saved = readWithFallback<Partial<AppearanceSettings>>('opplayer:appearance', 'musicworm:appearance', {});
    return {
      ...DEFAULT_APPEARANCE,
      ...saved,
      themeId: normalizeThemeId(saved.themeId),
      navAnimation: saved.navAnimation || 'spring',
    };
  });
  const [hapticsEnabled, setHapticsEnabledState] = useState<boolean>(() => isHapticsEnabled());
  const [equalizer, setEqualizer] = useState<EqualizerSettings>(() => {
    const saved = readWithFallback<Partial<EqualizerSettings>>('opplayer:equalizer', 'musicworm:equalizer', {});
    const bands =
      Array.isArray(saved.bands) && saved.bands.length === 5 ? saved.bands : [...EQ_PRESETS.Flat];
    return { enabled: saved.enabled ?? true, preset: saved.preset ?? 'Flat', bands };
  });
  const [crossfade, setCrossfade] = useState<CrossfadeSettings>(() =>
    readJson<CrossfadeSettings>('opplayer:crossfade', DEFAULT_CROSSFADE),
  );
  const [autoplayRadio, setAutoplayRadio] = useState<boolean>(() =>
    readWithFallback('opplayer:autoplay', 'musicworm:autoplay', true),
  );
  const [autoMixActive, setAutoMixActive] = useState(false);
  const [favorites, setFavorites] = useState<Track[]>(() =>
    readWithFallback<Track[]>('opplayer:favorites', 'musicworm:favorites', []).filter(
      (t) => !t.isDemoSynth && t.source !== 'demo',
    ),
  );
  const [recentlyPlayed, setRecentlyPlayed] = useState<Track[]>(() =>
    readJson<Track[]>('opplayer:recently-played', []).filter(
      (t) => !t.isDemoSynth && t.source !== 'demo',
    ),
  );
  const [playlists, setPlaylists] = useState<Playlist[]>(() =>
    readWithFallback<Playlist[]>('opplayer:playlists', 'musicworm:playlists', []),
  );
  const [localTracks, setLocalTracks] = useState<Track[]>([]);
  const [downloads, setDownloads] = useState<DownloadItem[]>([]);
  const [downloadedIds, setDownloadedIds] = useState<string[]>(() => loadDownloadedIds());
  const [downloadedTracks, setDownloadedTracks] = useState<SavedDownloadedTrack[]>(() => loadDownloadedTracks());
  const [downloadStates, setDownloadStates] = useState<Record<string, 'loading' | 'done' | 'error'>>({});
  const [playingFromLabel, setPlayingFromLabel] = useState<string>('Playing from Queue');
  const [sleepTimerLabel, setSleepTimerLabel] = useState<string | null>(null);
  const sleepTimerRef = useRef<number | null>(null);
  const sleepAtEndOfTrackRef = useRef(false);
  const [artworkPalette, setArtworkPalette] = useState<ArtworkPalette | null>(null);
  const [youtubeSeeds, setYoutubeSeeds] = useState<string[]>([]);
  const [services, setServices] = useState<ConnectedService[]>(INITIAL_SERVICES);
  const [session, setSession] = useState<AuthSession>(() =>
    readWithFallback('opplayer:session', 'musicworm:session', createGuestSession()),
  );

  // Restore last played track, queue, exact position, volume, shuffle & repeat (PAUSED ready-to-resume)
  const initialPlaybackRef = useRef<SavedPlaybackState | null>(null);
  if (initialPlaybackRef.current === null) {
    initialPlaybackRef.current = readSavedPlaybackState();
  }
  const initState = initialPlaybackRef.current;

  const [queue, setQueue] = useState<Track[]>(() => initState?.queue ?? []);
  const [queueIndex, setQueueIndex] = useState<number>(() => {
    if (!initState?.queue.length) return -1;
    return Math.max(0, Math.min(initState.queue.length - 1, initState.queueIndex));
  });
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [currentTime, setCurrentTime] = useState<number>(() => initState?.currentTime ?? 0);
  const [volume, setVolume] = useState<number>(() => (initState?.isMuted ? 0 : initState?.volume ?? 0.78));
  const [prevVolume, setPrevVolume] = useState<number>(() => initState?.volume ?? 0.78);
  const [volumeToast, setVolumeToast] = useState<string | null>(null);
  const volumeToastTimerRef = useRef<number | null>(null);
  const [shuffle, setShuffle] = useState<boolean>(() => initState?.shuffle ?? false);
  const [repeat, setRepeat] = useState<boolean>(() => initState?.repeat ?? false);
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(() => loadUserProfile());
  const [listeningStats, setListeningStats] = useState<ListeningStats>(() => loadListeningStats());
  const {
    efficiencyMode,
    setEfficiencyMode,
    toggleEfficiencyMode,
    lowBatteryNudge,
    dismissLowBatteryNudge,
  } = useEfficiencyMode();
  const [visualizerStyle, setVisualizerStyleState] = useState<VisualizerStyle>(() =>
    loadVisualizerStyle(),
  );
  const [profileStatsOpen, setProfileStatsOpen] = useState(false);
  const [dailyGreeting, setDailyGreeting] = useState<string | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const completedSessionIdRef = useRef<string | null>(null);
  const playSessionKeyRef = useRef<string | null>(null);
  const [installPromptEvent, setInstallPromptEvent] = useState<
    (Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }) | null
  >(null);
  const [isStandalone, setIsStandalone] = useState(() =>
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(display-mode: standalone)').matches ||
      Boolean((window.navigator as unknown as { standalone?: boolean }).standalone)),
  );
  const [lyrics, setLyrics] = useState<LyricsResponse | null>(null);
  const [wallpaperUrl, setWallpaperUrl] = useState<string | null>(null);
  const [audioStats, setAudioStats] = useState<AudioFrameStats>({
    bass: 0,
    mid: 0,
    high: 0,
    isBeatHit: false,
    vibrationTriggered: false,
    bars: new Array(24).fill(0.08),
  });

  // Overlays
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('appearance');
  const [playlistPopoverPos, setPlaylistPopoverPos] = useState<{ x: number; y: number } | null>(null);
  const [activeError, setActiveError] = useState<AppErrorRecord | null>(null);
  const [debugOpen, setDebugOpen] = useState(() =>
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('debug') === '1',
  );
  const [debugEntries, setDebugEntries] = useState<ApiDebugEntry[]>([]);

  // Room (Listen Together) state — inside Settings catalogue
  const roomClientRef = useRef(new ListenTogetherClient());
  const playRequestRef = useRef(0);
  const streamAbortRef = useRef<AbortController | null>(null);
  const consecutiveSkipsRef = useRef(0);
  const [roomCode, setRoomCode] = useState<string | null>(null);
  const [roomStatus, setRoomStatus] = useState<RoomConnectionStatus>('disconnected');
  const [participants, setParticipants] = useState<RoomParticipant[]>([]);
  const [chatMessages, setChatMessages] = useState<RoomChatMessage[]>([]);
  const [isTalking, setIsTalking] = useState(false);
  const [roommateTalkingName, setRoommateTalkingName] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const talkChunksRef = useRef<Blob[]>([]);
  const talkStreamRef = useRef<MediaStream | null>(null);
  const talkingTimerRef = useRef<number | null>(null);

  const currentTrack: Track | null = queueIndex >= 0 ? queue[queueIndex] ?? null : null;
  const isFullscreenPlayer = activeView === 'now-playing';
  const ecoMode = efficiencyMode || appearance.themeId === 'default';

  useEffect(() => {
    document.documentElement.setAttribute('data-eco', ecoMode ? 'true' : 'false');
  }, [ecoMode]);

  const syncFromCloud = useCallback(async (activeSession: AuthSession) => {
    const cloud = await pullCloudLibrary(activeSession);
    if (!cloud) return;
    if (cloud.favorites.length) {
      setFavorites((prev) => {
        const map = new Map<string, Track>();
        for (const t of [...cloud.favorites, ...prev]) map.set(t.id, t);
        return [...map.values()];
      });
    }
    if (cloud.playlists.length) {
      setPlaylists((prev) => {
        const map = new Map<string, Playlist>();
        for (const p of [...cloud.playlists, ...prev]) map.set(p.id, p);
        return [...map.values()];
      });
    }
    if (cloud.recentlyPlayed.length) {
      setRecentlyPlayed((prev) => {
        const map = new Map<string, Track>();
        for (const t of [...cloud.recentlyPlayed, ...prev]) map.set(t.id, t);
        return [...map.values()].slice(0, 24);
      });
    }
  }, []);

  const loadYouTubePersonalization = useCallback(async (activeSession: AuthSession) => {
    if (!activeSession.providerToken) return;
    const yt = await fetchYouTubeMusicInterests(activeSession.providerToken);
    if (yt?.queries?.length) {
      setYoutubeSeeds(yt.queries);
    }
  }, []);

  const persistPlaybackState = useCallback(
    (overrideTime?: number) => {
      try {
        const payload: SavedPlaybackState = {
          currentTrack,
          queue: queue.slice(0, 80),
          queueIndex,
          currentTime: overrideTime ?? audioEngine.getCurrentTime() ?? currentTime,
          volume: volume === 0 ? prevVolume : volume,
          isMuted: volume === 0,
          shuffle,
          repeat,
          savedAt: Date.now(),
        };
        localStorage.setItem(PLAYBACK_STATE_KEY, JSON.stringify(payload));
      } catch {
        // ignore quota/storage errors
      }
    },
    [currentTrack, queue, queueIndex, currentTime, volume, prevVolume, shuffle, repeat],
  );

  // Mount & bind the single persistent <audio id="opplayer-audio" crossOrigin="anonymous" />
  // before restoring saved track state so AnalyserNode & DevTools always see the live node.
  useEffect(() => {
    if (audioElRef.current) {
      audioEngine.bindAudioElement(audioElRef.current);
    }
    const saved = initialPlaybackRef.current;
    if (saved?.queue?.length) {
      const idx = Math.max(0, Math.min(saved.queue.length - 1, saved.queueIndex));
      const tr = saved.queue[idx];
      if (tr) {
        audioEngine.setVolume(saved.isMuted ? 0 : saved.volume);
        audioEngine.loadTrack(tr, false, saved.currentTime);
        setCurrentTime(saved.currentTime);
      }
    }
  }, []);

  // Listen for non-disruptive Service Worker updates
  useEffect(() => {
    const onUpdate = (e: Event) => {
      const worker = (e as CustomEvent<ServiceWorker>).detail;
      if (worker) {
        setWaitingWorker(worker);
        setUpdateBannerDismissed(false);
      }
    };
    window.addEventListener('opplayer:update-available', onUpdate);
    return () => window.removeEventListener('opplayer:update-available', onUpdate);
  }, []);

  // Capture browser PWA install prompt (beforeinstallprompt)
  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPromptEvent(
        e as Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> },
      );
    };
    const onAppInstalled = () => {
      setInstallPromptEvent(null);
      setIsStandalone(true);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  // Save playback state & batched analytics immediately on beforeunload & visibilitychange
  useEffect(() => {
    const flush = () => {
      persistPlaybackState();
      flushListeningStats(true);
    };
    const onVisibility = () => {
      if (document.hidden) flush();
    };
    window.addEventListener('beforeunload', flush);
    document.addEventListener('visibilitychange', onVisibility);
    const interval = isPlaying ? window.setInterval(() => persistPlaybackState(), 5000) : null;
    return () => {
      window.removeEventListener('beforeunload', flush);
      document.removeEventListener('visibilitychange', onVisibility);
      if (interval !== null) clearInterval(interval);
    };
  }, [persistPlaybackState, isPlaying]);

  // Daily Greeting on first open of each day (auto-dismisses after ~4s)
  useEffect(() => {
    if (!userProfile) return;
    const greeting = getDailyGreeting(userProfile.display_name);
    if (!greeting) return;
    setDailyGreeting(greeting);
    const timer = window.setTimeout(() => setDailyGreeting(null), 4200);
    return () => clearTimeout(timer);
  }, [userProfile?.device_id]);

  // Persistent Listening Analytics:
  // - totalPlaytimeSeconds increments smoothly while audio is actually playing
  // - songsCompletedCount increments ONLY once per play session when finished or >= 90%
  useEffect(() => {
    if (!currentTrack) {
      playSessionKeyRef.current = null;
      return;
    }
    playSessionKeyRef.current = `${currentTrack.id}-${Date.now()}`;
  }, [currentTrack?.id]);

  useEffect(() => {
    if (!isPlaying || !currentTrack) return;
    const timer = window.setInterval(() => {
      if (!audioEngine.getIsPlaying()) return;
      const updated = recordListeningSeconds(5, currentTrack);
      setListeningStats(updated);

      const dur = audioEngine.getDuration() || currentTrack.duration || 0;
      const pos = audioEngine.getCurrentTime();
      const sKey = playSessionKeyRef.current;
      if (dur > 10 && pos / dur >= 0.9 && sKey && completedSessionIdRef.current !== sKey) {
        completedSessionIdRef.current = sKey;
        setListeningStats(recordSongPlayCompleted(currentTrack));
      }
    }, 5_000);
    return () => clearInterval(timer);
  }, [isPlaying, currentTrack]);

  // Silent automatic Service Worker update: apply cleanly on next pause / idle (never interrupt audio!)
  useEffect(() => {
    if (!waitingWorker || isPlaying) return;
    const timer = window.setTimeout(() => {
      persistPlaybackState();
      navigator.serviceWorker?.addEventListener(
        'controllerchange',
        () => window.location.reload(),
        { once: true },
      );
      waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    }, 1200);
    return () => clearTimeout(timer);
  }, [waitingWorker, isPlaying, persistPlaybackState]);

  // Preload next track quietly shortly after current track starts playing
  useEffect(() => {
    if (!currentTrack || queue.length < 2) return;
    const nextIdx = (queueIndex + 1) % queue.length;
    const nextTrack = queue[nextIdx];
    if (!nextTrack || nextTrack.id === currentTrack.id) return;
    const timer = window.setTimeout(() => {
      if (nextTrack.streamUrl) {
        audioEngine.preloadNextTrack(nextTrack);
      } else {
        void resolveTrackStream(nextTrack)
          .then((resolved) => {
            if (resolved.streamUrl) audioEngine.preloadNextTrack(resolved);
          })
          .catch(() => undefined);
      }
    }, 1800);
    return () => clearTimeout(timer);
  }, [currentTrack?.id, queueIndex, queue]);

  // Recover OAuth redirect session + Google YouTube Music interests on boot
  useEffect(() => {
    void recoverOAuthSessionFromUrl().then((oauthSession) => {
      if (oauthSession) {
        setSession(oauthSession);
        void syncFromCloud(oauthSession);
        void loadYouTubePersonalization(oauthSession);
      } else if (session.mode === 'supabase') {
        void syncFromCloud(session);
        void loadYouTubePersonalization(session);
      }
    });
  }, []);

  // Listen for Capacitor native deep-link OAuth callbacks (com.opplayer.app://auth/callback)
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let disposed = false;
    let removeListener: (() => Promise<void>) | undefined;

    void CapacitorApp.addListener('appUrlOpen', ({ url }) => {
      if (!url || !url.startsWith(NATIVE_OAUTH_REDIRECT)) return;
      void recoverOAuthSessionFromCallbackUrl(url).then((oauthSession) => {
        if (!oauthSession || disposed) return;
        setSession(oauthSession);
        void syncFromCloud(oauthSession);
        void loadYouTubePersonalization(oauthSession);
      });
    }).then((handle) => {
      if (disposed) {
        void handle.remove();
      } else {
        removeListener = () => handle.remove();
      }
    });

    return () => {
      disposed = true;
      if (removeListener) void removeListener();
    };
  }, [syncFromCloud, loadYouTubePersonalization]);

  const applyAppearanceToDom = useCallback(
    (appCfg: AppearanceSettings, track: Track | null) => {
      document.documentElement.setAttribute('data-theme', normalizeThemeId(appCfg.themeId));
      document.documentElement.setAttribute('data-mode', appCfg.colorMode);
      document.documentElement.setAttribute('data-nav-anim', appCfg.navAnimation || 'spring');
      if (appCfg.customAccent) {
        document.documentElement.style.setProperty('--bg-accent', appCfg.customAccent);
        document.documentElement.style.setProperty('--lyrics-accent', appCfg.customAccent);
      } else {
        applyAlbumArtSync(appCfg.albumArtSync, track);
      }
    },
    [],
  );

  useEffect(() => {
    applyAppearanceToDom(appearance, currentTrack);
    writeJson('opplayer:appearance', appearance);
  }, [appearance, currentTrack, applyAppearanceToDom]);

  useEffect(() => {
    audioEngine.applyEqualizer(equalizer);
    writeJson('opplayer:equalizer', equalizer);
  }, [equalizer]);

  useEffect(() => {
    audioEngine.setCrossfade(crossfade);
    writeJson('opplayer:crossfade', crossfade);
  }, [crossfade]);

  useEffect(() => writeJson('opplayer:autoplay', autoplayRadio), [autoplayRadio]);
  useEffect(() => writeJson('opplayer:favorites', favorites), [favorites]);
  useEffect(() => writeJson('opplayer:recently-played', recentlyPlayed), [recentlyPlayed]);
  useEffect(() => writeJson('opplayer:playlists', playlists), [playlists]);
  useEffect(() => writeJson('opplayer:session', session), [session]);

  useEffect(() => {
    if (appearance.wallpaper.id) {
      void loadWallpaperBlob(appearance.wallpaper.id).then((rec) => {
        if (rec) setWallpaperUrl(URL.createObjectURL(rec.blob));
      });
    }
  }, [appearance.wallpaper.id]);

  useEffect(() => {
    return subscribeApiDebug((entry) => setDebugEntries((prev) => [entry, ...prev].slice(0, 40)));
  }, []);

  useEffect(() => {
    if (!currentTrack) {
      setLyrics(null);
      setArtworkPalette(null);
      return;
    }
    let cancelled = false;
    void fetchTrackLyrics(currentTrack).then((res) => {
      if (!cancelled) setLyrics(res);
    });
    void extractArtworkPalette(currentTrack).then((pal) => {
      if (!cancelled) setArtworkPalette(pal);
    });
    return () => {
      cancelled = true;
    };
  }, [currentTrack?.id]);

  const recordRecentlyPlayed = useCallback(
    (track: Track) => {
      if (track.isDemoSynth || track.source === 'demo') return;
      recordRecentTrack(track);
      const trackKey = normalizeSongKey(track.title, track.artist);
      setRecentlyPlayed((prev) => {
        const next = [
          track,
          ...prev.filter((t) => t.id !== track.id && normalizeSongKey(t.title, t.artist) !== trackKey),
        ].slice(0, 50);
        if (session.mode === 'supabase') {
          void syncRecentlyPlayedToCloud(session, next);
        }
        return next;
      });
    },
    [session],
  );

  const broadcastRoomState = useCallback(
    (track: Track | null, playing: boolean, positionSec: number) => {
      if (!roomClientRef.current.roomCode) return;
      roomClientRef.current.send({
        kind: 'playback',
        state: {
          roomCode: roomClientRef.current.roomCode,
          track,
          isPlaying: playing,
          positionSec,
          updatedAt: Date.now(),
          updatedBy: session.displayName,
          queue,
        },
      });
    },
    [queue, session.displayName],
  );

  const shuffleList = <T,>(items: T[]): T[] => {
    const arr = [...items];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  };

  const refillRadioIfNeeded = useCallback(
    async (seed: Track, currentQueueLen: number, idx: number, force = false) => {
      if (!autoplayRadio && !force) return;
      if (!force && currentQueueLen - idx - 1 > 2) return;
      if (seed.source !== 'jiosaavn' && seed.source !== 'youtube') return;

      const excludeIds = getRecentExcludeIds([seed, ...queue]);
      const mixTracks = await fetchMixRecommendations(seed, excludeIds, 12);
      const additions = filterUnseenMixTracks(mixTracks, seed, queue).slice(0, 10);

      if (!additions.length) return;
      setAutoMixActive(true);
      setQueue((prev) => {
        const safe = filterUnseenMixTracks(additions, seed, prev);
        return safe.length ? [...prev, ...safe] : prev;
      });
    },
    [autoplayRadio, queue],
  );

  const showVolumeToast = useCallback((label: string) => {
    setVolumeToast(label);
    if (volumeToastTimerRef.current !== null) clearTimeout(volumeToastTimerRef.current);
    volumeToastTimerRef.current = window.setTimeout(() => {
      setVolumeToast(null);
      volumeToastTimerRef.current = null;
    }, 1300);
  }, []);

  const playTrackNow = useCallback(
    (track: Track, startRadio = false) => {
      const reqId = ++playRequestRef.current;
      audioEngine.resumeOnUserGesture();
      const prepared = normalizeTrack(track);

      setQueue((prev) => [prepared, ...prev.filter((t) => t.id !== prepared.id)]);
      setQueueIndex(0);
      setCurrentTime(0);

      const startPlayback = (resolved: Track) => {
        if (reqId !== playRequestRef.current) return;
        consecutiveSkipsRef.current = 0;
        setQueue((prev) => prev.map((t) => (t.id === resolved.id ? resolved : t)));
        audioEngine.loadTrack(resolved, true);
        setIsPlaying(audioEngine.getIsPlaying());
        recordRecentlyPlayed(resolved);
        broadcastRoomState(resolved, audioEngine.getIsPlaying(), 0);
        if (startRadio && autoplayRadio) {
          void refillRadioIfNeeded(resolved, 1, 0, true);
        }
      };

      if (prepared.streamUrl || prepared.source === 'local' || prepared.playbackMode === 'youtube-iframe') {
        setIsLoading(true);
        startPlayback(prepared);
      } else {
        // Immediately stop & clear stale audio ONLY if switching to a genuinely different track
        streamAbortRef.current?.abort();
        const controller = new AbortController();
        streamAbortRef.current = controller;
        setIsLoading(true);
        if (currentTrack?.id !== prepared.id) {
          audioEngine.stopAndReset();
          setIsPlaying(false);
        }
        void resolveTrackStream(prepared, controller.signal)
          .then((resolved) => {
            if (reqId !== playRequestRef.current || controller.signal.aborted) return;
            if (!resolved.streamUrl && resolved.playbackMode !== 'youtube-iframe') {
              setIsLoading(false);
              showVolumeToast(`Couldn't load this track from ${prepared.source}`);
              consecutiveSkipsRef.current += 1;
              if (consecutiveSkipsRef.current < 3 && queue.length > 1) {
                setTimeout(() => {
                  if (reqId === playRequestRef.current) {
                    setQueueIndex((prevIdx) => (prevIdx + 1) % Math.max(1, queue.length));
                  }
                }, 250);
              } else if (consecutiveSkipsRef.current >= 3) {
                consecutiveSkipsRef.current = 0;
              }
              return;
            }
            startPlayback(resolved);
          })
          .catch((err) => {
            // Silently ignore aborted requests from switching tracks or re-renders
            if (isAbortError(err) || controller.signal.aborted) return;
            if (reqId === playRequestRef.current) setIsLoading(false);
            showVolumeToast(`Couldn't load this track from ${prepared.source}`);
          });
      }
    },
    [autoplayRadio, broadcastRoomState, refillRadioIfNeeded, recordRecentlyPlayed],
  );

  const playMixNow = useCallback(
    (tracks: Track[]) => {
      if (!tracks.length) return;
      const normalized = tracks.map(normalizeTrack);
      setQueue(normalized);
      setQueueIndex(0);
      setCurrentTime(0);
      const first = normalized[0];
      const reqId = ++playRequestRef.current;
      audioEngine.resumeOnUserGesture();

      const start = (resolved: Track) => {
        if (reqId !== playRequestRef.current) return;
        setQueue((prev) => prev.map((t) => (t.id === resolved.id ? resolved : t)));
        audioEngine.loadTrack(resolved, true);
        setIsPlaying(audioEngine.getIsPlaying());
        recordRecentlyPlayed(resolved);
        broadcastRoomState(resolved, audioEngine.getIsPlaying(), 0);
      };

      if (first.streamUrl || first.source === 'local' || first.playbackMode === 'youtube-iframe') {
        setIsLoading(true);
        start(first);
      } else {
        setIsLoading(true);
        setIsPlaying(false);
        void resolveTrackStream(first)
          .then((resolved) => {
            if (reqId !== playRequestRef.current) return;
            if (resolved.streamUrl || resolved.playbackMode === 'youtube-iframe') {
              start(resolved);
            } else {
              setIsLoading(false);
            }
          })
          .catch(() => {
            if (reqId === playRequestRef.current) setIsLoading(false);
          });
      }
    },
    [broadcastRoomState, recordRecentlyPlayed],
  );

  const loadAndPlayAtIndex = useCallback(
    (idx: number) => {
      const rawTrack = queue[idx];
      if (!rawTrack) return;
      const reqId = ++playRequestRef.current;
      audioEngine.resumeOnUserGesture();
      const prepared = normalizeTrack(rawTrack);
      setQueueIndex(idx);
      setCurrentTime(0);

      const start = (resolved: Track) => {
        if (reqId !== playRequestRef.current) return;
        setQueue((prev) => prev.map((t) => (t.id === resolved.id ? resolved : t)));
        audioEngine.loadTrack(resolved, true);
        setIsPlaying(audioEngine.getIsPlaying());
        recordRecentlyPlayed(resolved);
        broadcastRoomState(resolved, audioEngine.getIsPlaying(), 0);
        void refillRadioIfNeeded(resolved, queue.length, idx);
      };

      if (prepared.streamUrl || prepared.source === 'local' || prepared.playbackMode === 'youtube-iframe') {
        setIsLoading(true);
        start(prepared);
      } else {
        streamAbortRef.current?.abort();
        const controller = new AbortController();
        streamAbortRef.current = controller;
        setIsLoading(true);
        if (currentTrack?.id !== prepared.id) {
          audioEngine.stopAndReset();
          setIsPlaying(false);
        }
        void resolveTrackStream(prepared, controller.signal)
          .then((resolved) => {
            if (reqId !== playRequestRef.current || controller.signal.aborted) return;
            if (!resolved.streamUrl && resolved.playbackMode !== 'youtube-iframe') {
              setIsLoading(false);
              showVolumeToast(`Couldn't load this track from ${prepared.source}`);
              consecutiveSkipsRef.current += 1;
              if (consecutiveSkipsRef.current < 3 && queue.length > 1) {
                loadAndPlayAtIndex((idx + 1) % queue.length);
              } else {
                consecutiveSkipsRef.current = 0;
              }
              return;
            }
            consecutiveSkipsRef.current = 0;
            start(resolved);
          })
          .catch((err) => {
            if (isAbortError(err) || controller.signal.aborted) return;
            if (reqId === playRequestRef.current) setIsLoading(false);
            showVolumeToast(`Couldn't load this track from ${prepared.source}`);
          });
      }
    },
    [queue, broadcastRoomState, refillRadioIfNeeded, recordRecentlyPlayed],
  );

  const handleNext = useCallback(() => {
    if (!queue.length) return;
    const nextIdx = shuffle
      ? Math.floor(Math.random() * queue.length)
      : (queueIndex + 1) % queue.length;
    loadAndPlayAtIndex(nextIdx);
  }, [queue.length, queueIndex, shuffle, loadAndPlayAtIndex]);

  const handlePrev = useCallback(() => {
    if (!queue.length) return;
    audioEngine.resumeOnUserGesture();
    if (currentTime > 4) {
      audioEngine.seek(0);
      setCurrentTime(0);
      broadcastRoomState(currentTrack, isPlaying, 0);
      return;
    }
    const prevIdx = (queueIndex - 1 + queue.length) % queue.length;
    loadAndPlayAtIndex(prevIdx);
  }, [currentTime, queueIndex, queue.length, currentTrack, isPlaying, broadcastRoomState, loadAndPlayAtIndex]);

  const togglePlay = useCallback(() => {
    if (!currentTrack) return;
    audioEngine.resumeOnUserGesture();
    if (isPlaying) {
      audioEngine.pause();
      setIsPlaying(false);
      setIsLoading(false);
      persistPlaybackState(audioEngine.getCurrentTime());
      flushListeningStats(false);
      broadcastRoomState(currentTrack, false, audioEngine.getCurrentTime());
    } else {
      const resumeAt = audioEngine.getCurrentTime() || currentTime || 0;
      const rawId = (currentTrack.sourceId || currentTrack.id).replace(/^(yt-|jio-|js-)/, '').trim();
      const startNow = (resolved: Track) => {
        audioEngine.loadTrack(resolved, true, resumeAt);
        setIsPlaying(true);
        broadcastRoomState(resolved, true, resumeAt);
      };
      if (
        !currentTrack.streamUrl &&
        currentTrack.source !== 'local' &&
        currentTrack.playbackMode !== 'youtube-iframe'
      ) {
        setIsLoading(true);
        void resolveTrackStream(currentTrack)
          .then((resolved) => {
            if (!resolved.streamUrl && resolved.playbackMode !== 'youtube-iframe') {
              setIsLoading(false);
              showVolumeToast(`Couldn't load this track from ${currentTrack.source}`);
              return;
            }
            setQueue((prev) => prev.map((t) => (t.id === resolved.id ? resolved : t)));
            startNow(resolved);
          })
          .catch(() => setIsLoading(false));
      } else if (audioEngine.getLoadedSourceId() === rawId) {
        // Already loaded — resume in place without reloading or restarting from 0
        audioEngine.play();
        setIsPlaying(true);
        broadcastRoomState(currentTrack, true, resumeAt);
      } else {
        setIsLoading(true);
        startNow(currentTrack);
      }
    }
  }, [currentTrack, isPlaying, currentTime, broadcastRoomState, persistPlaybackState, showVolumeToast]);

  const handleSeek = useCallback(
    (sec: number) => {
      if (!currentTrack) return;
      audioEngine.seek(sec);
      setCurrentTime(sec);
      persistPlaybackState(sec);
      broadcastRoomState(currentTrack, isPlaying, sec);
    },
    [currentTrack, isPlaying, broadcastRoomState, persistPlaybackState],
  );

  // Notification Center & Lockscreen Mini Player (MediaSession API)
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    if (!currentTrack) {
      ms.metadata = null;
      ms.playbackState = 'none';
      return;
    }

    const art = currentTrack.artworkUrl;
    ms.metadata = new MediaMetadata({
      title: currentTrack.title,
      artist: currentTrack.artist,
      album: currentTrack.album || 'opplayer',
      artwork: art
        ? [
            { src: art, sizes: '96x96', type: 'image/jpeg' },
            { src: art, sizes: '128x128', type: 'image/jpeg' },
            { src: art, sizes: '256x256', type: 'image/jpeg' },
            { src: art, sizes: '512x512', type: 'image/jpeg' },
          ]
        : [],
    });
    ms.playbackState = isPlaying ? 'playing' : 'paused';

    const safeSet = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // unsupported action on this platform
      }
    };

    safeSet('play', () => {
      if (!isPlaying) togglePlay();
    });
    safeSet('pause', () => {
      if (isPlaying) togglePlay();
    });
    safeSet('previoustrack', () => handlePrev());
    safeSet('nexttrack', () => handleNext());
    safeSet('seekbackward', (details) => {
      handleSeek(Math.max(0, audioEngine.getCurrentTime() - (details.seekOffset || 10)));
    });
    safeSet('seekforward', (details) => {
      handleSeek(audioEngine.getCurrentTime() + (details.seekOffset || 10));
    });
    safeSet('seekto', (details) => {
      if (typeof details.seekTime === 'number') handleSeek(details.seekTime);
    });
    safeSet('stop', () => {
      audioEngine.pause();
      setIsPlaying(false);
      persistPlaybackState(audioEngine.getCurrentTime());
    });
  }, [currentTrack, isPlaying, togglePlay, handlePrev, handleNext, handleSeek, persistPlaybackState]);

  // Keep notification progress bar synced smoothly via setPositionState
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || !currentTrack) return;
    if (typeof navigator.mediaSession.setPositionState !== 'function') return;
    const duration = audioEngine.getDuration() || currentTrack.duration || 0;
    if (!Number.isFinite(duration) || duration <= 0) return;
    const position = Math.max(0, Math.min(duration, currentTime));
    try {
      navigator.mediaSession.setPositionState({ duration, playbackRate: 1, position });
    } catch {
      // ignore position state errors when metadata isn't ready
    }
  }, [currentTrack, currentTime, isPlaying]);

  useEffect(() => {
    audioEngine.setOnLoadingChange((loading) => {
      setIsLoading(loading);
    });
    audioEngine.setOnStateChange((playing) => {
      setIsPlaying(playing);
    });
    audioEngine.setOnEnded(() => {
      consecutiveSkipsRef.current = 0;
      const sKey = playSessionKeyRef.current;
      if (currentTrack && sKey && completedSessionIdRef.current !== sKey) {
        completedSessionIdRef.current = sKey;
        recordRecentTrack(currentTrack);
        setListeningStats(recordSongPlayCompleted(currentTrack));
      }
      if (sleepAtEndOfTrackRef.current) {
        sleepAtEndOfTrackRef.current = false;
        setSleepTimerLabel(null);
        setIsPlaying(false);
        showVolumeToast('Sleep timer paused playback');
        return;
      }
      if (repeat) {
        audioEngine.seek(0);
        audioEngine.play();
      } else {
        handleNext();
      }
    });
    audioEngine.setOnError((failedTrack, reason) => {
      console.warn('[opplayer] Track playback failed, auto-skipping:', {
        trackId: failedTrack.id,
        title: failedTrack.title,
        source: failedTrack.source,
        streamUrl: failedTrack.streamUrl ?? null,
        reason,
      });

      const MAX_CONSECUTIVE_SKIPS = 3;
      consecutiveSkipsRef.current += 1;

      if (consecutiveSkipsRef.current >= MAX_CONSECUTIVE_SKIPS) {
        setIsPlaying(false);
        showVolumeToast(
          failedTrack.source === 'youtube'
            ? 'YouTube stream temporarily slow — tap Play to retry'
            : `Couldn't load this track from ${failedTrack.source} — tap Play to retry`,
        );
        consecutiveSkipsRef.current = 0;
        return;
      }

      if (queue.length > 1) {
        showVolumeToast(`Couldn't load this track from ${failedTrack.source}`);
        handleNext();
      } else if (currentTrack && autoplayRadio) {
        showVolumeToast(`Couldn't load this track from ${failedTrack.source}`);
        void refillRadioIfNeeded(currentTrack, queue.length, queueIndex, true).then(() => {
          handleNext();
        });
      } else {
        setIsPlaying(false);
        showVolumeToast(`Couldn't load this track from ${failedTrack.source}`);
      }
    });
  }, [repeat, handleNext, queue.length, queueIndex, currentTrack, autoplayRadio, refillRadioIfNeeded, showVolumeToast]);

  const setVolumeAndSync = useCallback(
    (nextVol: number, toast = false) => {
      const clamped = Math.max(0, Math.min(1, Math.round(nextVol * 100) / 100));
      setVolume(clamped);
      audioEngine.setVolume(clamped);
      if (toast) showVolumeToast(clamped === 0 ? 'Muted' : `Volume ${Math.round(clamped * 100)}%`);
    },
    [showVolumeToast],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleSeek(currentTime + (e.shiftKey ? 10 : 5));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleSeek(Math.max(0, currentTime - (e.shiftKey ? 10 : 5)));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setVolumeAndSync(volume + 0.05, true);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setVolumeAndSync(volume - 0.05, true);
      } else if (e.key.toLowerCase() === 'm') {
        if (volume > 0) {
          setPrevVolume(volume);
          setVolumeAndSync(0, true);
        } else {
          setVolumeAndSync(prevVolume > 0 ? prevVolume : 0.78, true);
        }
      } else if (e.key.toLowerCase() === 'n') {
        handleNext();
      } else if (e.key.toLowerCase() === 'p') {
        handlePrev();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [togglePlay, handleSeek, currentTime, volume, prevVolume, setVolumeAndSync, handleNext, handlePrev]);

  // Battery-friendly audioStats + currentTime ticker:
  // - Stops requestAnimationFrame completely when paused or tab is hidden.
  // - Throttles React state updates (~40ms fullscreen, ~200ms progress time) to avoid 60fps app re-renders.
  useEffect(() => {
    if (!isPlaying) return;

    let raf: number | null = null;
    let lastTimeUpdate = 0;
    let lastStatsUpdate = 0;
    let disposed = false;
    const statsGapMs = ecoMode ? 90 : isFullscreenPlayer ? 40 : 120;

    const stopLoop = () => {
      if (raf !== null) {
        cancelAnimationFrame(raf);
        raf = null;
      }
    };

    const tick = (ts: number) => {
      if (disposed || document.hidden) {
        raf = null;
        return;
      }
      if (ts - lastStatsUpdate >= statsGapMs) {
        lastStatsUpdate = ts;
        if (!ecoMode) {
          setAudioStats(audioEngine.sampleFrequencies(appearance.vibration));
        }
      }
      if (ts - lastTimeUpdate >= 250) {
        lastTimeUpdate = ts;
        if (audioEngine.getIsPlaying()) {
          setCurrentTime(audioEngine.getCurrentTime());
        }
      }
      raf = requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (disposed || document.hidden || raf !== null) return;
      raf = requestAnimationFrame(tick);
    };

    const onVisibility = () => {
      if (document.hidden) stopLoop();
      else startLoop();
    };

    document.addEventListener('visibilitychange', onVisibility);
    startLoop();

    return () => {
      disposed = true;
      stopLoop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [isPlaying, appearance.vibration, ecoMode, isFullscreenPlayer]);

  useEffect(() => {
    if (!downloads.some((d) => d.status === 'downloading')) return;
    const timer = window.setInterval(() => {
      setDownloads((prev) =>
        prev.map((d) => {
          if (d.status !== 'downloading') return d;
          const next = Math.min(100, d.progress + 12 + Math.random() * 14);
          return { ...d, progress: next, status: next >= 100 ? 'completed' : 'downloading' };
        }),
      );
    }, 650);
    return () => clearInterval(timer);
  }, [downloads]);

  const toggleFavorite = (track: Track) => {
    const exists = favorites.some((f) => f.id === track.id);
    setFavorites((prev) => (exists ? prev.filter((f) => f.id !== track.id) : [track, ...prev]));
    if (session.mode === 'supabase') {
      void syncFavoriteToCloud(session, track, !exists);
    }
  };

  const handleDownloadTrack = useCallback(async (track: Track, quality: AudioQuality = '320kbps') => {
    if (downloadedIds.includes(track.id)) {
      showVolumeToast('Already downloaded');
      return;
    }

    setDownloadStates((prev) => ({ ...prev, [track.id]: 'loading' }));
    const dlId = `dl-${track.id}`;
    setDownloads((prev) => [
      {
        id: dlId,
        track,
        quality,
        status: 'downloading',
        progress: 25,
        addedAt: new Date().toISOString(),
      },
      ...prev.filter((d) => d.track.id !== track.id),
    ]);

    const result = await downloadTrackFile(track);
    if (result.ok) {
      setDownloadedIds(loadDownloadedIds());
      setDownloadedTracks(loadDownloadedTracks());
      setDownloadStates((prev) => ({ ...prev, [track.id]: 'done' }));
      setDownloads((prev) =>
        prev.map((d) => (d.id === dlId ? { ...d, status: 'completed', progress: 100 } : d)),
      );
      showVolumeToast(`Saved MP3: "${track.title}"`);
    } else {
      setDownloadStates((prev) => ({ ...prev, [track.id]: 'error' }));
      setDownloads((prev) =>
        prev.map((d) => (d.id === dlId ? { ...d, status: 'failed', progress: 0, error: result.error } : d)),
      );
      showVolumeToast('Download unavailable for this track');
    }
  }, [downloadedIds, showVolumeToast]);

  const handleSetSleepTimer = useCallback(
    (mode: 'off' | 15 | 30 | 45 | 60 | 'track') => {
      if (sleepTimerRef.current !== null) {
        clearTimeout(sleepTimerRef.current);
        sleepTimerRef.current = null;
      }
      sleepAtEndOfTrackRef.current = false;

      if (mode === 'off') {
        setSleepTimerLabel(null);
        showVolumeToast('Sleep timer off');
        return;
      }
      if (mode === 'track') {
        sleepAtEndOfTrackRef.current = true;
        setSleepTimerLabel('End of Track');
        showVolumeToast('Will pause after this track');
        return;
      }
      setSleepTimerLabel(`${mode} min`);
      showVolumeToast(`Sleep timer set for ${mode} min`);
      sleepTimerRef.current = window.setTimeout(() => {
        audioEngine.pause();
        setIsPlaying(false);
        setSleepTimerLabel(null);
        sleepTimerRef.current = null;
        showVolumeToast('Sleep timer paused playback');
      }, mode * 60 * 1000);
    },
    [showVolumeToast],
  );

  const handlePlayDownloadedTrack = useCallback(
    async (item: SavedDownloadedTrack) => {
      const offlineUrl = await getOfflinePlaybackUrl(item.track.id);
      setPlayingFromLabel('Playing from Downloaded');
      if (offlineUrl) {
        playTrackNow({ ...item.track, streamUrl: offlineUrl, source: 'local' }, false);
      } else {
        playTrackNow(item.track, false);
      }
    },
    [playTrackNow],
  );

  const handleDeleteDownloadedTrack = useCallback(
    async (trackId: string) => {
      const res = await removeDownloadedTrack(trackId);
      setDownloadedIds(res.ids);
      setDownloadedTracks(res.tracks);
      showVolumeToast('Removed from Downloaded folder');
    },
    [showVolumeToast],
  );

  const enqueueDownload = (track: Track, quality: AudioQuality) => {
    void handleDownloadTrack(track, quality);
  };

  const applyRoomDriftSync = useCallback(
    (s: import('@have-n/shared').RoomPlaybackState, offsetMs?: number) => {
      const targetPos = compensateDrift(
        s.positionSec,
        s.serverTimestamp ?? s.updatedAt,
        s.isPlaying,
        offsetMs ?? roomClientRef.current.getServerTimeOffsetMs(),
      );
      const localPos = audioEngine.getCurrentTime();
      const driftSec = targetPos - localPos;

      if (s.track) {
        if (!currentTrack || currentTrack.id !== s.track.id) {
          setQueue((prev) => [s.track!, ...prev.filter((t) => t.id !== s.track!.id)]);
          setQueueIndex(0);
          audioEngine.loadTrack(s.track, s.isPlaying, targetPos);
          setIsPlaying(s.isPlaying);
          setCurrentTime(targetPos);
          audioEngine.setPlaybackRate(1);
          return;
        }
        // NTP low-latency drift correction:
        // - Small drift (80ms..400ms): gentle playbackRate nudge (1.03 / 0.97)
        // - Large drift (> 400ms): hard seek immediately
        const absDrift = Math.abs(driftSec);
        if (absDrift > 0.4) {
          audioEngine.seek(targetPos);
          audioEngine.setPlaybackRate(1);
          setCurrentTime(targetPos);
        } else if (absDrift >= 0.08 && s.isPlaying) {
          audioEngine.setPlaybackRate(driftSec > 0 ? 1.03 : 0.97);
        } else {
          audioEngine.setPlaybackRate(1);
        }
        if (s.isPlaying && !audioEngine.getIsPlaying()) audioEngine.play();
        if (!s.isPlaying && audioEngine.getIsPlaying()) audioEngine.pause();
        setIsPlaying(s.isPlaying);
      }
    },
    [currentTrack],
  );

  const playIncomingVoiceChunk = useCallback((chunk: import('@have-n/shared').RoomVoiceChunk) => {
    try {
      setRoommateTalkingName(chunk.senderName);
      audioEngine.duckVolume(0.15, 220);
      const voiceAudio = new Audio(`data:${chunk.mimeType};base64,${chunk.data}`);
      voiceAudio.volume = 1;
      const restore = () => {
        if (talkingTimerRef.current !== null) clearTimeout(talkingTimerRef.current);
        talkingTimerRef.current = window.setTimeout(() => {
          setRoommateTalkingName(null);
          audioEngine.restoreVolume(500);
        }, 120);
      };
      voiceAudio.onended = restore;
      voiceAudio.onerror = restore;
      void voiceAudio.play().catch(restore);
    } catch {
      audioEngine.restoreVolume(500);
    }
  }, []);

  const handleStartWalkieTalkie = useCallback(async () => {
    if (!roomCode || isTalking) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      showVolumeToast('Microphone not supported on this device');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      talkStreamRef.current = stream;
      talkChunksRef.current = [];
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : 'audio/webm';
      const recorder = new MediaRecorder(stream, { mimeType });
      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) talkChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(talkChunksRef.current, { type: mimeType });
        talkChunksRef.current = [];
        stream.getTracks().forEach((t) => t.stop());
        talkStreamRef.current = null;
        if (blob.size > 200) {
          const reader = new FileReader();
          reader.onloadend = () => {
            const result = typeof reader.result === 'string' ? reader.result : '';
            const base64 = result.includes(',') ? result.split(',')[1] : '';
            if (base64) {
              roomClientRef.current.sendVoiceChunk({
                id: `vc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                senderId: session.userId,
                senderName: session.displayName,
                mimeType,
                data: base64,
              });
            }
          };
          reader.readAsDataURL(blob);
        }
      };
      audioEngine.duckVolume(0.15, 250);
      setIsTalking(true);
      recorder.start();
    } catch {
      audioEngine.restoreVolume(300);
      showVolumeToast('Microphone permission required for Walkie-Talkie');
    }
  }, [roomCode, isTalking, session.userId, session.displayName, showVolumeToast]);

  const handleStopWalkieTalkie = useCallback(() => {
    setIsTalking(false);
    audioEngine.restoreVolume(500);
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    } else if (talkStreamRef.current) {
      talkStreamRef.current.getTracks().forEach((t) => t.stop());
      talkStreamRef.current = null;
    }
  }, []);

  const handleRoomEvent = useCallback(
    (ev: import('./lib/supabase').RoomEventPayload) => {
      if (ev.kind === 'status' && ev.status) {
        setRoomStatus(ev.status);
        return;
      }
      if (ev.kind === 'voice' && ev.voiceChunk) {
        playIncomingVoiceChunk(ev.voiceChunk);
        return;
      }
      if (ev.kind === 'snapshot') {
        if (ev.participants) setParticipants(ev.participants);
        if (ev.messages) setChatMessages(ev.messages);
        if (ev.state?.track) {
          applyRoomDriftSync(ev.state, ev.serverTimeOffsetMs);
        }
        return;
      }
      if (ev.kind === 'playback' && ev.state) {
        applyRoomDriftSync(ev.state, ev.serverTimeOffsetMs);
      } else if (ev.kind === 'chat' && ev.message) {
        setChatMessages((prev) =>
          prev.some((m) => m.id === ev.message!.id) ? prev : [...prev, ev.message!],
        );
      } else if (ev.kind === 'presence' && ev.participant) {
        setParticipants((prev) =>
          prev.some((p) => p.id === ev.participant!.id) ? prev : [...prev, ev.participant!],
        );
      }
    },
    [applyRoomDriftSync, playIncomingVoiceChunk],
  );

  const connectToRoom = async (code: string, isHost: boolean) => {
    const me: RoomParticipant = {
      id: session.userId,
      name: session.displayName,
      avatarColor: session.avatarColor,
      isHost,
      joinedAt: Date.now(),
      online: true,
    };
    setRoomStatus('reconnecting');
    setParticipants([me]);

    const resolvedCode = isHost
      ? await roomClientRef.current.createRoom(
          me,
          { track: currentTrack, isPlaying, positionSec: currentTime },
          handleRoomEvent,
        )
      : await roomClientRef.current.joinRoom(code, me, handleRoomEvent);

    setRoomCode(resolvedCode);
    roomClientRef.current.send({ kind: 'presence', participant: me });
  };

  const leaveRoom = () => {
    roomClientRef.current.disconnect();
    setRoomCode(null);
    setRoomStatus('disconnected');
    setParticipants([]);
    setChatMessages([]);
  };

  if (isNotFound) {
    return (
      <>
        <BackgroundLayer appearance={appearance} wallpaperUrl={wallpaperUrl} bass={audioStats.bass} isPlaying={isPlaying} ecoMode={ecoMode} />
        <ParticleCanvas preset={appearance.particles} density={appearance.particleDensity} isPlaying={isPlaying} palette={artworkPalette} ecoMode={ecoMode} />
        <NotFoundGlass onGoHome={() => (window.location.href = '/')} />
      </>
    );
  }

  const isFav = currentTrack ? favorites.some((f) => f.id === currentTrack.id) : false;

  return (
    <>
      <audio
        ref={audioElRef}
        id="opplayer-audio"
        crossOrigin="anonymous"
        preload="auto"
        playsInline
        hidden
      />
      <BackgroundLayer appearance={appearance} wallpaperUrl={wallpaperUrl} bass={audioStats.bass} isPlaying={isPlaying} ecoMode={ecoMode} />
      <ParticleCanvas preset={appearance.particles} density={appearance.particleDensity} isPlaying={isPlaying} palette={artworkPalette} ecoMode={ecoMode} />

      <div className="mw-shell">
        <aside className="mw-sidebar" aria-label="Primary Navigation">
          <div className="brand-group">
            <img src="/icon-192x192.png" alt="opplayer" className="brand-mark-img" />
            <div>
              <div className="brand-title">opplayer</div>
              <div className="brand-tagline">Your music. Your atmosphere.</div>
            </div>
          </div>

          <nav className="sidebar-nav">
            {DESKTOP_NAV.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`nav-item ${activeView === item.id ? 'active' : ''}`}
                onClick={() => {
                  if (item.id === 'now-playing') hapticMedium();
                  else hapticLight();
                  setActiveView(item.id);
                }}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </nav>

          <div className="sidebar-footer">
            {roomCode && (
              <button
                type="button"
                className="nav-item"
                onClick={() => {
                  hapticLight();
                  setSettingsTab('room');
                  setSettingsOpen(true);
                }}
              >
                <Users size={18} color="#34d399" />
                <span>Room · {roomCode}</span>
              </button>
            )}
            <button
              type="button"
              className="nav-item"
              onClick={() => {
                hapticLight();
                setSettingsTab('appearance');
                setSettingsOpen(true);
              }}
            >
              <Settings size={19} />
              <span>Settings</span>
            </button>

            {/* Desktop Permanent Bottom-Left Profile Stats Card */}
            <button
              type="button"
              className="sidebar-profile-card"
              onClick={() => {
                hapticLight();
                setProfileStatsOpen(true);
              }}
              aria-label="Open personal listening stats"
            >
              <img
                src={session.avatarUrl || '/icon.png'}
                alt={userProfile?.display_name || listeningStats.display_name}
                className="sidebar-profile-avatar"
              />
              <div className="sidebar-profile-meta">
                <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <span>{userProfile?.display_name || listeningStats.display_name}</span>
                  {efficiencyMode && (
                    <span className="eco-pill-badge" title="Efficiency Mode active">
                      <Leaf size={9} /> ECO
                    </span>
                  )}
                </strong>
                <span>
                  {formatListenTime(listeningStats.totalPlaytimeSeconds)} · {listeningStats.songsCompletedCount} done
                </span>
              </div>
            </button>
          </div>
        </aside>

        <div className={`mw-main-col ${isFullscreenPlayer || !currentTrack ? 'is-fullscreen' : ''}`}>
          <header className="mw-topbar">
            <div className="mobile-brand">
              <img src="/icon-192x192.png" alt="opplayer" className="brand-mark-img" style={{ width: 32, height: 32 }} />
              <div className="brand-title">opplayer</div>
            </div>

            <div className="header-actions">
              {roomCode && (
                <button
                  type="button"
                  className="pill-btn"
                  style={{ height: 32, padding: '0 10px', fontSize: '0.74rem' }}
                  onClick={() => {
                    hapticLight();
                    setSettingsTab('room');
                    setSettingsOpen(true);
                  }}
                >
                  <Users size={13} color="#34d399" /> {roomCode}
                </button>
              )}
              {efficiencyMode && (
                <span className="eco-pill-badge mobile-eco-badge" title="Efficiency Mode active">
                  <Leaf size={10} /> ECO
                </span>
              )}
              {debugOpen && (
                <button type="button" className="icon-btn active" style={{ width: 32, height: 32 }} onClick={() => setDebugOpen(false)} title="Hide Debug">
                  <Bug size={15} />
                </button>
              )}
              {/* Mobile Top-Right Circular Profile Avatar Button */}
              <button
                type="button"
                className="mobile-profile-btn"
                onClick={() => {
                  hapticLight();
                  setProfileStatsOpen(true);
                }}
                aria-label="Open Profile Stats"
                title="Listening Stats"
              >
                <img
                  src={session.avatarUrl || '/icon.png'}
                  alt={userProfile?.display_name || listeningStats.display_name}
                />
              </button>
            </div>
          </header>

          <main
            key={activeView}
            className={`${isFullscreenPlayer ? 'view-enter-fullscreen np-main-lock' : 'view-enter'}`}
          >
            {activeView === 'discover' && (
              <DiscoverView
                currentTrack={currentTrack}
                recentlyPlayed={recentlyPlayed}
                youtubeSeeds={youtubeSeeds}
                userInterests={listeningStats.interests}
                topArtists={Object.entries(listeningStats.artist_counts || {})
                  .sort((a, b) => b[1] - a[1])
                  .slice(0, 6)
                  .map(([name]) => name)}
                favorites={favorites}
                downloadedIds={downloadedIds}
                downloadStates={downloadStates}
                onPlayTrack={(t, radio) => {
                  setPlayingFromLabel('Playing from Home');
                  playTrackNow(t, radio);
                }}
                onPlayMix={(tracks, title) => {
                  setPlayingFromLabel(`Playing from ${title}`);
                  playMixNow(tracks);
                }}
                onToggleFavorite={toggleFavorite}
                onEnqueueDownload={enqueueDownload}
                onGoSearch={() => setActiveView('search')}
              />
            )}

            {activeView === 'search' && (
              <SearchView
                favorites={favorites}
                downloadedIds={downloadedIds}
                downloadStates={downloadStates}
                onPlayTrack={(t, radio) => {
                  setPlayingFromLabel('Playing from Search');
                  playTrackNow(t, radio);
                }}
                onToggleFavorite={toggleFavorite}
                onEnqueueDownload={enqueueDownload}
              />
            )}

            {activeView === 'library' && (
              <LibraryView
                currentTrack={currentTrack}
                favorites={favorites}
                playlists={playlists}
                localTracks={localTracks}
                downloads={downloads}
                downloadedTracks={downloadedTracks}
                downloadedIds={downloadedIds}
                onPlayTrack={(t, radio) => {
                  setPlayingFromLabel('Playing from Library');
                  playTrackNow(t, radio);
                }}
                onPlayDownloadedTrack={(item) => void handlePlayDownloadedTrack(item)}
                onDeleteDownloadedTrack={(id) => void handleDeleteDownloadedTrack(id)}
                onPlayQueue={(tracks, shouldShuffle) => {
                  const list = shouldShuffle ? shuffleList(tracks) : tracks;
                  setPlayingFromLabel('Playing from Library');
                  playMixNow(list);
                }}
                onToggleFavorite={toggleFavorite}
                onEnqueueDownload={enqueueDownload}
                onCreatePlaylist={(name) => {
                  hapticDouble();
                  const nextPl: Playlist = {
                    id: `pl-${Date.now()}`,
                    name,
                    trackIds: [],
                    tracks: [],
                    createdAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString(),
                  };
                  setPlaylists((prev) => [...prev, nextPl]);
                  if (session.mode === 'supabase') void syncPlaylistToCloud(session, nextPl);
                }}
                onRenamePlaylist={(id, name) => {
                  hapticLight();
                  setPlaylists((prev) =>
                    prev.map((p) => {
                      if (p.id !== id) return p;
                      const updated = { ...p, name, updatedAt: new Date().toISOString() };
                      if (session.mode === 'supabase') void syncPlaylistToCloud(session, updated);
                      return updated;
                    }),
                  );
                }}
                onDeletePlaylist={(id) => {
                  hapticLight();
                  setPlaylists((prev) => prev.filter((p) => p.id !== id));
                  if (session.mode === 'supabase') void deletePlaylistFromCloud(session, id);
                }}
                onAddTrackToPlaylist={(playlistId, track) => {
                  hapticDouble();
                  setPlaylists((prev) =>
                    prev.map((p) => {
                      if (p.id !== playlistId || p.trackIds.includes(track.id)) return p;
                      const updated: Playlist = {
                        ...p,
                        trackIds: [...p.trackIds, track.id],
                        tracks: [...(p.tracks ?? []), track],
                        updatedAt: new Date().toISOString(),
                      };
                      if (session.mode === 'supabase') void syncPlaylistToCloud(session, updated);
                      return updated;
                    }),
                  );
                  showVolumeToast('Added to playlist');
                }}
                onRemoveTrackFromPlaylist={(playlistId, trackId) => {
                  hapticLight();
                  setPlaylists((prev) =>
                    prev.map((p) => {
                      if (p.id !== playlistId) return p;
                      return {
                        ...p,
                        trackIds: p.trackIds.filter((id) => id !== trackId),
                        tracks: (p.tracks ?? []).filter((t) => t.id !== trackId),
                        updatedAt: new Date().toISOString(),
                      };
                    }),
                  );
                }}
                onAddLocalTracks={(tracks) => {
                  hapticDouble();
                  setLocalTracks((prev) => [...tracks, ...prev]);
                  setQueue((prev) => [...prev, ...tracks]);
                  if (queueIndex < 0 && tracks.length) setQueueIndex(0);
                }}
                onUpdateLocalTrack={(trackId, patch) => {
                  setLocalTracks((prev) => prev.map((t) => (t.id === trackId ? { ...t, ...patch } : t)));
                  setQueue((prev) => prev.map((t) => (t.id === trackId ? { ...t, ...patch } : t)));
                }}
                onToggleDownloadPause={(id) =>
                  setDownloads((prev) =>
                    prev.map((d) =>
                      d.id === id
                        ? { ...d, status: d.status === 'paused' ? 'downloading' : 'paused' }
                        : d,
                    ),
                  )
                }
                onRemoveDownload={(id) => setDownloads((prev) => prev.filter((d) => d.id !== id))}
              />
            )}

            {activeView === 'now-playing' && (
              <NowPlayingView
                styleMode={appearance.playerStyle}
                playingFromLabel={playingFromLabel}
                track={currentTrack}
                queue={queue}
                queueIndex={queueIndex}
                isPlaying={isPlaying}
                isLoading={isLoading}
                currentTime={currentTime}
                durationSec={audioEngine.getDuration() || currentTrack?.duration || 0}
                volume={volume}
                isFav={isFav}
                shuffle={shuffle}
                repeat={repeat}
                autoplayRadio={autoplayRadio}
                autoMixActive={autoMixActive}
                lyrics={lyrics}
                lyricScale={appearance.lyricScale}
                lyricOffsetSec={appearance.lyricOffsetSec ?? -0.25}
                beatSyncEnabled={appearance.beatSync.enabled && !ecoMode}
                liteMode={ecoMode}
                audioStats={audioStats}
                palette={artworkPalette}
                roomCode={roomCode}
                participantCount={participants.length}
                isDownloaded={currentTrack ? downloadedIds.includes(currentTrack.id) : false}
                sleepTimerLabel={sleepTimerLabel}
                onSetSleepTimer={handleSetSleepTimer}
                onVolumeChange={(v) => setVolumeAndSync(v, false)}
                onTogglePlay={togglePlay}
                onPrev={handlePrev}
                onNext={handleNext}
                onSeek={handleSeek}
                onToggleFavorite={() => currentTrack && toggleFavorite(currentTrack)}
                onToggleShuffle={() => setShuffle((v) => !v)}
                onToggleRepeat={() => setRepeat((v) => !v)}
                onToggleAutoplay={() => setAutoplayRadio((v) => !v)}
                onJumpToIndex={(idx) => loadAndPlayAtIndex(idx)}
                onMoveQueueItem={(from, to) => {
                  if (to < 0 || to >= queue.length) return;
                  setQueue((prev) => {
                    const copy = [...prev];
                    const [item] = copy.splice(from, 1);
                    copy.splice(to, 0, item);
                    return copy;
                  });
                  if (queueIndex === from) setQueueIndex(to);
                }}
                onRemoveQueueItem={(idx) => {
                  setQueue((prev) => prev.filter((_, i) => i !== idx));
                  if (idx < queueIndex) setQueueIndex((q) => Math.max(0, q - 1));
                }}
                onRefillRadio={() =>
                  currentTrack && void refillRadioIfNeeded(currentTrack, queue.length, queueIndex, true)
                }
                onOpenPlaylistPopover={(e) => {
                  if (!currentTrack) return;
                  hapticLight();
                  const rect = e.currentTarget.getBoundingClientRect();
                  setPlaylistPopoverPos((prev) =>
                    prev ? null : { x: Math.min(window.innerWidth - 286, Math.max(12, rect.left)), y: Math.max(16, rect.top - 180) },
                  );
                }}
                onDownloadTrack={(t) => void handleDownloadTrack(t, '320kbps')}
                downloadStatus={currentTrack ? downloadStates[currentTrack.id] : undefined}
                onOpenEqualizer={() => {
                  hapticLight();
                  setSettingsTab('audio');
                  setSettingsOpen(true);
                }}
                onOpenDevices={() => {
                  hapticLight();
                  setSettingsTab('appearance');
                  setSettingsOpen(true);
                }}
                onMinimize={() => setActiveView('discover')}
                onGoHome={() => setActiveView('discover')}
                onGoSearch={() => setActiveView('search')}
                onNotify={showVolumeToast}
              />
            )}
          </main>
        </div>

        {/* MINI PLAYER BAR — Full-bleed spectrum behind all controls (z-index: 0) */}
        {currentTrack && !isFullscreenPlayer && (
          <footer
            className="mw-mini-player interactive"
            style={
              artworkPalette?.primary
                ? ({ '--lyrics-accent': artworkPalette.primary } as React.CSSProperties)
                : undefined
            }
            role="button"
            tabIndex={0}
            aria-label={`Open fullscreen player for ${currentTrack.title}`}
            onClick={() => {
              hapticMedium();
              setActiveView('now-playing');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                hapticMedium();
                setActiveView('now-playing');
              }
            }}
          >
            <MiniSpectrumCanvas
              bars={audioStats.bars}
              isPlaying={isPlaying}
              ecoMode={ecoMode}
              style={visualizerStyle}
              accentColor={artworkPalette?.primary}
              onCycleStyle={() => {
                const next = getNextVisualizerStyle(visualizerStyle);
                setVisualizerStyleState(next);
                saveVisualizerStyle(next);
                showVolumeToast(`Visualizer: ${VISUALIZER_STYLE_LABELS[next]}`);
              }}
            />

            <div className="mini-left">
              <img className="mini-thumb" src={currentTrack.artworkUrl} alt={cleanSongTitle(currentTrack.title)} />
              <div className="mini-meta">
                <strong>{cleanSongTitle(currentTrack.title)}</strong>
                <span>{cleanArtistLabel(currentTrack.artist)}</span>
              </div>
            </div>

            <div className="mini-center" onClick={(e) => e.stopPropagation()}>
              <div className="mini-controls">
                <button
                  type="button"
                  className="icon-btn"
                  style={{ width: 32, height: 32 }}
                  onClick={(e) => {
                    e.stopPropagation();
                    hapticMedium();
                    handlePrev();
                  }}
                  aria-label="Previous"
                  title="Previous (P)"
                >
                  <SkipBack size={15} />
                </button>
                <button
                  type="button"
                  className={`play-btn ${isLoading ? 'is-loading' : ''}`}
                  aria-busy={isLoading}
                  onClick={(e) => {
                    e.stopPropagation();
                    hapticMedium();
                    togglePlay();
                  }}
                  aria-label={isLoading ? 'Loading track' : isPlaying ? 'Pause' : 'Play'}
                  title={isLoading ? 'Buffering...' : isPlaying ? 'Pause (Space)' : 'Play (Space)'}
                >
                  {isLoading ? (
                    <Loader2 size={18} className="spin-icon" />
                  ) : isPlaying ? (
                    <Pause size={18} fill="currentColor" />
                  ) : (
                    <Play size={18} fill="currentColor" style={{ marginLeft: 2 }} />
                  )}
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  style={{ width: 32, height: 32 }}
                  onClick={(e) => {
                    e.stopPropagation();
                    hapticMedium();
                    handleNext();
                  }}
                  aria-label="Next"
                  title="Next (N)"
                >
                  <SkipForward size={15} />
                </button>
              </div>
              <div className="mini-progress-stack">
                <NeonProgressLine
                  compact
                  currentTime={currentTime}
                  duration={currentTrack.duration || audioEngine.getDuration() || 1}
                  onSeek={handleSeek}
                />
              </div>
            </div>

            <div className="mini-right" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className={`icon-btn ${isFav ? 'active' : ''}`}
                style={{ width: 34, height: 34 }}
                onClick={(e) => {
                  e.stopPropagation();
                  hapticMedium();
                  toggleFavorite(currentTrack);
                }}
                aria-label="Favorite"
                title="Favorite"
              >
                <Heart size={15} fill={isFav ? '#fb7185' : 'none'} color={isFav ? '#fb7185' : 'currentColor'} />
              </button>
              <button
                type="button"
                className={`icon-btn ${downloadedIds.includes(currentTrack.id) || downloadStates[currentTrack.id] === 'done' ? 'active' : ''}`}
                style={{ width: 34, height: 34 }}
                disabled={downloadStates[currentTrack.id] === 'loading'}
                onClick={(e) => {
                  e.stopPropagation();
                  hapticDouble();
                  void handleDownloadTrack(currentTrack, '320kbps');
                }}
                aria-label={downloadedIds.includes(currentTrack.id) ? 'Already downloaded' : 'Download'}
                title={
                  downloadStates[currentTrack.id] === 'loading'
                    ? 'Downloading...'
                    : downloadedIds.includes(currentTrack.id) || downloadStates[currentTrack.id] === 'done'
                      ? 'Downloaded'
                      : 'Download'
                }
              >
                {downloadStates[currentTrack.id] === 'loading' ? (
                  <Loader2 size={15} className="spin-icon" />
                ) : downloadedIds.includes(currentTrack.id) || downloadStates[currentTrack.id] === 'done' ? (
                  <CheckCircle2 size={15} color="#34d399" />
                ) : (
                  <Download size={15} />
                )}
              </button>
              <button
                type="button"
                className="icon-btn"
                style={{ width: 34, height: 34 }}
                onClick={(e) => {
                  e.stopPropagation();
                  hapticLight();
                  setActiveView('now-playing');
                }}
                aria-label="Open Queue & Player"
                title="Queue & Fullscreen"
              >
                <ListMusic size={15} />
              </button>
              <div className="mini-vol-group">
                <Volume2 size={15} color="var(--text-muted)" />
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={volume}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setVolume(v);
                    audioEngine.setVolume(v);
                  }}
                  style={{ width: 82, accentColor: 'var(--bg-accent)' }}
                  aria-label="Volume"
                />
              </div>
            </div>
          </footer>
        )}

        {/* MOBILE BOTTOM NAVIGATION BAR — iOS-style Sliding Active Pill Dock */}
        {(() => {
          const activeDockIdx = settingsOpen
            ? 3
            : activeView === 'discover'
              ? 0
              : activeView === 'search'
                ? 1
                : activeView === 'library'
                  ? 2
                  : 0;
          return (
            <nav className="mw-bottom-dock" aria-label="Mobile Navigation">
              <span
                className="dock-sliding-pill"
                aria-hidden="true"
                style={{ transform: `translate3d(${activeDockIdx * 100}%, 0, 0)` }}
              />
              {MOBILE_NAV.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`dock-nav-btn ${!settingsOpen && activeView === item.id ? 'active' : ''}`}
                  onClick={() => {
                    hapticLight();
                    setActiveView(item.id);
                  }}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}
              <button
                type="button"
                className={`dock-nav-btn ${settingsOpen ? 'active' : ''}`}
                onClick={() => {
                  hapticLight();
                  setSettingsTab('appearance');
                  setSettingsOpen(true);
                }}
              >
                <Settings size={19} />
                <span>Settings</span>
              </button>
            </nav>
          );
        })()}
      </div>

      {/* Add-to-Playlist Popover */}
      {playlistPopoverPos && currentTrack && (
        <div
          className="mini-popover"
          style={{ left: Math.max(12, playlistPopoverPos.x), top: Math.max(12, playlistPopoverPos.y) }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ fontSize: '0.82rem' }}>Add to Playlist</strong>
            <button type="button" className="chip" onClick={() => setPlaylistPopoverPos(null)} style={{ padding: '2px 7px' }}>
              Done
            </button>
          </div>
          {playlists.length === 0 ? (
            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              Create a playlist inside Library first.
            </div>
          ) : (
            playlists.map((pl) => {
              const exists = pl.trackIds.includes(currentTrack.id);
              return (
                <button
                  key={pl.id}
                  type="button"
                  className={`chip ${exists ? 'active' : ''}`}
                  style={{ justifyContent: 'space-between' }}
                  onClick={() => {
                    hapticDouble();
                    setPlaylists((prev) =>
                      prev.map((p) =>
                        p.id === pl.id
                          ? {
                              ...p,
                              trackIds: exists
                                ? p.trackIds.filter((id) => id !== currentTrack.id)
                                : [...p.trackIds, currentTrack.id],
                              tracks: exists
                                ? (p.tracks ?? []).filter((tr) => tr.id !== currentTrack.id)
                                : [...(p.tracks ?? []), currentTrack],
                              updatedAt: new Date().toISOString(),
                            }
                          : p,
                      ),
                    );
                  }}
                >
                  <span>{pl.name}</span>
                  <span>{exists ? 'Added' : '+'}</span>
                </button>
              );
            })
          )}
        </div>
      )}

      {/* Unified Settings Drawer Catalogue */}
      <SettingsDrawer
        open={settingsOpen}
        initialTab={settingsTab}
        onClose={() => setSettingsOpen(false)}
        appearance={appearance}
        equalizer={equalizer}
        crossfade={crossfade}
        defaultAppearance={DEFAULT_APPEARANCE}
        defaultEqualizer={DEFAULT_EQUALIZER}
        defaultCrossfade={DEFAULT_CROSSFADE}
        onPreviewAppearance={(next) => {
          setAppearance(next);
          applyAppearanceToDom(next, currentTrack);
        }}
        onLiveEqualizerChange={(next) => {
          setEqualizer(next);
          audioEngine.applyEqualizer(next);
        }}
        onLiveCrossfadeChange={(next) => {
          setCrossfade(next);
          audioEngine.setCrossfade(next);
        }}
        onApplySettings={({ appearance: nextApp, equalizer: nextEq, crossfade: nextCf }) => {
          setAppearance(nextApp);
          setEqualizer(nextEq);
          setCrossfade(nextCf);
          audioEngine.applyEqualizer(nextEq);
          audioEngine.setCrossfade(nextCf);
        }}
        onWallpaperUploaded={(url, patch) => {
          setWallpaperUrl(url);
          setAppearance((prev) => ({ ...prev, wallpaper: { ...prev.wallpaper, ...patch } }));
        }}
        currentTrack={currentTrack}
        downloads={downloads}
        services={services}
        session={session}
        userProfile={userProfile}
        listeningStats={listeningStats}
        roomCode={roomCode}
        roomStatus={roomStatus}
        participants={participants}
        chatMessages={chatMessages}
        onCreateRoom={() => void connectToRoom(generateRoomCode(), true)}
        onJoinRoom={(code) => void connectToRoom(code, false)}
        onLeaveRoom={leaveRoom}
        onSendChat={(text) => {
          if (!roomCode) return;
          const msg: RoomChatMessage = {
            id: `msg-${Date.now()}`,
            roomCode,
            senderId: session.userId,
            senderName: session.displayName,
            avatarColor: session.avatarColor,
            text,
            type: 'chat',
            timestamp: Date.now(),
          };
          setChatMessages((prev) => [...prev, msg]);
          roomClientRef.current.send({ kind: 'chat', message: msg });
        }}
        onRequestQueueTrack={(track) => {
          if (!roomCode) return;
          const msg: RoomChatMessage = {
            id: `req-${Date.now()}`,
            roomCode,
            senderId: session.userId,
            senderName: session.displayName,
            avatarColor: session.avatarColor,
            text: 'queued a track request',
            type: 'queue-request',
            track,
            timestamp: Date.now(),
          };
          setChatMessages((prev) => [...prev, msg]);
          roomClientRef.current.send({ kind: 'chat', message: msg });
        }}
        onPlayTrack={playTrackNow}
        isTalking={isTalking}
        roommateTalkingName={roommateTalkingName}
        onStartTalk={() => void handleStartWalkieTalkie()}
        onStopTalk={handleStopWalkieTalkie}
        onToggleDownloadPause={(id) =>
          setDownloads((prev) =>
            prev.map((d) =>
              d.id === id
                ? { ...d, status: d.status === 'paused' ? 'downloading' : 'paused' }
                : d,
            ),
          )
        }
        onRemoveDownload={(id) => setDownloads((prev) => prev.filter((d) => d.id !== id))}
        onToggleService={(id) =>
          setServices((prev) =>
            prev.map((s) =>
              s.id === id
                ? { ...s, connected: !s.connected, status: !s.connected ? 'online' : 'disconnected' }
                : s,
            ),
          )
        }
        onSessionChange={(nextSession) => {
          setSession(nextSession);
          if (nextSession.mode === 'supabase') {
            void syncFromCloud(nextSession);
            void loadYouTubePersonalization(nextSession);
          } else {
            setYoutubeSeeds([]);
          }
        }}
        onSyncLibraryNow={() => {
          if (session.mode === 'supabase') {
            void syncFromCloud(session);
            void syncRecentlyPlayedToCloud(session, recentlyPlayed);
          }
        }}
        hapticsEnabled={hapticsEnabled}
        onToggleHaptics={(enabled) => {
          setHapticsEnabledState(enabled);
          setHapticsEnabled(enabled);
        }}
        canInstallPwa={Boolean(installPromptEvent) && !isStandalone}
        onInstallPwa={() => {
          if (!installPromptEvent) return;
          void installPromptEvent.prompt().then(() => setInstallPromptEvent(null));
        }}
        onTriggerErrorTest={() =>
          setActiveError({
            id: `err-${Date.now()}`,
            title: 'Upstream Provider Rate Limit',
            userMessage:
              'Spotify Development Mode temporarily declined this request. opplayer automatically fell back to JioSaavn.',
            code: 'SPOTIFY_DEV_LIMIT_403',
            timestamp: new Date().toLocaleTimeString(),
            technicalDetails: JSON.stringify(
              { provider: 'spotify', status: 403 },
              null,
              2,
            ),
          })
        }
      />

      {/* Daily Greeting Toast (shown once per day, auto-dismisses ~4s) */}
      {dailyGreeting && (
        <div className="daily-greeting-toast" role="status" aria-live="polite">
          {dailyGreeting}
        </div>
      )}

      {/* Subtle Volume / Action Toast */}
      {volumeToast && (
        <div className="volume-toast" role="status" aria-live="polite">
          <Volume2 size={14} /> {volumeToast}
        </div>
      )}

      {/* Non-Disruptive Service Worker Update Banner */}
      {waitingWorker && !updateBannerDismissed && (
        <div className="update-banner" role="status" aria-live="polite">
          <span>{isPlaying ? 'Update ready — applies on next pause' : 'Applying update...'}</span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className="chip"
              style={{ padding: '4px 10px' }}
              onClick={() => setUpdateBannerDismissed(true)}
            >
              Later
            </button>
          </div>
        </div>
      )}

      {/* Profile Listening Stats Card Modal / Sheet */}
      <ProfileStatsModal
        open={profileStatsOpen}
        profile={userProfile}
        stats={listeningStats}
        avatarUrl={session.avatarUrl}
        efficiencyMode={efficiencyMode}
        onToggleEfficiencyMode={toggleEfficiencyMode}
        visualizerStyle={visualizerStyle}
        onSelectVisualizerStyle={(nextStyle) => {
          setVisualizerStyleState(nextStyle);
          saveVisualizerStyle(nextStyle);
          showVolumeToast(`Visualizer: ${VISUALIZER_STYLE_LABELS[nextStyle]}`);
        }}
        onClose={() => setProfileStatsOpen(false)}
        onPlayTrack={(t) => {
          setPlayingFromLabel('Playing from Top Songs');
          playTrackNow(t, true);
        }}
      />

      {lowBatteryNudge && !efficiencyMode && (
        <div className="eco-nudge-toast" role="status" aria-live="polite">
          <Leaf size={15} color="#34d399" />
          <span>Battery low — enable Efficiency Mode?</span>
          <button
            type="button"
            className="chip active"
            style={{ padding: '4px 10px', fontSize: '0.72rem' }}
            onClick={() => {
              hapticLight();
              setEfficiencyMode(true);
            }}
          >
            Enable
          </button>
          <button
            type="button"
            className="eco-nudge-close"
            onClick={dismissLowBatteryNudge}
            aria-label="Dismiss battery notice"
          >
            ×
          </button>
        </div>
      )}

      {/* First-Time Onboarding Modal (only shown when no opplayer_profile exists) */}
      {!userProfile && !isNotFound && (
        <WelcomeModal
          onComplete={(displayName, interests) => {
            const saved = saveUserProfile(displayName, interests);
            try {
              localStorage.setItem('opplayer_interests_v1', JSON.stringify(interests));
            } catch {
              // ignore storage errors
            }
            setUserProfile(saved);
            setListeningStats(loadListeningStats(saved));
            showVolumeToast(`Welcome, ${saved.display_name}!`);
          }}
        />
      )}

      <ErrorModal error={activeError} onClose={() => setActiveError(null)} />
      <DebugDrawer
        open={debugOpen}
        entries={debugEntries}
        audioStats={audioStats}
        onClear={() => setDebugEntries([])}
        onClose={() => setDebugOpen(false)}
      />
    </>
  );
}
