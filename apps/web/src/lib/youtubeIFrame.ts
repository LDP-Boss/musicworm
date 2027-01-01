/**
 * Managed client-side YouTube IFrame Player API controller.
 * Used seamlessly as a fallback when Render's datacenter IP receives HTTP 403 / YT_403
 * from YouTube's player endpoint — because the user's own browser IP can stream directly.
 */

interface YTPlayerInstance {
  loadVideoById(options: { videoId: string; startSeconds?: number }): void;
  cueVideoById(options: { videoId: string; startSeconds?: number }): void;
  playVideo(): void;
  pauseVideo(): void;
  stopVideo(): void;
  seekTo(seconds: number, allowSeekAhead?: boolean): void;
  setVolume(volume: number): void;
  mute(): void;
  unMute(): void;
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  destroy(): void;
}

interface YTNamespace {
  Player: new (
    elementId: string | HTMLElement,
    options: {
      width?: string | number;
      height?: string | number;
      videoId?: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: () => void;
        onStateChange?: (e: { data: number }) => void;
        onError?: (e: { data: number }) => void;
      };
    },
  ) => YTPlayerInstance;
  PlayerState: {
    UNSTARTED: number;
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
    CUED: number;
  };
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

const CONTAINER_ID = 'opplayer-yt-iframe-host';

class YouTubeIFrameController {
  private player: YTPlayerInstance | null = null;
  private ready = false;
  private initPromise: Promise<YTPlayerInstance> | null = null;
  private currentVideoId: string | null = null;
  private active = false;
  private isPlaying = false;
  private volume = 0.78;
  private pendingStartSec = 0;

  private onEndedCb: (() => void) | null = null;
  private onStateChangeCb: ((playing: boolean) => void) | null = null;
  private onErrorCb: ((code: number) => void) | null = null;

  public setOnEnded(cb: () => void) {
    this.onEndedCb = cb;
  }

  public setOnStateChange(cb: (playing: boolean) => void) {
    this.onStateChangeCb = cb;
  }

  public setOnError(cb: (code: number) => void) {
    this.onErrorCb = cb;
  }

  private ensureHostElement(): HTMLElement {
    let host = document.getElementById(CONTAINER_ID);
    if (!host) {
      host = document.createElement('div');
      host.id = CONTAINER_ID;
      // Keep >=200x200 offscreen instead of display:none so browsers & Android WebView allow audio playback
      host.style.position = 'fixed';
      host.style.left = '-9999px';
      host.style.top = '-9999px';
      host.style.width = '200px';
      host.style.height = '200px';
      host.style.opacity = '0.001';
      host.style.pointerEvents = 'none';
      host.style.zIndex = '-10';
      host.setAttribute('aria-hidden', 'true');
      document.body.appendChild(host);
    }
    return host;
  }

  private loadIframeApiScript(): Promise<YTNamespace> {
    if (window.YT?.Player) {
      return Promise.resolve(window.YT);
    }
    return new Promise((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        reject(new Error('YouTube IFrame API load timeout'));
      }, 15_000);

      const prevReady = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        window.clearTimeout(timeout);
        if (typeof prevReady === 'function') prevReady();
        if (window.YT?.Player) resolve(window.YT);
        else reject(new Error('YT.Player missing after API ready'));
      };

