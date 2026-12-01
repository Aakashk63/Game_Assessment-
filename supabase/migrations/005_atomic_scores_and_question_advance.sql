-- Bug Fix Migration: Independent Atomic Team Scores + Single-Step Question Transitions

-- 1. Update submit_sat_battle_answer so blue_score, orange_score, blue_energy, orange_energy
--    are always computed independently and persisted atomically on the server.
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
  v_subs jsonb;
  v_blue_members integer;
  v_orange_members integer;
  v_blue_correct integer;
  v_orange_correct integer;
  v_blue_score integer;
  v_orange_score integer;
  v_blue_energy integer;
  v_orange_energy integer;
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

  if v_participant is null then
    return v_room;
  end if;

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

  v_subs := v_room.submissions || jsonb_build_array(v_new_sub);

  select
    greatest(1, count(*) filter (where elem->>'teamId' = 'BLUE')),
    greatest(1, count(*) filter (where elem->>'teamId' = 'ORANGE'))
  into v_blue_members, v_orange_members
  from jsonb_array_elements(v_room.participants) as elem;

  select
    count(*) filter (where s->>'teamId' = 'BLUE' and (s->>'isCorrect')::boolean),
    count(*) filter (where s->>'teamId' = 'ORANGE' and (s->>'isCorrect')::boolean)
  into v_blue_correct, v_orange_correct
  from jsonb_array_elements(v_subs) as s;

  v_blue_score := round((coalesce(v_blue_correct, 0)::numeric / v_blue_members) * 100)::integer;
  v_orange_score := round((coalesce(v_orange_correct, 0)::numeric / v_orange_members) * 100)::integer;
  v_blue_energy := least(100, greatest(0, round(v_blue_score::numeric / 10)::integer));
  v_orange_energy := least(100, greatest(0, round(v_orange_score::numeric / 10)::integer));

  update public.sat_battle_rooms
  set submissions = v_subs,
      blue_score = v_blue_score,
      orange_score = v_orange_score,
      blue_energy = v_blue_energy,
      orange_energy = v_orange_energy,
      updated_at = now()
  where room_code = p_room_code
  returning * into v_room;

  return v_room;
end;
$$;

grant execute on function public.submit_sat_battle_answer(text, text, integer, text, text, boolean, text, text, integer) to anon, authenticated;

-- 2. Atomic single-trip phase transition without clobbering concurrent submissions
create or replace function public.transition_sat_battle_phase(
  p_room_code text,
  p_from_status text,
  p_to_status text,
  p_expected_index integer default null
)
returns public.sat_battle_rooms
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room public.sat_battle_rooms%rowtype;
  v_now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
begin
  select * into v_room from public.sat_battle_rooms where room_code = p_room_code for update;
  if not found then
    return null;
  end if;

  if v_room.status <> p_from_status then
    return v_room;
  end if;

  if p_expected_index is not null and v_room.current_question_index <> p_expected_index then
    return v_room;
  end if;

  update public.sat_battle_rooms
  set status = p_to_status,
      countdown_ends_at = case when p_to_status = 'countdown' then v_now_ms + 3500 else null end,
      started_at = case when p_to_status = 'playing' then coalesce(v_room.started_at, now()) else v_room.started_at end,
      question_started_at = case when p_to_status = 'playing' then v_now_ms else v_room.question_started_at end,
      updated_at = now()
  where room_code = p_room_code
  returning * into v_room;

  return v_room;
end;
$$;

grant execute on function public.transition_sat_battle_phase(text, text, text, integer) to anon, authenticated;

-- 3. Atomic single-round-trip Next Question / Finish transition with expected index guard
create or replace function public.advance_sat_battle_question(
  p_room_code text,
  p_expected_index integer,
  p_total_questions integer default 10
)
returns public.sat_battle_rooms
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room public.sat_battle_rooms%rowtype;
  v_now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
  v_blue_members integer;
  v_orange_members integer;
  v_blue_correct integer;
  v_orange_correct integer;
  v_blue_score integer;
  v_orange_score integer;
  v_blue_energy integer;
  v_orange_energy integer;
  v_winner text;
