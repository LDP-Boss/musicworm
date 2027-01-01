import { useEffect, useMemo, useRef } from 'react';
import { Sparkles } from 'lucide-react';
import type { LyricsResponse } from '@have-n/shared';

interface Props {
  lyrics: LyricsResponse | null;
  currentTime: number;
  lyricScale: number;
  onSeek: (sec: number) => void;
}

function formatSourceTag(lyrics: LyricsResponse | null): string {
  if (!lyrics || lyrics.source === 'none') return 'Lyrics unavailable';
  const label =
    lyrics.source === 'lrclib'
      ? 'LRCLIB'
      : lyrics.source === 'youtube-music'
        ? 'YouTube Music'
        : lyrics.source === 'lyrics-ovh'
          ? 'lyrics.ovh'
          : lyrics.source.toUpperCase();
  return `${lyrics.synced ? 'Synced' : 'Lyrics'} • ${label}`;
}

export function LyricsPanel({ lyrics, currentTime, lyricScale, onSeek }: Props) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const activeRef = useRef<HTMLButtonElement | null>(null);

  const isSynced = Boolean(lyrics?.synced && lyrics.lines.some((l) => l.time >= 0));

  const activeIndex = useMemo(() => {
    if (!isSynced || !lyrics?.lines?.length) return -1;
    let idx = 0;
    for (let i = 0; i < lyrics.lines.length; i++) {
      if (lyrics.lines[i].time <= currentTime + 0.25) idx = i;
      else break;
    }
    return idx;
  }, [isSynced, lyrics, currentTime]);

  useEffect(() => {
    if (!isSynced) return;
    const el = activeRef.current;
    const container = scrollRef.current;
    if (!el || !container) return;
    const targetTop = el.offsetTop - container.clientHeight * 0.4 + el.clientHeight * 0.5;
    container.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
  }, [isSynced, activeIndex]);

  const sourceTag = formatSourceTag(lyrics);

  return (
    <section
      className="lyrics-panel"
      style={{ '--lyric-scale': lyricScale } as React.CSSProperties}
      aria-label="Lyrics"
    >
      <div className="lyrics-header">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Sparkles size={12} style={{ color: 'var(--lyrics-accent, var(--bg-accent))' }} />
          {sourceTag}
        </span>
        {isSynced && <span style={{ opacity: 0.72 }}>Tap line to seek</span>}
      </div>

      <div className={`lyrics-scroll ${isSynced ? 'is-synced' : 'is-plain'}`} ref={scrollRef}>
        {lyrics?.lines?.length ? (
          isSynced ? (
            lyrics.lines.map((line, i) => {
              const state = i === activeIndex ? 'active' : i < activeIndex ? 'past' : 'upcoming';
              return (
                <button
                  key={`${i}-${line.time}`}
                  ref={i === activeIndex ? activeRef : undefined}
                  type="button"
                  className={`lyric-line ${state}`}
                  onClick={() => onSeek(line.time)}
                >
                  {line.text}
                </button>
              );
            })
          ) : (
            <div className="plain-lyrics-body">
              {lyrics.lines.map((line, i) =>
                line.text ? (
                  <p key={i} className="plain-lyric-line">
                    {line.text}
                  </p>
                ) : (
                  <div key={i} className="plain-lyric-gap" />
                ),
              )}
            </div>
          )
        ) : (
          <div className="lyrics-empty-state">
            {lyrics?.source === 'none'
              ? 'No lyrics found for this track yet.'
              : 'Looking up lyrics...'}
          </div>
        )}
      </div>
    </section>
  );
}