      const existing = document.querySelector('script[src*="youtube.com/iframe_api"]');
      if (!existing) {
        const tag = document.createElement('script');
        tag.src = 'https://www.youtube.com/iframe_api';
        tag.async = true;
        tag.onerror = () => {
          window.clearTimeout(timeout);
          reject(new Error('Failed to load YouTube IFrame API script'));
        };
        document.head.appendChild(tag);
      }
    });
  }

  private ensurePlayer(): Promise<YTPlayerInstance> {
    if (this.player && this.ready) return Promise.resolve(this.player);
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      const YT = await this.loadIframeApiScript();
      const host = this.ensureHostElement();
      const mount = document.createElement('div');
      host.innerHTML = '';
      host.appendChild(mount);

      return new Promise<YTPlayerInstance>((resolve) => {
        const player = new YT.Player(mount, {
          width: 200,
          height: 200,
          playerVars: {
            autoplay: 0,
            controls: 0,
            disablekb: 1,
            fs: 0,
            modestbranding: 1,
            playsinline: 1,
            rel: 0,
            origin: window.location.origin,
          },
          events: {
            onReady: () => {
              this.player = player;
              this.ready = true;
              try {
                player.setVolume(Math.round(this.volume * 100));
              } catch {
                // ignore
              }
              resolve(player);
            },
            onStateChange: (e) => {
              if (!this.active) return;
              const S = YT.PlayerState;
              if (e.data === S.PLAYING) {
                this.isPlaying = true;
                this.onStateChangeCb?.(true);
              } else if (e.data === S.PAUSED) {
                this.isPlaying = false;
                this.onStateChangeCb?.(false);
              } else if (e.data === S.ENDED) {
                this.isPlaying = false;
                this.onStateChangeCb?.(false);
                this.onEndedCb?.();
              } else if (e.data === S.BUFFERING) {
                // keep current intended play state during buffering
              }
            },
            onError: (e) => {
              if (!this.active) return;
              this.isPlaying = false;
              this.onStateChangeCb?.(false);
              this.onErrorCb?.(e.data);
            },
          },
        });
      });
    })().catch((err) => {
      this.initPromise = null;
      throw err;
    });

    return this.initPromise;
  }

  public isActive(): boolean {
    return this.active;
  }

  public loadVideo(videoId: string, autoPlay: boolean, startSeconds = 0): void {
    const cleanId = videoId.replace(/^yt-/, '').trim();
    if (!cleanId) {
      this.onErrorCb?.(2);
      return;
    }

    this.active = true;
    this.currentVideoId = cleanId;
    this.pendingStartSec = Math.max(0, startSeconds || 0);
    this.isPlaying = autoPlay;

    void this.ensurePlayer()
      .then((player) => {
        if (!this.active || this.currentVideoId !== cleanId) return;
        try {
          player.setVolume(Math.round(this.volume * 100));
          if (this.volume === 0) player.mute();
          else player.unMute();
          if (autoPlay) {
            player.loadVideoById({ videoId: cleanId, startSeconds: this.pendingStartSec });
          } else {
            player.cueVideoById({ videoId: cleanId, startSeconds: this.pendingStartSec });
          }
          this.pendingStartSec = 0;
        } catch {
          this.onErrorCb?.(150);
        }
      })
      .catch(() => {
        if (this.active && this.currentVideoId === cleanId) {
          this.isPlaying = false;
          this.onStateChangeCb?.(false);
          this.onErrorCb?.(100);
        }
      });
  }

  public play(): void {
    if (!this.active) return;
    this.isPlaying = true;
    if (this.player && this.ready) {
      try {
        this.player.playVideo();
      } catch {
        // ignore
      }
    } else if (this.currentVideoId) {
      this.loadVideo(this.currentVideoId, true, this.pendingStartSec);
    }
  }

  public pause(): void {
    if (!this.active) return;
    this.isPlaying = false;
    if (this.player && this.ready) {
      try {
        this.player.pauseVideo();
      } catch {
        // ignore
      }
    }
  }

  public stop(): void {
    this.active = false;
    this.isPlaying = false;
    this.currentVideoId = null;
    this.pendingStartSec = 0;
    if (this.player && this.ready) {
      try {
        this.player.stopVideo();
      } catch {
        // ignore
      }
    }
  }

  public seekTo(seconds: number): void {
    if (!this.active) return;
    const target = Math.max(0, seconds);
    if (this.player && this.ready) {
      try {
        this.player.seekTo(target, true);
      } catch {
        this.pendingStartSec = target;
      }
    } else {
      this.pendingStartSec = target;
    }
  }

  public setVolume(vol01: number): void {
    this.volume = Math.max(0, Math.min(1, vol01));
    if (this.player && this.ready) {
      try {
        this.player.setVolume(Math.round(this.volume * 100));
        if (this.volume === 0) this.player.mute();
        else this.player.unMute();
      } catch {
        // ignore
      }
    }
  }

  public getCurrentTime(): number {
    if (!this.active) return 0;
    if (this.player && this.ready) {
      try {
        const t = this.player.getCurrentTime();
        return Number.isFinite(t) ? t : 0;
      } catch {
        return 0;
      }
    }
    return this.pendingStartSec;
  }

  public getDuration(): number {
    if (!this.active) return 0;
    if (this.player && this.ready) {
      try {
        const d = this.player.getDuration();
        return Number.isFinite(d) && d > 0 ? d : 0;
      } catch {
        return 0;
      }
    }
    return 0;
  }

  public getIsPlaying(): boolean {
    return this.active && this.isPlaying;
  }
}

export const youtubeIFrame = new YouTubeIFrameController();
