import { useEffect, useRef } from 'react';

interface Props {
  bars: number[];
  isPlaying: boolean;
}

/**
 * Soft, translucent <canvas> audio spectrum layered behind the mini player progress bar.
 * Reads live theme accent variables and smoothly settles flat when paused.
 */
export function MiniSpectrumCanvas({ bars, isPlaying }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const smoothRef = useRef<number[]>(new Array(32).fill(0));
  const barsRef = useRef<number[]>(bars);
  const playingRef = useRef<boolean>(isPlaying);

  barsRef.current = bars;
  playingRef.current = isPlaying;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let raf = 0;
    let frame = 0;
    let c1 = '#22d3ee';
    let c2 = '#818cf8';

    const readColors = () => {
      const cs = getComputedStyle(document.documentElement);
      c1 = cs.getPropertyValue('--bg-accent').trim() || '#22d3ee';
      c2 = cs.getPropertyValue('--bg-accent-2').trim() || '#818cf8';
    };
    readColors();

    const draw = () => {
      if (document.hidden) {
        raf = requestAnimationFrame(draw);
        return;
      }

      if (frame % 90 === 0) readColors();
      frame++;

      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.floor(rect.width * dpr));
      const h = Math.max(1, Math.floor(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }

      ctx.clearRect(0, 0, w, h);

      const count = 32;
      const src = barsRef.current;
      const smooth = smoothRef.current;
      const active = playingRef.current && !prefersReduced;

      const gap = 3 * dpr;
      const barW = Math.max(2 * dpr, (w - gap * (count - 1)) / count);

      const grad = ctx.createLinearGradient(0, h, w, 0);
      grad.addColorStop(0, c1);
      grad.addColorStop(1, c2);
      ctx.fillStyle = grad;

      for (let i = 0; i < count; i++) {
        const srcIdx = Math.min(src.length - 1, Math.floor((i / count) * src.length));
        const target = active ? (src[srcIdx] ?? 0) : 0;
        // Soft exponential smoothing so bars glide gracefully
        smooth[i] += (target - smooth[i]) * (active ? 0.16 : 0.08);
        const barH = Math.max(1.5 * dpr, smooth[i] * h * 0.85);
        const x = i * (barW + gap);
        const y = h - barH;
        const r = Math.min(barW / 2, 3 * dpr);

        ctx.globalAlpha = active ? 0.16 + smooth[i] * 0.22 : 0.06;
        ctx.beginPath();
        ctx.roundRect(x, y, barW, barH, [r, r, 0, 0]);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  return <canvas ref={canvasRef} className="mini-spectrum-canvas" aria-hidden="true" />;
}
