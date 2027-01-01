import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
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
  SlidersHorizontal,
  Star,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { LyricsResponse, PlayerStyle, Track } from '@have-n/shared';
import type { AudioFrameStats } from '../lib/audioEngine';
import type { ArtworkPalette } from '../lib/colorSync';
import { cleanArtistLabel, cleanSongTitle } from '../lib/format';
import { hapticLight, hapticMedium } from '../lib/haptics';
import { formatTime } from '../lib/storage';
import { LyricsPanel } from './LyricsPanel';
import { NeonProgressLine } from './NeonProgressLine';

interface Props {
  styleMode?: PlayerStyle;
  liteMode?: boolean;
  playingFromLabel?: string;
  track: Track | null;
  queue: Track[];
  queueIndex: number;
  isPlaying: boolean;
  isLoading?: boolean;
  currentTime: number;
  durationSec?: number;
  volume: number;
  isFav: boolean;
  shuffle: boolean;
  repeat: boolean;
  autoplayRadio: boolean;
  autoMixActive?: boolean;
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
    styleMode = 'classic-glow',
    liteMode = false,
    track,
    queue,
    queueIndex,
    isPlaying,
    isLoading = false,
    currentTime,
    volume,
    isFav,
    shuffle,
    repeat,
    autoplayRadio,
    autoMixActive = false,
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

  // Drag / Swipe state for Stack Player & Carousel
  const [dragX, setDragX] = useState(0);
  const [isDraggingCard, setIsDraggingCard] = useState(false);
  const [exitDir, setExitDir] = useState<'left' | 'right' | null>(null);
  const pointerStartXRef = useRef<number | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const draggingProgressRef = useRef(false);

  const duration = Math.max(1, props.durationSec || track?.duration || 1);
  const pct = Math.max(0, Math.min(100, (currentTime / duration) * 100));
  const remaining = Math.max(0, duration - currentTime);

  const prevTrack = queue.length > 1 ? queue[(queueIndex - 1 + queue.length) % queue.length] : null;
  const nextTrack = queue.length > 1 ? queue[(queueIndex + 1) % queue.length] : null;
  const upcomingStack =
    queue.length > 1
      ? [1, 2, 3]
          .filter((offset) => offset < queue.length)
          .map((offset) => ({
            offset,
            track: queue[(queueIndex + offset) % queue.length],
          }))
          .reverse()
      : [];

  const allowMotion = beatSyncEnabled && !liteMode;
  const artScale = allowMotion && isPlaying ? 1 + Math.min(0.038, audioStats.bass * 0.042) : 1;
  const glowPrimary = palette?.primary || '#7dd3fc';
  const glowSecondary = palette?.secondary || '#6366f1';
  const isImmersiveStyle = styleMode === 'immersive-full-bleed';

  const displayTitle = track ? cleanSongTitle(track.title) : '';
  const displayArtist = track ? cleanArtistLabel(track.artist) : '';

  const useNeonProgress =
    styleMode === 'stack' ||
    styleMode === 'immersive-full-bleed' ||
    styleMode === 'spinning-vinyl' ||
    styleMode === 'minimal-card' ||
    styleMode === 'lyric-focus';

  const seekFromClientX = (clientX: number) => {
    const el = progressBarRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    props.onSeek(ratio * duration);
  };

  const triggerSwipeAction = (dir: 'left' | 'right') => {
    setExitDir(dir);
    setIsDraggingCard(false);
    hapticMedium();
    window.setTimeout(() => {
      if (dir === 'left') props.onNext();
      else props.onPrev();
      setExitDir(null);
      setDragX(0);
    }, 180);
  };

