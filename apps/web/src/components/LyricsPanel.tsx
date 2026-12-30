import { useEffect, useMemo, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import type { LyricsResponse } from '@have-n/shared';

interface Props {
  lyrics: LyricsResponse | null;
  currentTime: number;
  lyricScale: number;
  onSeek: (sec: number) => void;
}

type LyricsDisplayMode = 'telugu' | 'roman' | 'both';

const TELUGU_VOWELS: Record<string, string> = {
  'అ': 'a', 'ఆ': 'aa', 'ఇ': 'i', 'ఈ': 'ee', 'ఉ': 'u', 'ఊ': 'oo',
  'ఋ': 'ru', 'ౠ': 'roo', 'ఎ': 'e', 'ఏ': 'e', 'ఐ': 'ai',
  'ఒ': 'o', 'ఓ': 'o', 'ఔ': 'au',
};

const TELUGU_CONSONANTS: Record<string, string> = {
  'క': 'k', 'ఖ': 'kh', 'గ': 'g', 'ఘ': 'gh', 'ఙ': 'ng',
  'చ': 'ch', 'ఛ': 'chh', 'జ': 'j', 'ఝ': 'jh', 'ఞ': 'ny',
  'ట': 'T', 'ఠ': 'Th', 'డ': 'D', 'ఢ': 'Dh', 'ణ': 'N',
  'త': 't', 'థ': 'th', 'ద': 'd', 'ధ': 'dh', 'న': 'n',
  'ప': 'p', 'ఫ': 'ph', 'బ': 'b', 'భ': 'bh', 'మ': 'm',
  'య': 'y', 'ర': 'r', 'ఱ': 'r', 'ల': 'l', 'ళ': 'L',
  'వ': 'v', 'శ': 'sh', 'ష': 'sh', 'స': 's', 'హ': 'h',
};

const TELUGU_VOWEL_SIGNS: Record<string, string> = {
  'ా': 'aa', 'ి': 'i', 'ీ': 'ee', 'ు': 'u', 'ూ': 'oo',
  'ృ': 'ru', 'ౄ': 'roo', 'ె': 'e', 'ే': 'e', 'ై': 'ai',
  'ొ': 'o', 'ో': 'o', 'ౌ': 'au',
};

function transliterateTelugu(value: string): string {
  const chars = Array.from(value);
  let output = '';

  for (let i = 0; i < chars.length; i++) {
    const char = chars[i];

    if (TELUGU_VOWELS[char]) {
      output += TELUGU_VOWELS[char];
      continue;
    }

    if (TELUGU_CONSONANTS[char]) {
      output += TELUGU_CONSONANTS[char];
      const next = chars[i + 1];

      if (next !== undefined && TELUGU_VOWEL_SIGNS[next]) {
        output += TELUGU_VOWEL_SIGNS[next];
        i++;
      } else if (next === '్') {
        // Virama removes the consonant's inherent vowel.
        i++;
      } else {
        output += 'a';
      }
      continue;
    }

    if (char === 'ం' || char === 'ఁ') {
      output += 'm';
    } else if (char === 'ః') {
      output += 'h';
    } else if (char === '్') {
      // A standalone virama has no spoken sound.
    } else {
      output += char;
    }
  }

  return output;
}

function containsTelugu(value: string): boolean {
  return /[\u0C00-\u0C7F]/.test(value);
}

export function LyricsPanel({ lyrics, currentTime, lyricScale, onSeek }: Props) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const activeRef = useRef<HTMLButtonElement | null>(null);
  const [displayMode, setDisplayMode] = useState<LyricsDisplayMode>('both');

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
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          {(['telugu', 'roman', 'both'] as LyricsDisplayMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={displayMode === mode}
              onClick={() => setDisplayMode(mode)}
              style={{
                border: '1px solid var(--border-subtle, rgba(255,255,255,.16))',
                borderRadius: 999,
                padding: '4px 8px',
                color: displayMode === mode ? 'var(--text-primary, #fff)' : 'var(--text-muted)',
                background: displayMode === mode ? 'var(--bg-accent-soft, rgba(255,255,255,.12))' : 'transparent',
                fontSize: 11,
                cursor: 'pointer',
              }}
            >
              {mode === 'telugu' ? 'తెలుగు' : mode === 'roman' ? 'Roman' : 'Both'}
            </button>
          ))}
        </span>
      </div>

      <div className="lyrics-scroll" ref={scrollRef}>
        {lyrics?.lines?.length ? (
          lyrics.lines.map((line, i) => {
            const state = i === activeIndex ? 'active' : i < activeIndex ? 'past' : '';
            const hasTelugu = containsTelugu(line.text);
            const romanText = hasTelugu ? transliterateTelugu(line.text) : line.text;

            return (
              <button
                key={`${i}-${line.time}`}
                ref={i === activeIndex ? activeRef : undefined}
                type="button"
                className={`lyric-line ${state}`}
                onClick={() => onSeek(line.time)}
              >
                {displayMode !== 'roman' && (
                  <span style={{ display: 'block' }}>{line.text}</span>
                )}
                {displayMode !== 'telugu' && hasTelugu && (
                  <span
                    lang="en-Latn"
                    style={{
                      display: 'block',
                      marginTop: 3,
                      fontSize: '0.72em',
                      lineHeight: 1.45,
                      opacity: displayMode === 'both' ? 0.72 : 1,
                      fontWeight: 400,
                    }}
                  >
                    {romanText}
                  </span>
                )}
                {displayMode === 'roman' && !hasTelugu && (
                  <span style={{ display: 'block' }}>{line.text}</span>
                )}
              </button>
            );
          })
        ) : (
          <div style={{ color: 'var(--text-muted)', padding: '24px 0', textAlign: 'center' }}>
            Searching for available lyrics...
          </div>
        )}
      </div>
    </section>
  );
}
