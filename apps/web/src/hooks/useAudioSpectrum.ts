import { useEffect, useRef } from 'react';
import { audioEngine } from '../lib/audioEngine';

export type VisualizerStyle = 'bars' | 'wave' | 'orb' | 'dots' | 'glow';

export const VISUALIZER_STYLE_KEY = 'opplayer_visualizer_style_v1';

export const VISUALIZER_STYLES: VisualizerStyle[] = ['bars', 'wave', 'orb', 'dots', 'glow'];

export const VISUALIZER_STYLE_LABELS: Record<VisualizerStyle, string> = {
  bars: 'Bars',
  wave: 'Wave',
  orb: 'Orb',
  dots: 'Dots',
  glow: 'Glow',
};

export function loadVisualizerStyle(): VisualizerStyle {
  try {
    const raw = localStorage.getItem(VISUALIZER_STYLE_KEY);
    if (
      raw === 'bars' ||
      raw === 'wave' ||
      raw === 'orb' ||
      raw === 'dots' ||
      raw === 'glow'
    ) {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return 'bars';
}

export function saveVisualizerStyle(style: VisualizerStyle): void {
  try {
    localStorage.setItem(VISUALIZER_STYLE_KEY, style);
  } catch {
    // ignore storage errors
  }
}

export function getNextVisualizerStyle(current: VisualizerStyle): VisualizerStyle {
  const idx = VISUALIZER_STYLES.indexOf(current);
  return VISUALIZER_STYLES[(idx + 1) % VISUALIZER_STYLES.length];
}

const REST_SCALE = 0.12;

/**
 * Single shared Web Audio API spectrum hook powering ALL 5 Mini Player visualizer styles:
 * - "bars": symmetric bass-weighted vertical bars via GPU `transform: scaleY(...)`
 * - "wave": smooth accent-tinted waveform curve on a HiDPI-aware `<canvas>`
 * - "orb":  soft beat-reactive radial halo/ring pulsing via CSS vars around the thumbnail
 * - "dots": retro stacked equalizer dots with gentle peak decay on `<canvas>`
 * - "glow": minimal beat-reactive shimmer along the bottom progress edge
 *
 * Reuses ONE pre-allocated Uint8Array buffer and ONE requestAnimationFrame loop.
 * Pauses cleanly when `isPlaying === false` (after settling) or `document.hidden === true`.
 * Falls back to "glow" automatically in Efficiency Mode, and uses a subtle low-amplitude
 * idle pulse during YouTube IFrame playback where Web Audio cannot read cross-origin audio.
 */
export function useAudioSpectrum(
  isPlaying: boolean,
  style: VisualizerStyle = 'bars',
  barCount = 32,
  ecoMode = false,
  accentColor?: string,
) {
  const effectiveStyle: VisualizerStyle = ecoMode ? 'glow' : style;

  const barRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const orbRef = useRef<HTMLSpanElement | null>(null);
  const glowRef = useRef<HTMLSpanElement | null>(null);

  const smoothRef = useRef<number[]>(new Array(Math.max(32, barCount)).fill(REST_SCALE));
  const peaksRef = useRef<number[]>(new Array(24).fill(0));
  const dataRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const phaseRef = useRef(0);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let rafId: number | null = null;
    let disposed = false;
    let lastFrameTs = 0;
    const minFrameGapMs = ecoMode ? 50 : 0; // ~20 FPS in Efficiency Mode

    const readAccent = () => {
      if (accentColor && accentColor.trim()) return accentColor.trim();
      const cs = getComputedStyle(document.documentElement);
      return (
        cs.getPropertyValue('--lyrics-accent').trim() ||
        cs.getPropertyValue('--bg-accent').trim() ||
        '#22d3ee'
      );
    };

    const readSecondaryAccent = () => {
      const cs = getComputedStyle(document.documentElement);
      return cs.getPropertyValue('--bg-accent-2').trim() || '#818cf8';
    };

    const stopLoop = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const tick = (ts: number) => {
      if (disposed || document.hidden) {
        rafId = null;
        return;
      }
      if (minFrameGapMs > 0 && ts - lastFrameTs < minFrameGapMs) {
        rafId = requestAnimationFrame(tick);
        return;
      }
      lastFrameTs = ts;

      const count = effectiveStyle === 'bars' ? barCount : effectiveStyle === 'dots' ? 20 : 32;
      const smooth = smoothRef.current;
      const backend = audioEngine.getActiveBackend();
      const analyser = audioEngine.getAnalyserNode();
      const active = isPlaying && !prefersReduced;
      let maxDelta = 0;
      let bassEnergy = 0;

      if (active && backend === 'html5' && analyser) {
        const binCount = analyser.frequencyBinCount; // 64 bins when fftSize=128
        if (!dataRef.current || dataRef.current.length !== binCount) {
          dataRef.current = new Uint8Array(new ArrayBuffer(binCount));
        }
        analyser.getByteFrequencyData(dataRef.current);
        const bins = dataRef.current;
        const usableBins = Math.max(8, Math.floor(binCount * 0.72));
        const half = (count - 1) / 2;

        // Average low bass bins (0..6) for strong, visible orb/glow beat punch
        let bSum = 0;
        const bCount = Math.min(7, binCount);
        for (let b = 0; b < bCount; b++) bSum += bins[b] ?? 0;
        bassEnergy = Math.min(1, (bSum / (bCount * 255)) * 1.42);

        for (let i = 0; i < count; i++) {
          const norm = Math.abs((i - half) / Math.max(1, half));
          const mappedBin = Math.min(
            usableBins - 1,
            Math.floor(Math.pow(norm, 1.35) * (usableBins - 1)),
          );
          const raw = (bins[mappedBin] ?? 0) / 255;
          const nextBin = Math.min(usableBins - 1, mappedBin + 1);
          const avg = raw * 0.72 + ((bins[nextBin] ?? 0) / 255) * 0.28;
          const bassBoost = 1 + (1 - norm) * 0.52;
          const target = Math.max(REST_SCALE, Math.min(1, avg * bassBoost));

          const prev = smooth[i] ?? REST_SCALE;
          const lerp = target > prev ? 0.52 : 0.18; // snappier beat attack, smooth decay
          const next = prev + (target - prev) * lerp;
          smooth[i] = next;
          maxDelta = Math.max(maxDelta, Math.abs(next - REST_SCALE));
        }
      } else if (active && backend === 'youtube-iframe') {
        phaseRef.current += 0.055;
        const half = (count - 1) / 2;
        bassEnergy = 0.24 + 0.18 * (0.5 + 0.5 * Math.sin(phaseRef.current * 1.4));
        for (let i = 0; i < count; i++) {
          const norm = Math.abs((i - half) / Math.max(1, half));
          const wave =
            0.22 +
            0.18 * (1 - norm * 0.55) * (0.5 + 0.5 * Math.sin(phaseRef.current - norm * 3.4)) +
            0.07 * (0.5 + 0.5 * Math.sin(phaseRef.current * 1.7 + i * 0.55));
          const target = Math.max(REST_SCALE, Math.min(0.7, wave));
          const prev = smooth[i] ?? REST_SCALE;
          const next = prev + (target - prev) * 0.18;
          smooth[i] = next;
          maxDelta = Math.max(maxDelta, Math.abs(next - REST_SCALE));
        }
      } else {
        bassEnergy = 0;
        for (let i = 0; i < count; i++) {
          const prev = smooth[i] ?? REST_SCALE;
          const next = prev + (REST_SCALE - prev) * 0.14;
          smooth[i] = Math.abs(next - REST_SCALE) < 0.004 ? REST_SCALE : next;
          maxDelta = Math.max(maxDelta, Math.abs(smooth[i] - REST_SCALE));
        }
      }

      // Render active style using the SAME buffer (zero extra audio processing)
      if (effectiveStyle === 'bars') {
        const nodes = barRefs.current;
        for (let i = 0; i < barCount; i++) {
          const el = nodes[i];
          if (!el) continue;
          el.style.transform = `scaleY(${(smooth[i] ?? REST_SCALE).toFixed(3)})`;
        }
      } else if (effectiveStyle === 'wave' || effectiveStyle === 'dots') {
        const canvas = canvasRef.current;
        if (canvas) {
          const ctx = canvas.getContext('2d');
          if (ctx) {
            const rect = canvas.getBoundingClientRect();
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            const w = Math.max(1, Math.floor(rect.width * dpr));
            const h = Math.max(1, Math.floor(rect.height * dpr));
            if (canvas.width !== w || canvas.height !== h) {
              canvas.width = w;
              canvas.height = h;
            }
            ctx.clearRect(0, 0, w, h);

            const c1 = readAccent();
            const c2 = readSecondaryAccent();

            if (effectiveStyle === 'wave') {
              const grad = ctx.createLinearGradient(0, 0, w, 0);
              grad.addColorStop(0, c1);
              grad.addColorStop(0.5, c2);
              grad.addColorStop(1, c1);

              ctx.beginPath();
              const stepX = w / Math.max(1, count - 1);
              for (let i = 0; i < count; i++) {
                const v = smooth[i] ?? REST_SCALE;
                const x = i * stepX;
                const y = h - (v * h * 0.72 + 4 * dpr);
                if (i === 0) {
                  ctx.moveTo(x, y);
                } else {
                  const prevX = (i - 1) * stepX;
                  const prevV = smooth[i - 1] ?? REST_SCALE;
                  const prevY = h - (prevV * h * 0.72 + 4 * dpr);
                  const midX = (prevX + x) / 2;
                  ctx.quadraticCurveTo(prevX, prevY, midX, (prevY + y) / 2);
                }
              }
              ctx.lineWidth = 2.4 * dpr;
              ctx.strokeStyle = grad;
              ctx.globalAlpha = active ? 0.55 : 0.16;
              ctx.stroke();

              // Soft filled ribbon under wave
              ctx.lineTo(w, h);
              ctx.lineTo(0, h);
              ctx.closePath();
              ctx.fillStyle = grad;
              ctx.globalAlpha = active ? 0.16 : 0.05;
              ctx.fill();
              ctx.globalAlpha = 1;
            } else {
              // Retro stacked equalizer dots with gentle peak decay
              const cols = count;
              const rows = 6;
              const colGap = 5 * dpr;
              const dotW = Math.max(3 * dpr, (w - colGap * (cols - 1)) / cols);
              const rowGap = 3 * dpr;
              const dotH = Math.max(2 * dpr, (h * 0.78 - rowGap * (rows - 1)) / rows);
              const peaks = peaksRef.current;

              const grad = ctx.createLinearGradient(0, h, 0, 0);
              grad.addColorStop(0, c1);
              grad.addColorStop(1, c2);
              ctx.fillStyle = grad;

              for (let i = 0; i < cols; i++) {
                const v = active ? (smooth[i] ?? REST_SCALE) : 0;
                const litRows = Math.round(v * rows);
                if (litRows > (peaks[i] ?? 0)) {
                  peaks[i] = litRows;
                } else {
                  peaks[i] = Math.max(0, (peaks[i] ?? 0) - 0.06);
                }
                const x = i * (dotW + colGap);
                for (let r = 0; r < rows; r++) {
                  const y = h - (r + 1) * (dotH + rowGap);
                  const isLit = r < litRows;
                  const isPeak = Math.floor(peaks[i]) === r && peaks[i] > 0.2;
                  ctx.globalAlpha = isLit ? 0.42 : isPeak ? 0.55 : 0.06;
                  ctx.beginPath();
                  ctx.roundRect(x, y, dotW, dotH, 2 * dpr);
                  ctx.fill();
                }
              }
              ctx.globalAlpha = 1;
            }
          }
        }
      } else if (effectiveStyle === 'orb') {
        const orb = orbRef.current;
        if (orb) {
          const scale = active ? 1 + bassEnergy * 0.36 : 1;
          const opacity = active ? 0.32 + bassEnergy * 0.55 : 0.08;
          orb.style.transform = `translateZ(0) scale(${scale.toFixed(3)})`;
          orb.style.opacity = opacity.toFixed(3);
        }
      } else if (effectiveStyle === 'glow') {
        const glow = glowRef.current;
        if (glow) {
          const scaleX = active ? 0.45 + bassEnergy * 0.55 : 0.25;
          const opacity = active ? 0.3 + bassEnergy * 0.58 : 0.08;
          glow.style.transform = `translateZ(0) scaleX(${scaleX.toFixed(3)})`;
          glow.style.opacity = opacity.toFixed(3);
        }
      }

      if (!active && maxDelta < 0.004) {
        rafId = null;
        return;
      }

      rafId = requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (disposed || document.hidden || rafId !== null) return;
      rafId = requestAnimationFrame(tick);
    };

    const onVisibilityChange = () => {
      if (document.hidden) stopLoop();
      else if (isPlaying) startLoop();
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    startLoop();

    return () => {
      disposed = true;
      stopLoop();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [isPlaying, effectiveStyle, barCount, ecoMode, accentColor]);

  return {
    effectiveStyle,
    barRefs,
    canvasRef,
    orbRef,
    glowRef,
  };
}
