import { useEffect, useRef } from 'react';
import { audioEngine } from '../lib/audioEngine';

const REST_SCALE = 0.12;

/**
 * Real-time Web Audio API spectrum driver for the Mini Player bar.
 *
 * - Reads live frequency bins from the shared AnalyserNode (fftSize: 128, 64 bins)
 *   directly inside requestAnimationFrame with zero React re-renders per frame.
 * - Maps bass bins (low frequencies) symmetrically to the center/tallest bars so kick
 *   drums visibly pulse, with mids & highs radiating symmetrically outward.
 * - Updates bar elements solely via GPU-composited `transform: scaleY(...)`.
 * - Pauses requestAnimationFrame completely when paused (after settling to scaleY(0.12))
 *   or when `document.hidden` is true to save battery on mobile devices.
 * - Uses a subtle low-amplitude idle pulse during YouTube IFrame fallback playback.
 */
export function useAudioSpectrum(isPlaying: boolean, barCount = 32, ecoMode = false) {
  const barRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const smoothRef = useRef<number[]>(new Array(barCount).fill(REST_SCALE));
  const dataRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const phaseRef = useRef(0);

  useEffect(() => {
    if (smoothRef.current.length !== barCount) {
      smoothRef.current = new Array(barCount).fill(REST_SCALE);
    }

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let rafId: number | null = null;
    let disposed = false;
    let lastFrameTs = 0;
    const minFrameGapMs = ecoMode ? 42 : 0; // ~24 FPS in Eco / Lite / low-battery mode

    const applyBarScales = (values: number[]) => {
      const nodes = barRefs.current;
      for (let i = 0; i < barCount; i++) {
        const el = nodes[i];
        if (!el) continue;
        const s = values[i];
        el.style.transform = `scaleY(${s.toFixed(3)})`;
      }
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

      const smooth = smoothRef.current;
      const backend = audioEngine.getActiveBackend();
      const analyser = audioEngine.getAnalyserNode();
      const active = isPlaying && !prefersReduced;
      let maxDelta = 0;

      if (active && backend === 'html5' && analyser) {
        const binCount = analyser.frequencyBinCount; // 64 bins when fftSize=128
        if (!dataRef.current || dataRef.current.length !== binCount) {
          dataRef.current = new Uint8Array(new ArrayBuffer(binCount));
        }
        analyser.getByteFrequencyData(dataRef.current);
        const bins = dataRef.current;
        const usableBins = Math.max(8, Math.floor(binCount * 0.72));
        const half = (barCount - 1) / 2;

        for (let i = 0; i < barCount; i++) {
          // norm = 0 at center (bass / kick drums), 1 at outer edges (mids & highs)
          const norm = Math.abs((i - half) / Math.max(1, half));
          const mappedBin = Math.min(usableBins - 1, Math.floor(Math.pow(norm, 1.35) * (usableBins - 1)));
          const raw = (bins[mappedBin] ?? 0) / 255;

          // Subtle neighbor blend + bass emphasis on center bars
          const nextBin = Math.min(usableBins - 1, mappedBin + 1);
          const avg = raw * 0.72 + ((bins[nextBin] ?? 0) / 255) * 0.28;
          const bassBoost = 1 + (1 - norm) * 0.34;
          const target = Math.max(REST_SCALE, Math.min(1, avg * bassBoost));

          const prev = smooth[i];
          const lerp = target > prev ? 0.38 : 0.16; // snappy attack, smooth release
          const next = prev + (target - prev) * lerp;
          smooth[i] = next;
          maxDelta = Math.max(maxDelta, Math.abs(next - REST_SCALE));
        }
      } else if (active && backend === 'youtube-iframe') {
        // Cross-origin YouTube IFrame cannot expose PCM to AnalyserNode:
        // render a gentle, smooth low-amplitude idle pulse so the visualizer stays alive.
        phaseRef.current += 0.055;
        const half = (barCount - 1) / 2;
        for (let i = 0; i < barCount; i++) {
          const norm = Math.abs((i - half) / Math.max(1, half));
          const wave =
            0.22 +
            0.16 * (1 - norm * 0.6) * (0.5 + 0.5 * Math.sin(phaseRef.current - norm * 3.4)) +
            0.07 * (0.5 + 0.5 * Math.sin(phaseRef.current * 1.7 + i * 0.55));
          const target = Math.max(REST_SCALE, Math.min(0.68, wave));
          const next = smooth[i] + (target - smooth[i]) * 0.18;
          smooth[i] = next;
          maxDelta = Math.max(maxDelta, Math.abs(next - REST_SCALE));
        }
      } else {
        // Paused / stopped / reduced motion: settle smoothly down to resting scaleY(0.12)
        for (let i = 0; i < barCount; i++) {
          const prev = smooth[i];
          const next = prev + (REST_SCALE - prev) * 0.14;
          smooth[i] = Math.abs(next - REST_SCALE) < 0.004 ? REST_SCALE : next;
          maxDelta = Math.max(maxDelta, Math.abs(smooth[i] - REST_SCALE));
        }
      }

      applyBarScales(smooth);

      // Pause requestAnimationFrame loop completely once paused and settled to save battery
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
      if (document.hidden) {
        stopLoop();
      } else if (isPlaying) {
        startLoop();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    startLoop();

    return () => {
      disposed = true;
      stopLoop();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [isPlaying, barCount, ecoMode]);

  return { barRefs };
}
