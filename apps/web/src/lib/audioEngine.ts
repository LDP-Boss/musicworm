import type { CrossfadeSettings, EqualizerSettings, Track, VibrationIntensity } from '@have-n/shared';
import { EQ_BAND_FREQS, EQ_BAND_TYPES } from '../data/catalog';
import { normalizeStreamUrl } from './api';

export interface AudioFrameStats {
  bass: number; // 0..1
  mid: number; // 0..1
  high: number; // 0..1
  isBeatHit: boolean;
  vibrationTriggered: boolean;
  bars: number[]; // normalized mini spectrum for waveform display
}

const CHORD_SETS: Record<string, number[][]> = {
  heavenly: [
    [174.61, 220.0, 261.63, 329.63],
    [146.83, 174.61, 220.0, 261.63],
    [130.81, 164.81, 196.0, 246.94],
    [196.0, 246.94, 293.66, 349.23],
  ],
  tollywood: [
    [146.83, 220.0, 261.63, 349.23],
    [116.54, 174.61, 220.0, 293.66],
    [130.81, 196.0, 261.63, 329.63],
    [110.0, 164.81, 220.0, 277.18],
  ],
  lofi: [
    [130.81, 164.81, 196.0, 246.94],
    [110.0, 146.83, 174.61, 220.0],
    [146.83, 174.61, 220.0, 261.63],
    [98.0, 146.83, 196.0, 246.94],
  ],
  midnight: [
    [110.0, 164.81, 196.0, 246.94],
    [146.83, 174.61, 220.0, 261.63],
    [130.81, 196.0, 246.94, 329.63],
    [123.47, 164.81, 196.0, 246.94],
  ],
  synthwave: [
    [82.41, 123.47, 164.81, 246.94],
    [98.0, 146.83, 196.0, 246.94],
    [65.41, 98.0, 130.81, 196.0],
    [73.42, 110.0, 146.83, 220.0],
  ],
  acoustic: [
    [196.0, 246.94, 293.66, 392.0],
    [164.81, 196.0, 246.94, 329.63],
    [130.81, 164.81, 196.0, 261.63],
    [146.83, 185.0, 220.0, 293.66],
  ],
};

const EMPTY_BARS = new Array(24).fill(0.08);

