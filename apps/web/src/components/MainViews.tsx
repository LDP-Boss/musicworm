import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Download,
  FolderOpen,
  Heart,
  ListMusic,
  Pause,
  Play,
  Plus,
  Radio,
  Search,
  Send,
  Sparkles,
  Trash2,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import type {
  AudioQuality,
  DownloadItem,
  Playlist,
  RoomChatMessage,
  RoomParticipant,
  Track,
  TrackSource,
} from '@have-n/shared';
import { DEMO_TRACKS } from '../data/catalog';
import { fixLocalMetadata, searchTracks } from '../lib/api';
import { formatTime } from '../lib/storage';

/* ==========================================================================
   DISCOVER / HOME VIEW
   ========================================================================== */
export function DiscoverView({
  currentTrack,
  favorites,
  onPlayTrack,
  onToggleFavorite,
  onEnqueueDownload,
}: {
  currentTrack: Track | null;
  favorites: Track[];
  onPlayTrack: (t: Track, startRadio?: boolean) => void;
  onToggleFavorite: (t: Track) => void;
  onEnqueueDownload: (t: Track, q: AudioQuality) => void;
}) {
  const [filter, setFilter] = useState<'all' | 'Telugu' | 'English' | 'Hindi' | 'Instrumental'>('all');

  const teluguTracks = DEMO_TRACKS.filter((t) => t.language === 'Telugu');
  const filtered = filter === 'all' ? DEMO_TRACKS : DEMO_TRACKS.filter((t) => t.language === filter);
  const hero = teluguTracks[0] ?? DEMO_TRACKS[0];

  return (
    <div className="page-view">
      <div className="discover-hero">
        <div className="discover-hero-text">
          <span className="badge">
            <Sparkles size={11} /> Trending Telugu &amp; Global
          </span>
          <h1>{hero.title}</h1>
          <p>{hero.artist} · {hero.album}</p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 14 }}>
            <button type="button" className="pill-btn accent" onClick={() => onPlayTrack(hero, true)}>
              <Play size={15} fill="currentColor" /> Play &amp; Start Radio
            </button>
            <button type="button" className="pill-btn" onClick={() => onToggleFavorite(hero)}>
              <Heart
                size={15}
                fill={favorites.some((f) => f.id === hero.id) ? '#fb7185' : 'none'}
                color={favorites.some((f) => f.id === hero.id) ? '#fb7185' : 'currentColor'}
              />
              Save
            </button>
          </div>
        </div>
        <img className="discover-hero-art" src={hero.artworkUrl} alt={hero.title} />
      </div>

      <div className="section-head">
        <h2>Discover Atmosphere</h2>
        <div className="chip-grid">
          {(['all', 'Telugu', 'English', 'Hindi', 'Instrumental'] as const).map((lang) => (
            <button
              key={lang}
              type="button"
              className={`chip ${filter === lang ? 'active' : ''}`}
              onClick={() => setFilter(lang)}
            >
              {lang === 'all' ? 'All' : lang}
            </button>
          ))}
        </div>
      </div>

      <div className="media-grid">
        {filtered.map((t) => {
          const isCurrent = currentTrack?.id === t.id;
          const isFav = favorites.some((f) => f.id === t.id);
          return (
            <article key={t.id} className={`media-card ${isCurrent ? 'active' : ''}`}>
              <div className="media-card-art-wrap" onClick={() => onPlayTrack(t, true)}>
                <img src={t.artworkUrl} alt={t.title} />
                <span className="source-badge">{t.source}</span>
                <button type="button" className="media-play-fab" aria-label={`Play ${t.title}`}>
                  <Play size={18} fill="currentColor" style={{ marginLeft: 2 }} />
                </button>
              </div>
              <div className="media-card-meta">
                <strong title={t.title}>{t.title}</strong>
                <span title={t.artist}>{t.artist}</span>
              </div>
              <div className="media-card-actions">
                <span className="badge muted">{t.language || t.genre}</span>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button
                    type="button"
                    className="icon-btn"
                    style={{ width: 28, height: 28 }}
                    onClick={() => onToggleFavorite(t)}
                    title="Favorite"
                  >
                    <Heart size={13} fill={isFav ? '#fb7185' : 'none'} color={isFav ? '#fb7185' : 'currentColor'} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    style={{ width: 28, height: 28 }}
                    onClick={() => onEnqueueDownload(t, '320kbps')}
                    title="Download"
                  >
                    <Download size={13} />
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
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

/* ==========================================================================
   SEARCH VIEW (JioSaavn, Gaana, YouTube Music-only + Live Auto-Suggest)
   ========================================================================== */
export function SearchView({
  favorites,
  onPlayTrack,
  onToggleFavorite,
  onEnqueueDownload,
}: {
  favorites: Track[];
  onPlayTrack: (t: Track, startRadio?: boolean) => void;
  onToggleFavorite: (t: Track) => void;
  onEnqueueDownload: (t: Track, q: AudioQuality) => void;
}) {
  const [query, setQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | TrackSource>('all');
  const [results, setResults] = useState<Track[]>(DEMO_TRACKS);
  const [loading, setLoading] = useState(false);
  const [warning, setWarning] = useState<string | null>(null);

  // Live auto-suggest state
  const [suggestions, setSuggestions] = useState<Track[]>([]);
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [activeSuggestIdx, setActiveSuggestIdx] = useState(-1);
  const searchWrapRef = useRef<HTMLDivElement | null>(null);
  const suggestAbortRef = useRef<AbortController | null>(null);

  const runSearch = async (q: string) => {
    setSuggestOpen(false);
    setActiveSuggestIdx(-1);
    setLoading(true);
    setWarning(null);
    try {
      const res = await searchTracks(q);
      setResults(res.results);
      if (res.warnings?.length) setWarning(res.warnings[0]);
    } finally {
      setLoading(false);
    }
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

  // Debounced live autocomplete (~200ms) with AbortController
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      suggestAbortRef.current?.abort();
      setSuggestions([]);
      setSuggestOpen(false);
      setSuggestLoading(false);
      setActiveSuggestIdx(-1);
      return;
    }

    const timer = window.setTimeout(() => {
      suggestAbortRef.current?.abort();
      const controller = new AbortController();
      suggestAbortRef.current = controller;
      setSuggestLoading(true);
      setSuggestOpen(true);

      searchTracks(trimmed, { limit: 12, signal: controller.signal })
        .then((res) => {
          if (controller.signal.aborted) return;
          setSuggestions(rankSuggestions(res.results, trimmed));
          setActiveSuggestIdx(-1);
        })
        .catch(() => {
          // Aborted or failed; leave existing state untouched
        })
        .finally(() => {
          if (!controller.signal.aborted) setSuggestLoading(false);
        });
    }, 200);

    return () => {
      clearTimeout(timer);
    };
  }, [query]);

  // Cancel any in-flight suggest call on unmount
  useEffect(() => () => suggestAbortRef.current?.abort(), []);

  const visible = sourceFilter === 'all' ? results : results.filter((t) => t.source === sourceFilter);

  const handleSelectSuggestion = (track: Track) => {
    setQuery(track.title);
    setSuggestOpen(false);
    setActiveSuggestIdx(-1);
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
        <h2 style={{ margin: 0, fontFamily: 'var(--font-display)' }}>Search Music</h2>
        <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-muted)' }}>
          Aggregating JioSaavn, Gaana, and strict YouTube Music-only (videoCategoryId=10).
        </p>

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
                    setQuery('');
                    setSuggestions([]);
                    setSuggestOpen(false);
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
              {suggestLoading && suggestions.length === 0 ? (
                <div className="suggest-empty">Finding popular matches for &ldquo;{query}&rdquo;...</div>
              ) : suggestions.length === 0 ? (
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
                      <strong>{item.title}</strong>
                      <span>
                        {item.artist} · {item.source.toUpperCase()}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ width: 28, height: 28 }}
                      title="Fill search & view all results"
                      onClick={(e) => {
                        e.stopPropagation();
                        setQuery(item.title);
                        void runSearch(item.title);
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
          {(['all', 'jiosaavn', 'gaana', 'youtube', 'spotify', 'demo'] as const).map((src) => (
            <button
              key={src}
              type="button"
              className={`chip ${sourceFilter === src ? 'active' : ''}`}
              onClick={() => setSourceFilter(src)}
            >
              {src === 'all' ? 'All Sources' : src.toUpperCase()}
            </button>
          ))}
        </div>

        <div className="chip-grid">
          {['Telugu melody', 'Tollywood synth', 'Lo-Fi', 'Sid Sriram', 'Ambient'].map((chip) => (
            <button
              key={chip}
              type="button"
              className="chip"
              onClick={() => {
                setQuery(chip);
                void runSearch(chip);
              }}
            >
              {chip}
            </button>
          ))}
        </div>

        {warning && <div style={{ fontSize: '0.76rem', color: 'var(--bg-accent)' }}>{warning}</div>}
      </div>

      <div className="panel-card">
        <h3 className="panel-card-title">
          <span>Results ({visible.length})</span>
          <span className="badge ok">Click Play → Auto-Radio</span>
        </h3>
        <div className="track-list-stack">
          {visible.map((t) => {
            const isFav = favorites.some((f) => f.id === t.id);
            return (
              <div key={t.id} className="track-row">
                <img src={t.artworkUrl} alt={t.title} />
                <div className="track-row-info">
                  <strong>{t.title}</strong>
                  <span>
                    {t.artist} · {t.album} · {t.source.toUpperCase()} {t.language ? `· ${t.language}` : ''}
                  </span>
                </div>
                <span className="track-dur">{formatTime(t.duration)}</span>
                <button type="button" className="icon-btn" style={{ width: 32, height: 32 }} onClick={() => onToggleFavorite(t)}>
                  <Heart size={14} fill={isFav ? '#fb7185' : 'none'} color={isFav ? '#fb7185' : 'currentColor'} />
                </button>
                <button type="button" className="icon-btn" style={{ width: 32, height: 32 }} onClick={() => onEnqueueDownload(t, '320kbps')}>
                  <Download size={14} />
                </button>
                <button type="button" className="pill-btn accent" style={{ height: 32, padding: '0 12px' }} onClick={() => onPlayTrack(t, true)}>
                  <Play size={13} fill="currentColor" /> Play
                </button>
              </div>
            );
          })}
        </div>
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
  onPlayTrack,
  onToggleFavorite,
  onCreatePlaylist,
  onDeletePlaylist,
  onAddTrackToPlaylist,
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
  onPlayTrack: (t: Track, startRadio?: boolean) => void;
  onToggleFavorite: (t: Track) => void;
  onCreatePlaylist: (name: string) => void;
  onDeletePlaylist: (id: string) => void;
  onAddTrackToPlaylist: (playlistId: string, track: Track) => void;
  onAddLocalTracks: (tracks: Track[]) => void;
  onUpdateLocalTrack: (id: string, patch: Partial<Track>) => void;
  onToggleDownloadPause: (id: string) => void;
  onRemoveDownload: (id: string) => void;
}) {
  const [subTab, setSubTab] = useState<'favorites' | 'playlists' | 'local' | 'downloads'>('favorites');
  const [newPlName, setNewPlName] = useState('');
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
        <div className="chip-grid">
          <button type="button" className={`chip ${subTab === 'favorites' ? 'active' : ''}`} onClick={() => setSubTab('favorites')}>
            Favorites ({favorites.length})
          </button>
          <button type="button" className={`chip ${subTab === 'playlists' ? 'active' : ''}`} onClick={() => setSubTab('playlists')}>
            Playlists ({playlists.length})
          </button>
          <button type="button" className={`chip ${subTab === 'local' ? 'active' : ''}`} onClick={() => setSubTab('local')}>
            Local Files ({localTracks.length})
          </button>
          <button type="button" className={`chip ${subTab === 'downloads' ? 'active' : ''}`} onClick={() => setSubTab('downloads')}>
            Downloads ({downloads.length})
          </button>
        </div>
      </div>

      {subTab === 'favorites' && (
        <div className="panel-card">
          {favorites.length === 0 ? (
            <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.86rem' }}>
              No favorites yet. Tap the heart icon on any track to collect it here.
            </p>
          ) : (
            favorites.map((t) => (
              <div key={t.id} className="track-row">
                <img src={t.artworkUrl} alt={t.title} />
                <div className="track-row-info">
                  <strong>{t.title}</strong>
                  <span>{t.artist} · {formatTime(t.duration)}</span>
                </div>
                <button type="button" className="icon-btn" style={{ width: 32, height: 32 }} onClick={() => onToggleFavorite(t)}>
                  <Heart size={14} fill="#fb7185" color="#fb7185" />
                </button>
                <button type="button" className="pill-btn accent" style={{ height: 32, padding: '0 12px' }} onClick={() => onPlayTrack(t, true)}>
                  <Play size={13} fill="currentColor" />
                </button>
              </div>
            ))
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
          {playlists.map((pl) => (
            <div key={pl.id} className="track-row" style={{ justifyContent: 'space-between' }}>
              <div className="track-row-info">
                <strong style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <ListMusic size={15} /> {pl.name}
                </strong>
                <span>{pl.trackIds.length} tracks</span>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                {currentTrack && (
                  <button type="button" className="chip" onClick={() => onAddTrackToPlaylist(pl.id, currentTrack)}>
                    + Add Current
                  </button>
                )}
                {!pl.isSystem && (
                  <button type="button" className="icon-btn" style={{ width: 32, height: 32 }} onClick={() => onDeletePlaylist(pl.id)}>
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            </div>
          ))}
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
          {downloads.length === 0 ? (
            <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-muted)' }}>
              No active downloads. Click the download button on any track in Discover or Search.
            </p>
          ) : (
            downloads.map((d) => (
              <div key={d.id} className="track-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <div className="track-row-info">
                    <strong>{d.track.title}</strong>
                    <span>{d.quality} · {d.status.toUpperCase()} · {Math.round(d.progress)}%</span>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {d.status !== 'completed' && (
                      <button type="button" className="icon-btn" style={{ width: 30, height: 30 }} onClick={() => onToggleDownloadPause(d.id)}>
                        {d.status === 'paused' ? <Play size={12} /> : <Pause size={12} />}
                      </button>
                    )}
                    <button type="button" className="icon-btn" style={{ width: 30, height: 30 }} onClick={() => onRemoveDownload(d.id)}>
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
