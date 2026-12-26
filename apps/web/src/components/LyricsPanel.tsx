import { useEffect, useMemo, useRef } from 'react';
import { Sparkles } from 'lucide-react';
import type { LyricsResponse } from '@have-n/shared';

interface Props {
  lyrics: LyricsResponse | null;
  currentTime: number;
  lyricScale: number;
  onSeek: (sec: number) => void;
}

export function LyricsPanel({ lyrics, currentTime, lyricScale, onSeek }: Props) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const activeRef = useRef<HTMLButtonElement | null>(null);

  const activeIndex = useMemo(() => {
    if (!lyrics?.lines?.length) return -1;
    let idx = 0;
    for (let i = 0; i < lyrics.lines.length; i++) {
      if (lyrics.lines[i].time <= currentTime + 0.25) idx = i;
      else break;
    }
    return idx;
  }, [lyrics, currentTime]);

  useEffect(() => {
    const el = activeRef.current;
    const container = scrollRef.current;
    if (!el || !container) return;
    const top = el.offsetTop - container.clientHeight * 0.36;
    container.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
  }, [activeIndex]);

  return (
    <section
      className="lyrics-panel"
      style={{ '--lyric-scale': lyricScale } as React.CSSProperties}
      aria-label="Synced Lyrics"
    >
      <div className="lyrics-header">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Sparkles size={13} />
          Synced Lyrics {lyrics?.source ? `· ${lyrics.source.toUpperCase()}` : ''}
        </span>
        <span>{lyrics?.synced ? 'Tap any line to seek' : 'Plain text'}</span>
      </div>

      <div className="lyrics-scroll" ref={scrollRef}>
        {lyrics?.lines?.length ? (
          lyrics.lines.map((line, i) => {
            const state = i === activeIndex ? 'active' : i < activeIndex ? 'past' : '';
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
          <div style={{ color: 'var(--text-muted)', padding: '24px 0', textAlign: 'center' }}>
            Searching LRCLIB for time-synced lyrics...
          </div>
        )}
      </div>
    </section>
  );
}
