import { useRef, useState } from 'react';
import { formatTime } from '../lib/storage';

interface Props {
  currentTime: number;
  duration: number;
  onSeek: (sec: number) => void;
  compact?: boolean;
}

/**
 * Full Neon Progress Line:
 * - Translucent track
 * - Glowing --bg-accent -> --bg-accent-2 gradient fill with layered box-shadow glow
 * - Smooth hover/drag thumb indicator
 * - Live elapsed & total timestamps
 */
export function NeonProgressLine({ currentTime, duration, onSeek, compact = false }: Props) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [hoverPct, setHoverPct] = useState<number | null>(null);
  const [dragPct, setDragPct] = useState<number | null>(null);

  const safeDur = Math.max(1, duration || 1);
  const livePct = Math.max(0, Math.min(100, (currentTime / safeDur) * 100));
  const displayPct = dragPct !== null ? dragPct : livePct;
  const displaySec = (displayPct / 100) * safeDur;

  const pctFromClientX = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    return Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
  };

  return (
    <div className={`neon-progress-wrap ${compact ? 'compact' : ''}`}>
      <span className="neon-time">{formatTime(displaySec)}</span>

      <div
        ref={trackRef}
        className={`neon-track-hitbox ${dragging ? 'dragging' : ''}`}
        role="slider"
        tabIndex={0}
        aria-label="Track progress"
        aria-valuemin={0}
        aria-valuemax={Math.round(safeDur)}
        aria-valuenow={Math.round(displaySec)}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragging(true);
          const pct = pctFromClientX(e.clientX);
          setDragPct(pct);
          onSeek((pct / 100) * safeDur);
        }}
        onPointerMove={(e) => {
          const pct = pctFromClientX(e.clientX);
          setHoverPct(pct);
          if (dragging) {
            setDragPct(pct);
          }
        }}
        onPointerUp={(e) => {
          if (dragging) {
            const pct = pctFromClientX(e.clientX);
            onSeek((pct / 100) * safeDur);
          }
          setDragging(false);
          setDragPct(null);
        }}
        onPointerLeave={() => {
          setHoverPct(null);
          if (!dragging) setDragPct(null);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') onSeek(Math.min(safeDur, currentTime + 5));
          if (e.key === 'ArrowLeft') onSeek(Math.max(0, currentTime - 5));
        }}
      >
        <div className="neon-track">
          {hoverPct !== null && !dragging && (
            <div className="neon-hover-ghost" style={{ width: `${hoverPct}%` }} />
          )}
          <div className="neon-fill" style={{ width: `${displayPct}%` }} />
          <div className="neon-thumb" style={{ left: `${displayPct}%` }} />
        </div>
      </div>

      <span className="neon-time">{formatTime(safeDur)}</span>
    </div>
  );
}
