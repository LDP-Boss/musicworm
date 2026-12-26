import { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Captions,
  CheckCircle2,
  Compass,
  Disc3,
  Download,
  Heart,
  ListMusic,
  ListPlus,
  Loader2,
  Palette,
  Pause,
  Play,
  Radio,
  Repeat,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
  Users,
  X,
} from 'lucide-react';
import type { LyricsResponse, PlayerStyle, Track } from '@have-n/shared';
import type { AudioFrameStats } from '../lib/audioEngine';
import type { ArtworkPalette } from '../lib/colorSync';
import { hapticLight, hapticMedium } from '../lib/haptics';
import { formatTime } from '../lib/storage';
import { LyricsPanel } from './LyricsPanel';
import { NeonProgressLine } from './NeonProgressLine';

interface Props {
  styleMode: PlayerStyle;
  track: Track | null;
  queue: Track[];
  queueIndex: number;
  isPlaying: boolean;
  currentTime: number;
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
  onToggleStyleQuick?: () => void;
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
  onOpenAppearance: () => void;
  onGoHome: () => void;
  onGoSearch: () => void;
}

const STYLE_LABELS: Record<PlayerStyle, string> = {
  'classic-glow': 'Classic Glow',
  'spinning-vinyl': 'Spinning Vinyl',
  'lyric-focus': 'Lyric Focus',
  'minimal-card': 'Minimal Card',
  'immersive-full-bleed': 'Immersive Full-Bleed',
};

