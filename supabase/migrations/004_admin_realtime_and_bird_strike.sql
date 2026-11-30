-- Admin Realtime Analytics, Uploaded DOCX Question Banks, and 35+ Concurrent Player Bird Strike Sync

-- 1. Allow 'bird_strike' in player_sessions if table exists
alter table if exists public.player_sessions
  drop constraint if exists player_sessions_selected_game_check;

alter table if exists public.player_sessions
  add constraint player_sessions_selected_game_check
  check (selected_game in ('tug_of_war', 'online_tug', 'memory_arena', 'color_burst', 'sat_challenge', 'bird_strike'));

-- 2. Unified real-time game scores across ALL 6 games
create table if not exists public.game_scores (
  id uuid primary key default gen_random_uuid(),
  game_id text not null check (
    game_id in ('tug_of_war', 'online_tug', 'memory_arena', 'color_burst', 'sat_challenge', 'bird_strike')
  ),
  player_id text not null,
  student_name text not null,
  team_id text check (team_id in ('BLUE', 'ORANGE')),
  score integer not null default 0,
  max_score integer,
  correct_count integer,
  total_questions integer,
  won boolean,
  details jsonb,
  recorded_at timestamptz not null default now()
);

create index if not exists idx_game_scores_game_score on public.game_scores(game_id, score desc, recorded_at desc);
create index if not exists idx_game_scores_student on public.game_scores(student_name);

-- 3. Unified per-question student responses (tracks who answered correctly)
create table if not exists public.game_question_answers (
  id uuid primary key default gen_random_uuid(),
  game_id text not null check (
    game_id in ('tug_of_war', 'online_tug', 'memory_arena', 'color_burst', 'sat_challenge', 'bird_strike')
  ),
  player_id text not null,
  student_name text not null,
  team_id text check (team_id in ('BLUE', 'ORANGE')),
  question_id text not null,
  question_text text not null default '',
  selected_option text not null,
  selected_text text not null default '',
  correct_option text not null default '',
  correct_text text not null default '',
  is_correct boolean not null default false,
  points_awarded integer not null default 0,
  submitted_at timestamptz not null default now()
);

create index if not exists idx_game_answers_game_time on public.game_question_answers(game_id, submitted_at desc);
create index if not exists idx_game_answers_student on public.game_question_answers(student_name);

-- 4. Custom DOCX question banks uploaded by Admin for SAT Exam & Bird Strike
create table if not exists public.custom_question_banks (
  game_id text primary key check (game_id in ('sat_challenge', 'bird_strike')),
  file_name text not null,
  questions jsonb not null default '[]'::jsonb,
  answer_key jsonb not null default '{}'::jsonb,
  uploaded_at timestamptz not null default now()
);

