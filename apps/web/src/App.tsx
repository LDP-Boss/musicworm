import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bug,
  Compass,
  Disc3,
  Heart,
  Library,
  ListMusic,
  ListPlus,
  Moon,
  Pause,
  Play,
  Search,
  Settings,
  SkipBack,
  SkipForward,
  Sun,
  Users,
  Volume2,
} from 'lucide-react';
import type {
  ApiDebugEntry,
  AppearanceSettings,
  AppErrorRecord,
  AudioQuality,
  ConnectedService,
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
  QueueView,
  RoomsView,
  SearchView,
} from './components/MainViews';
import { NeonProgressLine } from './components/NeonProgressLine';
import { NowPlayingView } from './components/NowPlayingView';
import { ParticleCanvas } from './components/ParticleCanvas';
import { SettingsDrawer, type SettingsTab } from './components/SettingsDrawer';
import { DEMO_TRACKS, EQ_PRESETS } from './data/catalog';
import { DEFAULT_THEME_ID } from './data/themes';
import { fetchRadioRecommendations, fetchTrackLyrics, subscribeApiDebug } from './lib/api';
import { audioEngine, type AudioFrameStats } from './lib/audioEngine';
import { applyAlbumArtSync } from './lib/colorSync';
import { loadWallpaperBlob, readJson, writeJson } from './lib/storage';
import {
  type AuthSession,
  compensateDrift,
  createGuestSession,
  generateRoomCode,
  ListenTogetherClient,
} from './lib/supabase';

const DEFAULT_APPEARANCE: AppearanceSettings = {
  themeId: DEFAULT_THEME_ID,
  colorMode: 'dark',
  playerStyle: 'classic-glow',
  backgroundStyle: 'mesh',
  albumArtSync: false,
  particles: 'fireflies',
  particleDensity: 0.85,
  vibration: 'bass-only',
  wallpaper: {
    enabled: false,
    opacity: 0.55,
    dim: 0.35,
    blurPx: 2,
  },
  beatSync: {
    enabled: true,
    shake: true,
    shakeIntensity: 0.65,
    zoom: true,
    zoomIntensity: 0.72,
    glow: true,
    glowIntensity: 0.8,
    blurBreathe: true,
    blurIntensity: 0.5,
  },
  lyricScale: 1,
};

const DEFAULT_EQUALIZER: EqualizerSettings = {
  enabled: true,
  preset: 'Flat',
  bands: [...EQ_PRESETS.Flat],
};

const INITIAL_SERVICES: ConnectedService[] = [
  {
    id: 'jiosaavn',
    name: 'JioSaavn (Unofficial)',
    connected: true,
    status: 'demo',
    note: 'Primary streaming & Telugu / Tollywood catalog',
  },
  {
    id: 'gaana',
    name: 'Gaana (Unofficial)',
    connected: false,
    status: 'disconnected',
    note: 'Secondary regional Indian catalog fallback',
  },
  {
    id: 'youtube',
    name: 'YouTube Data API v3',
    connected: false,
    status: 'disconnected',
    note: 'Music-only (videoCategoryId=10) + youtube.readonly OAuth',
  },
  {
    id: 'spotify',
    name: 'Spotify Web API',
    connected: false,
    status: 'limited',
    note: 'Metadata & playlist import only (Development Mode safe)',
  },
  {
    id: 'lastfm',
    name: 'Last.fm API',
    connected: false,
    status: 'disconnected',
    note: 'track.getSimilar & artist.getSimilar radio seeds',
  },
];

const NAV_ITEMS: Array<{ id: NavView; label: string; shortLabel: string; icon: React.ReactNode }> = [
  { id: 'discover', label: 'Discover', shortLabel: 'Home', icon: <Compass size={19} /> },
  { id: 'search', label: 'Search', shortLabel: 'Search', icon: <Search size={19} /> },
  { id: 'library', label: 'Library', shortLabel: 'Library', icon: <Library size={19} /> },
  { id: 'queue', label: 'Queue', shortLabel: 'Queue', icon: <ListMusic size={19} /> },
  { id: 'now-playing', label: 'Now Playing', shortLabel: 'Player', icon: <Disc3 size={19} /> },
  { id: 'rooms', label: 'Listen Together', shortLabel: 'Rooms', icon: <Users size={19} /> },
];

