import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Airplay,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Compass,
  Disc3,
  Download,
  Info,
  ListMusic,
  ListPlus,
  Loader2,
  MessageSquareQuote,
  Moon,
  MoreHorizontal,
  Pause,
  Play,
  Radio,
  Repeat,
  Search,
  Share2,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Star,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { LyricsResponse, PlayerStyle, Track } from '@have-n/shared';
import type { AudioFrameStats } from '../lib/audioEngine';
import type { ArtworkPalette } from '../lib/colorSync';
import { hapticLight, hapticMedium } from '../lib/haptics';
import { formatTime } from '../lib/storage';
import { LyricsPanel } from './LyricsPanel';

interface Props {
  styleMode?: PlayerStyle;
  playingFromLabel?: string;
  track: Track | null;
  queue: Track[];
  queueIndex: number;
  isPlaying: boolean;
  currentTime: number;
  durationSec?: number;
  volume: number;
  isFav: boolean;
  shuffle: boolean;
  repeat: boolean;
  autoplayRadio: boolean;
  lyrics: LyricsResponse | null;
  lyricScale: number;
  beatSyncEnabled: boolean;
  audioStats: AudioFrameStats;
  palette?: ArtworkPalette | null;
  roomCode: string | null;
  participantCount: number;
  isDownloaded?: boolean;
  sleepTimerLabel?: string | null;
  onSetSleepTimer?: (mode: 'off' | 15 | 30 | 45 | 60 | 'track') => void;
  onVolumeChange: (v: number) => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onToggleFavorite: () => void;
  onToggleShuffle: () => void;
  onToggleRepeat: () => void;
  onToggleAutoplay: () => void;
  onJumpToIndex: (idx: number) => void;
  onMoveQueueItem: (from: number, to: number) => void;
  onRemoveQueueItem: (idx: number) => void;
  onRefillRadio: () => void;
  onOpenPlaylistPopover: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onDownloadTrack: (track: Track) => void;
  downloadStatus?: 'loading' | 'done' | 'error';
  onOpenEqualizer: () => void;
  onOpenDevices: () => void;
  onMinimize: () => void;
  onGoHome: () => void;
  onGoSearch: () => void;
  onNotify?: (msg: string) => void;
}

type StagePanel = 'art' | 'lyrics' | 'queue';

