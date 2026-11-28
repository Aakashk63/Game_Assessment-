-- EduGames Arena Supabase Schema
-- Tables: licenses, license_devices, multiplayer_rooms

create table if not exists public.licenses (
  license_key text primary key check (char_length(license_key) = 8),
  school_name text not null,
  max_devices integer not null default 5 check (max_devices >= 1),
  expiry_date timestamptz not null,
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.license_devices (
  id uuid primary key default gen_random_uuid(),
  license_key text not null references public.licenses(license_key) on delete cascade,
  device_id text not null,
  device_label text,
  last_seen_at timestamptz not null default now(),
  unique (license_key, device_id)
);

create table if not exists public.multiplayer_rooms (
  room_code text primary key check (char_length(room_code) = 6),
  host_player_id text not null,
  guest_player_id text,
  host_name text not null,
  guest_name text,
  status text not null default 'waiting' check (status in ('waiting', 'playing', 'finished', 'abandoned')),
  score_a integer not null default 0,
  score_b integer not null default 0,
  winner text check (winner in ('TEAM_A', 'TEAM_B', 'DRAW')),
  settings jsonb not null default '{}'::jsonb,
  current_question_a jsonb,
  current_question_b jsonb,
  attempts jsonb not null default '[]'::jsonb,
  started_at timestamptz,
  updated_at timestamptz not null default now()
);

create index if not exists idx_multiplayer_rooms_status on public.multiplayer_rooms(status);

-- Enable Row Level Security
alter table public.licenses enable row level security;
alter table public.license_devices enable row level security;
alter table public.multiplayer_rooms enable row level security;

-- Public read/write policies for room-code multiplayer
create policy "Anyone can read multiplayer rooms"
  on public.multiplayer_rooms for select
  using (true);

create policy "Anyone can create multiplayer rooms"
  on public.multiplayer_rooms for insert
  with check (true);

create policy "Anyone can update multiplayer rooms"
  on public.multiplayer_rooms for update
  using (true);

-- Enable Realtime for multiplayer_rooms
alter publication supabase_realtime add table public.multiplayer_rooms;