export function NowPlayingView(props: Props) {
  const {
    styleMode,
    track,
    queue,
    queueIndex,
    isPlaying,
    currentTime,
    isFav,
    shuffle,
    repeat,
    autoplayRadio,
    lyrics,
    lyricScale,
    beatSyncEnabled,
    audioStats,
    roomCode,
    participantCount,
  } = props;

  // Captions toggle: OFF (default) = single-line synced lyric above controls; ON = full multi-line synced lyrics
  const [captionsExpanded, setCaptionsExpanded] = useState(false);
  // Integrated in-player Queue drawer/panel
  const [queueOpen, setQueueOpen] = useState(false);

  const artScale = beatSyncEnabled ? 1 + audioStats.bass * 0.045 : 1;
  const glowScale = beatSyncEnabled ? 1 + audioStats.bass * 0.25 : 1;

  const activeLyric = useMemo(() => {
    if (!lyrics?.lines?.length) return null;
    let current = lyrics.lines[0];
    for (let i = 0; i < lyrics.lines.length; i++) {
      if (lyrics.lines[i].time <= currentTime + 0.25) current = lyrics.lines[i];
      else break;
    }
    return current;
  }, [lyrics, currentTime]);

  if (!track) {
    return (
      <section className="np-shell">
        <div className="panel-card empty-state-card" style={{ minHeight: '56vh', justifyContent: 'center', flexDirection: 'column', textAlign: 'center', gap: 14 }}>
          <Disc3 size={48} color="var(--bg-accent)" />
          <div>
            <h2 style={{ margin: '0 0 6px', fontFamily: 'var(--font-display)' }}>Nothing Playing Yet</h2>
            <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.9rem' }}>
              Choose a song from Home or Search to launch the fullscreen player.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="pill-btn accent"
              onClick={() => {
                hapticLight();
                props.onGoHome();
              }}
            >
              <Compass size={15} /> Go to Home
            </button>
            <button
              type="button"
              className="pill-btn"
              onClick={() => {
                hapticLight();
                props.onGoSearch();
              }}
            >
              <Search size={15} /> Search Music
            </button>
          </div>
        </div>
      </section>
    );
  }

  const SingleLineCaption = !captionsExpanded ? (
    <button
      type="button"
      className="single-line-caption"
      onClick={() => setCaptionsExpanded(true)}
      title="Tap to expand full synced lyrics"
    >
      <Captions size={14} className="caption-icon" />
      <span>{activeLyric?.text || `♪ ${track.title} — ${track.artist}`}</span>
    </button>
  ) : null;

  const ControlsRow = (
    <div className="np-controls-block">
      {SingleLineCaption}
      <NeonProgressLine
        currentTime={currentTime}
        duration={track.duration || 200}
        onSeek={props.onSeek}
      />
      {/* Primary Transport Row */}
      <div className="np-transport-primary">
        <button
          type="button"
          className="icon-btn"
          onClick={() => {
            hapticMedium();
            props.onPrev();
          }}
          aria-label="Previous"
          title="Previous"
        >
          <SkipBack size={20} />
        </button>
        <button
          type="button"
          className="play-btn large"
          onClick={() => {
            hapticMedium();
            props.onTogglePlay();
          }}
          aria-label={isPlaying ? 'Pause' : 'Play'}
          title={isPlaying ? 'Pause' : 'Play'}
        >
          {isPlaying ? (
            <Pause size={26} fill="currentColor" />
          ) : (
            <Play size={26} fill="currentColor" style={{ marginLeft: 3 }} />
          )}
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => {
            hapticMedium();
            props.onNext();
          }}
          aria-label="Next"
          title="Next"
        >
          <SkipForward size={20} />
        </button>
      </div>

      {/* Balanced Secondary Actions Row */}
      <div className="np-secondary-controls">
        <button
          type="button"
          className={`icon-btn ${isFav ? 'active' : ''}`}
          onClick={() => {
            hapticMedium();
            props.onToggleFavorite();
          }}
          aria-label="Favorite"
          title="Favorite"
        >
          <Heart size={16} fill={isFav ? '#fb7185' : 'none'} color={isFav ? '#fb7185' : 'currentColor'} />
        </button>
        <button
          type="button"
          className={`icon-btn ${props.isDownloaded || props.downloadStatus === 'done' ? 'active' : ''}`}
          onClick={() => props.onDownloadTrack(track)}
          disabled={props.downloadStatus === 'loading'}
          aria-label={props.isDownloaded ? 'Already downloaded' : 'Download track'}
          title={
            props.downloadStatus === 'loading'
              ? 'Downloading...'
              : props.isDownloaded || props.downloadStatus === 'done'
                ? 'Downloaded'
                : 'Download'
          }
        >
          {props.downloadStatus === 'loading' ? (
            <Loader2 size={16} className="spin-icon" />
          ) : props.isDownloaded || props.downloadStatus === 'done' ? (
            <CheckCircle2 size={16} color="#34d399" />
          ) : (
            <Download size={16} />
          )}
        </button>
        <button
          type="button"
          className={`icon-btn ${captionsExpanded ? 'active' : ''}`}
          onClick={() => {
            hapticLight();
            setCaptionsExpanded((v) => !v);
          }}
          aria-label={captionsExpanded ? 'Collapse lyrics' : 'Expand full synced lyrics'}
          aria-pressed={captionsExpanded}
          title={captionsExpanded ? 'Captions: Full Lyrics (ON)' : 'Captions: Single Line (OFF)'}
        >
          <Captions size={16} />
        </button>
        <button
          type="button"
          className={`icon-btn ${queueOpen ? 'active' : ''}`}
          onClick={() => {
            hapticLight();
            setQueueOpen((v) => !v);
          }}
          aria-label="Toggle Queue"
          aria-expanded={queueOpen}
          title="Queue"
        >
          <ListMusic size={16} />
        </button>
        <button
          type="button"
          className={`icon-btn ${shuffle ? 'active' : ''}`}
          onClick={() => {
            hapticLight();
            props.onToggleShuffle();
          }}
          aria-label="Shuffle"
          title="Shuffle"
        >
          <Shuffle size={15} />
        </button>
        <button
          type="button"
          className={`icon-btn ${repeat ? 'active' : ''}`}
          onClick={() => {
            hapticLight();
            props.onToggleRepeat();
          }}
          aria-label="Repeat"
          title="Repeat"
        >
          <Repeat size={15} />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={props.onOpenPlaylistPopover}
          aria-label="Add to Playlist"
          title="Add to Playlist"
        >
          <ListPlus size={16} />
        </button>
      </div>
    </div>
  );

  const TopBar = (
    <div className="np-topbar">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span className="badge">{track.source.toUpperCase()}</span>
        {autoplayRadio && (
          <button
            type="button"
            className="chip active"
            style={{ padding: '4px 10px' }}
            onClick={props.onToggleAutoplay}
          >
            <Radio size={12} /> Radio
          </button>
        )}
        {roomCode && (
          <span className="room-live-inline">
            <Users size={12} /> {roomCode} · {participantCount}
          </span>
        )}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
        <button
          type="button"
          className={`chip ${captionsExpanded ? 'active' : ''}`}
          onClick={() => setCaptionsExpanded((v) => !v)}
        >
          <Captions size={12} /> CC {captionsExpanded ? 'ON' : 'OFF'}
        </button>
        <button
          type="button"
          className={`chip ${queueOpen ? 'active' : ''}`}
          onClick={() => setQueueOpen((v) => !v)}
        >
          <ListMusic size={12} /> Queue ({queue.length})
        </button>
        <button type="button" className="chip" onClick={props.onToggleStyleQuick || props.onOpenAppearance} title="Switch Classic Glass / Immersive">
          <Palette size={12} /> {styleMode === 'immersive-full-bleed' ? 'Immersive' : 'Classic Glass'}
        </button>
      </div>
    </div>
  );

  const QueuePanel = queueOpen ? (
    <aside className="np-queue-panel" aria-label="Up Next Queue">
      <div className="np-queue-header">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
          <ListMusic size={15} /> Up Next ({queue.length})
        </span>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <button
            type="button"
            className={`chip ${autoplayRadio ? 'active' : ''}`}
            onClick={props.onToggleAutoplay}
            style={{ padding: '4px 9px' }}
          >
            <Radio size={11} /> {autoplayRadio ? 'Auto' : 'Off'}
          </button>
          <button type="button" className="chip" onClick={props.onRefillRadio} style={{ padding: '4px 9px' }}>
            Refill
          </button>
          <button
            type="button"
            className="icon-btn"
            style={{ width: 28, height: 28 }}
            onClick={() => setQueueOpen(false)}
            aria-label="Close Queue"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      <div className="np-queue-list">
        {queue.map((t, idx) => {
          const isCurrent = idx === queueIndex;
          return (
            <div key={`${t.id}-${idx}`} className={`track-row ${isCurrent ? 'current-row' : ''}`}>
              <span className="queue-num">{idx + 1}</span>
              <img src={t.artworkUrl} alt={t.title} />
              <div
                className="track-row-info"
                onClick={() => props.onJumpToIndex(idx)}
                style={{ cursor: 'pointer' }}
              >
                <strong>
                  {t.title} {isCurrent && <span className="badge">Now</span>}
                </strong>
                <span>{t.artist}</span>
              </div>
              <span className="track-dur">{formatTime(t.duration)}</span>
              <button
                type="button"
                className="icon-btn"
                style={{ width: 26, height: 26 }}
                disabled={idx === 0}
                onClick={() => props.onMoveQueueItem(idx, idx - 1)}
                title="Move up"
              >
                <ArrowUp size={12} />
              </button>
              <button
                type="button"
                className="icon-btn"
                style={{ width: 26, height: 26 }}
                disabled={idx === queue.length - 1}
                onClick={() => props.onMoveQueueItem(idx, idx + 1)}
                title="Move down"
              >
                <ArrowDown size={12} />
              </button>
              {!isCurrent && (
                <button
                  type="button"
                  className="icon-btn"
                  style={{ width: 26, height: 26 }}
                  onClick={() => props.onRemoveQueueItem(idx)}
                  title="Remove"
                >
                  <X size={12} />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </aside>
  ) : null;

  // 1. SPINNING VINYL
  if (styleMode === 'spinning-vinyl') {
    return (
      <section className="np-shell np-vinyl-layout">
        {TopBar}
        <div className={captionsExpanded ? 'np-vinyl-grid' : 'np-centered-wrap'}>
          <div className="vinyl-stage">
            <div
              className="art-glow"
              style={{ transform: `scale(${glowScale.toFixed(3)})`, opacity: 0.45 + audioStats.bass * 0.45 }}
            />
            <div className={`vinyl-disc ${isPlaying ? 'spinning' : ''}`}>
              <div className="vinyl-grooves" />
              <img className="vinyl-label-art" src={track.artworkUrl} alt={track.title} />
              <div className="vinyl-hole" />
            </div>
            <div className={`vinyl-tonearm ${isPlaying ? 'engaged' : ''}`} aria-hidden="true">
              <div className="tonearm-base" />
              <div className="tonearm-shaft" />
              <div className="tonearm-head" />
            </div>
          </div>

          <div className="np-info-col" style={!captionsExpanded ? { width: 'min(100%, 560px)', alignItems: 'center' } : undefined}>
            <h1 className="track-title" style={{ textAlign: captionsExpanded ? 'left' : 'center' }}>
              {track.title}
            </h1>
            <p className="track-artist" style={{ textAlign: captionsExpanded ? 'left' : 'center' }}>
              {track.artist}
            </p>
            <div className="track-submeta" style={{ justifyContent: captionsExpanded ? 'flex-start' : 'center' }}>
              <span>{track.album}</span>
              {track.language && <span>· {track.language}</span>}
              {track.bpm && <span>· {track.bpm} BPM</span>}
            </div>
            {ControlsRow}
            {captionsExpanded && (
              <div style={{ marginTop: 14, width: '100%' }}>
                <LyricsPanel lyrics={lyrics} currentTime={currentTime} lyricScale={lyricScale * 0.94} onSeek={props.onSeek} />
              </div>
            )}
          </div>
        </div>
        {QueuePanel}
      </section>
    );
  }

  // 2. LYRIC FOCUS
  if (styleMode === 'lyric-focus') {
    return (
      <section className="np-shell np-lyric-focus-layout">
        {TopBar}
        <div className="lyric-focus-header">
          <img
            src={track.artworkUrl}
            alt={track.title}
            className="lyric-focus-art"
            style={{ transform: `scale(${artScale.toFixed(4)})` }}
          />
          <div style={{ minWidth: 0, flex: 1 }}>
            <h1 className="lyric-focus-title">{track.title}</h1>
            <p className="track-artist" style={{ margin: '2px 0 0' }}>{track.artist} · {track.album}</p>
          </div>
        </div>
        {captionsExpanded && (
          <div className="lyric-focus-stage">
            <LyricsPanel
              lyrics={lyrics}
              currentTime={currentTime}
              lyricScale={lyricScale * 1.24}
              onSeek={props.onSeek}
            />
          </div>
        )}
        {ControlsRow}
        {QueuePanel}
      </section>
    );
  }

  // 3. MINIMAL CARD
  if (styleMode === 'minimal-card') {
    return (
      <section className="np-shell np-minimal-layout">
        {TopBar}
        <div className="minimal-glass-card">
          <img
            src={track.artworkUrl}
            alt={track.title}
            className="minimal-card-art"
            style={{ transform: `scale(${artScale.toFixed(4)})` }}
          />
          <div className="minimal-card-body">
            <div>
              <h1 className="track-title" style={{ textAlign: 'left', fontSize: 'clamp(1.4rem, 2.4vw, 2rem)' }}>
                {track.title}
              </h1>
              <p className="track-artist" style={{ textAlign: 'left' }}>{track.artist} · {track.album}</p>
            </div>
            <div className="waveform-bars" aria-hidden="true">
              {audioStats.bars.map((val, i) => (
                <span key={i} className="waveform-bar" style={{ height: `${Math.max(10, val * 100)}%` }} />
              ))}
            </div>
            {ControlsRow}
          </div>
        </div>
        {captionsExpanded && (
          <LyricsPanel lyrics={lyrics} currentTime={currentTime} lyricScale={lyricScale} onSeek={props.onSeek} />
        )}
        {QueuePanel}
      </section>
    );
  }

  // 4. IMMERSIVE FULL-BLEED (Edge-to-edge album color extraction + blurred backdrop)
  if (styleMode === 'immersive-full-bleed') {
    const p1 = props.palette?.primary || '#38bdf8';
    const p2 = props.palette?.secondary || '#6366f1';
    return (
      <section className="np-shell np-bleed-layout">
        <div
          className="bleed-bg-image"
          style={{
            backgroundImage: `radial-gradient(circle at 22% 24%, ${p1}aa 0%, transparent 52%), radial-gradient(circle at 78% 76%, ${p2}aa 0%, transparent 56%), url(${track.artworkUrl})`,
            transform: `translateZ(0) scale(${(1.06 + (beatSyncEnabled ? audioStats.bass * 0.032 : 0)).toFixed(4)})`,
            transition: 'background-image 0.9s ease, transform 0.35s ease-out',
          }}
        />
        <div className="bleed-scrim" />
        <div className="bleed-foreground">
          {TopBar}
          <div className={captionsExpanded ? 'bleed-grid' : 'np-centered-wrap'}>
            <div className="bleed-meta-col" style={!captionsExpanded ? { width: 'min(100%, 540px)', alignItems: 'center', display: 'flex', flexDirection: 'column' } : undefined}>
              <div className="bleed-mini-cover">
                <img src={track.artworkUrl} alt={track.title} />
              </div>
              <h1 className="track-title" style={{ textAlign: captionsExpanded ? 'left' : 'center', color: '#fff' }}>
                {track.title}
              </h1>
              <p className="track-artist" style={{ textAlign: captionsExpanded ? 'left' : 'center', color: 'rgba(255,255,255,0.82)' }}>
                {track.artist} · {track.album}
              </p>
              {ControlsRow}
            </div>
            {captionsExpanded && (
              <LyricsPanel lyrics={lyrics} currentTime={currentTime} lyricScale={lyricScale} onSeek={props.onSeek} />
            )}
          </div>
          {QueuePanel}
        </div>
      </section>
    );
  }

  // 5. CLASSIC GLOW (default)
  return (
    <section className="np-shell">
      {TopBar}
      <div className={captionsExpanded ? 'now-playing-stage' : 'np-centered-wrap'}>
        <div className="art-column" style={!captionsExpanded ? { width: 'min(100%, 560px)' } : undefined}>
          <div className="art-halo-wrap">
            <div
              className="art-glow"
              style={{
                transform: `scale(${glowScale.toFixed(3)})`,
                opacity: 0.55 + audioStats.bass * 0.42,
              }}
            />
            <div className="art-frame" style={{ transform: `scale(${artScale.toFixed(4)})` }}>
              <img src={track.artworkUrl} alt={track.title} />
            </div>
          </div>
          <div className="track-meta-center">
            <h1 className="track-title">{track.title}</h1>
            <p className="track-artist">{track.artist}</p>
            <div className="track-submeta">
              <span>{track.album}</span>
              {track.language && <span>· {track.language}</span>}
              {track.bpm && <span>· {track.bpm} BPM</span>}
            </div>
          </div>
          {ControlsRow}
        </div>
        {captionsExpanded && (
          <LyricsPanel lyrics={lyrics} currentTime={currentTime} lyricScale={lyricScale} onSeek={props.onSeek} />
        )}
      </div>
      {QueuePanel}
    </section>
  );
}