begin
  select * into v_room from public.sat_battle_rooms where room_code = p_room_code for update;
  if not found then
    return null;
  end if;

  -- Idempotent guard: never advance if not in question_review or already past p_expected_index
  if v_room.status <> 'question_review' or v_room.current_question_index <> p_expected_index then
    return v_room;
  end if;

  if p_expected_index + 1 < p_total_questions then
    update public.sat_battle_rooms
    set status = 'playing',
        current_question_index = p_expected_index + 1,
        question_started_at = v_now_ms,
        updated_at = now()
    where room_code = p_room_code
    returning * into v_room;
    return v_room;
  end if;

  select
    greatest(1, count(*) filter (where elem->>'teamId' = 'BLUE')),
    greatest(1, count(*) filter (where elem->>'teamId' = 'ORANGE'))
  into v_blue_members, v_orange_members
  from jsonb_array_elements(v_room.participants) as elem;

  select
    count(*) filter (where s->>'teamId' = 'BLUE' and (s->>'isCorrect')::boolean),
    count(*) filter (where s->>'teamId' = 'ORANGE' and (s->>'isCorrect')::boolean)
  into v_blue_correct, v_orange_correct
  from jsonb_array_elements(v_room.submissions) as s;

  v_blue_score := round((coalesce(v_blue_correct, 0)::numeric / v_blue_members) * 100)::integer;
  v_orange_score := round((coalesce(v_orange_correct, 0)::numeric / v_orange_members) * 100)::integer;
  v_blue_energy := least(100, greatest(0, round(v_blue_score::numeric / 10)::integer));
  v_orange_energy := least(100, greatest(0, round(v_orange_score::numeric / 10)::integer));

  if v_blue_score > v_orange_score then
    v_winner := 'BLUE';
  elsif v_orange_score > v_blue_score then
    v_winner := 'ORANGE';
  else
    v_winner := 'TIE';
  end if;

  update public.sat_battle_rooms
  set status = 'finished',
      blue_score = v_blue_score,
      orange_score = v_orange_score,
      blue_energy = v_blue_energy,
      orange_energy = v_orange_energy,
      winner_team = v_winner,
      finished_at = now(),
      updated_at = now()
  where room_code = p_room_code
  returning * into v_room;

  return v_room;
end;
$$;

grant execute on function public.advance_sat_battle_question(text, integer, integer) to anon, authenticated;