export default function App() {
  const isNotFound =
    typeof window !== 'undefined' &&
    window.location.pathname !== '/' &&
    !window.location.pathname.startsWith('/index.html');

  const [activeView, setActiveView] = useState<NavView>('now-playing');

  const [appearance, setAppearance] = useState<AppearanceSettings>(() => ({
    ...DEFAULT_APPEARANCE,
    ...readJson<Partial<AppearanceSettings>>('musicworm:appearance', {}),
  }));
  const [equalizer, setEqualizer] = useState<EqualizerSettings>(() => {
    const saved = readJson<Partial<EqualizerSettings>>('musicworm:equalizer', {});
    const bands =
      Array.isArray(saved.bands) && saved.bands.length === 5 ? saved.bands : [...EQ_PRESETS.Flat];
    return { enabled: saved.enabled ?? true, preset: saved.preset ?? 'Flat', bands };
  });
  const [autoplayRadio, setAutoplayRadio] = useState<boolean>(() =>
    readJson('musicworm:autoplay', true),
  );
  const [favorites, setFavorites] = useState<Track[]>(() => readJson('musicworm:favorites', []));
  const [playlists, setPlaylists] = useState<Playlist[]>(() =>
    readJson('musicworm:playlists', [
      {
        id: 'pl-midnight-worm',
        name: 'Midnight Sanctuary',
        trackIds: [DEMO_TRACKS[0].id, DEMO_TRACKS[1].id, DEMO_TRACKS[2].id],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ]),
  );
  const [localTracks, setLocalTracks] = useState<Track[]>([]);
  const [downloads, setDownloads] = useState<DownloadItem[]>([]);
  const [services, setServices] = useState<ConnectedService[]>(INITIAL_SERVICES);
  const [session, setSession] = useState<AuthSession>(() =>
    readJson('musicworm:session', createGuestSession()),
  );

  // Player state
  const [queue, setQueue] = useState<Track[]>(DEMO_TRACKS);
  const [queueIndex, setQueueIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [volume, setVolume] = useState(0.78);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState(false);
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

  // Listen Together Room state
  const roomClientRef = useRef(new ListenTogetherClient());
  const [roomCode, setRoomCode] = useState<string | null>(null);
  const [participants, setParticipants] = useState<RoomParticipant[]>([]);
  const [chatMessages, setChatMessages] = useState<RoomChatMessage[]>([]);

  const currentTrack = queue[queueIndex] ?? DEMO_TRACKS[0];

  // Apply theme, mode, and optional Album Art Sync to document.documentElement
  const applyAppearanceToDom = useCallback(
    (appCfg: AppearanceSettings, track: Track | null) => {
      document.documentElement.setAttribute('data-theme', appCfg.themeId);
      document.documentElement.setAttribute('data-mode', appCfg.colorMode);
      applyAlbumArtSync(appCfg.albumArtSync, track);
    },
    [],
  );

  useEffect(() => {
    applyAppearanceToDom(appearance, currentTrack);
    writeJson('musicworm:appearance', appearance);
  }, [appearance, currentTrack, applyAppearanceToDom]);

  useEffect(() => {
    audioEngine.applyEqualizer(equalizer);
    writeJson('musicworm:equalizer', equalizer);
  }, [equalizer]);

  useEffect(() => writeJson('musicworm:autoplay', autoplayRadio), [autoplayRadio]);
  useEffect(() => writeJson('musicworm:favorites', favorites), [favorites]);
  useEffect(() => writeJson('musicworm:playlists', playlists), [playlists]);
  useEffect(() => writeJson('musicworm:session', session), [session]);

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
    if (!currentTrack) return;
    let cancelled = false;
    void fetchTrackLyrics(currentTrack).then((res) => {
      if (!cancelled) setLyrics(res);
    });
    return () => {
      cancelled = true;
    };
  }, [currentTrack?.id]);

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

  const refillRadioIfNeeded = useCallback(
    async (seed: Track, currentQueueLen: number, idx: number, force = false) => {
      if (!force && (!autoplayRadio || currentQueueLen - idx - 1 > 2)) return;
      const radio = await fetchRadioRecommendations(seed, 8);
      if (!radio.tracks.length) return;
      setQueue((prev) => {
        const ids = new Set(prev.map((t) => t.id));
        const additions = radio.tracks.filter((t) => !ids.has(t.id));
        return additions.length ? [...prev, ...additions] : prev;
      });
    },
    [autoplayRadio],
  );

  const playTrackNow = useCallback(
    (track: Track, startRadio = false) => {
      audioEngine.resumeOnUserGesture();
      setQueue((prev) => {
        if (startRadio) return [track, ...prev.filter((t) => t.id !== track.id)];
        return prev.some((t) => t.id === track.id) ? prev : [track, ...prev];
      });
      setQueueIndex(0);
      audioEngine.loadTrack(track, true);
      setIsPlaying(true);
      setCurrentTime(0);
      broadcastRoomState(track, true, 0);
      if (startRadio && autoplayRadio) {
        void refillRadioIfNeeded(track, 1, 0, true);
      }
    },
    [autoplayRadio, broadcastRoomState, refillRadioIfNeeded],
  );

  const handleNext = useCallback(() => {
    if (!queue.length) return;
    audioEngine.resumeOnUserGesture();
    const nextIdx = shuffle
      ? Math.floor(Math.random() * queue.length)
      : (queueIndex + 1) % queue.length;
    const nextTrack = queue[nextIdx];
    setQueueIndex(nextIdx);
    audioEngine.loadTrack(nextTrack, true);
    setIsPlaying(true);
    setCurrentTime(0);
    broadcastRoomState(nextTrack, true, 0);
    void refillRadioIfNeeded(nextTrack, queue.length, nextIdx);
  }, [queue, queueIndex, shuffle, broadcastRoomState, refillRadioIfNeeded]);

  const handlePrev = useCallback(() => {
    audioEngine.resumeOnUserGesture();
    if (currentTime > 4) {
      audioEngine.seek(0);
      setCurrentTime(0);
      broadcastRoomState(currentTrack, isPlaying, 0);
      return;
    }
    const prevIdx = (queueIndex - 1 + queue.length) % queue.length;
    const prevTrack = queue[prevIdx];
    setQueueIndex(prevIdx);
    audioEngine.loadTrack(prevTrack, true);
    setIsPlaying(true);
    setCurrentTime(0);
    broadcastRoomState(prevTrack, true, 0);
  }, [currentTime, queueIndex, queue, currentTrack, isPlaying, broadcastRoomState]);

  const togglePlay = useCallback(() => {
    if (!currentTrack) return;
    // Always resume AudioContext directly inside the user click gesture!
    audioEngine.resumeOnUserGesture();
    if (isPlaying) {
      audioEngine.pause();
      setIsPlaying(false);
      broadcastRoomState(currentTrack, false, audioEngine.getCurrentTime());
    } else {
      if (audioEngine.getCurrentTime() === 0) {
        audioEngine.loadTrack(currentTrack, true);
      } else {
        audioEngine.play();
      }
      setIsPlaying(true);
      broadcastRoomState(currentTrack, true, audioEngine.getCurrentTime());
    }
  }, [currentTrack, isPlaying, broadcastRoomState]);

  const handleSeek = useCallback(
    (sec: number) => {
      audioEngine.seek(sec);
      setCurrentTime(sec);
      broadcastRoomState(currentTrack, isPlaying, sec);
    },
    [currentTrack, isPlaying, broadcastRoomState],
  );

  useEffect(() => {
    audioEngine.setOnEnded(() => {
      if (repeat) {
        audioEngine.seek(0);
        audioEngine.play();
      } else {
        handleNext();
      }
    });
  }, [repeat, handleNext]);

  // 60fps analyser loop
  useEffect(() => {
    let raf = 0;
    let lastTimeUpdate = 0;
    const tick = (ts: number) => {
      setAudioStats(audioEngine.sampleFrequencies(appearance.vibration));
      if (ts - lastTimeUpdate > 200) {
        lastTimeUpdate = ts;
        if (audioEngine.getIsPlaying()) {
          const t = audioEngine.getCurrentTime();
          setCurrentTime(t);
          if (currentTrack && t >= currentTrack.duration) {
            if (repeat) {
              audioEngine.seek(0);
              setCurrentTime(0);
            } else {
              handleNext();
            }
          }
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [appearance.vibration, currentTrack, repeat, handleNext]);

  // Simulate offline download progress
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
    setFavorites((prev) =>
      prev.some((f) => f.id === track.id)
        ? prev.filter((f) => f.id !== track.id)
        : [track, ...prev],
    );
  };

  const enqueueDownload = (track: Track, quality: AudioQuality) => {
    setDownloads((prev) =>
      prev.some((d) => d.track.id === track.id)
        ? prev
        : [
            {
              id: `dl-${Date.now()}`,
              track,
              quality,
              status: 'downloading',
              progress: 10,
              addedAt: new Date().toISOString(),
            },
            ...prev,
          ],
    );
  };

  const connectToRoom = (code: string, isHost: boolean) => {
    const normalized = code.toUpperCase();
    setRoomCode(normalized);
    const me: RoomParticipant = {
      id: session.userId,
      name: session.displayName,
      avatarColor: session.avatarColor,
      isHost,
      joinedAt: Date.now(),
      online: true,
    };
    setParticipants([me]);
    setChatMessages([
      {
        id: `sys-${Date.now()}`,
        roomCode: normalized,
        senderId: 'system',
        senderName: 'Music Worm',
        avatarColor: '#22d3ee',
        text: `Joined room:${normalized}. Open another tab with the same code to test live drift-compensated sync!`,
        type: 'system',
        timestamp: Date.now(),
      },
    ]);
    roomClientRef.current.connect(normalized, (ev) => {
      if (ev.kind === 'playback' && ev.state) {
        const s = ev.state;
        const targetPos = compensateDrift(s.positionSec, s.updatedAt, s.isPlaying);
        if (s.track) {
          audioEngine.loadTrack(s.track, s.isPlaying);
          audioEngine.seek(targetPos);
          setIsPlaying(s.isPlaying);
          setCurrentTime(targetPos);
        }
      } else if (ev.kind === 'chat' && ev.message) {
        setChatMessages((prev) => [...prev, ev.message!]);
      } else if (ev.kind === 'presence' && ev.participant) {
        setParticipants((prev) =>
          prev.some((p) => p.id === ev.participant!.id) ? prev : [...prev, ev.participant!],
        );
      }
    });
    roomClientRef.current.send({ kind: 'presence', participant: me });
  };

  const leaveRoom = () => {
    roomClientRef.current.disconnect();
    setRoomCode(null);
    setParticipants([]);
    setChatMessages([]);
  };

  if (isNotFound) {
    return (
      <>
        <BackgroundLayer appearance={appearance} wallpaperUrl={wallpaperUrl} bass={audioStats.bass} />
        <ParticleCanvas preset={appearance.particles} density={appearance.particleDensity} />
        <NotFoundGlass onGoHome={() => (window.location.href = '/')} />
      </>
    );
  }

  const isFav = favorites.some((f) => f.id === currentTrack.id);

  return (
    <>
      <BackgroundLayer appearance={appearance} wallpaperUrl={wallpaperUrl} bass={audioStats.bass} />
      <ParticleCanvas preset={appearance.particles} density={appearance.particleDensity} />

      <div className="mw-shell">
        {/* DESKTOP LEFT SIDEBAR NAVIGATION RAIL (lg+) */}
        <aside className="mw-sidebar" aria-label="Primary Navigation">
          <div className="brand-group">
            <div className="brand-mark">MW</div>
            <div>
              <div className="brand-title">Music Worm</div>
              <div className="brand-tagline">Your music. Your atmosphere.</div>
            </div>
          </div>

          <nav className="sidebar-nav">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`nav-item ${activeView === item.id ? 'active' : ''}`}
                onClick={() => setActiveView(item.id)}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </nav>

          <div className="sidebar-footer">
            <button
              type="button"
              className="nav-item"
              onClick={() => {
                setSettingsTab('appearance');
                setSettingsOpen(true);
              }}
            >
              <Settings size={19} />
              <span>Settings</span>
            </button>
          </div>
        </aside>

        {/* MAIN COLUMN */}
        <div className="mw-main-col">
          <header className="mw-topbar">
            <div className="mobile-brand">
              <div className="brand-mark" style={{ width: 32, height: 32, fontSize: '0.78rem' }}>
                MW
              </div>
              <div className="brand-title">Music Worm</div>
            </div>

            <div className="header-actions">
              {roomCode && (
                <button type="button" className="pill-btn" onClick={() => setActiveView('rooms')}>
                  <Users size={14} color="#34d399" /> {roomCode}
                </button>
              )}

              <button
                type="button"
                className="pill-btn"
                onClick={() => {
                  setSettingsTab('account');
                  setSettingsOpen(true);
                }}
              >
                {session.mode === 'guest' ? 'Sign In' : session.displayName.split(' ')[0]}
              </button>

              <button
                type="button"
                className="icon-btn"
                onClick={() =>
                  setAppearance((p) => ({
                    ...p,
                    colorMode: p.colorMode === 'dark' ? 'light' : 'dark',
                  }))
                }
                title="Toggle Light / Dark Mode"
                aria-label="Toggle Light/Dark Mode"
              >
                {appearance.colorMode === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
              </button>

              {debugOpen && (
                <button type="button" className="icon-btn active" onClick={() => setDebugOpen(false)} title="Hide Debug">
                  <Bug size={16} />
                </button>
              )}

              <button
                type="button"
                className="pill-btn accent"
                onClick={() => {
                  setSettingsTab('appearance');
                  setSettingsOpen(true);
                }}
              >
                <Settings size={15} /> Settings
              </button>
            </div>
          </header>

          <main>
            {activeView === 'discover' && (
              <DiscoverView
                currentTrack={currentTrack}
                favorites={favorites}
                onPlayTrack={(t, radio) => {
                  playTrackNow(t, radio);
                }}
                onToggleFavorite={toggleFavorite}
                onEnqueueDownload={enqueueDownload}
              />
            )}

            {activeView === 'search' && (
              <SearchView
                favorites={favorites}
                onPlayTrack={(t, radio) => {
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
                onPlayTrack={playTrackNow}
                onToggleFavorite={toggleFavorite}
                onCreatePlaylist={(name) =>
                  setPlaylists((prev) => [
                    ...prev,
                    {
                      id: `pl-${Date.now()}`,
                      name,
                      trackIds: [],
                      createdAt: new Date().toISOString(),
                      updatedAt: new Date().toISOString(),
                    },
                  ])
                }
                onDeletePlaylist={(id) => setPlaylists((prev) => prev.filter((p) => p.id !== id))}
                onAddTrackToPlaylist={(playlistId, track) =>
                  setPlaylists((prev) =>
                    prev.map((p) =>
                      p.id === playlistId && !p.trackIds.includes(track.id)
                        ? { ...p, trackIds: [...p.trackIds, track.id], updatedAt: new Date().toISOString() }
                        : p,
                    ),
                  )
                }
                onAddLocalTracks={(tracks) => {
                  setLocalTracks((prev) => [...tracks, ...prev]);
                  setQueue((prev) => [...prev, ...tracks]);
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

            {activeView === 'queue' && (
              <QueueView
                queue={queue}
                queueIndex={queueIndex}
                autoplayRadio={autoplayRadio}
                onToggleAutoplay={() => setAutoplayRadio((v) => !v)}
                onJumpToIndex={(idx) => {
                  const t = queue[idx];
                  if (!t) return;
                  audioEngine.resumeOnUserGesture();
                  setQueueIndex(idx);
                  audioEngine.loadTrack(t, true);
                  setIsPlaying(true);
                  setCurrentTime(0);
                }}
                onMoveItem={(from, to) => {
                  if (to < 0 || to >= queue.length) return;
                  setQueue((prev) => {
                    const copy = [...prev];
                    const [item] = copy.splice(from, 1);
                    copy.splice(to, 0, item);
                    return copy;
                  });
                  if (queueIndex === from) setQueueIndex(to);
                }}
                onRemoveItem={(idx) => {
                  setQueue((prev) => prev.filter((_, i) => i !== idx));
                  if (idx < queueIndex) setQueueIndex((q) => Math.max(0, q - 1));
                }}
                onRefillRadio={() => void refillRadioIfNeeded(currentTrack, queue.length, queueIndex, true)}
              />
            )}

            {activeView === 'now-playing' && (
              <NowPlayingView
                styleMode={appearance.playerStyle}
                track={currentTrack}
                isPlaying={isPlaying}
                currentTime={currentTime}
                isFav={isFav}
                shuffle={shuffle}
                repeat={repeat}
                autoplayRadio={autoplayRadio}
                lyrics={lyrics}
                lyricScale={appearance.lyricScale}
                beatSyncEnabled={appearance.beatSync.enabled}
                audioStats={audioStats}
                roomCode={roomCode}
                participantCount={participants.length}
                onTogglePlay={togglePlay}
                onPrev={handlePrev}
                onNext={handleNext}
                onSeek={handleSeek}
                onToggleFavorite={() => toggleFavorite(currentTrack)}
                onToggleShuffle={() => setShuffle((v) => !v)}
                onToggleRepeat={() => setRepeat((v) => !v)}
                onToggleAutoplay={() => setAutoplayRadio((v) => !v)}
                onOpenPlaylistPopover={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  setPlaylistPopoverPos((prev) =>
                    prev ? null : { x: Math.min(window.innerWidth - 286, rect.left), y: Math.max(16, rect.top - 180) },
                  );
                }}
                onOpenAppearance={() => {
                  setSettingsTab('appearance');
                  setSettingsOpen(true);
                }}
              />
            )}

            {activeView === 'rooms' && (
              <RoomsView
                currentTrack={currentTrack}
                roomCode={roomCode}
                participants={participants}
                chatMessages={chatMessages}
                onCreateRoom={() => connectToRoom(generateRoomCode(), true)}
                onJoinRoom={(code) => connectToRoom(code, false)}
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
              />
            )}
          </main>
        </div>

        {/* PERSISTENT MINI PLAYER BAR (with Neon Progress Line!) */}
        <footer className="mw-mini-player">
          <div className="mini-left" onClick={() => setActiveView('now-playing')}>
            <img className="mini-thumb" src={currentTrack.artworkUrl} alt={currentTrack.title} />
            <div className="mini-meta">
              <strong>{currentTrack.title}</strong>
              <span>{currentTrack.artist}</span>
            </div>
          </div>

          <div className="mini-center">
            <div className="mini-controls">
              <button type="button" className="icon-btn" style={{ width: 32, height: 32 }} onClick={handlePrev} aria-label="Previous">
                <SkipBack size={15} />
              </button>
              <button type="button" className="play-btn" onClick={togglePlay} aria-label={isPlaying ? 'Pause' : 'Play'}>
                {isPlaying ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" style={{ marginLeft: 2 }} />}
              </button>
              <button type="button" className="icon-btn" style={{ width: 32, height: 32 }} onClick={handleNext} aria-label="Next">
                <SkipForward size={15} />
              </button>
            </div>
            <NeonProgressLine
              compact
              currentTime={currentTime}
              duration={currentTrack.duration || 200}
              onSeek={handleSeek}
            />
          </div>

          <div className="mini-right">
            <button
              type="button"
              className="icon-btn"
              style={{ width: 32, height: 32 }}
              onClick={() => toggleFavorite(currentTrack)}
              aria-label="Favorite"
            >
              <Heart size={15} fill={isFav ? '#fb7185' : 'none'} color={isFav ? '#fb7185' : 'currentColor'} />
            </button>
            <button
              type="button"
              className="icon-btn"
              style={{ width: 32, height: 32 }}
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                setPlaylistPopoverPos((prev) =>
                  prev ? null : { x: Math.min(window.innerWidth - 286, rect.left - 180), y: rect.top - 180 },
                );
              }}
              aria-label="Add to Playlist"
            >
              <ListPlus size={15} />
            </button>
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
              style={{ width: 92, accentColor: 'var(--bg-accent)' }}
              aria-label="Volume"
            />
          </div>
        </footer>

        {/* MOBILE / TABLET FLOATING FROSTED BOTTOM DOCK */}
        <nav className="mw-bottom-dock" aria-label="Mobile Navigation">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`dock-nav-btn ${activeView === item.id ? 'active' : ''}`}
              onClick={() => setActiveView(item.id)}
            >
              {item.icon}
              <span>{item.shortLabel}</span>
            </button>
          ))}
          <button
            type="button"
            className={`dock-nav-btn ${settingsOpen ? 'active' : ''}`}
            onClick={() => {
              setSettingsTab('appearance');
              setSettingsOpen(true);
            }}
          >
            <Settings size={19} />
            <span>Settings</span>
          </button>
        </nav>
      </div>

      {/* Add-to-Playlist Popover */}
      {playlistPopoverPos && (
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
          {playlists.map((pl) => {
            const exists = pl.trackIds.includes(currentTrack.id);
            return (
              <button
                key={pl.id}
                type="button"
                className={`chip ${exists ? 'active' : ''}`}
                style={{ justifyContent: 'space-between' }}
                onClick={() =>
                  setPlaylists((prev) =>
                    prev.map((p) =>
                      p.id === pl.id
                        ? {
                            ...p,
                            trackIds: exists
                              ? p.trackIds.filter((id) => id !== currentTrack.id)
                              : [...p.trackIds, currentTrack.id],
                            updatedAt: new Date().toISOString(),
                          }
                        : p,
                    ),
                  )
                }
              >
                <span>{pl.name}</span>
                <span>{exists ? 'Added' : '+'}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Unified Settings Drawer (Appearance Studio, Equalizer, Connected APIs, Downloads/Storage, Account) */}
      <SettingsDrawer
        open={settingsOpen}
        initialTab={settingsTab}
        onClose={() => setSettingsOpen(false)}
        appearance={appearance}
        equalizer={equalizer}
        defaultAppearance={DEFAULT_APPEARANCE}
        defaultEqualizer={DEFAULT_EQUALIZER}
        onPreviewAppearance={(next) => applyAppearanceToDom(next, currentTrack)}
        onLiveEqualizerChange={(next) => {
          setEqualizer(next);
          audioEngine.applyEqualizer(next);
        }}
        onApplySettings={({ appearance: nextApp, equalizer: nextEq }) => {
          setAppearance(nextApp);
          setEqualizer(nextEq);
          audioEngine.applyEqualizer(nextEq);
        }}
        onWallpaperUploaded={(url, patch) => {
          setWallpaperUrl(url);
          setAppearance((prev) => ({ ...prev, wallpaper: { ...prev.wallpaper, ...patch } }));
        }}
        downloads={downloads}
        services={services}
        session={session}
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
        onSignInDemo={(mode, email) => {
          if (mode === 'guest') {
            setSession(createGuestSession());
          } else {
            setSession({
              userId: `user-${Date.now()}`,
              email: email || 'listener@musicworm.app',
              displayName: mode === 'google' ? 'Google Music User' : 'Music Worm Member',
              mode: 'demo',
              avatarColor: '#22d3ee',
            });
          }
        }}
        onTriggerErrorTest={() =>
          setActiveError({
            id: `err-${Date.now()}`,
            title: 'Upstream Provider Rate Limit',
            userMessage:
              'Spotify Development Mode temporarily declined this request. Music Worm automatically fell back to JioSaavn & local playback.',
            code: 'SPOTIFY_DEV_LIMIT_403',
            timestamp: new Date().toLocaleTimeString(),
            technicalDetails: JSON.stringify(
              { provider: 'spotify', status: 403, hint: 'Deprecated /recommendations endpoint is never called.' },
              null,
              2,
            ),
          })
        }
      />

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
