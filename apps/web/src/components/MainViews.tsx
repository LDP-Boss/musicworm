import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Disc3,
  Download,
  FolderOpen,
  Heart,
  Layers,
  LayoutGrid,
  List,
  ListMusic,
  Loader2,
  Pause,
  Pencil,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Send,
  Shuffle,
  Sparkles,
  Trash2,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import type {
  AudioQuality,
  CardViewMode,
  DownloadItem,
  Playlist,
  PlaylistSummary,
  RoomChatMessage,
  RoomParticipant,
  Track,
} from '@have-n/shared';
import { fetchHomeRecommendations, fetchSearchSuggestions, fixLocalMetadata, searchTracks } from '../lib/api';
import type { SavedDownloadedTrack } from '../lib/download';
import { cleanArtistLabel, cleanSongTitle, normalizeSongKey } from '../lib/format';
import { hapticDouble, hapticLight, hapticMedium } from '../lib/haptics';
import { formatBytes, formatTime } from '../lib/storage';

const CARD_VIEW_KEY = 'opplayer_card_view_v1';

function loadCardViewMode(): CardViewMode {
  try {
    const v = localStorage.getItem(CARD_VIEW_KEY);
    if (v === 'grid' || v === 'stack' || v === 'list') return v;
  } catch {
    // ignore
  }
  return 'grid';
}

function saveCardViewMode(mode: CardViewMode): void {
  try {
    localStorage.setItem(CARD_VIEW_KEY, mode);
  } catch {
    // ignore
  }
}

export function ViewModeSwitcher({
  value,
  onChange,
}: {
  value: CardViewMode;
  onChange: (mode: CardViewMode) => void;
}) {
  const options: Array<{ id: CardViewMode; label: string; icon: React.ReactNode }> = [
    { id: 'grid', label: 'Grid', icon: <LayoutGrid size={13} /> },
    { id: 'stack', label: 'Stack', icon: <Layers size={13} /> },
    { id: 'list', label: 'List', icon: <List size={13} /> },
  ];
  return (
    <div className="view-mode-switcher" role="group" aria-label="Card view layout">
      {options.map((opt) => (
        <button
          key={opt.id}
          type="button"
          className={`view-mode-btn ${value === opt.id ? 'active' : ''}`}
          aria-pressed={value === opt.id}
          title={`${opt.label} view`}
          onClick={() => {
            hapticLight();
            saveCardViewMode(opt.id);
            onChange(opt.id);
          }}
        >
          {opt.icon}
          <span>{opt.label}</span>
        </button>
      ))}
    </div>
  );
}

