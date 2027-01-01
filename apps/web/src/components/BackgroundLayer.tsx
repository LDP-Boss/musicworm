import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { AppearanceSettings } from '@have-n/shared';

interface Props {
  appearance: AppearanceSettings;
  wallpaperUrl: string | null;
  bass: number; // 0..1
  isPlaying?: boolean;
  ecoMode?: boolean;
}

/**
 * Calm, smooth background wallpaper visualizer controlled by Wallpaper Beat mode:
 * - 'off': completely still
 * - 'subtle' (default): soft low-amplitude breathing pulse
 * - 'dynamic': expressive smooth zoom + glow + blur breathe (no harsh jitter)
 * Immediately stops requestAnimationFrame when paused, hidden, or in Eco/Lite mode.
 */
export function BackgroundLayer({
  appearance,
  wallpaperUrl,
  bass,
  isPlaying = false,
  ecoMode = false,
}: Props) {
  const { beatSync, wallpaper, backgroundStyle } = appearance;
  const mode = ecoMode ? 'off' : (beatSync.mode ?? (beatSync.enabled ? 'subtle' : 'off'));
  const intensity = Math.max(0, Math.min(100, beatSync.intensity ?? 55)) / 100;

  const [smoothEnergy, setSmoothEnergy] = useState(0);
  const currentRef = useRef(0);
  const targetRef = useRef(0);

  const prefersReduced =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const active = mode !== 'off' && isPlaying && !prefersReduced && intensity > 0 && !ecoMode;
  targetRef.current = active ? bass * intensity : 0;

  useEffect(() => {
    if (!active) {
      currentRef.current = 0;
      setSmoothEnergy(0);
      return;
    }

    let raf: number | null = null;
    let lastEmit = 0;
    let disposed = false;

    const stopLoop = () => {
      if (raf !== null) {
        cancelAnimationFrame(raf);
        raf = null;
      }
    };

    const tick = (ts: number) => {
      if (disposed || document.hidden) {
        raf = null;
        return;
      }
      const upFactor = mode === 'dynamic' ? 0.08 : 0.04;
      const downFactor = mode === 'dynamic' ? 0.045 : 0.025;
      const factor = targetRef.current > currentRef.current ? upFactor : downFactor;
      currentRef.current += (targetRef.current - currentRef.current) * factor;
      if (Math.abs(currentRef.current) < 0.002 && targetRef.current === 0) {
        currentRef.current = 0;
      }
      if (ts - lastEmit > 45) {
        lastEmit = ts;
        setSmoothEnergy(currentRef.current);
      }
      raf = requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (disposed || document.hidden || raf !== null) return;
      raf = requestAnimationFrame(tick);
    };

    const onVisibility = () => {
      if (document.hidden) stopLoop();
      else startLoop();
    };

    document.addEventListener('visibilitychange', onVisibility);
    startLoop();

    return () => {
      disposed = true;
      stopLoop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [mode, active]);

  const scaleAmp = mode === 'dynamic' ? 0.068 : 0.03;
  const glowAmp = mode === 'dynamic' ? 0.2 : 0.07;
  const blurAmp = mode === 'dynamic' ? 4.5 : 1.8;

  const scale = mode === 'off' ? 1 : 1 + smoothEnergy * scaleAmp;
  const brightness = mode === 'off' ? 1 : 1 + smoothEnergy * glowAmp;
  const dynamicBlur = wallpaper.blurPx + (mode === 'off' ? 0 : smoothEnergy * blurAmp);

  const wallpaperStyle: CSSProperties = {
    opacity: wallpaper.opacity,
    transform: `translateZ(0) scale(${scale.toFixed(4)})`,
    filter: `brightness(${brightness.toFixed(3)}) blur(${dynamicBlur.toFixed(1)}px)`,
    transition: 'transform 0.3s cubic-bezier(0.22, 1, 0.36, 1), filter 0.3s ease-out',
  };

  return (
    <div className="bg-canvas-layer" aria-hidden="true">
      <div
        className={`bg-pattern mode-${backgroundStyle}`}
        style={{
          transform:
            mode !== 'off' && isPlaying && !prefersReduced
              ? `translateZ(0) scale(${(1 + smoothEnergy * (scaleAmp * 0.65)).toFixed(4)})`
              : 'translateZ(0) scale(1)',
          transition: 'transform 0.5s cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      />
      {wallpaper.enabled && wallpaperUrl && (
        <>
          <div className="wallpaper-layer" style={wallpaperStyle}>
            {wallpaper.kind === 'video' ? (
              <video src={wallpaperUrl} autoPlay loop muted playsInline />
            ) : (
              <img src={wallpaperUrl} alt="" />
            )}
          </div>
          <div className="wallpaper-dim" style={{ opacity: wallpaper.dim }} />
        </>
      )}
    </div>
  );
}
