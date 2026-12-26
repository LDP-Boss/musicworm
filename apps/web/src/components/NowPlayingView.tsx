import {
  Heart,
  ListPlus,
  Palette,
  Pause,
  Play,
  Radio,
  Repeat,
  Shuffle,
  SkipBack,
  SkipForward,
  Users,
} from 'lucide-react';
import type { LyricsResponse, PlayerStyle, Track } from '@have-n/shared';
import type { AudioFrameStats } from '../lib/audioEngine';
import { LyricsPanel } from './LyricsPanel';
import { NeonProgressLine } from './NeonProgressLine';

interface Props {
  styleMode: PlayerStyle;
  track: Track;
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
  roomCode: string | null;
  participantCount: number;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onToggleFavorite: () => void;
  onToggleShuffle: () => void;
  onToggleRepeat: () => void;
  onToggleAutoplay: () => void;
  onOpenPlaylistPopover: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onOpenAppearance: () => void;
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

  const artScale = beatSyncEnabled ? 1 + audioStats.bass * 0.045 : 1;
  const glowScale = beatSyncEnabled ? 1 + audioStats.bass * 0.25 : 1;

  const ControlsRow = (
    <div className="np-controls-block">
      <NeonProgressLine
        currentTime={currentTime}
        duration={track.duration || 200}
        onSeek={props.onSeek}
      />
      <div className="np-transport">
        <button
          type="button"
          className={`icon-btn ${isFav ? 'active' : ''}`}
          onClick={props.onToggleFavorite}
          aria-label="Favorite"
        >
          <Heart size={17} fill={isFav ? '#fb7185' : 'none'} color={isFav ? '#fb7185' : 'currentColor'} />
        </button>
        <button
          type="button"
          className={`icon-btn ${shuffle ? 'active' : ''}`}
          onClick={props.onToggleShuffle}
          aria-label="Shuffle"
        >
          <Shuffle size={16} />
        </button>
        <button type="button" className="icon-btn" onClick={props.onPrev} aria-label="Previous">
          <SkipBack size={20} />
        </button>
        <button
          type="button"
          className="play-btn large"
          onClick={props.onTogglePlay}
          aria-label={isPlaying ? 'Pause' : 'Play'}
        >
          {isPlaying ? (
            <Pause size={26} fill="currentColor" />
          ) : (
            <Play size={26} fill="currentColor" style={{ marginLeft: 3 }} />
          )}
        </button>
        <button type="button" className="icon-btn" onClick={props.onNext} aria-label="Next">
          <SkipForward size={20} />
        </button>
        <button
          type="button"
          className={`icon-btn ${repeat ? 'active' : ''}`}
          onClick={props.onToggleRepeat}
          aria-label="Repeat"
        >
          <Repeat size={16} />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={props.onOpenPlaylistPopover}
          aria-label="Add to Playlist"
        >
          <ListPlus size={17} />
        </button>
      </div>
    </div>
  );

  const StyleBadge = (
    <div className="np-topbar">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span className="badge">{track.source.toUpperCase()}</span>
        {autoplayRadio && (
          <button
            type="button"
            className="chip active"
            style={{ padding: '4px 10px', display: 'inline-flex', alignItems: 'center', gap: 4 }}
            onClick={props.onToggleAutoplay}
          >
            <Radio size={12} /> Autoplay Radio
          </button>
        )}
        {roomCode && (
          <span className="room-live-inline">
            <Users size={12} /> {roomCode} · {participantCount}
          </span>
        )}
      </div>
      <button
        type="button"
        className="chip"
        style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
        onClick={props.onOpenAppearance}
      >
        <Palette size={12} /> Style: {STYLE_LABELS[styleMode]}
      </button>
    </div>
  );

  // 1. SPINNING VINYL
  if (styleMode === 'spinning-vinyl') {
    return (
      <section className="np-shell np-vinyl-layout">
        {StyleBadge}
        <div className="np-vinyl-grid">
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

          <div className="np-info-col">
            <h1 className="track-title" style={{ textAlign: 'left' }}>{track.title}</h1>
            <p className="track-artist" style={{ textAlign: 'left' }}>{track.artist}</p>
            <div className="track-submeta" style={{ justifyContent: 'flex-start' }}>
              <span>{track.album}</span>
              {track.language && <span>· {track.language}</span>}
              {track.bpm && <span>· {track.bpm} BPM</span>}
            </div>
            {ControlsRow}
            <div style={{ marginTop: 14, width: '100%' }}>
              <LyricsPanel lyrics={lyrics} currentTime={currentTime} lyricScale={lyricScale * 0.92} onSeek={props.onSeek} />
            </div>
          </div>
        </div>
      </section>
    );
  }

  // 2. LYRIC FOCUS
  if (styleMode === 'lyric-focus') {
    return (
      <section className="np-shell np-lyric-focus-layout">
        {StyleBadge}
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
        <div className="lyric-focus-stage">
          <LyricsPanel
            lyrics={lyrics}
            currentTime={currentTime}
            lyricScale={lyricScale * 1.24}
            onSeek={props.onSeek}
          />
        </div>
        {ControlsRow}
      </section>
    );
  }

  // 3. MINIMAL CARD (horizontal glass card + live waveform)
  if (styleMode === 'minimal-card') {
    return (
      <section className="np-shell np-minimal-layout">
        {StyleBadge}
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
                <span
                  key={i}
                  className="waveform-bar"
                  style={{ height: `${Math.max(10, val * 100)}%` }}
                />
              ))}
            </div>

            {ControlsRow}
          </div>
        </div>
      </section>
    );
  }

  // 4. IMMERSIVE FULL-BLEED
  if (styleMode === 'immersive-full-bleed') {
    return (
      <section className="np-shell np-bleed-layout">
        <div
          className="bleed-bg-image"
          style={{
            backgroundImage: `url(${track.artworkUrl})`,
            transform: `scale(${(1.06 + (beatSyncEnabled ? audioStats.bass * 0.05 : 0)).toFixed(4)})`,
          }}
        />
        <div className="bleed-scrim" />
        <div className="bleed-foreground">
          {StyleBadge}
          <div className="bleed-grid">
            <div className="bleed-meta-col">
              <div className="bleed-mini-cover">
                <img src={track.artworkUrl} alt={track.title} />
              </div>
              <h1 className="track-title" style={{ textAlign: 'left', color: '#fff' }}>{track.title}</h1>
              <p className="track-artist" style={{ textAlign: 'left', color: 'rgba(255,255,255,0.82)' }}>
                {track.artist} · {track.album}
              </p>
              {ControlsRow}
            </div>
            <LyricsPanel lyrics={lyrics} currentTime={currentTime} lyricScale={lyricScale} onSeek={props.onSeek} />
          </div>
        </div>
      </section>
    );
  }

  // 5. CLASSIC GLOW (default)
  return (
    <section className="np-shell">
      {StyleBadge}
      <div className="now-playing-stage">
        <div className="art-column">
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
        <LyricsPanel lyrics={lyrics} currentTime={currentTime} lyricScale={lyricScale} onSeek={props.onSeek} />
      </div>
    </section>
  );
}
