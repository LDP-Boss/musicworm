-- opplayer (com.opplayer.app) — Supabase Schema
-- Run in your Supabase SQL Editor. Enables RLS + Realtime Broadcast/Presence.

create extension if not exists "pgcrypto";

-- User profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar_url text,
  theme_id text default 'liquid-glass',
  color_mode text default 'dark',
  settings jsonb default '{}'::jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- Favorites (tracks liked by the user)
create table if not exists public.favorites (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  track_id text not null,
  source text not null default 'demo',
  metadata jsonb not null,
  created_at timestamptz default now(),
  unique(user_id, track_id)
);

-- Custom playlists
create table if not exists public.playlists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  description text,
  cover_url text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- Tracks inside playlists
create table if not exists public.playlist_tracks (
  id uuid primary key default gen_random_uuid(),
  playlist_id uuid not null references public.playlists(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  track_id text not null,
  position integer not null default 0,
  metadata jsonb not null,
  added_at timestamptz default now(),
  unique(playlist_id, track_id)
);

-- Connected third-party accounts metadata (tokens stay encrypted or server-side)
create table if not exists public.connected_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('youtube', 'spotify', 'jiosaavn', 'gaana', 'lastfm')),
  account_label text,
  scopes text[] default '{}',
  metadata jsonb default '{}'::jsonb,
  connected_at timestamptz default now(),
  unique(user_id, provider)
);

-- Listen Together rooms (persisted metadata; live sync runs over Realtime Broadcast room:{code})
create table if not exists public.rooms (
  code text primary key,
  host_id uuid references auth.users(id) on delete set null,
  name text not null default 'opplayer Session',
  current_track jsonb,
  is_playing boolean default false,
  position_sec double precision default 0,
  updated_at timestamptz default now(),
  created_at timestamptz default now()
);

-- Optional persisted chat history
create table if not exists public.room_messages (
  id uuid primary key default gen_random_uuid(),
  room_code text not null references public.rooms(code) on delete cascade,
  sender_id uuid references auth.users(id) on delete set null,
  sender_name text not null,
  message_type text not null default 'chat',
  body text not null,
  track_payload jsonb,
  created_at timestamptz default now()
);

-- Enable Row Level Security
alter table public.profiles enable row level security;
alter table public.favorites enable row level security;
alter table public.playlists enable row level security;
alter table public.playlist_tracks enable row level security;
alter table public.connected_accounts enable row level security;
alter table public.rooms enable row level security;
alter table public.room_messages enable row level security;

-- Policies
create policy "Users manage own profile" on public.profiles
  for all using (auth.uid() = id) with check (auth.uid() = id);

create policy "Users manage own favorites" on public.favorites
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users manage own playlists" on public.playlists
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users manage own playlist tracks" on public.playlist_tracks
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users manage own connected accounts" on public.connected_accounts
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Anyone can view active rooms" on public.rooms
  for select using (true);
create policy "Authenticated users create/update rooms" on public.rooms
  for all using (auth.uid() is not null) with check (auth.uid() is not null);

create policy "Room messages readable" on public.room_messages
  for select using (true);
create policy "Authenticated users send room messages" on public.room_messages
  for insert with check (auth.uid() is not null);

-- Realtime publications
alter publication supabase_realtime add table public.rooms;
alter publication supabase_realtime add table public.room_messages;

-- Persistent API cache for YouTube searches, home feeds, and recommendations
create table if not exists public.api_cache (
  cache_key text primary key,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists idx_api_cache_expires_at on public.api_cache (expires_at);
alter table public.api_cache enable row level security;

-- Device & listening analytics (synced via api-router using service role key)
create table if not exists public.user_analytics (
  device_id text primary key,
  display_name text not null,
  total_listen_seconds bigint not null default 0,
  songs_played_count integer not null default 0,
  interests jsonb not null default '[]'::jsonb,
  last_active_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists idx_user_analytics_last_active on public.user_analytics (last_active_at desc);
alter table public.user_analytics enable row level security;