function TrackCollectionView({
  tracks,
  mode,
  currentTrackId,
  favorites,
  downloadedIds,
  downloadStates,
  onPlayTrack,
  onToggleFavorite,
  onEnqueueDownload,
  onAfterPlay,
}: {
  tracks: Track[];
  mode: CardViewMode;
  currentTrackId?: string | null;
  favorites: Track[];
  downloadedIds: string[];
  downloadStates?: Record<string, 'loading' | 'done' | 'error'>;
  onPlayTrack: (t: Track, startRadio?: boolean) => void;
  onToggleFavorite: (t: Track) => void;
  onEnqueueDownload: (t: Track, q: AudioQuality) => void;
  onAfterPlay?: (t: Track) => void;
}) {
  const [stackIdx, setStackIdx] = useState(0);
  const touchStartRef = useRef<number | null>(null);

  useEffect(() => {
    if (stackIdx >= tracks.length) setStackIdx(0);
  }, [tracks.length, stackIdx]);

  if (!tracks.length) return null;

  const isDl = (id: string) => downloadedIds.includes(id) || downloadStates?.[id] === 'done';
  const isDlLoading = (id: string) => downloadStates?.[id] === 'loading';

  if (mode === 'stack') {
    const safeIdx = ((stackIdx % tracks.length) + tracks.length) % tracks.length;
    const front = tracks[safeIdx];
    const deck = [0, 1, 2, 3]
      .filter((offset) => offset < tracks.length)
      .map((offset) => ({
        offset,
        track: tracks[(safeIdx + offset) % tracks.length],
      }))
      .reverse();

    const step = (delta: number) => {
      hapticLight();
      setStackIdx((i) => (i + delta + tracks.length) % tracks.length);
    };

    return (
      <div
        className="card-stack-wrap"
        onTouchStart={(e) => {
          touchStartRef.current = e.touches[0].clientX;
        }}
        onTouchEnd={(e) => {
          if (touchStartRef.current === null) return;
          const dx = e.changedTouches[0].clientX - touchStartRef.current;
          touchStartRef.current = null;
          if (Math.abs(dx) > 45) step(dx < 0 ? 1 : -1);
        }}
      >
        <div className="card-stack-stage">
          {deck.map(({ offset, track: t }) => {
            const isFront = offset === 0;
            const translateX = offset * 18;
            const translateY = offset * 8;
            const scale = 1 - offset * 0.055;
            const rotate = offset * 2.4;
            const opacity = 1 - offset * 0.2;
            const fav = favorites.some((f) => f.id === t.id);
            return (
              <article
                key={`${t.id}-${offset}`}
                className={`stack-card ${isFront ? 'front' : ''} ${currentTrackId === t.id ? 'active' : ''}`}
                style={{
                  zIndex: 10 - offset,
                  transform: `translate3d(${translateX}px, ${translateY}px, 0) scale(${scale}) rotate(${rotate}deg)`,
                  opacity,
                }}
                onClick={() => {
                  if (!isFront) {
                    step(1);
                    return;
                  }
                  hapticLight();
                  onAfterPlay?.(t);
                  onPlayTrack(t, true);
                }}
              >
                <img src={t.artworkUrl} alt={cleanSongTitle(t.title)} className="stack-card-art" />
                <div className="stack-card-scrim" />
                <div className="stack-card-body">
                  <div>
                    <strong>{cleanSongTitle(t.title)}</strong>
                    <span>{cleanArtistLabel(t.artist)}</span>
                  </div>
                  {isFront && (
                    <div className="stack-card-actions" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 34, height: 34 }}
                        onClick={() => {
                          hapticMedium();
                          onToggleFavorite(t);
                        }}
                        aria-label="Favorite"
                      >
                        <Heart size={15} fill={fav ? '#fb7185' : 'none'} color={fav ? '#fb7185' : 'currentColor'} />
                      </button>
                      <button
                        type="button"
                        className={`icon-btn ${isDl(t.id) ? 'active' : ''}`}
                        style={{ width: 34, height: 34 }}
                        disabled={isDlLoading(t.id)}
                        onClick={() => {
                          hapticDouble();
                          onEnqueueDownload(t, '320kbps');
                        }}
                        aria-label="Download MP3"
                      >
                        {isDlLoading(t.id) ? (
                          <Loader2 size={15} className="spin-icon" />
                        ) : isDl(t.id) ? (
                          <CheckCircle2 size={15} color="#34d399" />
                        ) : (
                          <Download size={15} />
                        )}
                      </button>
                      <button
                        type="button"
                        className="play-btn"
                        onClick={() => {
                          hapticMedium();
                          onAfterPlay?.(t);
                          onPlayTrack(t, true);
                        }}
                        aria-label={`Play ${t.title}`}
                      >
                        <Play size={18} fill="currentColor" style={{ marginLeft: 2 }} />
                      </button>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
        <div className="card-stack-nav">
          <button type="button" className="icon-btn" style={{ width: 34, height: 34 }} onClick={() => step(-1)} aria-label="Previous card">
            <ChevronLeft size={16} />
          </button>
          <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
            {safeIdx + 1} / {tracks.length} · {cleanSongTitle(front.title).slice(0, 22)}
          </span>
          <button type="button" className="icon-btn" style={{ width: 34, height: 34 }} onClick={() => step(1)} aria-label="Next card">
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
    );
  }

  if (mode === 'list') {
    return (
      <div className="track-list-stack">
        {tracks.map((t) => {
          const isFav = favorites.some((f) => f.id === t.id);
          const isCurrent = currentTrackId === t.id;
          return (
            <div key={t.id} className={`track-row ${isCurrent ? 'current-row' : ''}`}>
              <img
                src={t.artworkUrl}
                alt={t.title}
                onClick={() => {
                  hapticLight();
                  onAfterPlay?.(t);
                  onPlayTrack(t, true);
                }}
                style={{ cursor: 'pointer' }}
              />
              <div
                className="track-row-info"
                onClick={() => {
                  hapticLight();
                  onAfterPlay?.(t);
                  onPlayTrack(t, true);
                }}
                style={{ cursor: 'pointer' }}
              >
                <strong>{cleanSongTitle(t.title)}</strong>
                <span>{cleanArtistLabel(t.artist)}</span>
              </div>
              {t.duration > 0 && <span className="track-dur">{formatTime(t.duration)}</span>}
              <button
                type="button"
                className="icon-btn"
                style={{ width: 30, height: 30 }}
                onClick={() => {
                  hapticMedium();
                  onToggleFavorite(t);
                }}
                aria-label="Favorite"
              >
                <Heart size={13} fill={isFav ? '#fb7185' : 'none'} color={isFav ? '#fb7185' : 'currentColor'} />
              </button>
              <button
                type="button"
                className={`icon-btn ${isDl(t.id) ? 'active' : ''}`}
                style={{ width: 30, height: 30 }}
                disabled={isDlLoading(t.id)}
                onClick={() => {
                  hapticDouble();
                  onEnqueueDownload(t, '320kbps');
                }}
                title={isDl(t.id) ? 'Downloaded' : 'Download MP3'}
              >
                {isDlLoading(t.id) ? (
                  <Loader2 size={13} className="spin-icon" />
                ) : isDl(t.id) ? (
                  <CheckCircle2 size={13} color="#34d399" />
                ) : (
                  <Download size={13} />
                )}
              </button>
              <button
                type="button"
                className="pill-btn accent"
                style={{ height: 30, padding: '0 10px' }}
                onClick={() => {
                  hapticLight();
                  onAfterPlay?.(t);
                  onPlayTrack(t, true);
                }}
                aria-label={`Play ${t.title}`}
              >
                <Play size={12} fill="currentColor" />
              </button>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className="media-grid">
      {tracks.map((t) => {
        const isCurrent = currentTrackId === t.id;
        const isFav = favorites.some((f) => f.id === t.id);
        return (
          <article key={t.id} className={`media-card ${isCurrent ? 'active' : ''}`}>
            <div
              className="media-card-art-wrap"
              onClick={() => {
                hapticLight();
                onAfterPlay?.(t);
                onPlayTrack(t, true);
              }}
            >
              <img src={t.artworkUrl} alt={t.title} loading="lazy" />
              <button type="button" className="media-play-fab" aria-label={`Play ${t.title}`}>
                <Play size={18} fill="currentColor" style={{ marginLeft: 2 }} />
              </button>
            </div>
            <div className="media-card-meta">
              <strong title={t.title}>{cleanSongTitle(t.title)}</strong>
              <span title={t.artist}>{cleanArtistLabel(t.artist)}</span>
            </div>
            <div className="media-card-actions">
              <span className="badge muted">{t.duration > 0 ? formatTime(t.duration) : t.source.toUpperCase()}</span>
              <div style={{ display: 'flex', gap: 4 }}>
                <button
                  type="button"
                  className="icon-btn"
                  style={{ width: 28, height: 28 }}
                  onClick={() => {
                    hapticMedium();
                    onToggleFavorite(t);
                  }}
                  title="Favorite"
                >
                  <Heart size={13} fill={isFav ? '#fb7185' : 'none'} color={isFav ? '#fb7185' : 'currentColor'} />
                </button>
                <button
                  type="button"
                  className={`icon-btn ${isDl(t.id) ? 'active' : ''}`}
                  style={{ width: 28, height: 28 }}
                  disabled={isDlLoading(t.id)}
                  onClick={() => {
                    hapticDouble();
                    onEnqueueDownload(t, '320kbps');
                  }}
                  title={isDl(t.id) ? 'Downloaded' : 'Download MP3'}
                >
                  {isDlLoading(t.id) ? (
                    <Loader2 size={13} className="spin-icon" />
                  ) : isDl(t.id) ? (
                    <CheckCircle2 size={13} color="#34d399" />
                  ) : (
                    <Download size={13} />
                  )}
                </button>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}

interface AutoMix {
  id: string;
  title: string;
  subtitle: string;
  tracks: Track[];
  gradient: string;
}

/* ==========================================================================
   DISCOVER / HOME VIEW (Last Played, Relevant Songs, Auto-Mixed Playlists)
   ========================================================================== */
const HOME_RECS_CACHE_KEY = 'opplayer_home_recs_v3';
const USER_INTERESTS_KEY = 'opplayer_interests_v1';
const HOME_RECS_TTL_MS = 18 * 60 * 1000;

function readSavedInterests(): string[] {
  try {
    const raw = localStorage.getItem(USER_INTERESTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((s): s is string => typeof s === 'string' && s.trim().length > 0) : [];
  } catch {
    return [];
  }
}

interface CachedHomeRecs {
  seedQuery: string;
  recommended: Track[];
  trending: Track[];
  savedAt: number;
}

function readHomeRecsCache(): CachedHomeRecs | null {
  try {
    const raw = localStorage.getItem(HOME_RECS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedHomeRecs>;
    if (!Array.isArray(parsed.recommended) && !Array.isArray(parsed.trending)) return null;
    return {
      seedQuery: parsed.seedQuery || '',
      recommended: Array.isArray(parsed.recommended) ? parsed.recommended : [],
      trending: Array.isArray(parsed.trending) ? parsed.trending : [],
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : 0,
    };
  } catch {
    return null;
  }
}

function writeHomeRecsCache(data: CachedHomeRecs): void {
  try {
    localStorage.setItem(HOME_RECS_CACHE_KEY, JSON.stringify(data));
  } catch {
    // ignore storage quota errors
  }
}

function dedupeHomeTracks(list: Track[], excludeIds?: Set<string>, excludeKeys?: Set<string>): Track[] {
  const seenIds = new Set<string>(excludeIds ? [...excludeIds] : []);
  const seenSourceIds = new Set<string>();
  const seenKeys = new Set<string>(excludeKeys ? [...excludeKeys] : []);
  const out: Track[] = [];
  for (const t of list) {
    const rawId = (t.sourceId || t.id).replace(/^(yt-|jio-|js-)/, '').trim();
    const k = normalizeSongKey(t.title, t.artist);
    if (seenIds.has(t.id) || (rawId && seenSourceIds.has(rawId)) || (k.length >= 2 && seenKeys.has(k))) continue;
    seenIds.add(t.id);
    if (rawId) seenSourceIds.add(rawId);
    if (k.length >= 2) seenKeys.add(k);
    out.push(t);
  }
  return out;
}

export function DiscoverView({
  currentTrack,
  recentlyPlayed,
  youtubeSeeds,
  userInterests,
  topArtists,
  favorites,
  downloadedIds,
  downloadStates,
  onPlayTrack,
  onPlayMix,
  onToggleFavorite,
  onEnqueueDownload,
  onGoSearch,
}: {
  currentTrack: Track | null;
  recentlyPlayed: Track[];
  youtubeSeeds: string[];
  userInterests?: string[];
  topArtists?: string[];
  favorites: Track[];
  downloadedIds: string[];
  downloadStates: Record<string, 'loading' | 'done' | 'error'>;
  onPlayTrack: (t: Track, startRadio?: boolean) => void;
  onPlayMix: (tracks: Track[], title: string) => void;
  onToggleFavorite: (t: Track) => void;
  onEnqueueDownload: (t: Track, q: AudioQuality) => void;
  onGoSearch: () => void;
}) {
  const cachedInitial = useMemo(() => readHomeRecsCache(), []);
  const [recommended, setRecommended] = useState<Track[]>(() =>
    dedupeHomeTracks(cachedInitial?.recommended ?? []),
  );
  const [trending, setTrending] = useState<Track[]>(() =>
    dedupeHomeTracks(cachedInitial?.trending ?? []),
  );
  const [loading, setLoading] = useState(
    () => !(cachedInitial?.recommended?.length || cachedInitial?.trending?.length),
  );
  const [refreshTick, setRefreshTick] = useState(0);
  const [viewMode, setViewMode] = useState<CardViewMode>(() => loadCardViewMode());

  // Lock Home recommendations strictly to user's saved interests/languages/favorite artists
  // (opplayer_interests_v1 + onboarding genres + YouTube Music seeds) — NEVER the last played song!
  const lockedInterests = useMemo(() => {
    const stored = readSavedInterests();
    return [...new Set([...stored, ...(userInterests ?? []), ...youtubeSeeds])].slice(0, 10);
  }, [userInterests, youtubeSeeds]);

  const seedSignature = useMemo(
    () => lockedInterests.join('|').toLowerCase(),
    [lockedInterests],
  );

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const stored = readHomeRecsCache();
    const isFresh =
      stored &&
      stored.seedQuery === seedSignature &&
      Date.now() - stored.savedAt < HOME_RECS_TTL_MS &&
      (stored.recommended.length > 0 || stored.trending.length > 0);

    // If reopening within TTL and user didn't click Refresh, render cached instantly
    if (isFresh && refreshTick === 0) {
      setRecommended(dedupeHomeTracks(stored.recommended));
      setTrending(dedupeHomeTracks(stored.trending));
      setLoading(false);
      return;
    }

    if (!stored?.recommended?.length && !stored?.trending?.length) {
      setLoading(true);
    }

    // Use saved interests + favorite artists ONLY (never recentlyPlayed[0])
    const lockedArtists = (topArtists ?? []).slice(0, 6);

    fetchHomeRecommendations({
      interests: lockedInterests,
      artists: lockedArtists,
      limit: 26,
      seedOffset: refreshTick,
      signal: controller.signal,
    })
      .then((recRes) => {
        if (cancelled) return;
        const recentIds = new Set(recentlyPlayed.map((t) => t.id));
        const recentKeys = new Set(recentlyPlayed.map((t) => normalizeSongKey(t.title, t.artist)));

        const freshPool = dedupeHomeTracks(recRes.results, recentIds, recentKeys);
        const pool = freshPool.length >= 6 ? freshPool : dedupeHomeTracks(recRes.results);
        const nextRec = pool.slice(0, 14);
        const nextTrend = pool.slice(14, 26);

        // Only overwrite cache & UI if we actually got tracks (never clobber cache with empty failures)
        if (nextRec.length > 0 || nextTrend.length > 0) {
          setRecommended(nextRec);
          setTrending(nextTrend);
          writeHomeRecsCache({
            seedQuery: seedSignature,
            recommended: nextRec,
            trending: nextTrend,
            savedAt: Date.now(),
          });
        } else if (!recommended.length && !trending.length && (recentlyPlayed.length || favorites.length)) {
          setRecommended(dedupeHomeTracks([...favorites, ...recentlyPlayed]).slice(0, 10));
        }
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        if (!cancelled && !recommended.length && !trending.length && (recentlyPlayed.length || favorites.length)) {
          setRecommended(dedupeHomeTracks([...favorites, ...recentlyPlayed]).slice(0, 10));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [seedSignature, refreshTick]);

  const autoMixes = useMemo<AutoMix[]>(() => {
    const dedupe = (list: Track[]) => {
      const seen = new Set<string>();
      const seenKeys = new Set<string>();
      return list.filter((t) => {
        const k = normalizeSongKey(t.title, t.artist);
        if (seen.has(t.id) || seenKeys.has(k)) return false;
        seen.add(t.id);
        seenKeys.add(k);
        return true;
      });
    };

    const mixes: AutoMix[] = [];
    const dailyPool = dedupe([...recentlyPlayed.slice(0, 4), ...recommended.slice(0, 8)]);
    if (dailyPool.length) {
      mixes.push({
        id: 'mix-daily',
        title: 'Daily Mix',
        subtitle: `${dailyPool.length} tracks · Tailored to your listening`,
        tracks: dailyPool,
        gradient: 'linear-gradient(135deg, rgba(34,211,238,0.34), rgba(99,102,241,0.28))',
      });
    }
    if (recentlyPlayed.length) {
      const vibes = dedupe([...recentlyPlayed, ...favorites]);
      mixes.push({
        id: 'mix-recent',
        title: 'Recent Vibes',
        subtitle: `${vibes.length} tracks · From your history & likes`,
        tracks: vibes.slice(0, 12),
        gradient: 'linear-gradient(135deg, rgba(244,114,182,0.34), rgba(168,85,247,0.28))',
      });
    }
    const trendingPool = dedupe([...trending, ...recommended.slice(0, 6)]);
    if (trendingPool.length) {
      mixes.push({
        id: 'mix-trending',
        title: 'Trending Now',
        subtitle: `${trendingPool.length} tracks · Popular right now`,
        tracks: trendingPool.slice(0, 12),
        gradient: 'linear-gradient(135deg, rgba(251,191,36,0.32), rgba(249,115,22,0.28))',
      });
    }
    const lateNightPool = dedupe([...favorites, ...recommended].slice(0, 10));
    if (lateNightPool.length >= 2) {
      mixes.push({
        id: 'mix-late-night',
        title: 'Late Night Mix',
        subtitle: `${lateNightPool.length} tracks · Smooth evening flow`,
        tracks: lateNightPool,
        gradient: 'linear-gradient(135deg, rgba(16,185,129,0.32), rgba(14,165,233,0.28))',
      });
    }
    return mixes;
  }, [recentlyPlayed, recommended, trending, favorites]);

  const skeletonCards = Array.from({ length: 6 }, (_, i) => (
    <div key={`skel-${i}`} className="media-card skeleton-card" aria-hidden="true">
      <div className="skeleton-block skeleton-art" />
      <div className="skeleton-block skeleton-line" />
      <div className="skeleton-block skeleton-line short" />
    </div>
  ));

  return (
    <div className="page-view">
      {/* Header Row */}
      <div className="section-head">
        <div>
          <h2 style={{ fontSize: '1.55rem' }}>Home</h2>
          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
            {youtubeSeeds.length
              ? `Personalized from your YouTube Music interests (${youtubeSeeds[0]})`
              : recentlyPlayed.length
                ? `Inspired by ${recentlyPlayed[0].artist}`
                : 'Fresh picks & trending tracks'}
          </span>
        </div>
        <div className="chip-grid">
          <button
            type="button"
            className="chip"
            onClick={() => {
              hapticLight();
              setRefreshTick((n) => n + 1);
            }}
          >
            <RefreshCw size={12} /> Refresh
          </button>
          <button
            type="button"
            className="pill-btn accent"
            style={{ height: 34, fontSize: '0.78rem' }}
            onClick={() => {
              hapticLight();
              onGoSearch();
            }}
          >
            <Search size={14} /> Search
          </button>
        </div>
      </div>

      {/* 1. Last Played / Recently Played */}
      <section className="home-section">
        <div className="section-head">
          <h3 className="home-section-title">
            <Clock size={16} /> Last Played
          </h3>
        </div>
        {recentlyPlayed.length === 0 ? (
          <div className="panel-card empty-state-card">
            <Disc3 size={24} color="var(--bg-accent)" />
            <div>
              <strong>No listening history yet</strong>
              <p>Play any song from Search or Recommended below and it will appear right here.</p>
            </div>
          </div>
        ) : (
          <div className="horizontal-scroll-row">
            {recentlyPlayed.slice(0, 12).map((t) => {
              const isCurrent = currentTrack?.id === t.id;
              return (
                <button
                  key={`rp-${t.id}`}
                  type="button"
                  className={`recent-card ${isCurrent ? 'active' : ''}`}
                  onClick={() => {
                    hapticLight();
                    onPlayTrack(t, true);
                  }}
                >
                  <img src={t.artworkUrl} alt={t.title} loading="lazy" />
                  <div className="recent-card-text">
                    <strong>{cleanSongTitle(t.title)}</strong>
                    <span>{cleanArtistLabel(t.artist)}</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* 2. Auto-Mixed Playlists */}
      <section className="home-section">
        <div className="section-head">
          <h3 className="home-section-title">
            <Sparkles size={16} /> Made For You · Auto-Mixes
          </h3>
        </div>
        {loading && autoMixes.length === 0 ? (
          <div className="mix-grid">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={`mix-skel-${i}`} className="mix-card skeleton-card">
                <div className="skeleton-block skeleton-line" />
                <div className="skeleton-block skeleton-line short" />
              </div>
            ))}
          </div>
        ) : autoMixes.length === 0 ? (
          <div className="panel-card empty-state-card">
            <p style={{ margin: 0 }}>Start playing or search songs to build your personalized mixes.</p>
          </div>
        ) : (
          <div className="mix-grid">
            {autoMixes.map((mix) => (
              <button
                key={mix.id}
                type="button"
                className="mix-card"
                style={{ background: mix.gradient }}
                onClick={() => {
                  hapticDouble();
                  onPlayMix(mix.tracks, mix.title);
                }}
              >
                <div className="mix-card-top">
                  <div className="mix-art-stack">
                    {mix.tracks.slice(0, 3).map((tr) => (
                      <img key={tr.id} src={tr.artworkUrl} alt="" />
                    ))}
                  </div>
                  <span className="mix-play-icon">
                    <Play size={16} fill="currentColor" style={{ marginLeft: 2 }} />
                  </span>
                </div>
                <strong>{mix.title}</strong>
                <span>{mix.subtitle}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* 3. Relevant / Recommended Songs */}
      <section className="home-section">
        <div className="section-head">
          <h3 className="home-section-title">
            <Radio size={16} /> {recentlyPlayed.length ? 'Recommended For You' : 'Trending Songs'}
          </h3>
          <ViewModeSwitcher value={viewMode} onChange={setViewMode} />
        </div>

        {loading ? (
          <div className="media-grid">{skeletonCards}</div>
        ) : recommended.length === 0 && trending.length === 0 ? (
          <div className="panel-card empty-state-card" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <Radio size={20} color="var(--text-muted)" />
              <div>
                <strong>Recommendations are warming up</strong>
                <p>Tap refresh to load fresh picks or explore via Search.</p>
              </div>
            </div>
            <button
              type="button"
              className="chip active"
              onClick={() => {
                hapticLight();
                setRefreshTick((n) => n + 1);
              }}
            >
              <RefreshCw size={12} /> Refresh recommendations
            </button>
          </div>
        ) : (
          <TrackCollectionView
            tracks={recommended.length ? recommended : trending}
            mode={viewMode}
            currentTrackId={currentTrack?.id}
            favorites={favorites}
            downloadedIds={downloadedIds}
            downloadStates={downloadStates}
            onPlayTrack={onPlayTrack}
            onToggleFavorite={onToggleFavorite}
            onEnqueueDownload={onEnqueueDownload}
          />
        )}
      </section>
    </div>
  );
}

function rankSuggestions(tracks: Track[], rawQuery: string): Track[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return tracks.slice(0, 8);
  const score = (t: Track) => {
    const title = t.title.toLowerCase();
    const artist = t.artist.toLowerCase();
    const album = t.album.toLowerCase();
    if (title === q) return 0;
    if (title.startsWith(q)) return 1;
    if (title.split(/\s+/).some((w) => w.startsWith(q))) return 2;
    if (title.includes(q)) return 3;
    if (artist.startsWith(q)) return 4;
    if (artist.includes(q)) return 5;
    if (album.includes(q)) return 6;
    return 7;
  };
  return [...tracks].sort((a, b) => score(a) - score(b)).slice(0, 8);
}

const RECENT_SEARCHES_KEY = 'opplayer_recent_searches';
const MAX_RECENT_SEARCHES = 12;

function loadRecentSearches(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((s): s is string => typeof s === 'string' && s.trim().length > 0) : [];
  } catch {
    return [];
  }
}

function saveRecentSearches(items: string[]): void {
  try {
    localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(items));
  } catch {
    // ignore storage errors
  }
}

/* ==========================================================================
   SEARCH VIEW (YouTube-Only + Letter-by-Letter Live Suggest + Cache + View Switcher)
   ========================================================================== */
export function SearchView({
  favorites,
  downloadedIds,
  downloadStates,
  onPlayTrack,
  onToggleFavorite,
  onEnqueueDownload,
}: {
  favorites: Track[];
  downloadedIds: string[];
  downloadStates?: Record<string, 'loading' | 'done' | 'error'>;
  onPlayTrack: (t: Track, startRadio?: boolean) => void;
  onToggleFavorite: (t: Track) => void;
  onEnqueueDownload: (t: Track, q: AudioQuality) => void;
}) {
  const [query, setQuery] = useState('');
  const [viewMode, setViewMode] = useState<CardViewMode>(() => loadCardViewMode());
  const [results, setResults] = useState<Track[]>([]);
  const [ytPlaylists, setYtPlaylists] = useState<PlaylistSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [warning, setWarning] = useState<string | null>(null);
  const [recentSearches, setRecentSearches] = useState<string[]>(() => loadRecentSearches());

  // Live auto-suggest state
  const [suggestions, setSuggestions] = useState<Track[]>([]);
  const [textSuggestions, setTextSuggestions] = useState<string[]>([]);
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [activeSuggestIdx, setActiveSuggestIdx] = useState(-1);
  const searchWrapRef = useRef<HTMLDivElement | null>(null);
  const suggestAbortRef = useRef<AbortController | null>(null);
  const suggestTimerRef = useRef<number | null>(null);
  const skipNextSuggestRef = useRef(false);

  const closeSuggestionsDropdown = () => {
    if (suggestTimerRef.current !== null) {
      clearTimeout(suggestTimerRef.current);
      suggestTimerRef.current = null;
    }
    suggestAbortRef.current?.abort();
    setSuggestOpen(false);
    setSuggestLoading(false);
    setActiveSuggestIdx(-1);
  };

  const pushRecentSearch = (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    setRecentSearches((prev) => {
      const next = [clean, ...prev.filter((item) => item.toLowerCase() !== clean.toLowerCase())].slice(
        0,
        MAX_RECENT_SEARCHES,
      );
      saveRecentSearches(next);
      return next;
    });
  };

  const removeRecentSearch = (term: string) => {
    hapticLight();
    setRecentSearches((prev) => {
      const next = prev.filter((item) => item.toLowerCase() !== term.toLowerCase());
      saveRecentSearches(next);
      return next;
    });
  };

  const clearAllRecentSearches = () => {
    hapticLight();
    setRecentSearches([]);
    saveRecentSearches([]);
  };

  const runSearch = async (q: string) => {
    const trimmed = q.trim();
    closeSuggestionsDropdown();
    if (!trimmed) {
      setResults([]);
      setYtPlaylists([]);
      setWarning(null);
      return;
    }
    pushRecentSearch(trimmed);
    setLoading(true);
    setWarning(null);
    try {
      const res = await searchTracks(trimmed);
      setResults(res.results);
      setYtPlaylists(Array.isArray(res.playlists) ? res.playlists : []);
      if (res.warnings?.length) setWarning(res.warnings[0]);
      else if (res.results.length === 0) {
        setWarning(`No playable results returned for "${trimmed}". Tap Retry to try again.`);
      }
    } finally {
      setLoading(false);
    }
  };

  const applyQueryAndSearch = (nextQuery: string) => {
    skipNextSuggestRef.current = true;
    closeSuggestionsDropdown();
    setQuery(nextQuery);
    void runSearch(nextQuery);
  };

  // Close suggestion dropdown when clicking outside
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
        setSuggestOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  // Debounced letter-by-letter live autocomplete (150ms) with AbortController
  useEffect(() => {
    if (skipNextSuggestRef.current) {
      skipNextSuggestRef.current = false;
      closeSuggestionsDropdown();
      return;
    }
    const trimmed = query.trim();
    if (!trimmed) {
      closeSuggestionsDropdown();
      setSuggestions([]);
      setTextSuggestions([]);
      return;
    }

    if (suggestTimerRef.current !== null) clearTimeout(suggestTimerRef.current);
    suggestTimerRef.current = window.setTimeout(() => {
      suggestTimerRef.current = null;
      suggestAbortRef.current?.abort();
      const controller = new AbortController();
      suggestAbortRef.current = controller;
      setSuggestLoading(true);
      setSuggestOpen(true);

      Promise.allSettled([
        searchTracks(trimmed, { limit: 12, signal: controller.signal }),
        fetchSearchSuggestions(trimmed, controller.signal),
      ])
        .then(([tracksRes, textRes]) => {
          if (controller.signal.aborted) return;
          if (tracksRes.status === 'fulfilled') {
            setSuggestions(rankSuggestions(tracksRes.value.results, trimmed));
          } else {
            setSuggestions([]);
          }
          if (textRes.status === 'fulfilled') {
            setTextSuggestions(textRes.value.slice(0, 6));
          } else {
            setTextSuggestions([]);
          }
          setActiveSuggestIdx(-1);
        })
        .catch(() => {
          // Aborted or failed; leave existing state untouched
        })
        .finally(() => {
          if (!controller.signal.aborted) setSuggestLoading(false);
        });
    }, 150);

    return () => {
      if (suggestTimerRef.current !== null) {
        clearTimeout(suggestTimerRef.current);
        suggestTimerRef.current = null;
      }
    };
  }, [query]);

  // Cancel any in-flight suggest call on unmount
  useEffect(() => () => closeSuggestionsDropdown(), []);

  const visible = results;

  const handleSelectSuggestion = (track: Track) => {
    hapticLight();
    pushRecentSearch(query.trim() || track.title);
    skipNextSuggestRef.current = true;
    closeSuggestionsDropdown();
    setQuery(track.title);
    onPlayTrack(track, true);
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!suggestOpen || suggestions.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveSuggestIdx((i) => (i + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveSuggestIdx((i) => (i <= 0 ? suggestions.length - 1 : i - 1));
    } else if (e.key === 'Escape') {
      setSuggestOpen(false);
      setActiveSuggestIdx(-1);
    } else if (e.key === 'Enter' && activeSuggestIdx >= 0 && suggestions[activeSuggestIdx]) {
      e.preventDefault();
      handleSelectSuggestion(suggestions[activeSuggestIdx]);
    }
  };

  return (
    <div className="page-view">
      <div className="panel-card" style={{ position: 'relative', zIndex: 15 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
          <div>
            <h2 style={{ margin: 0, fontFamily: 'var(--font-display)' }}>Search Music</h2>
            <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              JioSaavn &amp; YouTube Music · Cached for fast letter-by-letter matching
            </p>
          </div>
          <span className="badge ok">JioSaavn + YT</span>
        </div>

        <div ref={searchWrapRef} className="search-suggest-wrap">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runSearch(query);
            }}
            style={{ display: 'flex', gap: 10 }}
          >
            <div className="search-input-box">
              <input
                className="field-input"
                placeholder="Type a song, artist, or album (e.g. d)..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onFocus={() => {
                  if (query.trim() && suggestions.length > 0) setSuggestOpen(true);
                }}
                onKeyDown={handleSearchKeyDown}
                autoComplete="off"
                aria-autocomplete="list"
                aria-expanded={suggestOpen}
                style={{ paddingRight: query ? 36 : 12 }}
              />
              {query && (
                <button
                  type="button"
                  className="search-clear-btn"
                  aria-label="Clear search"
                  onClick={() => {
                    hapticLight();
                    closeSuggestionsDropdown();
                    setQuery('');
                    setSuggestions([]);
                    setTextSuggestions([]);
                    setResults([]);
                    setYtPlaylists([]);
                    setWarning(null);
                  }}
                >
                  <X size={14} />
                </button>
              )}
            </div>
            <button type="submit" className="pill-btn accent">
              <Search size={15} /> {loading ? 'Searching...' : 'Search'}
            </button>
          </form>

          {suggestOpen && query.trim().length > 0 && (
            <div className="search-suggest-dropdown" role="listbox" aria-label="Search suggestions">
              {textSuggestions.length > 0 && (
                <div className="chip-grid" style={{ padding: '4px 6px 6px', borderBottom: suggestions.length > 0 ? '1px solid var(--border-color)' : 'none' }}>
                  {textSuggestions.map((s) => (
                    <button
                      key={s}
                      type="button"
                      className="chip"
                      style={{ padding: '4px 10px', fontSize: '0.72rem' }}
                      onClick={() => {
                        hapticLight();
                        applyQueryAndSearch(s);
                      }}
                    >
                      <Search size={10} /> {s}
                    </button>
                  ))}
                </div>
              )}
              {suggestLoading && suggestions.length === 0 ? (
                <div className="suggest-empty">Finding popular matches for &ldquo;{query}&rdquo;...</div>
              ) : suggestions.length === 0 && textSuggestions.length === 0 ? (
                <div className="suggest-empty">No suggestions found for &ldquo;{query}&rdquo;.</div>
              ) : (
                suggestions.map((item, idx) => (
                  <div
                    key={`sg-${item.id}`}
                    role="option"
                    aria-selected={idx === activeSuggestIdx}
                    className={`suggest-row ${idx === activeSuggestIdx ? 'active' : ''}`}
                    onMouseEnter={() => setActiveSuggestIdx(idx)}
                    onClick={() => handleSelectSuggestion(item)}
                  >
                    <img src={item.artworkUrl} alt={item.title} className="suggest-thumb" />
                    <div className="suggest-meta">
                      <strong>{cleanSongTitle(item.title)}</strong>
                      <span>{cleanArtistLabel(item.artist)}</span>
                    </div>
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ width: 28, height: 28 }}
                      title="Fill search & view all results"
                      onClick={(e) => {
                        e.stopPropagation();
                        applyQueryAndSearch(item.title);
                      }}
                    >
                      <Search size={12} />
                    </button>
                    <span className="suggest-play-pill">
                      <Play size={12} fill="currentColor" />
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        <div className="chip-grid">
          {['Telugu melody', 'Anirudh hits', 'Lo-Fi chill', 'Sid Sriram', 'AR Rahman'].map((chip) => (
            <button
              key={chip}
              type="button"
              className="chip"
              onClick={() => {
                hapticLight();
                applyQueryAndSearch(chip);
              }}
            >
              {chip}
            </button>
          ))}
        </div>

        {warning && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
              padding: '8px 12px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-color)',
              background: 'rgba(244,63,94,0.12)',
              fontSize: '0.78rem',
              color: 'var(--text-primary)',
            }}
          >
            <span>{warning}</span>
            {query.trim() && (
              <button
                type="button"
                className="chip active"
                style={{ padding: '4px 10px', fontSize: '0.72rem' }}
                onClick={() => {
                  hapticLight();
                  void runSearch(query);
                }}
              >
                <RefreshCw size={11} /> Retry
              </button>
            )}
          </div>
        )}
      </div>

      {/* Recent Searches — shown only when input is empty and no live suggestions/results are displayed */}
      {!query.trim() && !suggestOpen && results.length === 0 && recentSearches.length > 0 && (
        <div className="panel-card recent-searches-card">
          <div className="section-head">
            <h3 className="panel-card-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Clock size={14} /> Recent Searches
            </h3>
            <button
              type="button"
              className="chip"
              onClick={clearAllRecentSearches}
              style={{ padding: '4px 10px' }}
            >
              Clear all
            </button>
          </div>
          <div className="recent-search-list">
            {recentSearches.map((term) => (
              <div key={term.toLowerCase()} className="recent-search-pill">
                <button
                  type="button"
                  className="recent-search-btn"
                  onClick={() => {
                    hapticLight();
                    applyQueryAndSearch(term);
                  }}
                >
                  <Clock size={13} className="recent-search-icon" />
                  <span>{term}</span>
                </button>
                <button
                  type="button"
                  className="recent-search-remove"
                  aria-label={`Remove ${term} from recent searches`}
                  onClick={(e) => {
                    e.stopPropagation();
                    removeRecentSearch(term);
                  }}
                >
                  <X size={12} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {ytPlaylists.length > 0 && (
        <div className="panel-card">
          <h3 className="panel-card-title" style={{ margin: 0 }}>
            <span>Playlists ({ytPlaylists.length})</span>
            <span className="badge">YouTube Music</span>
          </h3>
          <div className="horizontal-scroll-row">
            {ytPlaylists.map((pl) => (
              <button
                key={pl.id}
                type="button"
                className="recent-card"
                onClick={() => {
                  hapticLight();
                  applyQueryAndSearch(pl.title);
                }}
              >
                <img src={pl.artworkUrl} alt={pl.title} />
                <div className="recent-card-text">
                  <strong>{pl.title}</strong>
                  <span>
                    {pl.author}
                    {pl.itemCount ? ` · ${pl.itemCount}` : ''}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="panel-card">
        <div className="section-head">
          <h3 className="panel-card-title" style={{ margin: 0 }}>
            <span>Results ({visible.length})</span>
            <span className="badge ok">Tap Play → Exact Match</span>
          </h3>
          <ViewModeSwitcher value={viewMode} onChange={setViewMode} />
        </div>
        {loading ? (
          <div className="track-list-stack">
            {Array.from({ length: 5 }, (_, i) => (
              <div key={`sr-skel-${i}`} className="track-row" aria-hidden="true">
                <div className="skeleton-block" style={{ width: 44, height: 44, flexShrink: 0 }} />
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div className="skeleton-block skeleton-line" />
                  <div className="skeleton-block skeleton-line short" />
                </div>
              </div>
            ))}
          </div>
        ) : visible.length === 0 ? (
          <div style={{ padding: '20px 8px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.84rem' }}>
            Type a single letter above to discover tracks instantly.
          </div>
        ) : (
          <TrackCollectionView
            tracks={visible}
            mode={viewMode}
            favorites={favorites}
            downloadedIds={downloadedIds}
            downloadStates={downloadStates}
            onPlayTrack={onPlayTrack}
            onToggleFavorite={onToggleFavorite}
            onEnqueueDownload={onEnqueueDownload}
            onAfterPlay={(t) => pushRecentSearch(query.trim() || t.title)}
          />
        )}
      </div>
    </div>
  );
}

/* ==========================================================================
   LIBRARY VIEW (Favorites, Playlists, Local Files, Offline Downloads)
   ========================================================================== */
export function LibraryView({
  currentTrack,
  favorites,
  playlists,
  localTracks,
  downloads,
  downloadedTracks,
  downloadedIds,
  onPlayTrack,
  onPlayDownloadedTrack,
  onDeleteDownloadedTrack,
  onPlayQueue,
  onToggleFavorite,
  onEnqueueDownload,
  onCreatePlaylist,
  onRenamePlaylist,
  onDeletePlaylist,
  onAddTrackToPlaylist,
  onRemoveTrackFromPlaylist,
  onAddLocalTracks,
  onUpdateLocalTrack,
  onToggleDownloadPause,
  onRemoveDownload,
}: {
  currentTrack: Track | null;
  favorites: Track[];
  playlists: Playlist[];
  localTracks: Track[];
  downloads: DownloadItem[];
  downloadedTracks: SavedDownloadedTrack[];
  downloadedIds: string[];
  onPlayTrack: (t: Track, startRadio?: boolean) => void;
  onPlayDownloadedTrack: (item: SavedDownloadedTrack) => void;
  onDeleteDownloadedTrack: (trackId: string) => void;
  onPlayQueue: (tracks: Track[], shuffle?: boolean) => void;
  onToggleFavorite: (t: Track) => void;
  onEnqueueDownload: (t: Track, q: AudioQuality) => void;
  onCreatePlaylist: (name: string) => void;
  onRenamePlaylist: (id: string, name: string) => void;
  onDeletePlaylist: (id: string) => void;
  onAddTrackToPlaylist: (playlistId: string, track: Track) => void;
  onRemoveTrackFromPlaylist: (playlistId: string, trackId: string) => void;
  onAddLocalTracks: (tracks: Track[]) => void;
  onUpdateLocalTrack: (id: string, patch: Partial<Track>) => void;
  onToggleDownloadPause: (id: string) => void;
  onRemoveDownload: (id: string) => void;
}) {
  const [subTab, setSubTab] = useState<'favorites' | 'downloads' | 'playlists' | 'local'>('favorites');
  const [viewMode, setViewMode] = useState<CardViewMode>(() => loadCardViewMode());
  const [newPlName, setNewPlName] = useState('');
  const [editingPlId, setEditingPlId] = useState<string | null>(null);
  const [editingPlName, setEditingPlName] = useState('');
  const [expandedPlId, setExpandedPlId] = useState<string | null>(null);
  const [fixingId, setFixingId] = useState<string | null>(null);
  const localInputRef = useRef<HTMLInputElement | null>(null);

  const handleLocalFiles = (files: FileList | null) => {
    if (!files?.length) return;
    const added: Track[] = Array.from(files).map((file) => {
      const cleaned = file.name.replace(/\.(mp3|flac|wav|m4a|ogg)$/i, '');
      const parts = cleaned.split(' - ');
      return {
        id: `local-${file.name}-${file.size}`,
        source: 'local',
        title: parts.length > 1 ? parts.slice(1).join(' - ').trim() : cleaned,
        artist: parts.length > 1 ? parts[0].trim() : 'Local Library',
        album: 'Device Storage',
        duration: 200,
        artworkUrl: currentTrack?.artworkUrl || '',
        streamUrl: URL.createObjectURL(file),
        isDemoSynth: false,
        addedAt: new Date().toISOString(),
      };
    });
    onAddLocalTracks(added);
  };

  const handleFixMeta = async (t: Track) => {
    setFixingId(t.id);
    try {
      const res = await fixLocalMetadata(t.title, t.artist);
      const match = res.matches[0];
      if (match) {
        onUpdateLocalTrack(t.id, {
          title: match.title,
          artist: match.artist,
          album: match.album,
          year: match.year,
          artworkUrl: match.artworkUrl || t.artworkUrl,
        });
      }
    } finally {
      setFixingId(null);
    }
  };

  return (
    <div className="page-view">
      <div className="section-head">
        <h2>Your Library</h2>
        <div className="chip-grid" style={{ alignItems: 'center' }}>
          <button type="button" className={`chip ${subTab === 'favorites' ? 'active' : ''}`} onClick={() => setSubTab('favorites')}>
            Favorites ({favorites.length})
          </button>
          <button type="button" className={`chip ${subTab === 'downloads' ? 'active' : ''}`} onClick={() => setSubTab('downloads')}>
            Downloaded ({downloadedTracks.length})
          </button>
          <button type="button" className={`chip ${subTab === 'playlists' ? 'active' : ''}`} onClick={() => setSubTab('playlists')}>
            Playlists ({playlists.length})
          </button>
          <button type="button" className={`chip ${subTab === 'local' ? 'active' : ''}`} onClick={() => setSubTab('local')}>
            Local Files ({localTracks.length})
          </button>
          {(subTab === 'favorites' || subTab === 'downloads') && (
            <ViewModeSwitcher value={viewMode} onChange={setViewMode} />
          )}
        </div>
      </div>

      {subTab === 'favorites' && (
        <div className="panel-card">
          {favorites.length > 0 && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="pill-btn accent"
                style={{ height: 34, fontSize: '0.78rem' }}
                onClick={() => {
                  hapticMedium();
                  onPlayQueue(favorites, false);
                }}
              >
                <Play size={14} fill="currentColor" /> Play All ({favorites.length})
              </button>
              <button
                type="button"
                className="pill-btn"
                style={{ height: 34, fontSize: '0.78rem' }}
                onClick={() => {
                  hapticMedium();
                  onPlayQueue(favorites, true);
                }}
              >
                <Shuffle size={14} /> Shuffle
              </button>
            </div>
          )}
          {favorites.length === 0 ? (
            <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.86rem' }}>
              No liked songs yet. Tap the star icon on any track to collect it here.
            </p>
          ) : (
            <TrackCollectionView
              tracks={favorites}
              mode={viewMode}
              currentTrackId={currentTrack?.id}
              favorites={favorites}
              downloadedIds={downloadedIds}
              onPlayTrack={onPlayTrack}
              onToggleFavorite={onToggleFavorite}
              onEnqueueDownload={onEnqueueDownload}
            />
          )}
        </div>
      )}

      {subTab === 'playlists' && (
        <div className="panel-card">
          <div style={{ display: 'flex', gap: 10 }}>
            <input
              className="field-input"
              placeholder="Create custom playlist (e.g. Late Night Tollywood)"
              value={newPlName}
              onChange={(e) => setNewPlName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && newPlName.trim()) {
                  onCreatePlaylist(newPlName.trim());
                  setNewPlName('');
                }
              }}
            />
            <button
              type="button"
              className="pill-btn accent"
              onClick={() => {
                if (!newPlName.trim()) return;
                onCreatePlaylist(newPlName.trim());
                setNewPlName('');
              }}
            >
              <Plus size={14} /> Create
            </button>
          </div>
          {playlists.length === 0 ? (
            <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.84rem' }}>
              No playlists yet. Create one above to organize your favorite tracks.
            </p>
          ) : (
            playlists.map((pl) => {
              const isEditing = editingPlId === pl.id;
              const isExpanded = expandedPlId === pl.id;
              const plTracks = pl.tracks ?? [];
              return (
                <div key={pl.id} className="track-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <div
                      className="track-row-info"
                      style={{ cursor: 'pointer' }}
                      onClick={() => setExpandedPlId(isExpanded ? null : pl.id)}
                    >
                      {isEditing ? (
                        <div style={{ display: 'flex', gap: 6 }} onClick={(e) => e.stopPropagation()}>
                          <input
                            className="field-input"
                            style={{ padding: '5px 9px', fontSize: '0.82rem' }}
                            value={editingPlName}
                            autoFocus
                            onChange={(e) => setEditingPlName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && editingPlName.trim()) {
                                onRenamePlaylist(pl.id, editingPlName.trim());
                                setEditingPlId(null);
                              } else if (e.key === 'Escape') {
                                setEditingPlId(null);
                              }
                            }}
                          />
                          <button
                            type="button"
                            className="icon-btn active"
                            style={{ width: 28, height: 28 }}
                            onClick={() => {
                              if (editingPlName.trim()) onRenamePlaylist(pl.id, editingPlName.trim());
                              setEditingPlId(null);
                            }}
                            title="Save name"
                          >
                            <Check size={13} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn"
                            style={{ width: 28, height: 28 }}
                            onClick={() => setEditingPlId(null)}
                            title="Cancel"
                          >
                            <X size={13} />
                          </button>
                        </div>
                      ) : (
                        <>
                          <strong style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <ListMusic size={15} /> {pl.name}
                          </strong>
                          <span>{Math.max(pl.trackIds.length, plTracks.length)} tracks · Click to {isExpanded ? 'hide' : 'view'}</span>
                        </>
                      )}
                    </div>
                    <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                      {plTracks.length > 0 && (
                        <button
                          type="button"
                          className="chip active"
                          onClick={() => {
                            hapticMedium();
                            onPlayQueue(plTracks, false);
                          }}
                        >
                          <Play size={11} fill="currentColor" /> Play
                        </button>
                      )}
                      {currentTrack && (
                        <button type="button" className="chip" onClick={() => onAddTrackToPlaylist(pl.id, currentTrack)}>
                          + Current
                        </button>
                      )}
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 30, height: 30 }}
                        title="Rename playlist"
                        onClick={() => {
                          setEditingPlId(pl.id);
                          setEditingPlName(pl.name);
                        }}
                      >
                        <Pencil size={13} />
                      </button>
                      {!pl.isSystem && (
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ width: 30, height: 30 }}
                          title="Delete playlist"
                          onClick={() => onDeletePlaylist(pl.id)}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                  {isExpanded && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 6, borderTop: '1px solid var(--border-color)' }}>
                      {plTracks.length === 0 ? (
                        <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                          No tracks saved yet. Use + Current or the Add to Playlist menu on any song.
                        </span>
                      ) : (
                        plTracks.map((tr) => (
                          <div key={tr.id} className="track-row" style={{ padding: '6px 8px' }}>
                            <img src={tr.artworkUrl} alt={tr.title} style={{ width: 34, height: 34 }} />
                            <div className="track-row-info" onClick={() => onPlayTrack(tr, false)} style={{ cursor: 'pointer' }}>
                              <strong style={{ fontSize: '0.82rem' }}>{tr.title}</strong>
                              <span style={{ fontSize: '0.7rem' }}>{tr.artist}</span>
                            </div>
                            <button
                              type="button"
                              className="icon-btn"
                              style={{ width: 26, height: 26 }}
                              title="Remove from playlist"
                              onClick={() => onRemoveTrackFromPlaylist(pl.id, tr.id)}
                            >
                              <X size={12} />
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {subTab === 'local' && (
        <div className="panel-card">
          <input
            ref={localInputRef}
            type="file"
            accept=".mp3,.flac,.wav,.m4a,.ogg,audio/*"
            multiple
            style={{ display: 'none' }}
            onChange={(e) => handleLocalFiles(e.target.files)}
          />
          <button type="button" className="pill-btn accent" style={{ alignSelf: 'flex-start' }} onClick={() => localInputRef.current?.click()}>
            <FolderOpen size={15} /> Scan Device MP3 / FLAC / WAV / M4A
          </button>
          {localTracks.length === 0 ? (
            <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-muted)' }}>
              Scan audio files from your device to merge them with opplayer&apos;s equalizer &amp; beat-sync engine.
            </p>
          ) : (
            localTracks.map((t) => (
              <div key={t.id} className="track-row">
                <div className="track-row-info">
                  <strong>{t.title}</strong>
                  <span>{t.artist} · {t.album}</span>
                </div>
                <button type="button" className="chip" disabled={fixingId === t.id} onClick={() => void handleFixMeta(t)}>
                  <Wand2 size={12} /> {fixingId === t.id ? 'Fixing...' : 'MusicBrainz Fix'}
                </button>
                <button type="button" className="pill-btn accent" style={{ height: 32, padding: '0 10px' }} onClick={() => onPlayTrack(t, false)}>
                  <Play size={13} fill="currentColor" />
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {subTab === 'downloads' && (
        <div className="panel-card">
          <div className="section-head">
            <h3 className="panel-card-title" style={{ margin: 0 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <CheckCircle2 size={14} color="#34d399" /> Downloaded MP3 Folder ({downloadedTracks.length})
              </span>
            </h3>
            {downloadedTracks.length > 0 && (
              <button
                type="button"
                className="pill-btn accent"
                style={{ height: 32, fontSize: '0.76rem' }}
                onClick={() => {
                  hapticMedium();
                  onPlayQueue(downloadedTracks.map((d) => d.track), false);
                }}
              >
                <Play size={13} fill="currentColor" /> Play All
              </button>
            )}
          </div>

          {downloads.some((d) => d.status === 'downloading' || d.status === 'paused') && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {downloads
                .filter((d) => d.status === 'downloading' || d.status === 'paused')
                .map((d) => (
                  <div key={d.id} className="track-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <div className="track-row-info">
                        <strong>{d.track.title}</strong>
                        <span>MP3 · {d.status.toUpperCase()} · {Math.round(d.progress)}%</span>
                      </div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button type="button" className="icon-btn" style={{ width: 30, height: 30 }} onClick={() => onToggleDownloadPause(d.id)}>
                          {d.status === 'paused' ? <Play size={12} /> : <Pause size={12} />}
                        </button>
                        <button type="button" className="icon-btn" style={{ width: 30, height: 30 }} onClick={() => onRemoveDownload(d.id)}>
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                    <div className="dl-progress-bar">
                      <div style={{ width: `${d.progress}%` }} />
                    </div>
                  </div>
                ))}
            </div>
          )}

          {downloadedTracks.length === 0 ? (
            <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.84rem' }}>
              No saved MP3 tracks yet. Use Download MP3 from the player &bull;&bull;&bull; menu or any song row.
            </p>
          ) : (
            <div className="track-list-stack">
              {downloadedTracks.map((item) => (
                <div key={item.track.id} className={`track-row ${currentTrack?.id === item.track.id ? 'current-row' : ''}`}>
                  <img
                    src={item.track.artworkUrl}
                    alt={item.track.title}
                    onClick={() => {
                      hapticLight();
                      onPlayDownloadedTrack(item);
                    }}
                    style={{ cursor: 'pointer' }}
                  />
                  <div
                    className="track-row-info"
                    onClick={() => {
                      hapticLight();
                      onPlayDownloadedTrack(item);
                    }}
                    style={{ cursor: 'pointer' }}
                  >
                    <strong style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      {cleanSongTitle(item.track.title)}
                      <CheckCircle2 size={13} color="#34d399" />
                    </strong>
                    <span>
                      {cleanArtistLabel(item.track.artist)} · {item.sizeBytes ? formatBytes(item.sizeBytes) : 'MP3'}
                      {item.cachedOffline ? ' · Offline Ready' : ' · Saved'}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="icon-btn"
                    style={{ width: 30, height: 30 }}
                    title="Delete from Downloaded folder"
                    onClick={() => {
                      hapticLight();
                      onDeleteDownloadedTrack(item.track.id);
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                  <button
                    type="button"
                    className="pill-btn accent"
                    style={{ height: 30, padding: '0 10px' }}
                    onClick={() => {
                      hapticLight();
                      onPlayDownloadedTrack(item);
                    }}
                    aria-label={`Play ${item.track.title}`}
                  >
                    <Play size={12} fill="currentColor" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ==========================================================================
   QUEUE VIEW (Up Next / Auto-Play Radio)
   ========================================================================== */
export function QueueView({
  queue,
  queueIndex,
  autoplayRadio,
  onToggleAutoplay,
  onJumpToIndex,
  onMoveItem,
  onRemoveItem,
  onRefillRadio,
}: {
  queue: Track[];
  queueIndex: number;
  autoplayRadio: boolean;
  onToggleAutoplay: () => void;
  onJumpToIndex: (idx: number) => void;
  onMoveItem: (from: number, to: number) => void;
  onRemoveItem: (idx: number) => void;
  onRefillRadio: () => void;
}) {
  return (
    <div className="page-view">
      <div className="section-head">
        <h2>Up Next &amp; Radio Queue</h2>
        <div className="chip-grid">
          <button type="button" className={`chip ${autoplayRadio ? 'active' : ''}`} onClick={onToggleAutoplay}>
            <Radio size={12} /> Autoplay Radio: {autoplayRadio ? 'ON' : 'OFF'}
          </button>
          <button type="button" className="pill-btn" style={{ height: 34 }} onClick={onRefillRadio}>
            Refill Radio
          </button>
        </div>
      </div>

      <div className="panel-card">
        {queue.map((t, idx) => {
          const isCurrent = idx === queueIndex;
          return (
            <div key={`${t.id}-${idx}`} className={`track-row ${isCurrent ? 'current-row' : ''}`}>
              <span className="queue-num">{idx + 1}</span>
              <img src={t.artworkUrl} alt={t.title} />
              <div className="track-row-info" onClick={() => onJumpToIndex(idx)} style={{ cursor: 'pointer' }}>
                <strong>
                  {t.title} {isCurrent && <span className="badge">Playing</span>}
                </strong>
                <span>{t.artist} · {t.source.toUpperCase()}</span>
              </div>
              <span className="track-dur">{formatTime(t.duration)}</span>
              <button
                type="button"
                className="icon-btn"
                style={{ width: 28, height: 28 }}
                disabled={idx === 0}
                onClick={() => onMoveItem(idx, idx - 1)}
                title="Move Up"
              >
                <ArrowUp size={13} />
              </button>
              <button
                type="button"
                className="icon-btn"
                style={{ width: 28, height: 28 }}
                disabled={idx === queue.length - 1}
                onClick={() => onMoveItem(idx, idx + 1)}
                title="Move Down"
              >
                <ArrowDown size={13} />
              </button>
              {!isCurrent && (
                <button
                  type="button"
                  className="icon-btn"
                  style={{ width: 28, height: 28 }}
                  onClick={() => onRemoveItem(idx)}
                  title="Remove"
                >
                  <X size={13} />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ==========================================================================
   LISTEN TOGETHER ROOMS VIEW
   ========================================================================== */
export function RoomsView({
  currentTrack,
  roomCode,
  participants,
  chatMessages,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onSendChat,
  onRequestQueueTrack,
  onPlayTrack,
}: {
  currentTrack: Track | null;
  roomCode: string | null;
  participants: RoomParticipant[];
  chatMessages: RoomChatMessage[];
  onCreateRoom: () => void;
  onJoinRoom: (code: string) => void;
  onLeaveRoom: () => void;
  onSendChat: (text: string) => void;
  onRequestQueueTrack: (t: Track) => void;
  onPlayTrack: (t: Track, startRadio?: boolean) => void;
}) {
  const [joinCode, setJoinCode] = useState('');
  const [chatInput, setChatInput] = useState('');

  return (
    <div className="page-view">
      <div className="panel-card">
        <h2 style={{ margin: 0, fontFamily: 'var(--font-display)', display: 'flex', alignItems: 'center', gap: 10 }}>
          <Users size={22} /> Listen Together Rooms
          {roomCode && <span className="badge ok">room:{roomCode}</span>}
        </h2>
        <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
          Drift-compensated Play/Pause/Seek/Skip sync (`Date.now() - updatedAt`), presence avatars, live chat &amp; song-queue requests. Open another tab with the same code to test instantly.
        </p>

        {!roomCode ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 460 }}>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                className="field-input"
                placeholder="Enter 6-char room code"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              />
              <button type="button" className="pill-btn" onClick={() => joinCode.trim() && onJoinRoom(joinCode.trim())}>
                Join
              </button>
            </div>
            <button type="button" className="pill-btn accent" style={{ alignSelf: 'flex-start' }} onClick={onCreateRoom}>
              <Users size={15} /> Create New Room
            </button>
          </div>
        ) : (
          <>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                {participants.map((p) => (
                  <span
                    key={p.id}
                    title={p.name}
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: '50%',
                      display: 'grid',
                      placeItems: 'center',
                      background: p.avatarColor,
                      color: '#061018',
                      fontWeight: 800,
                      fontSize: '0.75rem',
                    }}
                  >
                    {p.name.slice(0, 2).toUpperCase()}
                  </span>
                ))}
                <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                  {participants.length} listener{participants.length === 1 ? '' : 's'} online
                </span>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                {currentTrack && (
                  <button type="button" className="chip" onClick={() => onRequestQueueTrack(currentTrack)}>
                    Share Current Track
                  </button>
                )}
                <button type="button" className="pill-btn" onClick={onLeaveRoom}>
                  Leave Room
                </button>
              </div>
            </div>

            <div className="chat-log" style={{ maxHeight: 340 }}>
              {chatMessages.map((m) => (
                <div key={m.id} className="chat-msg">
                  <strong style={{ color: m.avatarColor }}>{m.senderName}: </strong>
                  <span>{m.text}</span>
                  {m.type === 'queue-request' && m.track && (
                    <button
                      type="button"
                      className="chip"
                      style={{ marginLeft: 8, padding: '2px 8px' }}
                      onClick={() => onPlayTrack(m.track!, true)}
                    >
                      Play {m.track.title}
                    </button>
                  )}
                </div>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!chatInput.trim()) return;
                onSendChat(chatInput.trim());
                setChatInput('');
              }}
              style={{ display: 'flex', gap: 8 }}
            >
              <input
                className="field-input"
                placeholder="Type a message..."
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
              />
              <button type="submit" className="pill-btn accent">
                <Send size={15} />
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