  const handleCardPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stagePanel !== 'art' || queue.length < 2) return;
    pointerStartXRef.current = e.clientX;
    setIsDraggingCard(true);
    setExitDir(null);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handleCardPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerStartXRef.current === null || !isDraggingCard) return;
    setDragX(e.clientX - pointerStartXRef.current);
  };

  const handleCardPointerUp = () => {
    if (pointerStartXRef.current === null) return;
    const dx = dragX;
    pointerStartXRef.current = null;
    if (dx < -78) {
      triggerSwipeAction('left');
    } else if (dx > 78) {
      triggerSwipeAction('right');
    } else {
      setIsDraggingCard(false);
      setDragX(0);
    }
  };

  const handleShare = async () => {
    if (!track) return;
    const shareText = `${displayTitle} — ${displayArtist}`;
    const shareUrl = track.externalUrl || window.location.origin;
    try {
      if (navigator.share) {
        await navigator.share({ title: displayTitle, text: shareText, url: shareUrl });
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

  const renderArtworkStage = () => {
    // 1. STACK PLAYER & IMMERSIVE (3D Depth + Swipe Left/Right to Change Song)
    if (styleMode === 'stack' || styleMode === 'immersive-full-bleed') {
      const topTransform =
        exitDir === 'left'
          ? 'translate3d(-128%, -12px, 0) rotate(-14deg) scale(0.92)'
          : exitDir === 'right'
            ? 'translate3d(128%, -12px, 0) rotate(14deg) scale(0.92)'
            : `translate3d(${dragX}px, ${Math.abs(dragX) * -0.04}px, 0) rotate(${(dragX * 0.045).toFixed(2)}deg) scale(${artScale.toFixed(4)})`;

      return (
        <div className="fp-stack3d-wrap">
          {upcomingStack.map(({ offset, track: st }) => (
            <div
              key={`${st.id}-bg-${offset}`}
              className="fp-stack3d-back"
              style={{
                zIndex: 10 - offset,
                transform: `translate3d(${offset * 14}px, ${offset * 16}px, 0) scale(${(1 - offset * 0.075).toFixed(3)}) rotate(${(offset * 3.1).toFixed(2)}deg)`,
                opacity: Math.max(0.22, 0.72 - offset * 0.18),
                filter: liteMode ? 'none' : `blur(${offset * 1.4}px)`,
              }}
            >
              <img src={st.artworkUrl} alt="" draggable={false} />
            </div>
          ))}

          <div
            className={`fp-stack3d-front ${isDraggingCard ? 'dragging' : ''}`}
            style={{
              zIndex: 20,
              transform: topTransform,
              opacity: exitDir ? 0.12 : 1,
            }}
            onPointerDown={handleCardPointerDown}
            onPointerMove={handleCardPointerMove}
            onPointerUp={handleCardPointerUp}
            onPointerCancel={handleCardPointerUp}
          >
            <img src={track.artworkUrl} alt={displayTitle} draggable={false} />
            <div className="fp-stack3d-gloss" />
            {Math.abs(dragX) > 22 && (
              <span className={`fp-swipe-badge ${dragX < 0 ? 'next' : 'prev'}`}>
                {dragX < 0 ? 'Next →' : '← Previous'}
              </span>
            )}
          </div>
          <span className="fp-stack-hint">Swipe left for next · right for previous</span>
        </div>
      );
    }

    // 2. SPINNING VINYL + 3D DEPTH STACK & SWIPE GESTURES (Spins only while playing, pauses in place)
    if (styleMode === 'spinning-vinyl') {
      const topTransform =
        exitDir === 'left'
          ? 'translate3d(-128%, -10px, 0) rotate(-18deg) scale(0.9)'
          : exitDir === 'right'
            ? 'translate3d(128%, -10px, 0) rotate(18deg) scale(0.9)'
            : `translate3d(${dragX}px, ${Math.abs(dragX) * -0.04}px, 0) rotate(${(dragX * 0.05).toFixed(2)}deg) scale(${artScale.toFixed(4)})`;

      return (
        <div className="fp-vinyl-stage fp-vinyl-stack-stage">
          {upcomingStack.map(({ offset, track: st }) => (
            <div
              key={`${st.id}-vbg-${offset}`}
              className="fp-vinyl-back-card"
              style={{
                zIndex: 10 - offset,
                transform: `translate3d(${offset * 18}px, ${offset * 12}px, 0) scale(${(1 - offset * 0.09).toFixed(3)})`,
                opacity: Math.max(0.22, 0.65 - offset * 0.16),
                filter: liteMode ? 'none' : `blur(${offset * 1.6}px)`,
              }}
            >
              <div className="fp-vinyl-grooves" />
              <img src={st.artworkUrl} alt="" className="fp-vinyl-label" draggable={false} />
              <div className="fp-vinyl-spindle" />
            </div>
          ))}

          <div
            className={`fp-vinyl-swipe-front ${isDraggingCard ? 'dragging' : ''}`}
            style={{
              zIndex: 20,
              transform: topTransform,
              opacity: exitDir ? 0.14 : 1,
            }}
            onPointerDown={handleCardPointerDown}
            onPointerMove={handleCardPointerMove}
            onPointerUp={handleCardPointerUp}
            onPointerCancel={handleCardPointerUp}
          >
            {!liteMode && (
              <div
                className="fp-vinyl-glow"
                style={{
                  background: `radial-gradient(circle, ${glowPrimary}44 0%, transparent 66%)`,
                  transform: `scale(${(1 + (allowMotion && isPlaying ? audioStats.bass * 0.16 : 0)).toFixed(3)})`,
                }}
              />
            )}
            <div
              key={track.id}
              className="fp-vinyl-disc"
              style={{ animationPlayState: isPlaying ? 'running' : 'paused' }}
            >
              <div className="fp-vinyl-grooves" />
              <img src={track.artworkUrl} alt={displayTitle} className="fp-vinyl-label" draggable={false} />
              <div className="fp-vinyl-spindle" />
            </div>
            {Math.abs(dragX) > 22 && (
              <span className={`fp-swipe-badge ${dragX < 0 ? 'next' : 'prev'}`}>
                {dragX < 0 ? 'Next →' : '← Previous'}
              </span>
            )}
          </div>
          <span className="fp-stack-hint">Swipe disc left/right to change song</span>
        </div>
      );
    }

    // 3. MINIMAL CARD (Compact, sharp centered album card)
    if (styleMode === 'minimal-card') {
      return (
        <div className="fp-minimal-stage" key={track.id}>
          <div
            className="fp-minimal-card"
            style={{ transform: `translateZ(0) scale(${artScale.toFixed(4)})` }}
          >
            <img src={track.artworkUrl} alt={displayTitle} draggable={false} />
          </div>
        </div>
      );
    }

    // 4. LYRIC FOCUS (Lyrics take center stage right away)
    if (styleMode === 'lyric-focus') {
      return (
        <div className="fp-overlay-panel">
          <LyricsPanel
            lyrics={lyrics}
            currentTime={currentTime}
            lyricScale={lyricScale * 1.12}
            onSeek={props.onSeek}
          />
        </div>
      );
    }

    // 5. CLASSIC GLASS (Reference artwork carousel with peek edges & swipe)
    return (
      <div className="fp-carousel" key={track.id}>
        {prevTrack && (
          <button
            type="button"
            className="fp-peek-card left"
            onClick={() => {
              hapticMedium();
              props.onPrev();
            }}
            aria-label={`Previous: ${cleanSongTitle(prevTrack.title)}`}
          >
            <img src={prevTrack.artworkUrl} alt="" />
          </button>
        )}

        <div
          className="fp-main-art-wrap"
          style={{
            transform: exitDir
              ? `translate3d(${exitDir === 'left' ? '-115%' : '115%'}, 0, 0) scale(0.92)`
              : `translate3d(${dragX}px, 0, 0) scale(${artScale.toFixed(4)})`,
            transition: isDraggingCard ? 'none' : 'transform 0.28s cubic-bezier(0.22, 1, 0.36, 1)',
          }}
          onPointerDown={handleCardPointerDown}
          onPointerMove={handleCardPointerMove}
          onPointerUp={handleCardPointerUp}
          onPointerCancel={handleCardPointerUp}
        >
          <img src={track.artworkUrl} alt={displayTitle} className="fp-main-art" draggable={false} />
        </div>

        {nextTrack && (
          <button
            type="button"
            className="fp-peek-card right"
            onClick={() => {
              hapticMedium();
              props.onNext();
            }}
            aria-label={`Next: ${cleanSongTitle(nextTrack.title)}`}
          >
            <img src={nextTrack.artworkUrl} alt="" />
          </button>
        )}
      </div>
    );
  };

  return (
    <section
      className={`fp-single-screen style-${styleMode} ${isImmersiveStyle ? 'is-immersive' : 'is-transparent'} ${liteMode ? 'is-lite' : ''}`}
      style={{
        ['--fp-c1' as string]: glowPrimary,
        ['--fp-c2' as string]: glowSecondary,
        ['--lyrics-accent' as string]: glowPrimary,
      }}
      aria-label="Fullscreen Player"
    >
      {/* Heavy accent-tinted dynamic album backdrop ONLY in Immersive mode.
          Classic, Spinning Vinyl, Stack, Minimal Card & Lyric Focus stay clean transparent frosted glass
          so the user's wallpaper or theme surface shows cleanly through. */}
      {isImmersiveStyle ? (
        <>
          <div
            className="fp-ambient-backdrop"
            style={{
              backgroundImage: liteMode
                ? `linear-gradient(160deg, ${glowPrimary}22 0%, #090b12 65%)`
                : `radial-gradient(circle at 24% 22%, ${glowPrimary}aa 0%, transparent 56%), radial-gradient(circle at 76% 78%, ${glowSecondary}99 0%, transparent 60%), url(${track.artworkUrl})`,
              transform:
                allowMotion && isPlaying
                  ? `translateZ(0) scale(${(1.12 + audioStats.bass * 0.055).toFixed(4)})`
                  : 'translateZ(0) scale(1.08)',
            }}
          />
          <div
            className="fp-bg-scrim"
            style={
              !liteMode
                ? { background: 'linear-gradient(180deg, rgba(6,9,18,0.28) 0%, rgba(6,9,18,0.46) 55%, rgba(6,9,18,0.76) 100%)' }
                : undefined
            }
          />
        </>
      ) : (
        <div className="fp-pure-glass-backdrop" aria-hidden="true" />
      )}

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

        {/* CENTER STAGE: Active Style Artwork OR In-Place Lyrics / Queue */}
        <div className="fp-stage-slot">
          {stagePanel === 'art' && renderArtworkStage()}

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
                  {autoMixActive && autoplayRadio && (
                    <span className="badge ok" style={{ fontSize: '0.62rem', padding: '2px 7px' }}>
                      Auto Mix
                    </span>
                  )}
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
                      <img src={t.artworkUrl} alt={cleanSongTitle(t.title)} />
                      <div
                        className="fp-queue-meta"
                        onClick={() => {
                          hapticLight();
                          props.onJumpToIndex(idx);
                        }}
                      >
                        <strong>{cleanSongTitle(t.title)}</strong>
                        <span>{cleanArtistLabel(t.artist)}</span>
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

        {/* BOTTOM CONTROLS CLUSTER */}
        <div className="fp-controls-cluster">
          {/* Title Row: Clean Song Name + Muted Artist | Star Favorite + Three Dots */}
          <div className="fp-title-row">
            <div className="fp-title-meta">
              <h1 className="fp-song-title">{displayTitle}</h1>
              <p className="fp-song-artist">{displayArtist}</p>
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
                <Star size={18} fill={isFav ? '#ffffff' : 'none'} color="#ffffff" />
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

          {/* Progress Bar: Neon glowing bar on Stack/Vinyl/Minimal/Lyric, clean white pill on Classic */}
          {useNeonProgress ? (
            <div className="fp-neon-wrap">
              <NeonProgressLine currentTime={currentTime} duration={duration} onSeek={props.onSeek} />
            </div>
          ) : (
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
                  draggingProgressRef.current = true;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  seekFromClientX(e.clientX);
                }}
                onPointerMove={(e) => {
                  if (draggingProgressRef.current) seekFromClientX(e.clientX);
                }}
                onPointerUp={() => {
                  draggingProgressRef.current = false;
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
          )}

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
              className={`fp-transport-btn play ${isLoading ? 'is-loading' : ''}`}
              aria-busy={isLoading}
              onClick={() => {
                hapticMedium();
                props.onTogglePlay();
              }}
              aria-label={isLoading ? 'Loading track' : isPlaying ? 'Pause' : 'Play'}
            >
              {isLoading ? (
                <Loader2 size={40} className="spin-icon" />
              ) : isPlaying ? (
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
              className="fp-bottom-icon"
              onClick={() => {
                hapticLight();
                props.onOpenDevices();
              }}
              aria-label="Appearance & Settings"
              title="Appearance & Settings"
            >
              <SlidersHorizontal size={20} />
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

      {/* ••• Three-Dots Frosted Bottom Sheet / Popover (Full raw metadata inside Song Info!) */}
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
                <img src={track.artworkUrl} alt={displayTitle} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <strong>{displayTitle}</strong>
                  <span>{displayArtist}</span>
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
                  <div>
                    <span>Full Title</span>
                    <strong style={{ textAlign: 'right', maxWidth: '64%' }}>{track.title}</strong>
                  </div>
                  <div>
                    <span>Artists / Credits</span>
                    <strong style={{ textAlign: 'right', maxWidth: '64%' }}>{track.artist}</strong>
                  </div>
                  <div>
                    <span>Album / Movie</span>
                    <strong style={{ textAlign: 'right', maxWidth: '64%' }}>{track.album || 'Single'}</strong>
                  </div>
                  {track.year && (
                    <div>
                      <span>Release Year</span>
                      <strong>{track.year}</strong>
                    </div>
                  )}
                  <div>
                    <span>Source / Quality</span>
                    <strong>{track.source.toUpperCase()} · 320 kbps</strong>
                  </div>
                  <div>
                    <span>Duration</span>
                    <strong>{formatTime(duration)}</strong>
                  </div>
                  <div>
                    <span>Track ID</span>
                    <strong style={{ fontFamily: 'var(--font-mono)', fontSize: '0.72rem' }}>{track.id}</strong>
                  </div>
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
                    {sleepTimerLabel && (
                      <span className="badge ok" style={{ marginLeft: 'auto' }}>
                        {sleepTimerLabel}
                      </span>
                    )}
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