-- 5. Bird Strike multiplayer rooms table (for cross-device 35+ player realtime sync)
create table if not exists public.bird_battle_rooms (
  room_code text primary key check (char_length(room_code) = 6),
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- RLS Policies (public anon read/write for classroom multiplayer + admin dashboard)
alter table public.game_scores enable row level security;
alter table public.game_question_answers enable row level security;
alter table public.custom_question_banks enable row level security;
alter table public.bird_battle_rooms enable row level security;

create policy "Anyone can read game scores" on public.game_scores for select using (true);
create policy "Anyone can insert game scores" on public.game_scores for insert with check (true);

create policy "Anyone can read game question answers" on public.game_question_answers for select using (true);
create policy "Anyone can insert game question answers" on public.game_question_answers for insert with check (true);

create policy "Anyone can read custom question banks" on public.custom_question_banks for select using (true);
create policy "Anyone can upsert custom question banks" on public.custom_question_banks for insert with check (true);
create policy "Anyone can update custom question banks" on public.custom_question_banks for update using (true);
create policy "Anyone can delete custom question banks" on public.custom_question_banks for delete using (true);

create policy "Anyone can read bird battle rooms" on public.bird_battle_rooms for select using (true);
create policy "Anyone can insert bird battle rooms" on public.bird_battle_rooms for insert with check (true);
create policy "Anyone can update bird battle rooms" on public.bird_battle_rooms for update using (true);

-- Atomic RPCs with row-level locks so 35+ concurrent players never overwrite each other
create or replace function public.join_sat_battle_room(
  p_room_code text,
  p_player_id text,
  p_student_name text,
  p_character_id text
)
returns public.sat_battle_rooms
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room public.sat_battle_rooms%rowtype;
  v_now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
  v_blue_count integer;
  v_orange_count integer;
  v_team text;
  v_new_p jsonb;
begin
  select * into v_room from public.sat_battle_rooms where room_code = p_room_code for update;
  if not found then
    raise exception 'Battle room not found.';
  end if;

  if exists (
    select 1 from jsonb_array_elements(v_room.participants) as elem
    where elem->>'playerId' = p_player_id
  ) then
    update public.sat_battle_rooms
    set participants = (
      select jsonb_agg(
        case
          when elem->>'playerId' = p_player_id
            then elem || jsonb_build_object('studentName', p_student_name, 'characterId', p_character_id, 'connected', true, 'lastSeenAt', v_now_ms)
          else elem
        end
      )
      from jsonb_array_elements(v_room.participants) as elem
    ),
    updated_at = now()
    where room_code = p_room_code
    returning * into v_room;
    return v_room;
  end if;

  select
    count(*) filter (where elem->>'teamId' = 'BLUE'),
    count(*) filter (where elem->>'teamId' = 'ORANGE')
  into v_blue_count, v_orange_count
  from jsonb_array_elements(v_room.participants) as elem;

  v_team := case when coalesce(v_blue_count, 0) <= coalesce(v_orange_count, 0) then 'BLUE' else 'ORANGE' end;
  v_new_p := jsonb_build_object(
    'playerId', p_player_id,
    'studentName', p_student_name,
    'characterId', p_character_id,
    'teamId', v_team,
    'isHost', false,
    'isReady', false,
    'connected', true,
    'joinedAt', v_now_ms,
    'lastSeenAt', v_now_ms
  );

  update public.sat_battle_rooms
  set participants = v_room.participants || jsonb_build_array(v_new_p),
      updated_at = now()
  where room_code = p_room_code
  returning * into v_room;

  return v_room;
end;
$$;

grant execute on function public.join_sat_battle_room(text, text, text, text) to anon, authenticated;

create or replace function public.join_bird_battle_room(
  p_room_code text,
  p_participant jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.bird_battle_rooms%rowtype;
  v_parts jsonb;
  v_pid text := p_participant->>'playerId';
  v_blue integer;
  v_orange integer;
  v_team text;
  v_merged jsonb;
begin
  select * into v_row from public.bird_battle_rooms where room_code = p_room_code for update;
  if not found then
    raise exception 'Bird Strike room not found.';
  end if;

  v_parts := coalesce(v_row.payload->'participants', '[]'::jsonb);

  if exists (
    select 1 from jsonb_array_elements(v_parts) as elem where elem->>'playerId' = v_pid
  ) then
    v_parts := (
      select jsonb_agg(
        case when elem->>'playerId' = v_pid then elem || p_participant else elem end
      )
      from jsonb_array_elements(v_parts) as elem
    );
  else
    select
      count(*) filter (where elem->>'teamId' = 'BLUE'),
      count(*) filter (where elem->>'teamId' = 'ORANGE')
    into v_blue, v_orange
    from jsonb_array_elements(v_parts) as elem;
    v_team := case when coalesce(v_blue, 0) <= coalesce(v_orange, 0) then 'BLUE' else 'ORANGE' end;
    v_parts := v_parts || jsonb_build_array(p_participant || jsonb_build_object('teamId', v_team));
  end if;

  v_merged := jsonb_set(v_row.payload, '{participants}', v_parts);
  update public.bird_battle_rooms
  set payload = v_merged, updated_at = now()
  where room_code = p_room_code;

  return v_merged;
end;
$$;

grant execute on function public.join_bird_battle_room(text, jsonb) to anon, authenticated;

create or replace function public.submit_bird_battle_answer(
  p_room_code text,
  p_submission jsonb,
  p_bird jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.bird_battle_rooms%rowtype;
  v_subs jsonb;
  v_birds jsonb;
  v_pid text := p_submission->>'playerId';
  v_qid text := p_submission->>'questionId';
  v_merged jsonb;
begin
  select * into v_row from public.bird_battle_rooms where room_code = p_room_code for update;
  if not found then
    return null;
  end if;

  v_subs := coalesce(v_row.payload->'submissions', '[]'::jsonb);
  if exists (
    select 1 from jsonb_array_elements(v_subs) as s
    where s->>'playerId' = v_pid and s->>'questionId' = v_qid
  ) then
    return v_row.payload;
  end if;

  v_subs := v_subs || jsonb_build_array(p_submission);
  v_merged := jsonb_set(v_row.payload, '{submissions}', v_subs);

  if p_bird is not null then
    v_birds := coalesce(v_row.payload->'birds', '[]'::jsonb);
    if not exists (
      select 1 from jsonb_array_elements(v_birds) as b
      where b->>'playerId' = v_pid and b->>'questionId' = v_qid
    ) then
      v_birds := v_birds || jsonb_build_array(p_bird);
      v_merged := jsonb_set(v_merged, '{birds}', v_birds);
    end if;
  end if;

  update public.bird_battle_rooms
  set payload = v_merged, updated_at = now()
  where room_code = p_room_code;

  return v_merged;
end;
$$;

grant execute on function public.submit_bird_battle_answer(text, jsonb, jsonb) to anon, authenticated;

-- Enable Supabase Realtime across admin & multiplayer tables
alter publication supabase_realtime add table public.game_scores;
alter publication supabase_realtime add table public.game_question_answers;
alter publication supabase_realtime add table public.custom_question_banks;
alter publication supabase_realtime add table public.bird_battle_rooms;

