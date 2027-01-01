import { useAudioSpectrum, VISUALIZER_STYLE_LABELS, type VisualizerStyle } from '../hooks/useAudioSpectrum';
import { hapticLight } from '../lib/haptics';

interface Props {
  bars?: number[];
  isPlaying: boolean;
  ecoMode?: boolean;
  style?: VisualizerStyle;
  accentColor?: string;
  onCycleStyle?: () => void;
}

const BAR_COUNT_NORMAL = 32;
const BAR_INDICES_NORMAL = Array.from({ length: BAR_COUNT_NORMAL }, (_, i) => i);

/**
 * Full-bleed switchable Mini Player visualizer reusing ONE shared Web Audio AnalyserNode loop:
 * - "bars": symmetric bass-weighted vertical bars (scaleY)
 * - "wave": smooth accent-tinted waveform curve on a HiDPI canvas
 * - "orb":  soft beat-reactive radial halo pulsing around the album thumbnail
 * - "dots": retro stacked equalizer dots with gentle peak decay
 * - "glow": minimal beat-reactive shimmer along the bottom edge (auto fallback in Efficiency Mode)
 */
export function MiniSpectrumCanvas({
  isPlaying,
  ecoMode = false,
  style = 'bars',
  accentColor,
  onCycleStyle,
}: Props) {
  const { effectiveStyle, barRefs, canvasRef, orbRef, glowRef } = useAudioSpectrum(
    isPlaying,
    style,
    BAR_COUNT_NORMAL,
    ecoMode,
    accentColor,
  );

  const handleTap = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!onCycleStyle) return;
    e.stopPropagation();
    hapticLight();
    onCycleStyle();
  };

  return (
    <>
      {effectiveStyle === 'bars' && (
        <div
          className={`mini-spectrum-bars ${isPlaying ? 'is-playing' : ''}`}
          aria-hidden="true"
        >
          {BAR_INDICES_NORMAL.map((i) => (
            <span
              key={i}
              ref={(el) => {
                barRefs.current[i] = el;
              }}
              className="mini-spectrum-bar"
            />
          ))}
        </div>
      )}

      {(effectiveStyle === 'wave' || effectiveStyle === 'dots') && (
        <canvas
          ref={canvasRef}
          className="mini-spectrum-canvas"
          aria-hidden="true"
        />
      )}

      {effectiveStyle === 'orb' && (
        <div className="mini-orb-layer" aria-hidden="true">
          <span ref={orbRef} className="mini-orb-halo" />
        </div>
      )}

      {effectiveStyle === 'glow' && (
        <div className="mini-glow-layer" aria-hidden="true">
          <span ref={glowRef} className="mini-glow-beam" />
        </div>
      )}

      {onCycleStyle && (
        <button
          type="button"
          className="mini-viz-cycle-btn"
          title={`Visualizer: ${VISUALIZER_STYLE_LABELS[effectiveStyle]} (tap to switch)`}
          aria-label={`Switch visualizer style (current: ${VISUALIZER_STYLE_LABELS[effectiveStyle]})`}
          onClick={handleTap}
        >
          {VISUALIZER_STYLE_LABELS[effectiveStyle]}
        </button>
      )}
    </>
  );
}
