-- Phase 8 & 12: Skybound Multiplayer SAT Battle Rooms + Realtime Sync

create table if not exists public.sat_battle_rooms (
  room_code text primary key check (char_length(room_code) = 6),
  host_player_id text not null,
  status text not null default 'lobby' check (
    status in ('lobby', 'instructions', 'countdown', 'playing', 'question_review', 'finished', 'abandoned')
  ),
  current_question_index integer not null default 0 check (current_question_index between 0 and 9),
  question_started_at bigint,
  question_duration_seconds integer not null default 30 check (question_duration_seconds > 0),
  countdown_ends_at bigint,
  participants jsonb not null default '[]'::jsonb,
  submissions jsonb not null default '[]'::jsonb,
  blue_energy integer not null default 0 check (blue_energy >= 0 and blue_energy <= 100),
  orange_energy integer not null default 0 check (orange_energy >= 0 and orange_energy <= 100),
  blue_score integer not null default 0,
  orange_score integer not null default 0,
  winner_team text check (winner_team in ('BLUE', 'ORANGE', 'TIE')),
  started_at timestamptz,
  finished_at timestamptz,
  updated_at timestamptz not null default now()
);

create index if not exists idx_sat_battle_rooms_status on public.sat_battle_rooms(status);

alter table public.sat_battle_rooms enable row level security;

create policy "Anyone can read SAT battle rooms"
  on public.sat_battle_rooms for select using (true);

create policy "Anyone can create SAT battle rooms"
  on public.sat_battle_rooms for insert with check (true);

create policy "Anyone can update SAT battle rooms"
  on public.sat_battle_rooms for update using (true);

alter publication supabase_realtime add table public.sat_battle_rooms;

-- Atomic server-side submission append (prevents concurrent overwrite across players)
create or replace function public.submit_sat_battle_answer(
  p_room_code text,
  p_player_id text,
  p_question_id integer,
  p_selected_option text,
  p_selected_text text,
  p_is_correct boolean,
  p_correct_option text,
  p_correct_text text,
  p_points_awarded integer
)
returns public.sat_battle_rooms
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room public.sat_battle_rooms%rowtype;
  v_participant jsonb;
  v_team text;
  v_name text;
  v_now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
  v_new_sub jsonb;
begin
  select * into v_room from public.sat_battle_rooms where room_code = p_room_code for update;
  if not found or v_room.status <> 'playing' then
    return v_room;
  end if;

  if exists (
    select 1 from jsonb_array_elements(v_room.submissions) as s
    where s->>'playerId' = p_player_id and (s->>'questionId')::integer = p_question_id
  ) then
    return v_room;
  end if;

  select elem into v_participant
  from jsonb_array_elements(v_room.participants) as elem
  where elem->>'playerId' = p_player_id
  limit 1;

  v_team := coalesce(v_participant->>'teamId', 'BLUE');
  v_name := coalesce(v_participant->>'studentName', 'Player');

  v_new_sub := jsonb_build_object(
    'playerId', p_player_id,
    'studentName', v_name,
    'teamId', v_team,
    'questionId', p_question_id,
    'selectedOption', p_selected_option,
    'selectedText', p_selected_text,
    'isCorrect', p_is_correct,
    'correctOption', p_correct_option,
    'correctText', p_correct_text,
    'pointsAwarded', p_points_awarded,
    'submittedAt', v_now_ms,
    'responseTimeMs', greatest(250, v_now_ms - coalesce(v_room.question_started_at, v_now_ms - 1500))
  );

  update public.sat_battle_rooms
  set submissions = v_room.submissions || jsonb_build_array(v_new_sub),
      updated_at = now()
  where room_code = p_room_code
  returning * into v_room;

  return v_room;
end;
$$;

grant execute on function public.submit_sat_battle_answer(text, text, integer, text, text, boolean, text, text, integer) to anon, authenticated;
