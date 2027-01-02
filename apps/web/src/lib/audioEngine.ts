import type { CrossfadeSettings, EqualizerSettings, Track, VibrationIntensity } from '@have-n/shared';
import { EQ_BAND_FREQS, EQ_BAND_TYPES } from '../data/catalog';
import { normalizeStreamUrl } from './api';
import { isHapticsEnabled } from './haptics';
import { youtubeIFrame } from './youtubeIFrame';

export interface AudioFrameStats {
  bass: number; // 0..1
  mid: number; // 0..1
  high: number; // 0..1
  isBeatHit: boolean;
  vibrationTriggered: boolean;
  bars: number[];
}

const EMPTY_BARS = new Array(24).fill(0.08);
const connectedMediaSources = new WeakMap<HTMLAudioElement, MediaElementAudioSourceNode>();

class OpplayerAudioEngine {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private masterGain: GainNode | null = null;
  private eqFilters: BiquadFilterNode[] = [];
  private mediaEl: HTMLAudioElement | null = null;
  private preloadEl: HTMLAudioElement | null = null;
  private preloadedUrl: string | null = null;
  private pendingSeekSec: number | null = null;
  private mediaSource: MediaElementAudioSourceNode | null = null;
  private dataArray: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(128));

  private currentTrack: Track | null = null;
  private activeBackend: 'html5' | 'youtube-iframe' = 'html5';
  private activeLoadedSourceId: string | null = null;
  private activeLoadedUrl: string | null = null;
  private isPlaying = false;
  private isLoading = false;
  private pendingAutoPlay = false;
  private volume = 0.78;
  private lastVibrateMs = 0;
  private rollingBassAvg = 0;
  private onEndedCb: (() => void) | null = null;
  private onStateChangeCb: ((playing: boolean) => void) | null = null;
  private onLoadingChangeCb: ((loading: boolean) => void) | null = null;
  private onPlaybackError: ((track: Track, reason: string) => void) | null = null;
  private ytPhase = 0;
  private eqSettings: EqualizerSettings = {
    enabled: true,
    preset: 'Flat',
    bands: [0, 0, 0, 0, 0],
  };
  private crossfade: CrossfadeSettings = {
    enabled: false,
    durationSec: 4,
  };
  private crossfadeTimer: number | null = null;
  private suspendTimer: number | null = null;
  private efficiencyMode = false;

  public setEfficiencyMode(enabled: boolean): void {
    this.efficiencyMode = enabled;
    if (enabled && !this.isPlaying && this.ctx && this.ctx.state === 'running') {
      void this.ctx.suspend().catch(() => undefined);
    }
  }

  /**
   * Single shared AudioContext pipeline:
   * MediaElementSource (crossOrigin="anonymous")
   *   → 5-band BiquadFilterNode chain (60Hz, 230Hz, 910Hz, 3.6kHz, 14kHz)
   *   → AnalyserNode (fftSize: 256)
   *   → masterGain
   *   → AudioContext.destination
   */
  public ensureContext(): AudioContext {
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AC();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 128; // 64 frequency bins for snappy beat response
      this.analyser.smoothingTimeConstant = 0.72;
      this.dataArray = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));

      this.eqFilters = EQ_BAND_FREQS.map((freq, idx) => {
        const filter = this.ctx!.createBiquadFilter();
        filter.type = EQ_BAND_TYPES[idx] ?? 'peaking';
        filter.frequency.value = freq;
        if (filter.type === 'peaking') filter.Q.value = 1.1;
        filter.gain.value = this.eqSettings.enabled ? this.eqSettings.bands[idx] ?? 0 : 0;
        return filter;
      });

      for (let i = 0; i < this.eqFilters.length - 1; i++) {
        this.eqFilters[i].connect(this.eqFilters[i + 1]);
      }
      this.eqFilters[this.eqFilters.length - 1].connect(this.analyser);
      this.analyser.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
    }

    if (this.suspendTimer !== null) {
      clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private scheduleContextSuspend(): void {
    if (this.suspendTimer !== null) {
      clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }
    // In Efficiency Mode, suspend AudioContext immediately on pause so DSP burns zero CPU
    if (this.efficiencyMode) {
      if (!this.isPlaying && this.ctx && this.ctx.state === 'running') {
        void this.ctx.suspend().catch(() => undefined);
      }
      return;
    }
    // Otherwise suspend after ~5s idle/paused
    this.suspendTimer = window.setTimeout(() => {
      this.suspendTimer = null;
      if (!this.isPlaying && this.ctx && this.ctx.state === 'running') {
        void this.ctx.suspend().catch(() => undefined);
      }
    }, 5_000);
  }

  public resumeOnUserGesture(): void {
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
  }

  private setLoading(next: boolean): void {
    if (this.isLoading === next) return;
    this.isLoading = next;
    this.onLoadingChangeCb?.(next);
  }

  public getIsLoading(): boolean {
    if (this.activeBackend === 'youtube-iframe') return youtubeIFrame.getIsLoading();
    return this.isLoading;
  }

  public getLoadedSourceId(): string | null {
    if (this.activeBackend === 'youtube-iframe') return youtubeIFrame.getLoadedVideoId();
    return this.activeLoadedSourceId;
  }

  /**
   * Binds the single mounted DOM `<audio id="opplayer-audio" crossOrigin="anonymous" />`
   * element so DevTools, Web Audio AnalyserNode, and MediaSession share the exact same node.
   */
  public bindAudioElement(el: HTMLAudioElement): void {
    if (this.mediaEl === el) return;
    el.crossOrigin = 'anonymous';
    el.preload = 'auto';
    this.mediaEl = el;
    this.attachAudioListeners(el);
  }

  private getMediaElement(): HTMLAudioElement {
    if (!this.mediaEl) {
      const existing =
        typeof document !== 'undefined'
          ? (document.getElementById('opplayer-audio') as HTMLAudioElement | null)
          : null;
      const el = existing ?? document.createElement('audio');
      if (!existing && typeof document !== 'undefined') {
        el.id = 'opplayer-audio';
        el.setAttribute('playsinline', '');
        el.style.display = 'none';
        document.body.appendChild(el);
      }
      el.crossOrigin = 'anonymous';
      el.preload = 'auto';
      this.mediaEl = el;
      this.attachAudioListeners(el);
    }
    return this.mediaEl;
  }

  private attachAudioListeners(el: HTMLAudioElement): void {
    el.onended = () => {
      if (this.activeBackend === 'html5') this.onEndedCb?.();
    };
    el.addEventListener('loadstart', () => {
        if (this.activeBackend !== 'html5' || !el.getAttribute('src')) return;
        this.setLoading(true);
      });
      el.addEventListener('waiting', () => {
        if (this.activeBackend !== 'html5') return;
        // Transient buffering: show spinner, NEVER reset currentTime
        this.setLoading(true);
      });
      el.addEventListener('stalled', () => {
        if (this.activeBackend !== 'html5') return;
        this.setLoading(true);
      });
      el.addEventListener('loadedmetadata', () => {
        if (this.pendingSeekSec !== null) {
          const dur = el.duration;
          const clamped = Number.isFinite(dur) && dur > 0
            ? Math.max(0, Math.min(dur, this.pendingSeekSec))
            : Math.max(0, this.pendingSeekSec);
          try {
            el.currentTime = clamped;
          } catch {
            // ignore seek failure before ready
          }
          this.pendingSeekSec = null;
        }
      });
      el.addEventListener('canplay', () => {
        if (this.activeBackend !== 'html5') return;
        if (this.pendingSeekSec !== null) {
          const dur = el.duration;
          const clamped = Number.isFinite(dur) && dur > 0
            ? Math.max(0, Math.min(dur, this.pendingSeekSec))
            : Math.max(0, this.pendingSeekSec);
          try {
            el.currentTime = clamped;
          } catch {
            // ignore
          }
          this.pendingSeekSec = null;
        }
        if (this.pendingAutoPlay) {
          this.pendingAutoPlay = false;
          this.resumeOnUserGesture();
          this.attachMediaElementToGraph();
          void el.play().catch((err: unknown) => {
            if (err instanceof DOMException && err.name === 'AbortError') return;
            this.isPlaying = false;
            this.setLoading(false);
            this.onStateChangeCb?.(false);
            if (this.currentTrack) {
              this.onPlaybackError?.(
                this.currentTrack,
                err instanceof Error ? err.message : 'Unable to autoplay stream',
              );
            }
          });
        }
        this.setLoading(false);
      });
      el.addEventListener('playing', () => {
        if (this.activeBackend !== 'html5') return;
        this.pendingAutoPlay = false;
        this.isPlaying = true;
        this.setLoading(false);
        this.onStateChangeCb?.(true);
      });
      el.addEventListener('pause', () => {
        if (this.activeBackend !== 'html5') return;
        this.setLoading(false);
        if (!this.pendingAutoPlay) {
          this.isPlaying = false;
          this.onStateChangeCb?.(false);
        }
      });
      el.addEventListener('ended', () => {
        if (this.activeBackend !== 'html5') return;
        this.pendingAutoPlay = false;
        this.isPlaying = false;
        this.setLoading(false);
        this.onStateChangeCb?.(false);
      });
      el.addEventListener('error', () => {
        if (this.activeBackend !== 'html5' || !el.getAttribute('src')) return;
        this.pendingAutoPlay = false;
        this.isPlaying = false;
        this.setLoading(false);
        this.onStateChangeCb?.(false);
        if (this.currentTrack) {
          this.onPlaybackError?.(this.currentTrack, 'Audio stream failed to load');
        }
      });
  }

  /**
   * Quietly preloads ONLY metadata for the next track to save mobile data usage.
   */
  public preloadNextTrack(track: Track | null): void {
    const resolvedUrl = normalizeStreamUrl(track?.streamUrl);
    if (!resolvedUrl || resolvedUrl === this.preloadedUrl) return;
    if (!this.preloadEl) {
      const el = document.createElement('audio');
      el.crossOrigin = 'anonymous';
      el.preload = 'metadata';
      this.preloadEl = el;
    }
    this.preloadedUrl = resolvedUrl;
    this.preloadEl.src = resolvedUrl;
    this.preloadEl.load();
  }

  public getAnalyserNode(): AnalyserNode | null {
    return this.analyser;
  }

  public getMediaAudioElement(): HTMLAudioElement | null {
    return this.mediaEl;
  }

  private attachMediaElementToGraph(): void {
    const ctx = this.ensureContext();
    const el = this.getMediaElement();
    if (!this.mediaSource) {
      const existing = connectedMediaSources.get(el);
      if (existing) {
        this.mediaSource = existing;
        return;
      }
      try {
        const src = ctx.createMediaElementSource(el);
        connectedMediaSources.set(el, src);
        this.mediaSource = src;
        src.connect(this.eqFilters[0]);
      } catch {
        // Already connected on this element
      }
    }
  }

  public setOnEnded(cb: () => void) {
    this.onEndedCb = cb;
    this.getMediaElement().onended = () => {
      if (this.activeBackend === 'html5') this.onEndedCb?.();
    };
    youtubeIFrame.setOnEnded(() => {
      if (this.activeBackend === 'youtube-iframe') this.onEndedCb?.();
    });
  }

  public setOnLoadingChange(cb: (loading: boolean) => void) {
    this.onLoadingChangeCb = cb;
    youtubeIFrame.setOnLoadingChange((loading) => {
      if (this.activeBackend !== 'youtube-iframe') return;
      this.setLoading(loading);
    });
  }

  public setOnStateChange(cb: (playing: boolean) => void) {
    this.onStateChangeCb = cb;
    youtubeIFrame.setOnStateChange((playing) => {
      if (this.activeBackend !== 'youtube-iframe') return;
      this.isPlaying = playing;
      this.onStateChangeCb?.(playing);
    });
    youtubeIFrame.setOnError((code) => {
      if (this.activeBackend !== 'youtube-iframe') return;
      this.isPlaying = false;
      this.pendingAutoPlay = false;
      this.setLoading(false);
      this.onStateChangeCb?.(false);
      if (this.currentTrack) {
        this.onPlaybackError?.(this.currentTrack, `YouTube IFrame player error ${code}`);
      }
    });
  }

  public setOnError(cb: (track: Track, reason: string) => void) {
    this.onPlaybackError = cb;
  }

  public setVolume(v: number) {
    this.volume = Math.max(0, Math.min(1, v));
    youtubeIFrame.setVolume(this.volume);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.cancelScheduledValues(this.ctx.currentTime);
      this.masterGain.gain.setValueAtTime(this.volume, this.ctx.currentTime);
    }
  }

  /** Smoothly ducks music volume down during Walkie-Talkie Hold-to-Talk. */
  public duckVolume(targetRatio = 0.15, rampMs = 250) {
    const target = Math.max(0.001, this.volume * targetRatio);
    youtubeIFrame.setVolume(target);
    if (this.masterGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(Math.max(0.001, this.masterGain.gain.value), now);
      this.masterGain.gain.linearRampToValueAtTime(target, now + rampMs / 1000);
    } else if (this.mediaEl) {
      this.mediaEl.volume = target;
    }
  }

  /** Smoothly restores music volume back up after releasing Walkie-Talkie. */
  public restoreVolume(rampMs = 500) {
    const target = Math.max(0.001, this.volume);
    youtubeIFrame.setVolume(this.volume);
    if (this.masterGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(Math.max(0.001, this.masterGain.gain.value), now);
      this.masterGain.gain.linearRampToValueAtTime(target, now + rampMs / 1000);
    } else if (this.mediaEl) {
      this.mediaEl.volume = this.volume;
    }
  }

  /** Gentle playbackRate nudge (e.g. 0.97 / 1.03) for smooth Room drift correction. */
  public setPlaybackRate(rate: number) {
    const clamped = Math.max(0.92, Math.min(1.08, rate));
    if (this.activeBackend === 'html5' && this.mediaEl) {
      if (Math.abs(this.mediaEl.playbackRate - clamped) > 0.005) {
        this.mediaEl.playbackRate = clamped;
      }
    }
  }

  public setCrossfade(cf: CrossfadeSettings) {
    this.crossfade = {
      enabled: Boolean(cf.enabled),
      durationSec: Math.max(0, Math.min(12, Number(cf.durationSec) || 0)),
    };
  }

  private applyFadeIn() {
    if (!this.crossfade.enabled || this.crossfade.durationSec <= 0 || !this.masterGain || !this.ctx) {
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.cancelScheduledValues(this.ctx.currentTime);
        this.masterGain.gain.setValueAtTime(this.volume, this.ctx.currentTime);
      }
      return;
    }
    const now = this.ctx.currentTime;
    const dur = Math.min(this.crossfade.durationSec, 12);
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(0.001, now);
    this.masterGain.gain.linearRampToValueAtTime(Math.max(0.001, this.volume), now + dur);
  }

  public setBandGain(index: number, gainDb: number) {
    const clamped = Math.max(-12, Math.min(12, gainDb));
    const nextBands = [...this.eqSettings.bands];
    nextBands[index] = clamped;
    this.eqSettings = { ...this.eqSettings, bands: nextBands };
    if (this.eqFilters[index]) {
      this.eqFilters[index].gain.value = this.eqSettings.enabled ? clamped : 0;
    }
  }

  public applyEqualizer(eq: EqualizerSettings) {
    const normalizedBands = EQ_BAND_FREQS.map((_, i) => eq.bands[i] ?? 0);
    this.eqSettings = { ...eq, bands: normalizedBands };
    if (!this.eqFilters.length) return;
    this.eqFilters.forEach((filter, idx) => {
      filter.gain.value = eq.enabled ? normalizedBands[idx] : 0;
    });
  }

  public getContextState(): string {
    return this.ctx?.state ?? 'uninitialized';
  }

  public loadYouTubeIFrame(track: Track, autoPlay = true, initialTimeSec = 0) {
    const videoId = (track.sourceId || track.id).replace(/^yt-/, '').trim();
    if (this.crossfadeTimer !== null) {
      clearTimeout(this.crossfadeTimer);
      this.crossfadeTimer = null;
    }

    // Switching from HTML5 audio — cleanly clear it without firing spurious error
    if (this.activeBackend === 'html5') {
      const el = this.getMediaElement();
      el.pause();
      el.removeAttribute('src');
      el.load();
    }

    this.activeBackend = 'youtube-iframe';
    this.activeLoadedSourceId = videoId;
    this.activeLoadedUrl = null;
    this.currentTrack = track;
    this.pendingSeekSec = null;
    this.pendingAutoPlay = autoPlay;
    this.isPlaying = autoPlay;
    if (autoPlay && youtubeIFrame.getLoadedVideoId() !== videoId) {
      this.setLoading(true);
    }

    youtubeIFrame.setVolume(this.volume);
    youtubeIFrame.loadVideo(videoId, autoPlay, initialTimeSec);
  }

  public loadTrack(track: Track, autoPlay = true, initialTimeSec = 0) {
    if (track.playbackMode === 'youtube-iframe' && track.source === 'youtube') {
      this.loadYouTubeIFrame(track, autoPlay, initialTimeSec);
      return;
    }

    if (this.crossfadeTimer !== null) {
      clearTimeout(this.crossfadeTimer);
      this.crossfadeTimer = null;
    }

    // Switching back to HTML5 audio — cleanly stop any active YouTube IFrame playback
    if (this.activeBackend === 'youtube-iframe') {
      youtubeIFrame.stop();
      this.activeBackend = 'html5';
    }

    const hadTrackPlaying = this.isPlaying && this.currentTrack !== null;
    const shouldFade =
      hadTrackPlaying &&
      autoPlay &&
      initialTimeSec <= 0 &&
      this.crossfade.enabled &&
      this.crossfade.durationSec > 0 &&
      this.masterGain !== null &&
      this.ctx !== null;

    if (shouldFade) {
      const fadeOutSec = Math.min(1.8, this.crossfade.durationSec * 0.35);
      const now = this.ctx!.currentTime;
      this.masterGain!.gain.cancelScheduledValues(now);
      this.masterGain!.gain.setValueAtTime(Math.max(0.001, this.masterGain!.gain.value), now);
      this.masterGain!.gain.linearRampToValueAtTime(0.001, now + fadeOutSec);
      this.crossfadeTimer = window.setTimeout(() => {
        this.crossfadeTimer = null;
        this.loadTrackImmediate(track, true, true, initialTimeSec);
      }, Math.round(fadeOutSec * 1000));
      return;
    }

    this.loadTrackImmediate(track, autoPlay, hadTrackPlaying && autoPlay && initialTimeSec <= 0, initialTimeSec);
  }

  private loadTrackImmediate(track: Track, autoPlay: boolean, fadeIn: boolean, initialTimeSec = 0) {
    this.currentTrack = track;
    const resolvedUrl = normalizeStreamUrl(track.streamUrl);
    const nextSourceId = (track.sourceId || track.id).replace(/^(yt-|jio-|js-)/, '').trim();
    const el = this.getMediaElement();

    if (!resolvedUrl) {
      this.activeLoadedSourceId = null;
      this.activeLoadedUrl = null;
      this.pendingAutoPlay = false;
      this.setLoading(false);
      el.pause();
      el.removeAttribute('src');
      el.load();
      this.isPlaying = false;
      if (autoPlay) {
        this.onPlaybackError?.(track, 'No playable audio stream URL returned for this track.');
      }
      return;
    }

    // CRITICAL: Guard against reloading the same track while it is already loaded/playing
    if (
      this.activeBackend === 'html5' &&
      this.activeLoadedSourceId === nextSourceId &&
      this.activeLoadedUrl === resolvedUrl &&
      Boolean(el.getAttribute('src'))
    ) {
      if (initialTimeSec > 0 && Math.abs((el.currentTime || 0) - initialTimeSec) > 1.5) {
        try {
          el.currentTime = initialTimeSec;
        } catch {
          this.pendingSeekSec = initialTimeSec;
        }
      }
      if (autoPlay) {
        this.pendingAutoPlay = true;
        this.attachMediaElementToGraph();
        this.resumeOnUserGesture();
        if (fadeIn) this.applyFadeIn();
        if (el.readyState < 3) this.setLoading(true);
        this.isPlaying = true;
        if (el.paused) {
          void el.play().catch((err: unknown) => {
            if (err instanceof DOMException && err.name === 'AbortError') return;
            if (err instanceof DOMException && err.name === 'NotAllowedError') {
              this.setLoading(false);
              return;
            }
            this.isPlaying = false;
            this.setLoading(false);
          });
        }
      } else {
        this.pendingAutoPlay = false;
        this.setLoading(false);
        el.pause();
        this.isPlaying = false;
      }
      return;
    }

    this.pendingSeekSec = initialTimeSec > 0 ? initialTimeSec : null;
    this.activeLoadedSourceId = nextSourceId;
    this.activeLoadedUrl = resolvedUrl;
    this.pendingAutoPlay = autoPlay;
    this.setLoading(autoPlay);

    // Hard-clear previous audio src ONLY when switching to a genuinely different track
    el.pause();
    el.removeAttribute('src');
    el.load();
    el.crossOrigin = 'anonymous';
    el.src = resolvedUrl;
    el.load();

    if (autoPlay) {
      this.attachMediaElementToGraph();
      this.resumeOnUserGesture();
      if (fadeIn) this.applyFadeIn();
      this.isPlaying = true;
      void el.play().catch((err: unknown) => {
        // Ignore AbortError silently when user switches tracks rapidly
        if (err instanceof DOMException && err.name === 'AbortError') return;
        // Wait for canplay listener to retry automatically if stream isn't buffered yet
        if (err instanceof DOMException && err.name === 'NotAllowedError') {
          this.setLoading(false);
          this.isPlaying = false;
          this.pendingAutoPlay = false;
          return;
        }
        if (el.readyState < 3 && this.pendingAutoPlay) return;
        this.isPlaying = false;
        this.setLoading(false);
        const msg = err instanceof Error ? err.message : 'Unable to play stream';
        this.onPlaybackError?.(track, msg);
      });
    } else {
      this.isPlaying = false;
      this.setLoading(false);
    }
  }

  public stopAndReset() {
    if (this.crossfadeTimer !== null) {
      clearTimeout(this.crossfadeTimer);
      this.crossfadeTimer = null;
    }
    youtubeIFrame.stop();
    this.activeBackend = 'html5';
    this.activeLoadedSourceId = null;
    this.activeLoadedUrl = null;
    this.pendingAutoPlay = false;
    this.setLoading(false);
    const el = this.getMediaElement();
    el.pause();
    el.removeAttribute('src');
    el.load();
    this.currentTrack = null;
    this.isPlaying = false;
    this.scheduleContextSuspend();
  }

  public play() {
    if (!this.currentTrack) return;
    if (this.activeBackend === 'youtube-iframe') {
      this.pendingAutoPlay = true;
      this.isPlaying = true;
      youtubeIFrame.play();
      return;
    }
    if (!this.currentTrack.streamUrl) return;
    const el = this.getMediaElement();
    this.resumeOnUserGesture();
    this.attachMediaElementToGraph();
    this.pendingAutoPlay = true;
    this.isPlaying = true;
    if (el.readyState < 3) this.setLoading(true);
    void el.play().catch((err: unknown) => {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (el.readyState < 3 && this.pendingAutoPlay) return;
      this.pendingAutoPlay = false;
      this.isPlaying = false;
      this.setLoading(false);
      if (this.currentTrack) {
        this.onPlaybackError?.(
          this.currentTrack,
          err instanceof Error ? err.message : 'Unable to resume stream',
        );
      }
    });
  }

  public pause() {
    this.pendingAutoPlay = false;
    this.setLoading(false);
    if (!this.isPlaying && this.activeBackend === 'html5' && this.getMediaElement().paused) return;
    if (this.activeBackend === 'youtube-iframe') {
      youtubeIFrame.pause();
      this.isPlaying = false;
      return;
    }
    this.getMediaElement().pause();
    this.isPlaying = false;
    this.scheduleContextSuspend();
  }

  public seek(sec: number) {
    if (!this.currentTrack) return;
    if (this.activeBackend === 'youtube-iframe') {
      youtubeIFrame.seekTo(sec);
      return;
    }
    const el = this.getMediaElement();
    if (!Number.isFinite(el.duration) || el.duration <= 0) {
      this.pendingSeekSec = Math.max(0, sec);
      return;
    }
    const clamped = Math.max(0, Math.min(el.duration, sec));
    this.pendingSeekSec = null;
    el.currentTime = clamped;
  }

  public getCurrentTime(): number {
    if (!this.currentTrack) return 0;
    if (this.activeBackend === 'youtube-iframe') {
      return youtubeIFrame.getCurrentTime();
    }
    if (this.pendingSeekSec !== null) return this.pendingSeekSec;
    return this.getMediaElement().currentTime || 0;
  }

  public getDuration(): number {
    if (this.activeBackend === 'youtube-iframe') {
      const ytDur = youtubeIFrame.getDuration();
      if (ytDur > 0) return ytDur;
      return this.currentTrack?.duration || 0;
    }
    const elDur = this.getMediaElement().duration;
    if (Number.isFinite(elDur) && elDur > 0) return elDur;
    return this.currentTrack?.duration || 0;
  }

  public getIsPlaying(): boolean {
    if (this.activeBackend === 'youtube-iframe') {
      return this.isPlaying && youtubeIFrame.getIsPlaying();
    }
    return this.isPlaying && !this.getMediaElement().paused;
  }

  public getActiveBackend(): 'html5' | 'youtube-iframe' {
    return this.activeBackend;
  }

  public sampleFrequencies(vibration: VibrationIntensity): AudioFrameStats {
    if (this.activeBackend === 'youtube-iframe' && this.isPlaying) {
      // Cross-origin YouTube IFrame does not expose PCM to AnalyserNode;
      // provide a gentle breathing curve so the UI spectrum stays softly alive while playing.
      this.ytPhase += 0.065;
      const bars = Array.from({ length: 24 }, (_, i) => {
        const wave =
          0.18 +
          0.16 * Math.sin(this.ytPhase + i * 0.42) +
          0.08 * Math.sin(this.ytPhase * 1.9 + i * 0.85);
        return Math.max(0.08, Math.min(0.62, wave));
      });
      const bass = 0.22 + 0.1 * Math.sin(this.ytPhase * 1.2);
      return {
        bass: Math.max(0, Math.min(0.45, bass)),
        mid: 0.2,
        high: 0.15,
        isBeatHit: false,
        vibrationTriggered: false,
        bars,
      };
    }

    if (!this.analyser || !this.isPlaying) {
      return {
        bass: 0,
        mid: 0,
        high: 0,
        isBeatHit: false,
        vibrationTriggered: false,
        bars: EMPTY_BARS,
      };
    }

    this.analyser.getByteFrequencyData(this.dataArray);
    const len = this.dataArray.length;
    let bassSum = 0;
    const bassBins = Math.min(8, len);
    for (let i = 0; i < bassBins; i++) bassSum += this.dataArray[i];
    const bass = Math.min(1, (bassSum / (bassBins * 255)) * 1.18);

    let midSum = 0;
    const midEnd = Math.min(40, len);
    for (let i = bassBins; i < midEnd; i++) midSum += this.dataArray[i];
    const mid = Math.min(1, midSum / ((midEnd - bassBins) * 255));

    let highSum = 0;
    for (let i = midEnd; i < len; i++) highSum += this.dataArray[i];
    const high = Math.min(1, highSum / ((len - midEnd) * 255));

    const barCount = 24;
    const step = Math.max(1, Math.floor(len / barCount));
    const bars: number[] = [];
    for (let i = 0; i < barCount; i++) {
      const val = (this.dataArray[Math.min(len - 1, i * step)] ?? 0) / 255;
      bars.push(Math.max(0.08, Math.min(1, val * 1.15)));
    }

    // Adaptive bass energy average so haptics respond cleanly to real music peaks without buzzing continuously
    this.rollingBassAvg = this.rollingBassAvg * 0.92 + bass * 0.08;
    const peakDelta = bass - this.rollingBassAvg;
    const isBeatHit = bass > 0.64 && peakDelta > 0.07;
    let vibrationTriggered = false;

    if (
      isHapticsEnabled() &&
      vibration !== 'off' &&
      !document.hidden &&
      typeof navigator !== 'undefined' &&
      typeof navigator.vibrate === 'function'
    ) {
      const threshold = vibration === 'light' ? 0.72 : 0.62;
      const minDelta = vibration === 'light' ? 0.09 : 0.06;
      const cooldown = vibration === 'light' ? 320 : 240;
      const now = performance.now();
      if (bass > threshold && peakDelta > minDelta && now - this.lastVibrateMs >= cooldown) {
        this.lastVibrateMs = now;
        const pulseMs = Math.round(
          vibration === 'light'
            ? 10 + bass * 10
            : 14 + Math.min(1, peakDelta * 3 + bass * 0.6) * 18,
        );
        try {
          navigator.vibrate(Math.max(8, Math.min(34, pulseMs)));
          vibrationTriggered = true;
        } catch {
          // unsupported
        }
      }
    }

    return { bass, mid, high, isBeatHit, vibrationTriggered, bars };
  }
}

export const audioEngine = new OpplayerAudioEngine();
