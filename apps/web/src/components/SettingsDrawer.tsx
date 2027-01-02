import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Cloud,
  Copy,
  Disc,
  Download,
  Link2,
  Mic,
  Moon,
  Palette,
  Pause,
  Play,
  RotateCcw,
  Send,
  Sliders,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  User,
  Users,
  Vibrate,
  X,
  ExternalLink,
  Keyboard,
  Mail,
} from 'lucide-react';
import type {
  AppearanceSettings,
  AudioQuality,
  BackgroundStyle,
  ConnectedService,
  CrossfadeSettings,
  DownloadItem,
  EqualizerSettings,
  NavAnimation,
  ParticlePreset,
  PlayerStyle,
  RoomChatMessage,
  RoomParticipant,
  Track,
  VibrationIntensity,
  WallpaperBeatMode,
} from '@have-n/shared';
import { THEMES } from '../data/themes';
import { EQ_BAND_LABELS, EQ_PRESETS } from '../data/catalog';
import { formatListenTime, type ListeningStats, type UserProfile } from '../lib/analytics';
import { checkApiHealth } from '../lib/api';
import { audioEngine } from '../lib/audioEngine';
import { hapticDouble, hapticLight } from '../lib/haptics';
import {
  clearWallpaperBlobs,
  estimateStorageUsage,
  formatBytes,
  saveWallpaperBlob,
} from '../lib/storage';
import {
  type AuthSession,
  type RoomConnectionStatus,
  sendEmailOtp,
  signInWithEmailPassword,
  signOutSupabase,
  signUpWithEmailPassword,
  startGoogleOAuth,
  SUPABASE_CONFIGURED,
  verifyEmailOtp,
} from '../lib/supabase';

export type SettingsTab = 'appearance' | 'audio' | 'room' | 'apis' | 'storage' | 'account';

interface Props {
  open: boolean;
  initialTab: SettingsTab;
  onClose: () => void;

  appearance: AppearanceSettings;
  equalizer: EqualizerSettings;
  crossfade: CrossfadeSettings;
  defaultAppearance: AppearanceSettings;
  defaultEqualizer: EqualizerSettings;
  defaultCrossfade: CrossfadeSettings;
  onApplySettings: (next: {
    appearance: AppearanceSettings;
    equalizer: EqualizerSettings;
    crossfade: CrossfadeSettings;
  }) => void;
  onPreviewAppearance: (next: AppearanceSettings) => void;
  onLiveEqualizerChange: (next: EqualizerSettings) => void;
  onLiveCrossfadeChange: (next: CrossfadeSettings) => void;
  onWallpaperUploaded: (url: string | null, patch: Partial<AppearanceSettings['wallpaper']>) => void;

  currentTrack: Track | null;
  downloads: DownloadItem[];
  services: ConnectedService[];
  session: AuthSession;
  userProfile?: UserProfile | null;
  listeningStats?: ListeningStats | null;

  // Room (Listen Together) inside Settings catalogue
  roomCode: string | null;
  roomStatus?: RoomConnectionStatus;
  participants: RoomParticipant[];
  chatMessages: RoomChatMessage[];
  onCreateRoom: () => void;
  onJoinRoom: (code: string) => void;
  onLeaveRoom: () => void;
  onSendChat: (text: string) => void;
  onRequestQueueTrack: (t: Track) => void;
  onPlayTrack: (t: Track, startRadio?: boolean) => void;
  isTalking?: boolean;
  roommateTalkingName?: string | null;
  onStartTalk?: () => void;
  onStopTalk?: () => void;

  onToggleDownloadPause: (id: string) => void;
  onRemoveDownload: (id: string) => void;
  onToggleService: (id: ConnectedService['id']) => void;
  onSessionChange: (session: AuthSession) => void;
  onSyncLibraryNow: () => void;
  hapticsEnabled: boolean;
  onToggleHaptics: (enabled: boolean) => void;
  canInstallPwa?: boolean;
  onInstallPwa?: () => void;
  onTriggerErrorTest: () => void;
}

const TABS: Array<{ id: SettingsTab; label: string; icon: React.ReactNode }> = [
  { id: 'appearance', label: 'Appearance', icon: <Palette size={14} /> },
  { id: 'audio', label: 'Audio & Crossfade', icon: <Sliders size={14} /> },
  { id: 'room', label: 'Room', icon: <Users size={14} /> },
  { id: 'apis', label: 'APIs', icon: <Link2 size={14} /> },
  { id: 'storage', label: 'Downloads', icon: <Download size={14} /> },
  { id: 'account', label: 'Sign In', icon: <User size={14} /> },
];

const PLAYER_STYLES: Array<{ id: PlayerStyle; name: string; desc: string }> = [
  { id: 'classic-glow', name: 'Classic', desc: 'Transparent glass + 3D swipe art stack + pill bar' },
  { id: 'spinning-vinyl', name: 'Spinning Vinyl', desc: 'Transparent glass + 3D swipe vinyl stack' },
  { id: 'immersive-full-bleed', name: 'Immersive', desc: 'Dynamic blurred album backdrop + 3D swipe' },
  { id: 'minimal-card', name: 'Minimal Card', desc: 'Transparent glass + compact centered card' },
  { id: 'lyric-focus', name: 'Lyric Focus', desc: 'Transparent glass + synced lyrics center stage' },
];

