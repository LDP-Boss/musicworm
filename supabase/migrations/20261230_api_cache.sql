-- OP Player — Supabase-backed persistent API cache for YouTube search,
-- home recommendations, radio queues, and resolved stream lookups.
-- Run this in your Supabase SQL Editor (or via `supabase db push`).

create table if not exists public.api_cache (
  cache_key text primary key,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists idx_api_cache_expires_at on public.api_cache (expires_at);

-- Lock down direct public access; api-router uses SUPABASE_SERVICE_ROLE_KEY (bypasses RLS).
alter table public.api_cache enable row level security;