class OpplayerAudioEngine {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private masterGain: GainNode | null = null;
  private eqFilters: BiquadFilterNode[] = [];
  private mediaEl: HTMLAudioElement | null = null;
  private mediaSource: MediaElementAudioSourceNode | null = null;
  private dataArray: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(128));

  private currentTrack: Track | null = null;
  private isPlaying = false;
  private usingSynth = true;
  private synthTimeOffset = 0;
  private synthStartedAt = 0;
  private synthStepTimer: number | null = null;
  private synthStep = 0;
  private volume = 0.78;
  private lastVibrateMs = 0;
  private onPlaybackError: ((track: Track, reason: string) => void) | null = null;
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

  /**
   * Single shared AudioContext pipeline:
   * MediaElementSource (crossOrigin="anonymous") / Synth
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
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.74;
      this.dataArray = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));

      // 5-band BiquadFilterNode chain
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

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public resumeOnUserGesture(): void {
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
  }

  private getMediaElement(): HTMLAudioElement {
    if (!this.mediaEl) {
      const el = document.createElement('audio');
      // Must be set BEFORE assigning src for Web Audio API CORS compatibility
      el.crossOrigin = 'anonymous';
      el.preload = 'auto';
      this.mediaEl = el;
    }
    return this.mediaEl;
  }

  private attachMediaElementToGraph(): void {
    const ctx = this.ensureContext();
    const el = this.getMediaElement();
    if (!this.mediaSource) {
      try {
        this.mediaSource = ctx.createMediaElementSource(el);
        this.mediaSource.connect(this.eqFilters[0]);
      } catch {
        // Already attached in rare HMR edge case
      }
    }
  }

  public setOnEnded(cb: () => void) {
    this.getMediaElement().onended = cb;
  }

  public setOnError(cb: (track: Track, reason: string) => void) {
    this.onPlaybackError = cb;
  }

  public setVolume(v: number) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.cancelScheduledValues(this.ctx.currentTime);
      this.masterGain.gain.setValueAtTime(this.volume, this.ctx.currentTime);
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

  /**
   * Immediately updates a single BiquadFilterNode gain in real time.
   */
  public setBandGain(index: number, gainDb: number) {
    const clamped = Math.max(-12, Math.min(12, gainDb));
    const nextBands = [...this.eqSettings.bands];
    nextBands[index] = clamped;
    this.eqSettings = { ...this.eqSettings, bands: nextBands };

    if (this.eqFilters[index]) {
      this.eqFilters[index].gain.value = this.eqSettings.enabled ? clamped : 0;
    }
  }

  /**
   * Applies full equalizer preset / toggle immediately to every BiquadFilterNode.
   */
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

  public loadTrack(track: Track, autoPlay = true) {
    if (this.crossfadeTimer !== null) {
      clearTimeout(this.crossfadeTimer);
      this.crossfadeTimer = null;
    }
    const hadTrackPlaying = this.isPlaying && this.currentTrack !== null;
    const shouldFade =
      hadTrackPlaying &&
      autoPlay &&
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
        this.loadTrackImmediate(track, true, true);
      }, Math.round(fadeOutSec * 1000));
      return;
    }

    this.loadTrackImmediate(track, autoPlay, hadTrackPlaying && autoPlay);
  }

  private loadTrackImmediate(track: Track, autoPlay: boolean, fadeIn: boolean) {
    this.stopSynthLoop();
    this.currentTrack = track;
    this.synthTimeOffset = 0;

    const resolvedUrl = normalizeStreamUrl(track.streamUrl);

    if (resolvedUrl) {
      // Real audio stream (online proxy URL or local blob URL)
      this.usingSynth = false;
      const el = this.getMediaElement();
      el.pause();
      el.crossOrigin = 'anonymous';
      if (el.src !== resolvedUrl) {
        el.src = resolvedUrl;
      }
      el.load();
      el.currentTime = 0;

      if (autoPlay) {
        this.attachMediaElementToGraph();
        this.resumeOnUserGesture();
        if (fadeIn) this.applyFadeIn();
        this.isPlaying = true;
        void el.play().catch((err: unknown) => {
          this.isPlaying = false;
          const msg = err instanceof Error ? err.message : 'Unable to play stream';
          this.onPlaybackError?.(track, msg);
        });
      } else {
        this.isPlaying = false;
      }
      return;
    }

    if (track.isDemoSynth) {
      // Built-in demo synth ONLY when explicitly marked as a demo track
      this.usingSynth = true;
      const el = this.getMediaElement();
      el.pause();
      el.removeAttribute('src');
      el.load();
      if (autoPlay) {
        this.play();
        if (fadeIn) this.applyFadeIn();
      } else {
        this.isPlaying = false;
      }
      return;
    }

    // Real track with no streamUrl available — do NOT silently swap to demo music!
    this.usingSynth = false;
    const el = this.getMediaElement();
    el.pause();
    el.removeAttribute('src');
    el.load();
    this.isPlaying = false;
    if (autoPlay) {
      this.onPlaybackError?.(track, 'No playable audio stream URL returned for this track.');
    }
  }

  public play() {
    if (!this.currentTrack) return;
    this.resumeOnUserGesture();
    this.isPlaying = true;
    if (this.usingSynth) {
      this.synthStartedAt = performance.now();
      this.startSynthLoop();
    } else {
      this.attachMediaElementToGraph();
      void this.getMediaElement().play().catch(() => undefined);
    }
  }

  public pause() {
    if (!this.isPlaying) return;
    if (this.usingSynth) {
      this.synthTimeOffset = this.getCurrentTime();
      this.stopSynthLoop();
    } else {
      this.getMediaElement().pause();
    }
    this.isPlaying = false;
  }

  public seek(sec: number) {
    if (!this.currentTrack) return;
    const clamped = Math.max(0, Math.min(this.currentTrack.duration || 200, sec));
    if (this.usingSynth) {
      this.synthTimeOffset = clamped;
      this.synthStartedAt = performance.now();
    } else {
      this.getMediaElement().currentTime = clamped;
    }
  }

  public getCurrentTime(): number {
    if (!this.currentTrack) return 0;
    if (this.usingSynth) {
      if (!this.isPlaying) return this.synthTimeOffset;
      return this.synthTimeOffset + (performance.now() - this.synthStartedAt) / 1000;
    }
    return this.getMediaElement().currentTime || 0;
  }

  public getIsPlaying(): boolean {
    return this.isPlaying;
  }

  private startSynthLoop() {
    this.stopSynthLoop();
    if (!this.currentTrack) return;
    const bpm = this.currentTrack.bpm ?? 102;
    const stepMs = Math.round((60 / bpm) * 500);
    this.triggerSynthStep();
    this.synthStepTimer = window.setInterval(() => this.triggerSynthStep(), stepMs);
  }

  private stopSynthLoop() {
    if (this.synthStepTimer !== null) {
      clearInterval(this.synthStepTimer);
      this.synthStepTimer = null;
    }
  }

  private triggerSynthStep() {
    if (!this.isPlaying || !this.ctx || !this.eqFilters.length || !this.currentTrack) return;
    const now = this.ctx.currentTime;
    const preset = this.currentTrack.synthPreset ?? 'heavenly';
    const chords = CHORD_SETS[preset] ?? CHORD_SETS.heavenly;
    const bar = Math.floor(this.synthStep / 8) % chords.length;
    const beatInBar = this.synthStep % 8;
    const chord = chords[bar];
    const dest = this.eqFilters[0];

    // Kick drum on 60Hz sub (makes 60Hz EQ slider unmistakably audible!)
    if (beatInBar === 0 || beatInBar === 4 || (preset === 'synthwave' && beatInBar === 6)) {
      const kickOsc = this.ctx.createOscillator();
      const kickGain = this.ctx.createGain();
      kickOsc.type = 'sine';
      kickOsc.frequency.setValueAtTime(124, now);
      kickOsc.frequency.exponentialRampToValueAtTime(42, now + 0.16);
      kickGain.gain.setValueAtTime(0.4, now);
      kickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      kickOsc.connect(kickGain).connect(dest);
      kickOsc.start(now);
      kickOsc.stop(now + 0.36);
    }

    // Pad chord spanning 230Hz - 910Hz mids
    if (beatInBar === 0) {
      chord.forEach((freq, i) => {
        const osc = this.ctx!.createOscillator();
        const filter = this.ctx!.createBiquadFilter();
        const g = this.ctx!.createGain();
        osc.type = i % 2 === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, now);
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(preset === 'lofi' ? 1100 : 2200, now);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.055, now + 0.28);
        g.gain.exponentialRampToValueAtTime(0.001, now + 2.3);
        osc.connect(filter).connect(g).connect(dest);
        osc.start(now);
        osc.stop(now + 2.4);
      });
    }

    // Sparkle pluck / hi-hat shimmer covering 3.6kHz - 14kHz
    if (beatInBar % 2 === 1 || preset === 'tollywood') {
      const noteFreq = chord[this.synthStep % chord.length] * (beatInBar > 4 ? 4 : 2);
      const pluck = this.ctx.createOscillator();
      const pg = this.ctx.createGain();
      pluck.type = preset === 'acoustic' ? 'triangle' : 'sine';
      pluck.frequency.setValueAtTime(noteFreq, now);
      pg.gain.setValueAtTime(0.001, now);
      pg.gain.linearRampToValueAtTime(0.042, now + 0.015);
      pg.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
      pluck.connect(pg).connect(dest);
      pluck.start(now);
      pluck.stop(now + 0.42);
    }

    this.synthStep += 1;
  }

  public sampleFrequencies(vibration: VibrationIntensity): AudioFrameStats {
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

    const isBeatHit = bass > 0.72;
    let vibrationTriggered = false;

    if (
      vibration !== 'off' &&
      !document.hidden &&
      typeof navigator !== 'undefined' &&
      typeof navigator.vibrate === 'function'
    ) {
      const threshold = vibration === 'light' ? 0.8 : 0.72;
      const now = performance.now();
      if (bass > threshold && now - this.lastVibrateMs >= 250) {
        this.lastVibrateMs = now;
        try {
          navigator.vibrate(vibration === 'light' ? 14 : 25);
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
