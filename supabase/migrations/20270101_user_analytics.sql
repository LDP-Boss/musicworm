-- OP Player — Device & Listening Stats Tracker
-- Run in your Supabase SQL Editor (or via `supabase db push`).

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

-- Locked down to server-side api-router (SUPABASE_SERVICE_ROLE_KEY bypasses RLS).
alter table public.user_analytics enable row level security;
