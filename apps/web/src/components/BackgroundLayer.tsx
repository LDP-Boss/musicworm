import type { CSSProperties } from 'react';
import type { AppearanceSettings } from '@have-n/shared';

interface Props {
  appearance: AppearanceSettings;
  wallpaperUrl: string | null;
  bass: number; // 0..1
}

export function BackgroundLayer({ appearance, wallpaperUrl, bass }: Props) {
  const { beatSync, wallpaper, backgroundStyle } = appearance;
  const activeBass = beatSync.enabled ? bass : 0;

  // Bass Shake (2px..5px translate)
  const shakePx =
    beatSync.enabled && beatSync.shake && activeBass > 0.35
      ? (activeBass - 0.35) * (2 + beatSync.shakeIntensity * 3.5) * Math.sin(performance.now() * 0.06)
      : 0;
  const shakeY =
    beatSync.enabled && beatSync.shake && activeBass > 0.35
      ? (activeBass - 0.35) * (1.5 + beatSync.shakeIntensity * 2.5) * Math.cos(performance.now() * 0.05)
      : 0;

  // Pulse / Zoom (1.0 .. 1.07)
  const scale =
    beatSync.enabled && beatSync.zoom
      ? 1 + activeBass * 0.07 * beatSync.zoomIntensity
      : 1;

  // Glow / Brightness Flash
  const brightness =
    beatSync.enabled && beatSync.glow
      ? 1 + activeBass * 0.24 * beatSync.glowIntensity
      : 1;

  // Blur Breathe
  const dynamicBlur =
    wallpaper.blurPx +
    (beatSync.enabled && beatSync.blurBreathe ? activeBass * 8 * beatSync.blurIntensity : 0);

  const wallpaperStyle: CSSProperties = {
    opacity: wallpaper.opacity,
    transform: `translate3d(${shakePx.toFixed(2)}px, ${shakeY.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`,
    filter: `brightness(${brightness.toFixed(3)}) blur(${dynamicBlur.toFixed(1)}px)`,
  };

  return (
    <div className="bg-canvas-layer" aria-hidden="true">
      <div className={`bg-pattern mode-${backgroundStyle}`} />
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
