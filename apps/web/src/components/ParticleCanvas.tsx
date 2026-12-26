import { useEffect, useRef } from 'react';
import type { ParticlePreset } from '@have-n/shared';

interface Props {
  preset: ParticlePreset;
  density: number; // 0.3..1.5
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

export function ParticleCanvas({ preset, density }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (preset === 'none' || prefersReduced) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    let rafId = 0;
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const onResize = () => {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    };
    window.addEventListener('resize', onResize);

    const baseCounts: Record<ParticlePreset, number> = {
      none: 0,
      'soft-dots': 48,
      'frost-snow': 72,
      'light-rain': 88,
      'falling-leaves': 26,
      fireflies: 34,
    };
    const count = Math.max(8, Math.round(baseCounts[preset] * density));
    const particles: Particle[] = Array.from({ length: count }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * (preset === 'light-rain' ? 0.6 : 0.7),
      vy:
        preset === 'light-rain'
          ? 7.5 + Math.random() * 4.5
          : preset === 'frost-snow'
            ? 0.7 + Math.random() * 1.4
            : preset === 'falling-leaves'
              ? 1.1 + Math.random() * 1.2
              : (Math.random() - 0.5) * 0.45,
      size:
        preset === 'falling-leaves'
          ? 5 + Math.random() * 5
          : preset === 'frost-snow'
            ? 1.6 + Math.random() * 3.2
            : preset === 'fireflies'
              ? 2 + Math.random() * 2.8
              : 1.5 + Math.random() * 2.5,
      alpha: 0.25 + Math.random() * 0.55,
      phase: Math.random() * Math.PI * 2,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 0.04,
    }));

    const ripples: Ripple[] = [];

    const readAccent = () =>
      getComputedStyle(document.documentElement).getPropertyValue('--bg-accent').trim() || '#67e8f9';

    let accent = readAccent();
    let frame = 0;

    const tick = () => {
      if (document.hidden) {
        rafId = requestAnimationFrame(tick);
        return;
      }

      if (frame % 90 === 0) accent = readAccent();
      frame++;

      ctx.clearRect(0, 0, width, height);

      for (const p of particles) {
        p.phase += 0.025;
        p.x += p.vx + (preset === 'frost-snow' || preset === 'falling-leaves' ? Math.sin(p.phase) * 0.55 : 0);
        p.y += p.vy + (preset === 'fireflies' ? Math.cos(p.phase * 0.8) * 0.35 : 0);
        p.angle += p.spin;

        if (p.y > height + 20) {
          if (preset === 'light-rain' && ripples.length < 18 && Math.random() < 0.35) {
            ripples.push({ x: p.x, y: height - 8 - Math.random() * 18, r: 2, alpha: 0.45 });
          }
          p.y = -20;
          p.x = Math.random() * width;
        }
        if (p.y < -30) p.y = height + 20;
        if (p.x > width + 30) p.x = -20;
        if (p.x < -30) p.x = width + 20;

        if (preset === 'soft-dots') {
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fillStyle = accent;
          ctx.globalAlpha = p.alpha * 0.45;
          ctx.fill();
        } else if (preset === 'frost-snow') {
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fillStyle = '#e0f2fe';
          ctx.globalAlpha = p.alpha * 0.72;
          ctx.fill();
        } else if (preset === 'light-rain') {
          ctx.beginPath();
          ctx.strokeStyle = 'rgba(186, 230, 253, 0.42)';
          ctx.lineWidth = 1.1;
          ctx.globalAlpha = p.alpha * 0.65;
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - 2.2, p.y - 16);
          ctx.stroke();
        } else if (preset === 'falling-leaves') {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.angle);
          ctx.globalAlpha = p.alpha * 0.68;
          ctx.fillStyle = p.phase % 2 > 1 ? '#f59e0b' : '#fb923c';
          ctx.beginPath();
          ctx.ellipse(0, 0, p.size, p.size * 0.45, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else if (preset === 'fireflies') {
          const pulse = 0.4 + 0.6 * Math.abs(Math.sin(p.phase * 1.4));
          const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size * 5);
          grad.addColorStop(0, `rgba(253, 224, 71, ${pulse * 0.9})`);
          grad.addColorStop(1, 'rgba(253, 224, 71, 0)');
          ctx.globalAlpha = 1;
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * 5, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (preset === 'light-rain') {
        for (let i = ripples.length - 1; i >= 0; i--) {
          const r = ripples[i];
          r.r += 0.9;
          r.alpha -= 0.015;
          if (r.alpha <= 0) {
            ripples.splice(i, 1);
            continue;
          }
          ctx.beginPath();
          ctx.ellipse(r.x, r.y, r.r * 1.8, r.r * 0.42, 0, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(186, 230, 253, 0.55)';
          ctx.globalAlpha = r.alpha;
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }

      ctx.globalAlpha = 1;
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
    };
  }, [preset, density]);

  return <canvas ref={canvasRef} className="particle-canvas" aria-hidden="true" />;
}
