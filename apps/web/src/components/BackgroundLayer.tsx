import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { AppearanceSettings } from '@have-n/shared';

interface Props {
  appearance: AppearanceSettings;
  wallpaperUrl: string | null;
  bass: number; // 0..1
  isPlaying?: boolean;
}

/**
 * Calm, smooth background wallpaper layer.
 * Uses heavy exponential smoothing (lerp) so beats breathe gently instead of jittering.
 * Stays completely still when paused or when prefers-reduced-motion is enabled.
 */
export function BackgroundLayer({ appearance, wallpaperUrl, bass, isPlaying = false }: Props) {
  const { beatSync, wallpaper, backgroundStyle } = appearance;
  const [smoothEnergy, setSmoothEnergy] = useState(0);
  const currentRef = useRef(0);
  const targetRef = useRef(0);

  const prefersReduced =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  targetRef.current = beatSync.enabled && isPlaying && !prefersReduced ? bass : 0;

  useEffect(() => {
    let raf = 0;
    let lastEmit = 0;
    const tick = (ts: number) => {
      if (!document.hidden) {
        // Heavy exponential smoothing for calm, liquid breathing
        const factor = targetRef.current > currentRef.current ? 0.045 : 0.028;
        currentRef.current += (targetRef.current - currentRef.current) * factor;
        if (Math.abs(currentRef.current) < 0.002 && targetRef.current === 0) {
          currentRef.current = 0;
        }
        if (ts - lastEmit > 32) {
          lastEmit = ts;
          setSmoothEnergy(currentRef.current);
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Gentle low-amplitude breathing (no jarring X/Y shake!)
  const scale =
    beatSync.enabled && beatSync.zoom
      ? 1 + smoothEnergy * 0.028 * Math.max(0.4, beatSync.zoomIntensity)
      : 1;

  const brightness =
    beatSync.enabled && beatSync.glow
      ? 1 + smoothEnergy * 0.08 * Math.max(0.4, beatSync.glowIntensity)
      : 1;

  const dynamicBlur =
    wallpaper.blurPx +
    (beatSync.enabled && beatSync.blurBreathe ? smoothEnergy * 2.5 * beatSync.blurIntensity : 0);

  const wallpaperStyle: CSSProperties = {
    opacity: wallpaper.opacity,
    transform: `scale(${scale.toFixed(4)})`,
    filter: `brightness(${brightness.toFixed(3)}) blur(${dynamicBlur.toFixed(1)}px)`,
    transition: 'transform 0.35s ease-out, filter 0.35s ease-out',
  };

  return (
    <div className="bg-canvas-layer" aria-hidden="true">
      <div
        className={`bg-pattern mode-${backgroundStyle}`}
        style={{
          transform: isPlaying && beatSync.enabled && !prefersReduced
            ? `scale(${(1 + smoothEnergy * 0.018).toFixed(4)})`
            : 'scale(1)',
          transition: 'transform 0.6s ease-out',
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
