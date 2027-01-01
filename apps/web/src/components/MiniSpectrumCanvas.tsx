import { useAudioSpectrum } from '../hooks/useAudioSpectrum';

interface Props {
  bars?: number[];
  isPlaying: boolean;
  ecoMode?: boolean;
}

const BAR_COUNT = 32;
const BAR_INDICES = Array.from({ length: BAR_COUNT }, (_, i) => i);

/**
 * Full-bleed translucent GPU-composited music spectrum spanning the entire mini player bar.
 * Driven directly by the shared Web Audio AnalyserNode (`transform: scaleY(...)`) with
 * zero per-frame React re-renders and automatic pause on hidden tabs or stopped playback.
 */
export function MiniSpectrumCanvas({ isPlaying, ecoMode = false }: Props) {
  const { barRefs } = useAudioSpectrum(isPlaying, BAR_COUNT, ecoMode);

  return (
    <div
      className={`mini-spectrum-bars ${isPlaying ? 'is-playing' : ''}`}
      aria-hidden="true"
    >
      {BAR_INDICES.map((i) => (
        <span
          key={i}
          ref={(el) => {
            barRefs.current[i] = el;
          }}
          className="mini-spectrum-bar"
        />
      ))}
    </div>
  );
}
