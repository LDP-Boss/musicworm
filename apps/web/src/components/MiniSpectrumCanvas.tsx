import { useAudioSpectrum } from '../hooks/useAudioSpectrum';

interface Props {
  bars?: number[];
  isPlaying: boolean;
  ecoMode?: boolean;
}

const BAR_COUNT_NORMAL = 32;
const BAR_COUNT_ECO = 16;
const BAR_INDICES_NORMAL = Array.from({ length: BAR_COUNT_NORMAL }, (_, i) => i);
const BAR_INDICES_ECO = Array.from({ length: BAR_COUNT_ECO }, (_, i) => i);

/**
 * Full-bleed translucent GPU-composited music spectrum spanning the entire mini player bar.
 * Driven directly by the shared Web Audio AnalyserNode (`transform: scaleY(...)`) with
 * zero per-frame React re-renders and automatic pause on hidden tabs or stopped playback.
 */
export function MiniSpectrumCanvas({ isPlaying, ecoMode = false }: Props) {
  const barCount = ecoMode ? BAR_COUNT_ECO : BAR_COUNT_NORMAL;
  const indices = ecoMode ? BAR_INDICES_ECO : BAR_INDICES_NORMAL;
  const { barRefs } = useAudioSpectrum(isPlaying, barCount, ecoMode);

  return (
    <div
      className={`mini-spectrum-bars ${isPlaying ? 'is-playing' : ''}`}
      aria-hidden="true"
    >
      {indices.map((i) => (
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
