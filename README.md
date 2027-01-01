# opplayer

> **Your music. Your atmosphere.**

A cross-platform, themeable music streaming and local audio player built for Web/PWA, Desktop, and Mobile.

## Live URLs
- **Frontend (Vercel):** https://opplayer.vercel.app
- **Backend API Router (Render):** https://musicworm.onrender.com

## Tech Stack
- **Frontend (`apps/web`):** React 18, Vite 6, TypeScript, CSS custom-property theme engine (30 full-page themes, dark/light modes, 5 player styles), Web Audio API (5-band `BiquadFilterNode` equalizer, `AnalyserNode` beat-sync, smooth crossfade), IndexedDB offline storage, PWA shell.
- **Backend (`services/api-router`):** Node.js + Hono + TypeScript API router with CORS audio proxy (`/proxy/audio`), TTL caching, and normalized track/lyrics/radio schemas.
- **Music & Metadata Providers:**
  - **JioSaavn wrapper** — primary streaming catalog & Telugu/regional search
  - **YouTube Data API v3** — music-only search (`videoCategoryId=10`)
  - **Gaana wrapper** — secondary regional catalog fallback
  - **Spotify Web API** — metadata & playlist import (Development Mode safe)
  - **LRCLIB** — free `.lrc` time-synced lyrics (with Genius fallback)
  - **Last.fm API** — track/artist similarity for autoplay radio
  - **MusicBrainz** — local file metadata lookup

## Key Features
- **Fullscreen Player** with 5 selectable styles (**Classic Glow**, **Spinning Vinyl**, **Lyric Focus**, **Minimal Card**, **Immersive Full-Bleed**), **Neon Progress Line**, integrated **Queue** drawer/panel, and **CC / Captions** toggle (single-line synced lyric above controls by default; full multi-line synced lyrics when expanded).
- **Clean Adaptive Navigation:** Vertical left sidebar rail on desktop, uncluttered bottom dock on mobile/tablet, and a tap-to-open mini player bar that hides automatically when the fullscreen player is open.
- **Unified Settings Catalogue:** Appearance Studio (30 themes, Dark/Light mode, Player Style, wallpapers, particles, haptics), Audio & EQ (5-band parametric EQ + **Crossfade 0s–12s**), Room (Listen Together & live chat), Connected APIs, Downloads & Storage, and Account (Sign In / Guest / OTP).

## Local Development
```bash
# Install dependencies
npm install

# Run both API router (http://localhost:8787) and web frontend (http://localhost:5173)
npm run dev:all

# Build all workspaces (shared, api-router, web)
npm run build
```

> **Windows PowerShell tip:** If `npm.ps1` is blocked by execution policy, use `npm.cmd`.

## Environment Variables
Create `services/api-router/.env` (Render) and `apps/web/.env` (Vercel) from `.env.example` with your own values (never commit real secrets):

### Backend (`services/api-router`)
- `PORT`
- `CORS_ORIGINS`
- `CACHE_TTL_MS`
- `JIOSAAVN_API_BASE`
- `GAANA_API_BASE`
- `YOUTUBE_API_KEY`
- `YOUTUBE_OAUTH_CLIENT_ID`
- `YOUTUBE_OAUTH_CLIENT_SECRET`
- `SPOTIFY_CLIENT_ID`
- `SPOTIFY_CLIENT_SECRET`
- `LASTFM_API_KEY`
- `GENIUS_ACCESS_TOKEN`
- `MUSICBRAINZ_USER_AGENT`
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`

### Supabase Persistent API Cache (`public.api_cache`)
To cache YouTube search queries, home feed results, and recommendations across restarts and conserve YouTube API quota, run `supabase/migrations/20261230_api_cache.sql` in your Supabase SQL Editor:

```sql
create table if not exists public.api_cache (
  cache_key text primary key,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists idx_api_cache_expires_at on public.api_cache (expires_at);
alter table public.api_cache enable row level security;
```

Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` on Render (`services/api-router`). The router checks L1 in-memory cache first, then L2 Supabase `api_cache`, and falls back seamlessly if unconfigured.

### Device & Listening Stats (`public.user_analytics`)
Run `supabase/migrations/20270101_user_analytics.sql` in your Supabase SQL Editor to persist device IDs, display names, listening time, song counts, and top interests:

```sql
create table if not exists public.user_analytics (
  device_id text primary key,
  display_name text not null,
  total_listen_seconds bigint not null default 0,
  songs_played_count integer not null default 0,
  interests jsonb not null default '[]'::jsonb,
  last_active_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
```

### Frontend (`apps/web`)
- `VITE_API_BASE_URL` (e.g. `https://musicworm.onrender.com`)
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`
- `VITE_APP_NAME` (`opplayer`)
- `VITE_APP_ID` (`com.opplayer.app`)

## Deployment
- **Frontend (Vercel):** Set root directory or build command to `npm run build --workspace=@have-n/shared && npm run build --workspace=@have-n/web`, output directory `apps/web/dist`, and set `VITE_API_BASE_URL=https://musicworm.onrender.com`.
- **Backend (Render):** Build command `npm run build --workspace=@have-n/shared && npm run build --workspace=@have-n/api-router`, start command `npm run start --workspace=@have-n/api-router`.

## Android APK Build
**opplayer** uses Capacitor (`com.opplayer.app`) to bundle `apps/web/dist` locally inside a standalone Android APK—sharing the same Supabase login, synced library, and Render backend as the web app (no remote `server.url`, so it works cleanly on older Android 8+ devices).

1. **One-time Supabase Auth setup:**
   Add `com.opplayer.app://auth/callback` to **Supabase Dashboard → Authentication → URL Configuration → Redirect URLs** so Google Sign-In returns to the app.
2. **Build web bundle & sync Android project:**
   ```bash
   cd apps/web
   npm run build:android
   ```
3. **Open in Android Studio & generate APK:**
   ```bash
   npx cap open android
   ```
   Wait for Gradle sync to finish, then select **Build → Build Bundle(s) / APK(s) → Build APK(s)** (debug) or **Build → Generate Signed Bundle / APK** (release).

*(Internal workspace package scopes `@have-n/*` are intentionally kept intact for build compatibility.)*
