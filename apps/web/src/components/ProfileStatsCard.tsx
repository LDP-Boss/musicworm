import { createPortal } from 'react-dom';
import { Leaf, Play, Sparkles, X } from 'lucide-react';
import type { Track } from '@have-n/shared';
import { EMPTY_ARTWORK_URL } from '../data/catalog';
import {
  formatListenTime,
  getTopSongs,
  type ListeningStats,
  type SongPlayStat,
  type UserProfile,
} from '../lib/analytics';
import {
  VISUALIZER_STYLE_LABELS,
  VISUALIZER_STYLES,
  type VisualizerStyle,
} from '../hooks/useAudioSpectrum';
import { cleanArtistLabel, cleanSongTitle } from '../lib/format';
import { hapticLight } from '../lib/haptics';

function toTrack(stat: SongPlayStat): Track {
  return {
    id: stat.trackId,
    sourceId: stat.sourceId,
    source: stat.source,
    title: stat.title,
    artist: stat.artist,
    album: 'Top Played',
    duration: stat.duration || 0,
    artworkUrl: stat.artwork || EMPTY_ARTWORK_URL,
    streamUrl: stat.streamUrl,
  };
}

export function ProfileStatsModal({
  open,
  profile,
  stats,
  avatarUrl,
  efficiencyMode = false,
  onToggleEfficiencyMode,
  visualizerStyle = 'bars',
  onSelectVisualizerStyle,
  onClose,
  onPlayTrack,
}: {
  open: boolean;
  profile: UserProfile | null;
  stats: ListeningStats;
  avatarUrl?: string;
  efficiencyMode?: boolean;
  onToggleEfficiencyMode?: () => void;
  visualizerStyle?: VisualizerStyle;
  onSelectVisualizerStyle?: (style: VisualizerStyle) => void;
  onClose: () => void;
  onPlayTrack: (t: Track) => void;
}) {
  if (!open) return null;
  const topSongs = getTopSongs(stats, 5);
  const displayName = profile?.display_name || stats.display_name || 'Listener';

  return createPortal(
    <div
      className="fp-sheet-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Profile Listening Stats"
    >
      <div className="profile-stats-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="fp-sheet-grabber" />

        {/* Header: Avatar + Display Name (no live playback status) */}
        <div className="ps-header">
          <img
            src={avatarUrl || '/icon.png'}
            alt={displayName}
            className="ps-avatar"
          />
          <div style={{ minWidth: 0, flex: 1 }}>
            <h3>{displayName}</h3>
            <span>Personal Listening Stats</span>
          </div>
          <button
            type="button"
            className="icon-btn"
            style={{ width: 32, height: 32 }}
            onClick={onClose}
            aria-label="Close profile stats"
          >
            <X size={16} />
          </button>
        </div>

        {/* 2 Compact Stats Tiles */}
        <div className="stats-summary-grid">
          <div className="stats-tile">
            <strong>{formatListenTime(stats.totalPlaytimeSeconds)}</strong>
            <span>Total Playtime</span>
          </div>
          <div className="stats-tile">
            <strong>{stats.songsCompletedCount}</strong>
            <span>Songs Completed</span>
          </div>
        </div>

        {/* Efficiency Mode Toggle */}
        {onToggleEfficiencyMode && (
          <div className={`ps-efficiency-row ${efficiencyMode ? 'active' : ''}`}>
            <div className="ps-efficiency-meta">
              <div className="ps-efficiency-title">
                <Leaf size={14} color={efficiencyMode ? '#34d399' : 'var(--bg-accent)'} />
                <strong>Efficiency Mode</strong>
                {efficiencyMode && (
                  <span className="eco-pill-badge">
                    <Leaf size={10} /> ON
                  </span>
                )}
              </div>
              <span>Reduces blur, visualizer FPS &amp; syncs to save battery.</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={efficiencyMode}
              aria-label="Toggle Efficiency Mode"
              className={`efficiency-switch ${efficiencyMode ? 'on' : ''}`}
              onClick={() => {
                hapticLight();
                onToggleEfficiencyMode();
              }}
            >
              <span className="efficiency-switch-thumb" />
            </button>
          </div>
        )}

        {/* Visualizer Style Selector (Bars, Wave, Orb, Dots, Glow) */}
        {onSelectVisualizerStyle && (
          <div className="ps-section ps-viz-section">
            <div className="ps-section-title">
              Visualizer Style {efficiencyMode ? '(Auto: Glow in Efficiency Mode)' : ''}
            </div>
            <div className="ps-viz-row" role="group" aria-label="Mini player visualizer style">
              {VISUALIZER_STYLES.map((styleId) => {
                const isActive = visualizerStyle === styleId;
                return (
                  <button
                    key={styleId}
                    type="button"
                    className={`chip ${isActive ? 'active' : ''}`}
                    style={{ padding: '5px 11px', fontSize: '0.72rem' }}
                    aria-pressed={isActive}
                    onClick={() => {
                      hapticLight();
                      onSelectVisualizerStyle(styleId);
                    }}
                  >
                    {VISUALIZER_STYLE_LABELS[styleId]}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Top 5 Most Listened Songs */}
        <div className="ps-section">
          <div className="ps-section-title">Top 5 Most Listened Songs</div>
          {topSongs.length === 0 ? (
            <div className="ps-empty">
              Finish a few songs and your top played tracks will appear here.
            </div>
          ) : (
            <div className="ps-top-list">
              {topSongs.map((item, idx) => (
                <button
                  key={item.trackId}
                  type="button"
                  className="ps-top-row"
                  onClick={() => {
                    hapticLight();
                    onPlayTrack(toTrack(item));
                    onClose();
                  }}
                >
                  <span className="ps-rank">#{idx + 1}</span>
                  <img
                    src={item.artwork || EMPTY_ARTWORK_URL}
                    alt={cleanSongTitle(item.title)}
                    className="ps-song-thumb"
                  />
                  <div className="ps-song-meta">
                    <strong>{cleanSongTitle(item.title)}</strong>
                    <span>{cleanArtistLabel(item.artist)}</span>
                  </div>
                  <span className="ps-play-count">{item.playCount}×</span>
                  <span className="ps-play-icon">
                    <Play size={12} fill="currentColor" style={{ marginLeft: 1 }} />
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Top Interests / Artists */}
        {stats.interests.length > 0 && (
          <div className="ps-section">
            <div className="ps-section-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Sparkles size={12} color="var(--bg-accent)" /> Top Interests &amp; Artists
            </div>
            <div className="chip-grid">
              {stats.interests.slice(0, 10).map((tag) => (
                <span key={tag} className="badge muted">
                  {tag}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
