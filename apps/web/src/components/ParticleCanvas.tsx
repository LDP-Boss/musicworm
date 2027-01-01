import { useEffect, useRef } from 'react';
import type { ParticlePreset } from '@have-n/shared';
import type { ArtworkPalette } from '../lib/colorSync';

interface Props {
  preset: ParticlePreset;
  density: number; // 0.3..1.5
  isPlaying?: boolean;
  palette?: ArtworkPalette | null;
  ecoMode?: boolean;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  phase: number;
  angle: number;
  spin: number;
}

interface Ripple {
  x: number;
  y: number;
  r: number;
  alpha: number;
}

type ResolvedEffect = Exclude<ParticlePreset, 'auto'>;

function resolveAutoPreset(palette?: ArtworkPalette | null): ResolvedEffect {
  if (!palette) return 'soft-dots';
  if (palette.mood === 'warm') return 'fire-embers';
  if (palette.mood === 'cool-light') return 'frost-snow';
  if (palette.mood === 'cool-deep') return 'light-rain';
  return 'soft-dots';
}

export function ParticleCanvas({ preset, density, isPlaying = true, palette, ecoMode = false }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playingRef = useRef(isPlaying);
  playingRef.current = isPlaying;

  const effectivePreset: ResolvedEffect =
    preset === 'auto' ? resolveAutoPreset(palette) : preset;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (effectivePreset === 'none' || prefersReduced || ecoMode || !isPlaying) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    let rafId: number | null = null;
    let disposed = false;
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const onResize = () => {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    };
    window.addEventListener('resize', onResize);

    const baseCounts: Record<ResolvedEffect, number> = {
      none: 0,
      'soft-dots': 46,
      'frost-snow': 68,
      'fire-embers': 52,
      'light-rain': 82,
      'falling-leaves': 24,
      fireflies: 34,
    };
    const count = Math.max(8, Math.round(baseCounts[effectivePreset] * density));

    const particles: Particle[] = Array.from({ length: count }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * (effectivePreset === 'light-rain' ? 0.5 : 0.65),
      vy:
        effectivePreset === 'light-rain'
          ? 7.2 + Math.random() * 4.2
          : effectivePreset === 'frost-snow'
            ? 0.65 + Math.random() * 1.25
            : effectivePreset === 'fire-embers'
              ? -(0.85 + Math.random() * 1.6)
              : effectivePreset === 'falling-leaves'
                ? 1.0 + Math.random() * 1.1
                : (Math.random() - 0.5) * 0.4,
      size:
        effectivePreset === 'falling-leaves'
          ? 5 + Math.random() * 5
          : effectivePreset === 'frost-snow'
            ? 1.6 + Math.random() * 3.0
            : effectivePreset === 'fire-embers'
              ? 1.8 + Math.random() * 2.8
              : effectivePreset === 'fireflies'
                ? 2 + Math.random() * 2.6
                : 1.8 + Math.random() * 2.8,
      alpha: 0.24 + Math.random() * 0.52,
      phase: Math.random() * Math.PI * 2,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 0.04,
    }));

    const ripples: Ripple[] = [];

    const readAccent = () =>
      palette?.primary ||
      getComputedStyle(document.documentElement).getPropertyValue('--bg-accent').trim() ||
      '#67e8f9';

    let accent = readAccent();
    let frame = 0;

    const stopLoop = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const tick = () => {
      if (disposed || document.hidden || !playingRef.current) {
        rafId = null;
        return;
      }

      if (frame % 90 === 0) accent = readAccent();
      frame++;

      // Gently slow/pause motion when paused
      const speedScale = playingRef.current ? 1 : 0.08;
      ctx.clearRect(0, 0, width, height);

      for (const p of particles) {
        p.phase += 0.025 * speedScale;
        p.x +=
          (p.vx +
            (effectivePreset === 'frost-snow' ||
            effectivePreset === 'falling-leaves' ||
            effectivePreset === 'fire-embers'
              ? Math.sin(p.phase) * 0.5
              : 0)) *
          speedScale;
        p.y +=
          (p.vy + (effectivePreset === 'fireflies' ? Math.cos(p.phase * 0.8) * 0.35 : 0)) *
          speedScale;
        p.angle += p.spin * speedScale;

        if (p.y > height + 20) {
          if (effectivePreset === 'light-rain' && ripples.length < 16 && Math.random() < 0.32) {
            ripples.push({ x: p.x, y: height - 8 - Math.random() * 18, r: 2, alpha: 0.42 });
          }
          p.y = -20;
          p.x = Math.random() * width;
        }
        if (p.y < -26) {
          p.y = effectivePreset === 'fire-embers' ? height + 16 : height + 20;
          p.x = Math.random() * width;
        }
        if (p.x > width + 30) p.x = -20;
        if (p.x < -30) p.x = width + 20;

        if (effectivePreset === 'soft-dots') {
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fillStyle = accent;
          ctx.globalAlpha = p.alpha * 0.4;
          ctx.fill();
        } else if (effectivePreset === 'frost-snow') {
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fillStyle = '#e0f2fe';
          ctx.globalAlpha = p.alpha * 0.7;
          ctx.fill();
        } else if (effectivePreset === 'fire-embers') {
          const lifeGlow = Math.max(0.15, Math.min(1, p.y / height));
          const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size * 3.8);
          const emberColor = palette?.mood === 'warm' ? palette.primary : '#fb923c';
          grad.addColorStop(0, emberColor);
          grad.addColorStop(0.45, '#ef4444');
          grad.addColorStop(1, 'rgba(239, 68, 68, 0)');
          ctx.globalAlpha = p.alpha * lifeGlow * 0.85;
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * 3.8, 0, Math.PI * 2);
          ctx.fill();
        } else if (effectivePreset === 'light-rain') {
          ctx.beginPath();
          ctx.strokeStyle = palette?.mood === 'cool-deep' ? palette.primary : 'rgba(186, 230, 253, 0.42)';
          ctx.lineWidth = 1.1;
          ctx.globalAlpha = p.alpha * 0.56;
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - 2, p.y - 16);
          ctx.stroke();
        } else if (effectivePreset === 'falling-leaves') {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.angle);
          ctx.globalAlpha = p.alpha * 0.68;
          ctx.fillStyle = p.phase % 2 > 1 ? '#f59e0b' : '#fb923c';
          ctx.beginPath();
          ctx.ellipse(0, 0, p.size, p.size * 0.45, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else if (effectivePreset === 'fireflies') {
          const pulse = 0.4 + 0.6 * Math.abs(Math.sin(p.phase * 1.4));
          const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size * 5);
          grad.addColorStop(0, `rgba(253, 224, 71, ${pulse * 0.88})`);
          grad.addColorStop(1, 'rgba(253, 224, 71, 0)');
          ctx.globalAlpha = 1;
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * 5, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (effectivePreset === 'light-rain') {
        for (let i = ripples.length - 1; i >= 0; i--) {
          const r = ripples[i];
          r.r += 0.85 * speedScale;
          r.alpha -= 0.015 * speedScale;
          if (r.alpha <= 0) {
            ripples.splice(i, 1);
            continue;
          }
          ctx.beginPath();
          ctx.ellipse(r.x, r.y, r.r * 1.8, r.r * 0.42, 0, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(186, 230, 253, 0.5)';
          ctx.globalAlpha = r.alpha;
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }

      ctx.globalAlpha = 1;
      rafId = requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (disposed || document.hidden || !playingRef.current || rafId !== null) return;
      rafId = requestAnimationFrame(tick);
    };

    const onVisibility = () => {
      if (document.hidden) stopLoop();
      else if (playingRef.current) startLoop();
    };

    document.addEventListener('visibilitychange', onVisibility);
    startLoop();

    return () => {
      disposed = true;
      stopLoop();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('resize', onResize);
    };
  }, [effectivePreset, density, palette?.primary, palette?.mood, isPlaying, ecoMode]);

  return <canvas ref={canvasRef} className="particle-canvas" aria-hidden="true" />;
}