-- 4. Atomic Bird Strike Next Question transition with expected index guard
create or replace function public.advance_bird_battle_question(
  p_room_code text,
  p_expected_index integer,
  p_total_questions integer default 5
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.bird_battle_rooms%rowtype;
  v_now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
  v_status text;
  v_idx integer;
  v_blue_hp integer;
  v_orange_hp integer;
  v_blue_score integer;
  v_orange_score integer;
  v_next jsonb;
  v_winner text;
  v_elim text;
  v_reason text;
begin
  select * into v_row from public.bird_battle_rooms where room_code = p_room_code for update;
  if not found then
    return null;
  end if;

  v_status := v_row.payload->>'status';
  v_idx := coalesce((v_row.payload->>'currentQuestionIndex')::integer, 0);

  if v_status <> 'attack_phase' or v_idx <> p_expected_index then
    return v_row.payload;
  end if;

  if exists (
    select 1 from jsonb_array_elements(coalesce(v_row.payload->'launches', '[]'::jsonb)) as l
    where coalesce((l->>'resolved')::boolean, false) = false
  ) then
    return v_row.payload;
  end if;

  v_blue_hp := coalesce((v_row.payload->>'blueHealth')::integer, 100);
  v_orange_hp := coalesce((v_row.payload->>'orangeHealth')::integer, 100);
  v_blue_score := coalesce((v_row.payload->>'blueScore')::integer, 0);
  v_orange_score := coalesce((v_row.payload->>'orangeScore')::integer, 0);

  if v_blue_hp <= 0 or v_orange_hp <= 0 or p_expected_index + 1 >= p_total_questions then
    if v_blue_hp <= 0 and v_orange_hp <= 0 then
      v_winner := 'TIE'; v_elim := null; v_reason := 'Both fortresses collapsed simultaneously!';
    elsif v_blue_hp <= 0 then
      v_winner := 'ORANGE'; v_elim := 'BLUE'; v_reason := 'Team Blue fortress was completely destroyed!';
    elsif v_orange_hp <= 0 then
      v_winner := 'BLUE'; v_elim := 'ORANGE'; v_reason := 'Team Orange fortress was completely destroyed!';
    elsif v_orange_hp > v_blue_hp then
      v_winner := 'ORANGE'; v_elim := 'BLUE'; v_reason := 'All 5 questions completed — Team Orange holds greater fortress integrity.';
    elsif v_blue_hp > v_orange_hp then
      v_winner := 'BLUE'; v_elim := 'ORANGE'; v_reason := 'All 5 questions completed — Team Blue holds greater fortress integrity.';
    elsif v_blue_score > v_orange_score then
      v_winner := 'BLUE'; v_elim := 'ORANGE'; v_reason := 'Tied fortress health broken by higher battle damage score.';
    elsif v_orange_score > v_blue_score then
      v_winner := 'ORANGE'; v_elim := 'BLUE'; v_reason := 'Tied fortress health broken by higher battle damage score.';
    else
      v_winner := 'TIE'; v_elim := null; v_reason := 'Equal fortress integrity and damage after 5 questions.';
    end if;

    v_next := v_row.payload || jsonb_build_object(
      'status', 'finished',
      'winnerTeam', v_winner,
      'eliminatedTeam', v_elim,
      'endReason', v_reason,
      'finishedAt', v_now_ms,
      'updatedAt', v_now_ms
    );
  else
    v_next := v_row.payload || jsonb_build_object(
      'status', 'playing',
      'currentQuestionIndex', p_expected_index + 1,
      'questionStartedAt', v_now_ms,
      'attackStartedAt', null,
      'updatedAt', v_now_ms
    );
  end if;

  update public.bird_battle_rooms
  set payload = v_next,
      updated_at = now()
  where room_code = p_room_code;

  return v_next;
end;
$$;

grant execute on function public.advance_bird_battle_question(text, integer, integer) to anon, authenticated;

-- 5. Atomic Online Tug attempt update (prevents simultaneous Team A/B score overwrite)
create or replace function public.record_online_tug_attempt(
  p_room_code text,
  p_team text,
  p_attempt jsonb,
  p_next_question jsonb,
  p_target_score integer default 5
)
returns public.multiplayer_rooms
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room public.multiplayer_rooms%rowtype;
  v_score_a integer;
  v_score_b integer;
  v_winner text := null;
  v_status text;
  v_correct boolean := coalesce((p_attempt->>'isCorrect')::boolean, false);
begin
  select * into v_room from public.multiplayer_rooms where room_code = p_room_code for update;
  if not found or v_room.status <> 'playing' then
    return v_room;
  end if;

  v_score_a := case when p_team = 'TEAM_A' and v_correct then v_room.score_a + 1 else v_room.score_a end;
  v_score_b := case when p_team = 'TEAM_B' and v_correct then v_room.score_b + 1 else v_room.score_b end;
  v_status := v_room.status;

  if v_score_a - v_score_b >= p_target_score then
    v_winner := 'TEAM_A';
    v_status := 'finished';
  elsif v_score_b - v_score_a >= p_target_score then
    v_winner := 'TEAM_B';
    v_status := 'finished';
  end if;

  update public.multiplayer_rooms
  set score_a = v_score_a,
      score_b = v_score_b,
      winner = v_winner,
      status = v_status,
      attempts = v_room.attempts || jsonb_build_array(p_attempt),
      current_question_a = case when p_team = 'TEAM_A' then p_next_question else v_room.current_question_a end,
      current_question_b = case when p_team = 'TEAM_B' then p_next_question else v_room.current_question_b end,
      updated_at = now()
  where room_code = p_room_code
  returning * into v_room;

  return v_room;
end;
$$;

grant execute on function public.record_online_tug_attempt(text, text, jsonb, jsonb, integer) to anon, authenticated;