export function NowPlayingView(props: Props) {
  const {
    track,
    queue,
    queueIndex,
    isPlaying,
    currentTime,
    volume,
    isFav,
    shuffle,
    repeat,
    autoplayRadio,
    lyrics,
    lyricScale,
    beatSyncEnabled,
    audioStats,
    palette,
    roomCode,
    participantCount,
    sleepTimerLabel,
  } = props;

  const [stagePanel, setStagePanel] = useState<StagePanel>('art');
  const [menuOpen, setMenuOpen] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [showSleepPicker, setShowSleepPicker] = useState(false);
  const touchStartXRef = useRef<number | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  const duration = Math.max(1, props.durationSec || track?.duration || 1);
  const pct = Math.max(0, Math.min(100, (currentTime / duration) * 100));
  const remaining = Math.max(0, duration - currentTime);

  const prevTrack = queue.length > 1 ? queue[(queueIndex - 1 + queue.length) % queue.length] : null;
  const nextTrack = queue.length > 1 ? queue[(queueIndex + 1) % queue.length] : null;

  const artScale = beatSyncEnabled && isPlaying ? 1 + Math.min(0.035, audioStats.bass * 0.038) : 1;
  const glowPrimary = palette?.primary || '#7dd3fc';
  const glowSecondary = palette?.secondary || '#6366f1';

  const seekFromClientX = (clientX: number) => {
    const el = progressBarRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    props.onSeek(ratio * duration);
  };

  const handleShare = async () => {
    if (!track) return;
    const shareText = `${track.title} — ${track.artist}`;
    const shareUrl = track.externalUrl || window.location.origin;
    try {
      if (navigator.share) {
        await navigator.share({ title: track.title, text: shareText, url: shareUrl });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(`${shareText}\n${shareUrl}`);
        props.onNotify?.('Link copied to clipboard');
      }
    } catch {
      // cancelled share
    }
    setMenuOpen(false);
  };

  if (!track) {
    return (
      <section className="fp-single-screen">
        <div className="fp-bg-scrim" />
        <div className="fp-empty">
          <Disc3 size={52} color="var(--bg-accent)" />
          <h2>Nothing Playing</h2>
          <p>Pick a song from Home or Search to open the player.</p>
          <div style={{ display: 'flex', gap: 10 }}>
            <button
              type="button"
              className="pill-btn accent"
              onClick={() => {
                hapticLight();
                props.onGoHome();
              }}
            >
              <Compass size={15} /> Home
            </button>
            <button
              type="button"
              className="pill-btn"
              onClick={() => {
                hapticLight();
                props.onGoSearch();
              }}
            >
              <Search size={15} /> Search
            </button>
          </div>
        </div>
      </section>
    );
  }

  const toggleStage = (target: StagePanel) => {
    hapticLight();
    setStagePanel((prev) => (prev === target ? 'art' : target));
  };

  return (
    <section
      className="fp-single-screen"
      style={{
        ['--fp-c1' as string]: glowPrimary,
        ['--fp-c2' as string]: glowSecondary,
      }}
      aria-label="Fullscreen Player"
    >
      {/* Smooth Album-Synced Ambient Backdrop */}
      <div
        className="fp-ambient-backdrop"
        style={{
          backgroundImage: `radial-gradient(circle at 24% 22%, ${glowPrimary}88 0%, transparent 56%), radial-gradient(circle at 76% 78%, ${glowSecondary}7a 0%, transparent 60%), url(${track.artworkUrl})`,
          transform: `translateZ(0) scale(${(1.12 + (beatSyncEnabled && isPlaying ? audioStats.bass * 0.035 : 0)).toFixed(4)})`,
        }}
      />
      <div className="fp-bg-scrim" />

      <div className="fp-inner">
        {/* TOP: Subtle Grabber Handle + "Playing from ..." */}
        <header className="fp-top-header">
          <button
            type="button"
            className="fp-grabber-btn"
            onClick={() => {
              hapticLight();
              props.onMinimize();
            }}
            aria-label="Minimize player"
            title="Minimize player"
          >
            <span className="fp-grabber-pill" />
          </button>
          <span className="fp-playing-from">
            {props.playingFromLabel || (roomCode ? `Room · ${roomCode} (${participantCount})` : 'Playing from Queue')}
          </span>
        </header>

        {/* CENTER STAGE: Artwork Carousel OR In-Place Lyrics / Queue (No Scrolling Below Controls) */}
        <div
          className="fp-stage-slot"
          onTouchStart={(e) => {
            if (stagePanel !== 'art') return;
            touchStartXRef.current = e.touches[0].clientX;
          }}
          onTouchEnd={(e) => {
            if (stagePanel !== 'art' || touchStartXRef.current === null) return;
            const dx = e.changedTouches[0].clientX - touchStartXRef.current;
            touchStartXRef.current = null;
            if (Math.abs(dx) > 52) {
              hapticMedium();
              if (dx < 0) props.onNext();
              else props.onPrev();
            }
          }}
        >
          {stagePanel === 'art' && (
            <div className="fp-carousel" key={track.id}>
              {prevTrack && (
                <button
                  type="button"
                  className="fp-peek-card left"
                  onClick={() => {
                    hapticMedium();
                    props.onPrev();
                  }}
                  aria-label={`Previous: ${prevTrack.title}`}
                >
                  <img src={prevTrack.artworkUrl} alt="" />
                </button>
              )}

              <div
                className="fp-main-art-wrap"
                style={{ transform: `translateZ(0) scale(${artScale.toFixed(4)})` }}
              >
                <img
                  src={track.artworkUrl}
                  alt={track.title}
                  className="fp-main-art"
                  draggable={false}
                />
              </div>

              {nextTrack && (
                <button
                  type="button"
                  className="fp-peek-card right"
                  onClick={() => {
                    hapticMedium();
                    props.onNext();
                  }}
                  aria-label={`Next: ${nextTrack.title}`}
                >
                  <img src={nextTrack.artworkUrl} alt="" />
                </button>
              )}
            </div>
          )}

          {stagePanel === 'lyrics' && (
            <div className="fp-overlay-panel">
              <LyricsPanel
                lyrics={lyrics}
                currentTime={currentTime}
                lyricScale={lyricScale}
                onSeek={props.onSeek}
              />
            </div>
          )}

          {stagePanel === 'queue' && (
            <div className="fp-overlay-panel fp-queue-overlay" aria-label="Up Next Queue">
              <div className="fp-queue-head">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <strong>Up Next ({queue.length})</strong>
                  <button
                    type="button"
                    className={`fp-mini-chip ${shuffle ? 'active' : ''}`}
                    onClick={() => {
                      hapticLight();
                      props.onToggleShuffle();
                    }}
                  >
                    <Shuffle size={12} /> Shuffle
                  </button>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <button
                    type="button"
                    className={`fp-mini-chip ${autoplayRadio ? 'active' : ''}`}
                    onClick={() => {
                      hapticLight();
                      props.onToggleAutoplay();
                    }}
                  >
                    <Radio size={11} /> {autoplayRadio ? 'Auto' : 'Off'}
                  </button>
                  <button
                    type="button"
                    className="fp-mini-chip"
                    onClick={() => {
                      hapticLight();
                      props.onRefillRadio();
                    }}
                  >
                    Refill
                  </button>
                </div>
              </div>
              <div className="fp-queue-scroll">
                {queue.map((t, idx) => {
                  const isCurrent = idx === queueIndex;
                  return (
                    <div
                      key={`${t.id}-${idx}`}
                      className={`fp-queue-row ${isCurrent ? 'current' : ''}`}
                    >
                      <img src={t.artworkUrl} alt={t.title} />
                      <div
                        className="fp-queue-meta"
                        onClick={() => {
                          hapticLight();
                          props.onJumpToIndex(idx);
                        }}
                      >
                        <strong>{t.title}</strong>
                        <span>{t.artist}</span>
                      </div>
                      <button
                        type="button"
                        className="fp-q-icon"
                        disabled={idx === 0}
                        onClick={() => props.onMoveQueueItem(idx, idx - 1)}
                        aria-label="Move up"
                      >
                        <ArrowUp size={13} />
                      </button>
                      <button
                        type="button"
                        className="fp-q-icon"
                        disabled={idx === queue.length - 1}
                        onClick={() => props.onMoveQueueItem(idx, idx + 1)}
                        aria-label="Move down"
                      >
                        <ArrowDown size={13} />
                      </button>
                      {!isCurrent && (
                        <button
                          type="button"
                          className="fp-q-icon"
                          onClick={() => props.onRemoveQueueItem(idx)}
                          aria-label="Remove from queue"
                        >
                          <X size={13} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* BOTTOM CONTROLS CLUSTER (Always Visible Without Scrolling) */}
        <div className="fp-controls-cluster">
          {/* Title Row: Bold Song Title + Muted Artist | Star Favorite + Three Dots */}
          <div className="fp-title-row">
            <div className="fp-title-meta">
              <h1 className="fp-song-title">{track.title}</h1>
              <p className="fp-song-artist">{track.artist}</p>
            </div>
            <div className="fp-title-actions">
              <button
                type="button"
                className={`fp-circle-btn ${isFav ? 'fav-active' : ''}`}
                onClick={() => {
                  hapticMedium();
                  props.onToggleFavorite();
                }}
                aria-label={isFav ? 'Remove from favorites' : 'Add to favorites'}
                title="Favorite"
              >
                <Star
                  size={18}
                  fill={isFav ? '#ffffff' : 'none'}
                  color="#ffffff"
                />
              </button>
              <button
                type="button"
                className="fp-circle-btn"
                onClick={() => {
                  hapticLight();
                  setShowInfo(false);
                  setShowSleepPicker(false);
                  setMenuOpen(true);
                }}
                aria-label="More options"
                title="More options"
              >
                <MoreHorizontal size={19} color="#ffffff" />
              </button>
            </div>
          </div>

          {/* Clean White Pill Progress Bar + Elapsed / -Remaining Timestamps */}
          <div className="fp-progress-block">
            <div
              ref={progressBarRef}
              className="fp-pill-track-hit"
              role="slider"
              tabIndex={0}
              aria-label="Seek position"
              aria-valuemin={0}
              aria-valuemax={Math.round(duration)}
              aria-valuenow={Math.round(currentTime)}
              onPointerDown={(e) => {
                draggingRef.current = true;
                e.currentTarget.setPointerCapture(e.pointerId);
                seekFromClientX(e.clientX);
              }}
              onPointerMove={(e) => {
                if (draggingRef.current) seekFromClientX(e.clientX);
              }}
              onPointerUp={() => {
                draggingRef.current = false;
              }}
            >
              <div className="fp-pill-track">
                <div className="fp-pill-fill" style={{ width: `${pct}%` }} />
              </div>
            </div>
            <div className="fp-time-row">
              <span>{formatTime(currentTime)}</span>
              <span>-{formatTime(remaining)}</span>
            </div>
          </div>

          {/* Centered Prev / Play-Pause / Next ONLY */}
          <div className="fp-transport-row">
            <button
              type="button"
              className="fp-transport-btn"
              onClick={() => {
                hapticMedium();
                props.onPrev();
              }}
              aria-label="Previous track"
            >
              <SkipBack size={32} fill="currentColor" />
            </button>
            <button
              type="button"
              className="fp-transport-btn play"
              onClick={() => {
                hapticMedium();
                props.onTogglePlay();
              }}
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? (
                <Pause size={44} fill="currentColor" />
              ) : (
                <Play size={44} fill="currentColor" style={{ marginLeft: 4 }} />
              )}
            </button>
            <button
              type="button"
              className="fp-transport-btn"
              onClick={() => {
                hapticMedium();
                props.onNext();
              }}
              aria-label="Next track"
            >
              <SkipForward size={32} fill="currentColor" />
            </button>
          </div>

          {/* Clean Horizontal Volume Slider w/ Low/High Speaker Icons */}
          <div className="fp-volume-row">
            <button
              type="button"
              className="fp-vol-icon-btn"
              onClick={() => props.onVolumeChange(volume > 0 ? 0 : 0.78)}
              aria-label={volume === 0 ? 'Unmute' : 'Mute'}
            >
              {volume === 0 ? <VolumeX size={16} /> : <Volume1 size={16} />}
            </button>
            <div className="fp-vol-slider-wrap">
              <div className="fp-vol-fill" style={{ width: `${Math.round(volume * 100)}%` }} />
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={volume}
                aria-label="Volume"
                onChange={(e) => props.onVolumeChange(Number(e.target.value))}
                className="fp-vol-input"
              />
            </div>
            <button
              type="button"
              className="fp-vol-icon-btn"
              onClick={() => props.onVolumeChange(1)}
              aria-label="Max volume"
            >
              <Volume2 size={16} />
            </button>
          </div>

          {/* Bottom Action Row: 3 Icons ONLY */}
          <nav className="fp-bottom-3-row" aria-label="Player panels">
            <button
              type="button"
              className={`fp-bottom-icon ${stagePanel === 'lyrics' ? 'active' : ''}`}
              onClick={() => toggleStage('lyrics')}
              aria-label="Lyrics"
              aria-pressed={stagePanel === 'lyrics'}
              title="Lyrics"
            >
              <MessageSquareQuote size={20} />
            </button>
            <button
              type="button"
              className={`fp-bottom-icon ${roomCode ? 'active' : ''}`}
              onClick={() => {
                hapticLight();
                props.onOpenDevices();
              }}
              aria-label="Audio Output and Room Devices"
              title="Audio Output / Listen Together Room"
            >
              <Airplay size={20} />
              {roomCode && <span className="fp-dot-indicator" />}
            </button>
            <button
              type="button"
              className={`fp-bottom-icon ${stagePanel === 'queue' ? 'active' : ''}`}
              onClick={() => toggleStage('queue')}
              aria-label="Queue"
              aria-pressed={stagePanel === 'queue'}
              title="Queue & Shuffle"
            >
              <ListMusic size={20} />
              {shuffle && <span className="fp-dot-indicator" />}
            </button>
          </nav>
        </div>
      </div>

      {/* ••• Three-Dots Frosted Bottom Sheet / Popover */}
      {menuOpen &&
        createPortal(
          <div
            className="fp-sheet-backdrop"
            onClick={() => setMenuOpen(false)}
            role="dialog"
            aria-modal="true"
            aria-label="Track options"
          >
            <div className="fp-sheet" onClick={(e) => e.stopPropagation()}>
              <div className="fp-sheet-grabber" />
              <div className="fp-sheet-track">
                <img src={track.artworkUrl} alt={track.title} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <strong>{track.title}</strong>
                  <span>{track.artist}</span>
                </div>
                <button
                  type="button"
                  className="fp-q-icon"
                  onClick={() => setMenuOpen(false)}
                  aria-label="Close menu"
                >
                  <X size={16} />
                </button>
              </div>

              {showInfo ? (
                <div className="fp-sheet-info">
                  <div><span>Album</span><strong>{track.album || 'Single'}</strong></div>
                  <div><span>Source</span><strong>{track.source.toUpperCase()}</strong></div>
                  <div><span>Duration</span><strong>{formatTime(duration)}</strong></div>
                  {track.year && <div><span>Year</span><strong>{track.year}</strong></div>}
                  <div><span>Track ID</span><strong style={{ fontFamily: 'var(--font-mono)', fontSize: '0.72rem' }}>{track.id}</strong></div>
                  <button type="button" className="fp-sheet-item" onClick={() => setShowInfo(false)}>
                    Back to Options
                  </button>
                </div>
              ) : showSleepPicker ? (
                <div className="fp-sheet-sleep">
                  <div className="fp-sheet-subhead">Sleep Timer</div>
                  <div className="chip-grid">
                    {([
                      ['off', 'Off'],
                      [15, '15 min'],
                      [30, '30 min'],
                      [45, '45 min'],
                      [60, '60 min'],
                      ['track', 'End of Track'],
                    ] as const).map(([val, label]) => (
                      <button
                        key={String(val)}
                        type="button"
                        className={`chip ${sleepTimerLabel === label || (val === 'off' && !sleepTimerLabel) ? 'active' : ''}`}
                        onClick={() => {
                          hapticLight();
                          props.onSetSleepTimer?.(val);
                          setShowSleepPicker(false);
                          setMenuOpen(false);
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="fp-sheet-list">
                  <div className="fp-sheet-toggles">
                    <button
                      type="button"
                      className={`fp-sheet-tile ${shuffle ? 'active' : ''}`}
                      onClick={() => {
                        hapticLight();
                        props.onToggleShuffle();
                      }}
                    >
                      <Shuffle size={18} />
                      <span>Shuffle</span>
                    </button>
                    <button
                      type="button"
                      className={`fp-sheet-tile ${repeat ? 'active' : ''}`}
                      onClick={() => {
                        hapticLight();
                        props.onToggleRepeat();
                      }}
                    >
                      <Repeat size={18} />
                      <span>Repeat</span>
                    </button>
                    <button
                      type="button"
                      className={`fp-sheet-tile ${props.isDownloaded || props.downloadStatus === 'done' ? 'active' : ''}`}
                      disabled={props.downloadStatus === 'loading'}
                      onClick={() => {
                        props.onDownloadTrack(track);
                        setMenuOpen(false);
                      }}
                    >
                      {props.downloadStatus === 'loading' ? (
                        <Loader2 size={18} className="spin-icon" />
                      ) : props.isDownloaded || props.downloadStatus === 'done' ? (
                        <CheckCircle2 size={18} color="#34d399" />
                      ) : (
                        <Download size={18} />
                      )}
                      <span>
                        {props.downloadStatus === 'loading'
                          ? 'Saving...'
                          : props.isDownloaded || props.downloadStatus === 'done'
                            ? 'Downloaded'
                            : 'Download MP3'}
                      </span>
                    </button>
                  </div>

                  <button type="button" className="fp-sheet-item" onClick={() => void handleShare()}>
                    <Share2 size={18} /> Share Song
                  </button>
                  <button
                    type="button"
                    className="fp-sheet-item"
                    onClick={(e) => {
                      setMenuOpen(false);
                      props.onOpenPlaylistPopover(e);
                    }}
                  >
                    <ListPlus size={18} /> Add to Playlist
                  </button>
                  <button
                    type="button"
                    className="fp-sheet-item"
                    onClick={() => {
                      hapticLight();
                      setMenuOpen(false);
                      props.onOpenEqualizer();
                    }}
                  >
                    <Sliders size={18} /> Equalizer
                  </button>
                  <button
                    type="button"
                    className="fp-sheet-item"
                    onClick={() => {
                      hapticLight();
                      setShowSleepPicker(true);
                    }}
                  >
                    <Moon size={18} /> Sleep Timer
                    {sleepTimerLabel && <span className="badge ok" style={{ marginLeft: 'auto' }}>{sleepTimerLabel}</span>}
                  </button>
                  <button
                    type="button"
                    className="fp-sheet-item"
                    onClick={() => {
                      hapticLight();
                      setShowInfo(true);
                    }}
                  >
                    <Info size={18} /> Song Info
                  </button>
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}
    </section>
  );
}
