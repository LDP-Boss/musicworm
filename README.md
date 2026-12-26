# Music Worm (`com.musicworm.player`)

> **Your music. Your atmosphere.**

Cross-platform music streaming & local player monorepo located at `C:\Users\LDP\OneDrive\Documents\have-n`.

## What's Inside
- **Device-Adaptive Navigation**: Fixed vertical left sidebar rail on desktop (`lg+`) and floating frosted bottom dock bar on mobile/tablet with **Discover**, **Search**, **Library**, **Queue**, **Now Playing**, **Listen Together**, and **Settings**.
- **5 Live Player Styles** (Settings → Appearance Studio, persisted in `localStorage`): Classic Glow, Spinning Vinyl (with tonearm), Lyric Focus, Minimal Card (with live waveform), and Immersive Full-Bleed.
- **30 Full-Page UI Themes** (`data-theme="..."` + `data-mode="dark|light"`) overriding surfaces, borders, radii, shadows, typography, and buttons cleanly across the entire shell.
- **Neon Progress Line**: Glowing gradient scrubber driven by `--bg-accent` → `--bg-accent-2` with layered `box-shadow` glow, smooth pointer dragging, and live timestamps.
- **5-Band Web Audio API Equalizer**: `MediaElementSource` (`crossOrigin="anonymous"`) → 5× `BiquadFilterNode` (`60Hz` lowshelf, `230Hz`, `910Hz`, `3.6kHz` peaking, `14kHz` highshelf) → `AnalyserNode` (`fftSize: 256`) → `AudioContext.destination`, resuming cleanly on the first Play gesture with presets (`Flat`, `Bass Boost`, `Vocal`, `Electronic`, `Rock`).
- **Streamlined Settings Drawer**: Only **Appearance Studio**, **Equalizer**, **Connected APIs**, **Downloads & Storage**, and **Account** (ambient audio mixer removed).

## Commands
```powershell
cd C:\Users\LDP\OneDrive\Documents\have-n
npm.cmd run dev:all    # API Router (8787) + Web App (5173)
npm.cmd run build      # Build shared, api-router, and web
```