export function SettingsDrawer(props: Props) {
  const { open, initialTab, onClose } = props;
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [draftAppearance, setDraftAppearance] = useState(props.appearance);
  const [draftEq, setDraftEq] = useState(props.equalizer);
  const [draftCrossfade, setDraftCrossfade] = useState(props.crossfade);
  const initialAppearanceRef = useRef(props.appearance);
  const initialEqRef = useRef(props.equalizer);
  const initialCrossfadeRef = useRef(props.crossfade);

  const wallpaperInputRef = useRef<HTMLInputElement | null>(null);

  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<string | null>(null);
  const [apiHealthMsg, setApiHealthMsg] = useState<string | null>(null);

  const [downloadQuality, setDownloadQuality] = useState<AudioQuality>('320kbps');
  const [wifiOnly, setWifiOnly] = useState(true);
  const [storageStats, setStorageStats] = useState({ usedBytes: 0, quotaBytes: 0 });

  const [joinCode, setJoinCode] = useState('');
  const [chatInput, setChatInput] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      initialAppearanceRef.current = props.appearance;
      initialEqRef.current = props.equalizer;
      initialCrossfadeRef.current = props.crossfade;
      setDraftAppearance(props.appearance);
      setDraftEq(props.equalizer);
      setDraftCrossfade(props.crossfade);
      void estimateStorageUsage().then(setStorageStats);
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const filteredThemes = useMemo(() => [...THEMES].sort((a, b) => a.popularity - b.popularity), []);

  if (!open) return null;

  const updateAppearanceLive = (updater: (prev: AppearanceSettings) => AppearanceSettings) => {
    setDraftAppearance((prev) => {
      const next = updater(prev);
      props.onPreviewAppearance(next);
      return next;
    });
  };

  const handleWallpaperUpload = async (file: File) => {
    const kind: 'image' | 'gif' | 'video' = file.type.startsWith('video/')
      ? 'video'
      : file.type === 'image/gif'
        ? 'gif'
        : 'image';
    const id = `wp-${Date.now()}`;
    await saveWallpaperBlob({
      id,
      name: file.name,
      mimeType: file.type,
      kind,
      blob: file,
      createdAt: Date.now(),
    });
    const url = URL.createObjectURL(file);
    const patch = { enabled: true, id, name: file.name, mimeType: file.type, kind };
    updateAppearanceLive((prev) => ({ ...prev, wallpaper: { ...prev.wallpaper, ...patch } }));
    props.onWallpaperUploaded(url, patch);
    void estimateStorageUsage().then(setStorageStats);
  };

  const handleApply = () => {
    hapticDouble();
    props.onApplySettings({
      appearance: draftAppearance,
      equalizer: draftEq,
      crossfade: draftCrossfade,
    });
    onClose();
  };

  const handleCancel = () => {
    props.onPreviewAppearance(initialAppearanceRef.current);
    props.onLiveEqualizerChange(initialEqRef.current);
    props.onLiveCrossfadeChange(initialCrossfadeRef.current);
    onClose();
  };

  const handleReset = () => {
    setDraftAppearance(props.defaultAppearance);
    setDraftEq(props.defaultEqualizer);
    setDraftCrossfade(props.defaultCrossfade);
    props.onPreviewAppearance(props.defaultAppearance);
    props.onLiveEqualizerChange(props.defaultEqualizer);
    props.onLiveCrossfadeChange(props.defaultCrossfade);
  };

  const activeThemeName =
    THEMES.find((t) => t.id === draftAppearance.themeId)?.name ?? draftAppearance.themeId;

  return createPortal(
    <div className="drawer-backdrop" onClick={handleCancel} role="dialog" aria-modal="true" aria-label="opplayer Settings">
      <div className="settings-drawer" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-header">
          <div>
            <h2>opplayer Settings</h2>
            <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
              {activeThemeName} · {draftAppearance.colorMode.toUpperCase()} · com.opplayer.app
            </span>
          </div>
          <button type="button" className="icon-btn" onClick={handleCancel} aria-label="Close Settings">
            <X size={18} />
          </button>
        </div>

        <nav className="drawer-tabs" aria-label="Settings Catalogue">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`drawer-tab ${tab === t.id ? 'active' : ''}`}
              onClick={() => setTab(t.id)}
            >
              {t.icon}
              {t.label}
            </button>
          ))}
        </nav>

        <div className="drawer-body">
          {/* 1. APPEARANCE STUDIO */}
          {tab === 'appearance' && (
            <>
              <div className="panel-card">
                <h3 className="panel-card-title">
                  <span>Color Mode</span>
                  <span className="badge">{draftAppearance.colorMode}</span>
                </h3>
                <div className="chip-grid">
                  <button
                    type="button"
                    className={`pill-btn ${draftAppearance.colorMode === 'dark' ? 'accent' : ''}`}
                    onClick={() => updateAppearanceLive((p) => ({ ...p, colorMode: 'dark' }))}
                  >
                    <Moon size={14} /> Dark Mode
                  </button>
                  <button
                    type="button"
                    className={`pill-btn ${draftAppearance.colorMode === 'light' ? 'accent' : ''}`}
                    onClick={() => updateAppearanceLive((p) => ({ ...p, colorMode: 'light' }))}
                  >
                    <Sun size={14} /> Light Mode
                  </button>
                </div>
              </div>

              <div className="panel-card">
                <h3 className="panel-card-title">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Disc size={14} /> Player Style
                  </span>
                  <span className="badge ok">Saved</span>
                </h3>
                <div className="style-picker-grid">
                  {PLAYER_STYLES.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      className={`style-card ${draftAppearance.playerStyle === st.id ? 'active' : ''}`}
                      onClick={() => updateAppearanceLive((p) => ({ ...p, playerStyle: st.id }))}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <strong>{st.name}</strong>
                        {draftAppearance.playerStyle === st.id && <Check size={14} color="var(--bg-accent)" />}
                      </div>
                      <span>{st.desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="panel-card">
                <h3 className="panel-card-title">
                  <span>UI Style</span>
                  <span className="badge">3 Styles</span>
                </h3>
                <div className="theme-list">
                  {filteredThemes.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className={`theme-item ${draftAppearance.themeId === t.id ? 'active' : ''}`}
                      onClick={() => {
                        hapticLight();
                        updateAppearanceLive((p) => ({
                          ...p,
                          themeId: t.id,
                          albumArtSync: false,
                        }));
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: '0.86rem', display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span>{t.name}</span>
                          <span className="badge muted">{t.category}</span>
                        </div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{t.description}</div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                        <div className="swatch-row">
                          {t.swatches.map((s) => (
                            <span key={s} className="swatch-dot" style={{ background: s }} />
                          ))}
                        </div>
                        {draftAppearance.themeId === t.id && <Check size={15} color="var(--bg-accent)" />}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="panel-card">
                <h3 className="panel-card-title">
                  <span>Navigation Animation</span>
                  <span className="badge">{draftAppearance.navAnimation || 'spring'}</span>
                </h3>
                <div className="chip-grid">
                  {([
                    ['spring', 'Smooth Spring'],
                    ['slide', 'Slide'],
                    ['fade', 'Fade'],
                    ['off', 'Off'],
                  ] as Array<[NavAnimation, string]>).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      className={`chip ${(draftAppearance.navAnimation || 'spring') === id ? 'active' : ''}`}
                      onClick={() => {
                        hapticLight();
                        updateAppearanceLive((p) => ({ ...p, navAnimation: id }));
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="panel-card">
                <h3 className="panel-card-title">Background &amp; Lyrics</h3>
                <div className="chip-grid">
                  {(['solid', 'liquid', 'mesh', 'dot-grid', 'noise-grain'] as BackgroundStyle[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      className={`chip ${draftAppearance.backgroundStyle === mode ? 'active' : ''}`}
                      onClick={() => updateAppearanceLive((p) => ({ ...p, backgroundStyle: mode }))}
                    >
                      {mode.replace('-', ' ')}
                    </button>
                  ))}
                </div>
                <label className="field-row">
                  <span>Custom Accent Color</span>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <input
                      type="color"
                      aria-label="Pick custom accent color"
                      className="custom-color-picker"
                      value={draftAppearance.customAccent || '#22d3ee'}
                      onChange={(e) => {
                        const hex = e.target.value;
                        document.documentElement.style.setProperty('--bg-accent', hex);
                        document.documentElement.style.setProperty('--lyrics-accent', hex);
                        updateAppearanceLive((p) => ({ ...p, customAccent: hex, albumArtSync: false }));
                      }}
                    />
                    {draftAppearance.customAccent && (
                      <button
                        type="button"
                        className="chip"
                        style={{ padding: '3px 8px', fontSize: '0.68rem' }}
                        onClick={() => {
                          document.documentElement.style.removeProperty('--bg-accent');
                          document.documentElement.style.removeProperty('--lyrics-accent');
                          updateAppearanceLive((p) => ({ ...p, customAccent: undefined }));
                        }}
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </label>
                <label className="field-row">
                  <span>Album Art Sync (tint accent from cover art)</span>
                  <input
                    type="checkbox"
                    checked={draftAppearance.albumArtSync}
                    onChange={(e) =>
                      updateAppearanceLive((p) => ({ ...p, albumArtSync: e.target.checked }))
                    }
                  />
                </label>
                <div className="field-row">
                  <span>
                    Lyrics Timing Offset ({(draftAppearance.lyricOffsetSec ?? -0.25) >= 0 ? '+' : ''}
                    {(draftAppearance.lyricOffsetSec ?? -0.25).toFixed(2)}s)
                  </span>
                  <input
                    type="range"
                    min={-1.5}
                    max={1.5}
                    step={0.05}
                    value={draftAppearance.lyricOffsetSec ?? -0.25}
                    onChange={(e) =>
                      updateAppearanceLive((p) => ({ ...p, lyricOffsetSec: Number(e.target.value) }))
                    }
                    style={{ width: 140 }}
                  />
                </div>
                <div className="field-row">
                  <span>Lyrics Scale ({Math.round(draftAppearance.lyricScale * 100)}%)</span>
                  <input
                    type="range"
                    min={0.85}
                    max={1.35}
                    step={0.05}
                    value={draftAppearance.lyricScale}
                    onChange={(e) =>
                      updateAppearanceLive((p) => ({ ...p, lyricScale: Number(e.target.value) }))
                    }
                    style={{ width: 140 }}
                  />
                </div>
              </div>

              <div className="panel-card">
                <h3 className="panel-card-title">
                  <span>Custom Wallpaper + Beat-Sync</span>
                  <span className="badge ok">IndexedDB</span>
                </h3>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <input
                    ref={wallpaperInputRef}
                    type="file"
                    accept="image/*,video/mp4,video/webm"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleWallpaperUpload(f);
                    }}
                  />
                  <button type="button" className="pill-btn accent" onClick={() => wallpaperInputRef.current?.click()}>
                    <Upload size={14} /> Upload Image / GIF / Video
                  </button>
                  {draftAppearance.wallpaper.name && (
                    <button
                      type="button"
                      className="pill-btn"
                      onClick={() => {
                        void clearWallpaperBlobs();
                        updateAppearanceLive((p) => ({
                          ...p,
                          wallpaper: { ...p.wallpaper, enabled: false, id: undefined, name: undefined },
                        }));
                        props.onWallpaperUploaded(null, { enabled: false, id: undefined, name: undefined });
                      }}
                    >
                      <Trash2 size={14} /> Remove
                    </button>
                  )}
                </div>
                <div className="field-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontWeight: 600 }}>Wallpaper Beat / Shake</span>
                    <span className="badge">
                      {(draftAppearance.beatSync.mode ?? 'subtle') === 'off'
                        ? 'Off'
                        : (draftAppearance.beatSync.mode ?? 'subtle') === 'dynamic'
                          ? 'Dynamic Beat'
                          : 'Subtle Pulse'}
                    </span>
                  </div>
                  <div className="chip-grid">
                    {([
                      ['off', 'Off'],
                      ['subtle', 'Subtle Pulse'],
                      ['dynamic', 'Dynamic Beat'],
                    ] as Array<[WallpaperBeatMode, string]>).map(([modeId, label]) => {
                      const active = (draftAppearance.beatSync.mode ?? (draftAppearance.beatSync.enabled ? 'subtle' : 'off')) === modeId;
                      return (
                        <button
                          key={modeId}
                          type="button"
                          className={`chip ${active ? 'active' : ''}`}
                          onClick={() => {
                            hapticLight();
                            updateAppearanceLive((p) => ({
                              ...p,
                              beatSync: {
                                ...p.beatSync,
                                enabled: modeId !== 'off',
                                mode: modeId,
                              },
                            }));
                          }}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="field-row">
                  <span>Beat Intensity ({draftAppearance.beatSync.intensity ?? 55}%)</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    disabled={(draftAppearance.beatSync.mode ?? 'subtle') === 'off'}
                    value={draftAppearance.beatSync.intensity ?? 55}
                    onChange={(e) =>
                      updateAppearanceLive((p) => ({
                        ...p,
                        beatSync: { ...p.beatSync, intensity: Number(e.target.value) },
                      }))
                    }
                    style={{ width: 160, accentColor: 'var(--bg-accent)' }}
                  />
                </div>
              </div>

              <div className="panel-card">
                <h3 className="panel-card-title">
                  <span>Atmosphere &amp; Haptics</span>
                  <Sparkles size={14} />
                </h3>
                <div className="chip-grid">
                  {([
                    ['none', 'Off'],
                    ['auto', 'Auto (Match Album)'],
                    ['frost-snow', 'Snowfall'],
                    ['fire-embers', 'Fire / Embers'],
                    ['light-rain', 'Rain'],
                    ['soft-dots', 'Floating Dots'],
                  ] as Array<[ParticlePreset, string]>).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      className={`chip ${draftAppearance.particles === id ? 'active' : ''}`}
                      onClick={() => {
                        hapticLight();
                        updateAppearanceLive((p) => ({ ...p, particles: id }));
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <label className="field-row">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Vibrate size={15} /> Haptics (tactile vibration feedback)
                  </span>
                  <input
                    type="checkbox"
                    checked={props.hapticsEnabled}
                    onChange={(e) => {
                      const next = e.target.checked;
                      props.onToggleHaptics(next);
                      if (next) hapticLight();
                    }}
                  />
                </label>
                <div className="field-row">
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Beat Vibration Sync</span>
                  <div className="chip-grid">
                    {(['off', 'light', 'bass-only'] as VibrationIntensity[]).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        disabled={!props.hapticsEnabled}
                        className={`chip ${draftAppearance.vibration === lvl ? 'active' : ''}`}
                        onClick={() => {
                          hapticLight();
                          updateAppearanceLive((p) => ({ ...p, vibration: lvl }));
                        }}
                      >
                        {lvl}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="panel-card">
                <h3 className="panel-card-title">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Keyboard size={14} /> Keyboard Shortcuts
                  </span>
                </h3>
                <div className="shortcut-grid">
                  <div className="shortcut-row"><kbd>Space</kbd><span>Play / Pause</span></div>
                  <div className="shortcut-row"><kbd>&larr; / &rarr;</kbd><span>Seek 5s (Shift: 10s)</span></div>
                  <div className="shortcut-row"><kbd>&uarr; / &darr;</kbd><span>Volume &plusmn;5%</span></div>
                  <div className="shortcut-row"><kbd>M</kbd><span>Mute / Unmute</span></div>
                  <div className="shortcut-row"><kbd>N / P</kbd><span>Next / Previous track</span></div>
                </div>
              </div>
            </>
          )}

          {/* 2. AUDIO, CROSSFADE & 5-BAND EQUALIZER */}
          {tab === 'audio' && (
            <>
              <div className="panel-card">
                <h3 className="panel-card-title">
                  <span>Crossfade</span>
                  <span className={`badge ${draftCrossfade.enabled ? 'ok' : 'muted'}`}>
                    {draftCrossfade.enabled ? `${draftCrossfade.durationSec}s` : 'Off'}
                  </span>
                </h3>
                <label className="field-row">
                  <span>Smooth transition between tracks</span>
                  <input
                    type="checkbox"
                    checked={draftCrossfade.enabled}
                    onChange={(e) => {
                      const next = { ...draftCrossfade, enabled: e.target.checked };
                      setDraftCrossfade(next);
                      props.onLiveCrossfadeChange(next);
                    }}
                  />
                </label>
                <div className="field-row">
                  <span>Duration ({draftCrossfade.durationSec}s)</span>
                  <input
                    type="range"
                    min={0}
                    max={12}
                    step={0.5}
                    value={draftCrossfade.durationSec}
                    disabled={!draftCrossfade.enabled}
                    onChange={(e) => {
                      const dur = Number(e.target.value);
                      const next = { ...draftCrossfade, durationSec: dur };
                      setDraftCrossfade(next);
                      props.onLiveCrossfadeChange(next);
                    }}
                    style={{ width: 170, accentColor: 'var(--bg-accent)' }}
                  />
                </div>
              </div>

              <div className="panel-card">
                <h3 className="panel-card-title">
                  <span>5-Band Parametric Equalizer</span>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.74rem' }}>
                    <input
                      type="checkbox"
                      checked={draftEq.enabled}
                      onChange={(e) => {
                        const next = { ...draftEq, enabled: e.target.checked };
                        setDraftEq(next);
                        audioEngine.resumeOnUserGesture();
                        props.onLiveEqualizerChange(next);
                      }}
                    />
                    Active
                  </label>
                </h3>
                <p style={{ margin: 0, fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                  AudioContext: <strong>{audioEngine.getContextState()}</strong>
                </p>

                <div className="chip-grid">
                  {Object.keys(EQ_PRESETS).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      className={`chip ${draftEq.preset === preset ? 'active' : ''}`}
                      onClick={() => {
                        const next = { enabled: true, preset, bands: [...EQ_PRESETS[preset]] };
                        setDraftEq(next);
                        audioEngine.resumeOnUserGesture();
                        props.onLiveEqualizerChange(next);
                      }}
                    >
                      {preset}
                    </button>
                  ))}
                </div>

                <div className="eq-grid-5">
                  {EQ_BAND_LABELS.map((label, idx) => {
                    const val = draftEq.bands[idx] ?? 0;
                    return (
                      <div key={label} className="eq-col">
                        <span className="eq-db">{val > 0 ? `+${val}` : val}dB</span>
                        <input
                          type="range"
                          min={-12}
                          max={12}
                          step={0.5}
                          value={val}
                          aria-label={`${label} band gain`}
                          onChange={(e) => {
                            const db = Number(e.target.value);
                            const bands = [...draftEq.bands];
                            bands[idx] = db;
                            const next = { ...draftEq, enabled: true, preset: 'Custom', bands };
                            setDraftEq(next);
                            audioEngine.resumeOnUserGesture();
                            audioEngine.setBandGain(idx, db);
                            props.onLiveEqualizerChange(next);
                          }}
                        />
                        <span className="eq-freq">{label}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="panel-card">
                <h3 className="panel-card-title">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Keyboard size={14} /> Keyboard Shortcuts
                  </span>
                </h3>
                <div className="shortcut-grid">
                  <div className="shortcut-row"><kbd>Space</kbd><span>Play / Pause</span></div>
                  <div className="shortcut-row"><kbd>&larr; / &rarr;</kbd><span>Seek 5s (Shift: 10s)</span></div>
                  <div className="shortcut-row"><kbd>&uarr; / &darr;</kbd><span>Volume &plusmn;5%</span></div>
                  <div className="shortcut-row"><kbd>M</kbd><span>Mute / Unmute</span></div>
                  <div className="shortcut-row"><kbd>N / P</kbd><span>Next / Previous track</span></div>
                </div>
              </div>
            </>
          )}

          {/* 3. ROOM (LISTEN TOGETHER) */}
          {tab === 'room' && (
            <div className="panel-card">
              <h3 className="panel-card-title">
                <span>Listen Together Room</span>
                {props.roomCode && (
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <span
                      className={`badge ${
                        props.roomStatus === 'connected'
                          ? 'ok'
                          : props.roomStatus === 'reconnecting'
                            ? 'warn'
                            : 'muted'
                      }`}
                    >
                      {props.roomStatus === 'connected'
                        ? 'Connected'
                        : props.roomStatus === 'reconnecting'
                          ? 'Reconnecting'
                          : 'Offline'}
                    </span>
                    <button
                      type="button"
                      className="chip"
                      style={{ padding: '3px 9px', fontSize: '0.68rem' }}
                      onClick={() => {
                        void navigator.clipboard?.writeText(props.roomCode || '');
                        setCopiedCode(true);
                        hapticLight();
                        setTimeout(() => setCopiedCode(false), 1800);
                      }}
                      title="Copy room code"
                    >
                      {copiedCode ? <Check size={11} /> : <Copy size={11} />}
                      {copiedCode ? 'Copied' : props.roomCode}
                    </button>
                  </div>
                )}
              </h3>
              <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                Create or join a shared room for drift-compensated Play/Pause/Seek/Skip sync, live chat, and song-queue requests.
              </p>

              {!props.roomCode ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      className="field-input"
                      placeholder="Enter 6-char room code"
                      value={joinCode}
                      onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    />
                    <button
                      type="button"
                      className="pill-btn"
                      onClick={() => joinCode.trim() && props.onJoinRoom(joinCode.trim())}
                    >
                      Join
                    </button>
                  </div>
                  <button
                    type="button"
                    className="pill-btn accent"
                    style={{ alignSelf: 'flex-start' }}
                    onClick={props.onCreateRoom}
                  >
                    <Users size={15} /> Create Room
                  </button>
                </div>
              ) : (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <div style={{ display: 'flex', gap: 7, alignItems: 'center' }}>
                      {props.participants.map((p) => (
                        <span
                          key={p.id}
                          title={p.name}
                          style={{
                            width: 30,
                            height: 30,
                            borderRadius: '50%',
                            display: 'grid',
                            placeItems: 'center',
                            background: p.avatarColor,
                            color: '#061018',
                            fontWeight: 800,
                            fontSize: '0.72rem',
                          }}
                        >
                          {p.name.slice(0, 2).toUpperCase()}
                        </span>
                      ))}
                      <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        {props.participants.length} online
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {props.currentTrack && (
                        <button type="button" className="chip" onClick={() => props.onRequestQueueTrack(props.currentTrack!)}>
                          Share Track
                        </button>
                      )}
                      <button type="button" className="pill-btn" onClick={props.onLeaveRoom}>
                        Leave
                      </button>
                    </div>
                  </div>

                  <div className="chat-log">
                    {props.chatMessages.map((m) => (
                      <div key={m.id} className="chat-msg">
                        <strong style={{ color: m.avatarColor }}>{m.senderName}: </strong>
                        <span>{m.text}</span>
                        {m.type === 'queue-request' && m.track && (
                          <button
                            type="button"
                            className="chip"
                            style={{ marginLeft: 8, padding: '2px 8px' }}
                            onClick={() => props.onPlayTrack(m.track!, true)}
                          >
                            Play {m.track.title}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>

                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    {props.onStartTalk && props.onStopTalk && (
                      <button
                        type="button"
                        className={`walkie-btn ${props.isTalking ? 'talking' : ''}`}
                        onPointerDown={(e) => {
                          e.preventDefault();
                          hapticLight();
                          props.onStartTalk?.();
                        }}
                        onPointerUp={() => props.onStopTalk?.()}
                        onPointerCancel={() => props.onStopTalk?.()}
                        onPointerLeave={() => {
                          if (props.isTalking) props.onStopTalk?.();
                        }}
                        aria-label="Hold to talk walkie-talkie"
                      >
                        <Mic size={16} />
                        <span>{props.isTalking ? 'Talking... Release to stop' : 'Hold to Talk'}</span>
                      </button>
                    )}
                    {props.roommateTalkingName && (
                      <span className="badge ok">🎙 {props.roommateTalkingName} speaking</span>
                    )}
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!chatInput.trim()) return;
                      props.onSendChat(chatInput.trim());
                      setChatInput('');
                    }}
                    style={{ display: 'flex', gap: 8 }}
                  >
                    <input
                      className="field-input"
                      placeholder="Message room..."
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                    />
                    <button type="submit" className="pill-btn accent">
                      <Send size={14} />
                    </button>
                  </form>
                </>
              )}
            </div>
          )}

          {/* 4. CONNECTED APIS */}
          {tab === 'apis' && (
            <div className="panel-card">
              <h3 className="panel-card-title">
                <span>Connected APIs &amp; Providers</span>
                <button
                  type="button"
                  className="chip"
                  onClick={async () => {
                    try {
                      const h = await checkApiHealth();
                      setApiHealthMsg(
                        `API Router online (${Object.keys((h.providers as object) || {}).length} providers)`,
                      );
                    } catch {
                      setApiHealthMsg('API Router offline — check VITE_API_BASE_URL or run dev:api.');
                    }
                  }}
                >
                  Ping Router
                </button>
              </h3>
              {apiHealthMsg && (
                <div style={{ fontSize: '0.76rem', color: 'var(--bg-accent)' }}>{apiHealthMsg}</div>
              )}
              {props.services.map((svc) => (
                <div key={svc.id} className="track-row" style={{ justifyContent: 'space-between' }}>
                  <div className="track-row-info">
                    <strong style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      {svc.name}
                      <span
                        className={`badge ${
                          svc.connected ? 'ok' : svc.status === 'limited' ? 'warn' : 'muted'
                        }`}
                      >
                        {svc.status}
                      </span>
                    </strong>
                    <span>{svc.note}</span>
                  </div>
                  <button
                    type="button"
                    className={`pill-btn ${svc.connected ? '' : 'accent'}`}
                    style={{ height: 32, padding: '0 12px', fontSize: '0.74rem' }}
                    onClick={() => props.onToggleService(svc.id)}
                  >
                    {svc.connected ? 'Disconnect' : 'Connect'}
                  </button>
                </div>
              ))}
              <button
                type="button"
                className="chip"
                onClick={props.onTriggerErrorTest}
                style={{ alignSelf: 'flex-start' }}
              >
                Test Error Popup
              </button>
            </div>
          )}

          {/* 5. DOWNLOADS & STORAGE */}
          {tab === 'storage' && (
            <>
              <div className="panel-card">
                <h3 className="panel-card-title">Offline Downloads</h3>
                <div className="field-row">
                  <span>Preferred Audio Quality</span>
                  <select
                    className="field-select"
                    style={{ width: 150 }}
                    value={downloadQuality}
                    onChange={(e) => setDownloadQuality(e.target.value as AudioQuality)}
                  >
                    <option value="96kbps">96 kbps (Lite)</option>
                    <option value="160kbps">160 kbps (Standard)</option>
                    <option value="320kbps">320 kbps (HD)</option>
                    <option value="lossless">Lossless (FLAC)</option>
                  </select>
                </div>
                <label className="field-row">
                  <span>Wi-Fi Only Downloads</span>
                  <input type="checkbox" checked={wifiOnly} onChange={(e) => setWifiOnly(e.target.checked)} />
                </label>
                {props.downloads.length === 0 ? (
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    Download tracks from Discover or Search to track offline storage here.
                  </div>
                ) : (
                  props.downloads.map((d) => (
                    <div key={d.id} className="track-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <div className="track-row-info">
                          <strong>{d.track.title}</strong>
                          <span>{d.quality} · {d.status.toUpperCase()} · {Math.round(d.progress)}%</span>
                        </div>
                        <div style={{ display: 'flex', gap: 6 }}>
                          {d.status !== 'completed' && (
                            <button type="button" className="icon-btn" style={{ width: 30, height: 30 }} onClick={() => props.onToggleDownloadPause(d.id)}>
                              {d.status === 'paused' ? <Play size={12} /> : <Pause size={12} />}
                            </button>
                          )}
                          <button type="button" className="icon-btn" style={{ width: 30, height: 30 }} onClick={() => props.onRemoveDownload(d.id)}>
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                      <div className="dl-progress-bar">
                        <div style={{ width: `${d.progress}%` }} />
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="panel-card">
                <h3 className="panel-card-title">
                  <span>IndexedDB &amp; Browser Storage</span>
                  <Cloud size={14} />
                </h3>
                <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                  Used: <strong>{formatBytes(storageStats.usedBytes)}</strong> /{' '}
                  {formatBytes(storageStats.quotaBytes)}
                </div>
              </div>

              <div className="panel-card">
                <h3 className="panel-card-title">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Keyboard size={14} /> Keyboard Shortcuts
                  </span>
                </h3>
                <div className="shortcut-grid">
                  <div className="shortcut-row"><kbd>Space</kbd><span>Play / Pause</span></div>
                  <div className="shortcut-row"><kbd>&larr; / &rarr;</kbd><span>Seek 5s (Shift: 10s)</span></div>
                  <div className="shortcut-row"><kbd>&uarr; / &darr;</kbd><span>Volume &plusmn;5%</span></div>
                  <div className="shortcut-row"><kbd>M</kbd><span>Mute / Unmute</span></div>
                  <div className="shortcut-row"><kbd>N / P</kbd><span>Next / Previous track</span></div>
                </div>
              </div>
            </>
          )}

          {/* 6. SIGN IN / ACCOUNT */}
          {tab === 'account' && (
            <>
              {props.listeningStats && (
                <div className="panel-card">
                  <h3 className="panel-card-title">
                    <span>Your Listening Stats</span>
                    <span className="badge ok">{props.userProfile?.display_name || props.listeningStats.display_name}</span>
                  </h3>
                  <div className="stats-summary-grid">
                    <div className="stats-tile">
                      <strong>{formatListenTime(props.listeningStats.totalPlaytimeSeconds)}</strong>
                      <span>Total Playtime</span>
                    </div>
                    <div className="stats-tile">
                      <strong>{props.listeningStats.songsCompletedCount}</strong>
                      <span>Songs Completed</span>
                    </div>
                  </div>
                  {props.listeningStats.interests.length > 0 && (
                    <div className="chip-grid">
                      {props.listeningStats.interests.slice(0, 8).map((item) => (
                        <span key={item} className="badge muted">{item}</span>
                      ))}
                    </div>
                  )}
                </div>
              )}
              <div className="panel-card">
              <h3 className="panel-card-title">
                <span>Sign In &amp; Account</span>
                <span className={`badge ${props.session.mode === 'supabase' ? 'ok' : SUPABASE_CONFIGURED ? 'muted' : 'warn'}`}>
                  {props.session.mode === 'supabase'
                    ? 'Signed In'
                    : SUPABASE_CONFIGURED
                      ? 'Guest Mode'
                      : 'Auth Env Missing'}
                </span>
              </h3>

              {props.session.mode === 'supabase' ? (
                <>
                  <div className="account-profile-card">
                    {props.session.avatarUrl ? (
                      <img src={props.session.avatarUrl} alt={props.session.displayName} className="account-avatar-img" />
                    ) : (
                      <div className="account-avatar-fallback" style={{ background: props.session.avatarColor }}>
                        {props.session.displayName.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <strong style={{ display: 'block', fontSize: '0.94rem' }}>{props.session.displayName}</strong>
                      <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        {props.session.email} · {props.session.provider || 'email'}
                      </span>
                    </div>
                  </div>

                  {authStatus && <div style={{ fontSize: '0.78rem', color: 'var(--bg-accent)' }}>{authStatus}</div>}

                  <div className="chip-grid">
                    <button
                      type="button"
                      className="pill-btn accent"
                      onClick={() => {
                        hapticDouble();
                        props.onSyncLibraryNow();
                        setAuthStatus('Library synced with your account.');
                      }}
                    >
                      Sync Library Now
                    </button>
                    <button
                      type="button"
                      className="pill-btn"
                      disabled={authBusy}
                      onClick={async () => {
                        setAuthBusy(true);
                        setAuthError(null);
                        setAuthStatus(null);
                        await signOutSupabase(props.session);
                        props.onSessionChange({
                          userId: `guest-${Math.random().toString(36).slice(2, 8)}`,
                          email: 'Guest browsing',
                          displayName: 'Guest',
                          mode: 'guest',
                          avatarColor: '#38bdf8',
                        });
                        hapticLight();
                        setAuthBusy(false);
                      }}
                    >
                      Sign Out
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                    Browsing as <strong>Guest</strong> (library saved locally on this device). Sign in to sync history, likes, and playlists across devices.
                  </div>

                  <input
                    className="field-input"
                    type="email"
                    placeholder="Email address"
                    value={authEmail}
                    onChange={(e) => setAuthEmail(e.target.value)}
                  />
                  <input
                    className="field-input"
                    type="password"
                    placeholder="Password (for Email/Password sign in or sign up)"
                    value={authPassword}
                    onChange={(e) => setAuthPassword(e.target.value)}
                  />

                  {otpSent && (
                    <div style={{ display: 'flex', gap: 8 }}>
                      <input
                        className="field-input"
                        placeholder="6-digit OTP code"
                        maxLength={6}
                        value={otpInput}
                        onChange={(e) => setOtpInput(e.target.value)}
                      />
                      <button
                        type="button"
                        className="pill-btn accent"
                        disabled={authBusy}
                        onClick={async () => {
                          setAuthBusy(true);
                          setAuthError(null);
                          try {
                            const s = await verifyEmailOtp(authEmail.trim(), otpInput.trim());
                            props.onSessionChange(s);
                            hapticDouble();
                            setOtpSent(false);
                            setAuthStatus('Signed in via OTP!');
                          } catch (err) {
                            setAuthError((err as Error).message);
                          } finally {
                            setAuthBusy(false);
                          }
                        }}
                      >
                        Verify
                      </button>
                    </div>
                  )}

                  {authError && <div style={{ fontSize: '0.78rem', color: '#fb7185' }}>{authError}</div>}
                  {authStatus && <div style={{ fontSize: '0.78rem', color: 'var(--bg-accent)' }}>{authStatus}</div>}

                  <div className="chip-grid">
                    <button
                      type="button"
                      className="pill-btn accent"
                      disabled={authBusy}
                      onClick={async () => {
                        if (!authEmail.trim() || !authPassword) {
                          setAuthError('Enter your email and password.');
                          return;
                        }
                        setAuthBusy(true);
                        setAuthError(null);
                        try {
                          const s = await signInWithEmailPassword(authEmail.trim(), authPassword);
                          props.onSessionChange(s);
                          hapticDouble();
                        } catch (err) {
                          setAuthError((err as Error).message);
                        } finally {
                          setAuthBusy(false);
                        }
                      }}
                    >
                      {authBusy ? 'Signing in...' : 'Sign In'}
                    </button>

                    <button
                      type="button"
                      className="pill-btn"
                      disabled={authBusy}
                      onClick={async () => {
                        if (!authEmail.trim() || authPassword.length < 6) {
                          setAuthError('Enter email and a password (6+ chars) to create an account.');
                          return;
                        }
                        setAuthBusy(true);
                        setAuthError(null);
                        try {
                          const s = await signUpWithEmailPassword(authEmail.trim(), authPassword);
                          if (s) {
                            props.onSessionChange(s);
                            hapticDouble();
                          } else {
                            setAuthStatus('Check your inbox to verify your account.');
                          }
                        } catch (err) {
                          setAuthError((err as Error).message);
                        } finally {
                          setAuthBusy(false);
                        }
                      }}
                    >
                      Create Account
                    </button>

                    <button
                      type="button"
                      className="pill-btn accent"
                      disabled={authBusy}
                      onClick={() => {
                        setAuthError(null);
                        try {
                          hapticLight();
                          startGoogleOAuth();
                        } catch (err) {
                          setAuthError((err as Error).message);
                        }
                      }}
                    >
                      Sign in with Google (YouTube Music)
                    </button>

                    <button
                      type="button"
                      className="pill-btn"
                      disabled={authBusy}
                      onClick={async () => {
                        if (!authEmail.trim()) {
                          setAuthError('Enter your email first to receive an OTP.');
                          return;
                        }
                        setAuthBusy(true);
                        setAuthError(null);
                        try {
                          await sendEmailOtp(authEmail.trim());
                          setOtpSent(true);
                          setAuthStatus('OTP sent! Check your email.');
                          hapticLight();
                        } catch (err) {
                          setAuthError((err as Error).message);
                        } finally {
                          setAuthBusy(false);
                        }
                      }}
                    >
                      Send OTP
                    </button>
                  </div>
                </>
              )}
            </div>
            </>
          )}
          {/* App Info / About Footer Card — Always visible at bottom of Settings */}
          <div className="panel-card app-info-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontFamily: 'var(--font-display)', fontSize: '0.96rem' }}>opplayer</strong>
              <span className="badge muted">v1.0.0</span>
            </div>
            {props.canInstallPwa && props.onInstallPwa && (
              <button
                type="button"
                className="pill-btn accent"
                style={{ alignSelf: 'flex-start', height: 34, fontSize: '0.78rem' }}
                onClick={() => {
                  hapticDouble();
                  props.onInstallPwa?.();
                }}
              >
                <Download size={14} /> Install opplayer
              </button>
            )}
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
              Created by <strong>LDP</strong>
            </div>
            <div className="app-info-links">
              <a
                href="https://ldp-portfolio.vercel.app"
                target="_blank"
                rel="noopener noreferrer"
                className="app-info-link"
              >
                <ExternalLink size={13} /> Portfolio: ldp-portfolio.vercel.app
              </a>
              <a
                href="mailto:musicw0rm16@gmail.com?subject=opplayer%20Feedback%20%2F%20Report"
                className="app-info-link"
              >
                <Mail size={13} /> Feedback / Report: musicw0rm16@gmail.com
              </a>
            </div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
              OP Player · Synced lyrics via LRCLIB · Powered by JioSaavn &amp; YouTube Music
            </div>
          </div>
        </div>

        <div className="drawer-footer">
          <button type="button" className="pill-btn" onClick={handleReset}>
            <RotateCcw size={14} /> Reset
          </button>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="pill-btn" onClick={handleCancel}>
              Cancel
            </button>
            <button type="button" className="pill-btn accent" onClick={handleApply}>
              <Check size={14} /> Apply
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
