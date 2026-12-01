-- Dynamic Question Count (10, 15, 20, 30+), Server-Side Validation, Creator Previous Question,
-- Live Admin Monitoring Indexes, and ACID Transaction Safety

-- 1. Remove hardcoded 0..9 constraint and support dynamic assessment question counts + monotonic state_version
alter table public.sat_battle_rooms
  drop constraint if exists sat_battle_rooms_current_question_index_check;

alter table public.sat_battle_rooms
  add column if not exists total_questions integer not null default 10,
  add column if not exists assessment_name text not null default 'SAT Challenge Arena',
  add column if not exists state_version integer not null default 1;

alter table public.sat_battle_rooms
  drop constraint if exists sat_battle_rooms_total_questions_check;

alter table public.sat_battle_rooms
  add constraint sat_battle_rooms_total_questions_check
  check (total_questions >= 1 and total_questions <= 200);

alter table public.sat_battle_rooms
  add constraint sat_battle_rooms_current_question_index_check
  check (current_question_index >= 0 and current_question_index < total_questions);

-- Sync existing custom bank question count for any non-finished waiting/playing rooms if needed
update public.sat_battle_rooms r
set total_questions = greatest(
      coalesce((select jsonb_array_length(b.questions) from public.custom_question_banks b where b.game_id = 'sat_challenge'), 10),
      r.current_question_index + 1
    ),
    assessment_name = coalesce(
      (select b.file_name from public.custom_question_banks b where b.game_id = 'sat_challenge'),
      'SAT Challenge Arena'
    )
where r.status in ('lobby', 'instructions', 'countdown', 'playing', 'question_review');

-- 2. Scalability Indexes & Unique Idempotency Constraints for 20-100+ concurrent students
alter table public.game_question_answers
  add column if not exists room_code text;

alter table public.game_scores
  add column if not exists room_code text;

create index if not exists idx_sat_battle_rooms_updated on public.sat_battle_rooms(updated_at desc);
create index if not exists idx_game_scores_room_code on public.game_scores(room_code, recorded_at desc);
create index if not exists idx_game_answers_room_student on public.game_question_answers(game_id, room_code, player_id, submitted_at desc);

create unique index if not exists uq_game_answers_room_player_q
  on public.game_question_answers(game_id, room_code, player_id, question_id)
  where room_code is not null;

create unique index if not exists uq_game_scores_room_player
  on public.game_scores(game_id, room_code, player_id)
  where room_code is not null;

-- Ensure sat_battle_rooms stays in realtime publication for Admin live dashboard
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'sat_battle_rooms'
  ) then
    alter publication supabase_realtime add table public.sat_battle_rooms;
  end if;
end $$;

-- 3. Update join_sat_battle_room to capture authoritative question count & assessment name on entry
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
  v_q_count integer;
  v_bank_name text;
begin
  select * into v_room from public.sat_battle_rooms where room_code = p_room_code for update;
  if not found then
    raise exception 'Battle room not found.';
  end if;

  select coalesce(jsonb_array_length(questions), 10), coalesce(file_name, 'SAT Challenge Arena')
  into v_q_count, v_bank_name
  from public.custom_question_banks
  where game_id = 'sat_challenge';

  v_q_count := greatest(coalesce(v_q_count, 10), v_room.current_question_index + 1);
  v_bank_name := coalesce(v_bank_name, 'SAT Challenge Arena');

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
    state_version = v_room.state_version + 1,
    updated_at = now()
    where room_code = p_room_code
    returning * into v_room;
    return v_room;
  end if;

  if v_room.status <> 'lobby' then
    raise exception 'This battle has already started. Ask the host for a new room.';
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
      total_questions = case when v_room.status = 'lobby' then v_q_count else v_room.total_questions end,
      assessment_name = case when v_room.status = 'lobby' then v_bank_name else v_room.assessment_name end,
      state_version = v_room.state_version + 1,
      updated_at = now()
  where room_code = p_room_code
  returning * into v_room;

  return v_room;
end;
$$;

-- 4. Update transition_sat_battle_phase to snapshot dynamic total_questions & bump state_version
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
  v_q_count integer;
  v_bank_name text;
begin
  select * into v_room from public.sat_battle_rooms where room_code = p_room_code for update;
  if not found or v_room.status = 'finished' then
    return v_room;
  end if;

  if v_room.status <> p_from_status then
    return v_room;
  end if;

  if p_expected_index is not null and v_room.current_question_index <> p_expected_index then
    return v_room;
  end if;

  select coalesce(jsonb_array_length(questions), 10), coalesce(file_name, 'SAT Challenge Arena')
  into v_q_count, v_bank_name
  from public.custom_question_banks
  where game_id = 'sat_challenge';

  v_q_count := greatest(coalesce(v_q_count, 10), v_room.current_question_index + 1);
  v_bank_name := coalesce(v_bank_name, 'SAT Challenge Arena');

  update public.sat_battle_rooms
  set status = p_to_status,
      total_questions = case when p_from_status in ('lobby', 'instructions', 'countdown') then v_q_count else v_room.total_questions end,
      assessment_name = case when p_from_status in ('lobby', 'instructions', 'countdown') then v_bank_name else v_room.assessment_name end,
      countdown_ends_at = case when p_to_status = 'countdown' then v_now_ms + 3500 else null end,
      started_at = case when p_to_status = 'playing' then coalesce(v_room.started_at, now()) else v_room.started_at end,
      question_started_at = case when p_to_status = 'playing' then v_now_ms else v_room.question_started_at end,
      state_version = v_room.state_version + 1,
      updated_at = now()
  where room_code = p_room_code
  returning * into v_room;

  return v_room;
end;
$$;

-- 5. Backend-authoritative submit_sat_battle_answer:
--    Validates against custom_question_banks OR sat_answer_key on server, writes game_question_answers
--    in the same transaction (idempotent), recomputes dynamic team scores & energy, bumps state_version.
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
  v_custom_bank record;
  v_q_obj jsonb;
  v_auth_correct text;
  v_auth_q_text text := '';
  v_auth_sel_text text := coalesce(p_selected_text, '');
  v_auth_corr_text text := coalesce(p_correct_text, '');
  v_q_points integer := 100;
  v_is_correct boolean := coalesce(p_is_correct, false);
  v_points integer;
  v_total_q integer;
  v_blue_members integer;
  v_orange_members integer;
  v_blue_pts numeric;
  v_orange_pts numeric;
  v_blue_score integer;
  v_orange_score integer;
  v_blue_energy integer;
  v_orange_energy integer;
begin
  select * into v_room from public.sat_battle_rooms where room_code = p_room_code for update;
  if not found or v_room.status <> 'playing' then
    return v_room;
  end if;

  -- Consistency & Idempotency: prevent duplicate submissions for the same student and question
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

  -- Backend authoritative answer validation (custom uploaded DOCX bank preferred, fallback sat_answer_key)
  select questions, answer_key into v_custom_bank
  from public.custom_question_banks
  where game_id = 'sat_challenge'
  limit 1;

  if found and v_custom_bank.answer_key is not null and (v_custom_bank.answer_key ? p_question_id::text) then
    v_auth_correct := upper(v_custom_bank.answer_key->p_question_id::text->>'letter');
    select elem into v_q_obj
    from jsonb_array_elements(v_custom_bank.questions) as elem
    where (elem->>'id')::integer = p_question_id
    limit 1;
    if v_q_obj is not null then
      v_auth_q_text := coalesce(v_q_obj->>'question', '');
      v_q_points := greatest(1, coalesce((v_q_obj->>'points')::integer, 100));
      select opt->>'text' into v_auth_sel_text
      from jsonb_array_elements(coalesce(v_q_obj->'options', '[]'::jsonb)) as opt
      where upper(opt->>'letter') = upper(p_selected_option)
      limit 1;
      select opt->>'text' into v_auth_corr_text
      from jsonb_array_elements(coalesce(v_q_obj->'options', '[]'::jsonb)) as opt
      where upper(opt->>'letter') = v_auth_correct
      limit 1;
    end if;
    v_is_correct := (upper(p_selected_option) = v_auth_correct);
  else
    select upper(correct_option), coalesce(correct_text, '')
    into v_auth_correct, v_auth_corr_text
    from public.sat_answer_key
    where question_id = p_question_id
    limit 1;
    if v_auth_correct is not null then
      v_is_correct := (upper(p_selected_option) = v_auth_correct);
    else
      v_auth_correct := upper(coalesce(p_correct_option, 'A'));
    end if;
    v_q_points := greatest(1, coalesce(p_points_awarded, 100));
    if not v_is_correct then
      v_q_points := 100;
    end if;
  end if;

  v_points := case when v_is_correct then v_q_points else 0 end;

  v_new_sub := jsonb_build_object(
    'playerId', p_player_id,
    'studentName', v_name,
    'teamId', v_team,
    'questionId', p_question_id,
    'selectedOption', upper(p_selected_option),
    'selectedText', coalesce(v_auth_sel_text, p_selected_text, ''),
    'isCorrect', v_is_correct,
    'correctOption', coalesce(v_auth_correct, p_correct_option, 'A'),
    'correctText', coalesce(v_auth_corr_text, p_correct_text, ''),
    'pointsAwarded', v_points,
    'submittedAt', v_now_ms,
    'responseTimeMs', greatest(250, v_now_ms - coalesce(v_room.question_started_at, v_now_ms - 1500))
  );

  v_subs := v_room.submissions || jsonb_build_array(v_new_sub);
  v_total_q := greatest(1, coalesce(v_room.total_questions, 10));

  -- Atomically persist answer row inside the same transaction for live Admin monitoring
  insert into public.game_question_answers (
    game_id, room_code, player_id, student_name, team_id,
    question_id, question_text, selected_option, selected_text,
    correct_option, correct_text, is_correct, points_awarded
  ) values (
    'sat_challenge', p_room_code, p_player_id, v_name, v_team,
    p_question_id::text, v_auth_q_text, upper(p_selected_option), coalesce(v_auth_sel_text, p_selected_text, ''),
    coalesce(v_auth_correct, p_correct_option, 'A'), coalesce(v_auth_corr_text, p_correct_text, ''),
    v_is_correct, v_points
  )
  on conflict (game_id, room_code, player_id, question_id) where room_code is not null do nothing;

  select
    greatest(1, count(*) filter (where elem->>'teamId' = 'BLUE')),
    greatest(1, count(*) filter (where elem->>'teamId' = 'ORANGE'))
  into v_blue_members, v_orange_members
  from jsonb_array_elements(v_room.participants) as elem;

  select
    coalesce(sum(coalesce((s->>'pointsAwarded')::numeric, case when (s->>'isCorrect')::boolean then 100 else 0 end)) filter (where s->>'teamId' = 'BLUE'), 0),
    coalesce(sum(coalesce((s->>'pointsAwarded')::numeric, case when (s->>'isCorrect')::boolean then 100 else 0 end)) filter (where s->>'teamId' = 'ORANGE'), 0)
  into v_blue_pts, v_orange_pts
  from jsonb_array_elements(v_subs) as s;

  v_blue_score := round(v_blue_pts / v_blue_members)::integer;
  v_orange_score := round(v_orange_pts / v_orange_members)::integer;
  v_blue_energy := least(100, greatest(0, round((v_blue_score::numeric / (v_total_q * 100)) * 100)::integer));
  v_orange_energy := least(100, greatest(0, round((v_orange_score::numeric / (v_total_q * 100)) * 100)::integer));

  update public.sat_battle_rooms
  set submissions = v_subs,
      blue_score = v_blue_score,
      orange_score = v_orange_score,
      blue_energy = v_blue_energy,
      orange_energy = v_orange_energy,
      state_version = v_room.state_version + 1,
      updated_at = now()
  where room_code = p_room_code
  returning * into v_room;

  return v_room;
end;
$$;

-- 6. Room-creator-only Previous Question RPC (enforces host permission on backend, preserves all answers)
create or replace function public.previous_sat_battle_question(
  p_room_code text,
  p_player_id text,
  p_expected_index integer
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
    raise exception 'Battle room not found.';
  end if;

  if v_room.host_player_id <> p_player_id then
    raise exception 'Permission denied: only the room creator can navigate to the previous question.';
  end if;

  if v_room.status = 'finished' or v_room.status not in ('playing', 'question_review') then
    return v_room;
  end if;

  if v_room.current_question_index <> p_expected_index or p_expected_index <= 0 then
    return v_room;
  end if;

  update public.sat_battle_rooms
  set status = 'playing',
      current_question_index = p_expected_index - 1,
      question_started_at = v_now_ms,
      state_version = v_room.state_version + 1,
      updated_at = now()
  where room_code = p_room_code
  returning * into v_room;

  return v_room;
end;
$$;

grant execute on function public.previous_sat_battle_question(text, text, integer) to anon, authenticated;

-- 7. Dynamic advance_sat_battle_question (supports 10, 15, 20, 30+ uploaded questions + atomic game_scores commit)
create or replace function public.advance_sat_battle_question(
  p_room_code text,
  p_expected_index integer,
  p_total_questions integer default null
)
returns public.sat_battle_rooms
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room public.sat_battle_rooms%rowtype;
  v_now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
  v_total integer;
  v_blue_members integer;
  v_orange_members integer;
  v_blue_pts numeric;
  v_orange_pts numeric;
  v_blue_correct integer;
  v_orange_correct integer;
  v_blue_total integer;
  v_orange_total integer;
  v_blue_acc numeric;
  v_orange_acc numeric;
  v_blue_avg_ms numeric;
  v_orange_avg_ms numeric;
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

  if v_room.status = 'finished' then
    return v_room;
  end if;

  if v_room.status <> 'question_review' or v_room.current_question_index <> p_expected_index then
    return v_room;
  end if;

  v_total := greatest(
    coalesce(p_total_questions, v_room.total_questions, 10),
    v_room.total_questions
  );
  v_total := least(200, greatest(1, v_total));

  if p_expected_index + 1 < v_total then
    update public.sat_battle_rooms
    set status = 'playing',
        total_questions = v_total,
        current_question_index = p_expected_index + 1,
        question_started_at = v_now_ms,
        state_version = v_room.state_version + 1,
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
    coalesce(sum(coalesce((s->>'pointsAwarded')::numeric, case when (s->>'isCorrect')::boolean then 100 else 0 end)) filter (where s->>'teamId' = 'BLUE'), 0),
    coalesce(sum(coalesce((s->>'pointsAwarded')::numeric, case when (s->>'isCorrect')::boolean then 100 else 0 end)) filter (where s->>'teamId' = 'ORANGE'), 0),
    count(*) filter (where s->>'teamId' = 'BLUE' and (s->>'isCorrect')::boolean),
    count(*) filter (where s->>'teamId' = 'ORANGE' and (s->>'isCorrect')::boolean),
    count(*) filter (where s->>'teamId' = 'BLUE'),
    count(*) filter (where s->>'teamId' = 'ORANGE'),
    coalesce(avg((s->>'responseTimeMs')::numeric) filter (where s->>'teamId' = 'BLUE'), 0),
    coalesce(avg((s->>'responseTimeMs')::numeric) filter (where s->>'teamId' = 'ORANGE'), 0)
  into v_blue_pts, v_orange_pts, v_blue_correct, v_orange_correct, v_blue_total, v_orange_total, v_blue_avg_ms, v_orange_avg_ms
  from jsonb_array_elements(v_room.submissions) as s;

  v_blue_score := round(v_blue_pts / v_blue_members)::integer;
  v_orange_score := round(v_orange_pts / v_orange_members)::integer;
  v_blue_energy := least(100, greatest(0, round((v_blue_score::numeric / (v_total * 100)) * 100)::integer));
  v_orange_energy := least(100, greatest(0, round((v_orange_score::numeric / (v_total * 100)) * 100)::integer));
  v_blue_acc := case when v_blue_total > 0 then (v_blue_correct::numeric / v_blue_total) else 0 end;
  v_orange_acc := case when v_orange_total > 0 then (v_orange_correct::numeric / v_orange_total) else 0 end;

  if v_blue_score > v_orange_score then
    v_winner := 'BLUE';
  elsif v_orange_score > v_blue_score then
    v_winner := 'ORANGE';
  elsif v_blue_acc > v_orange_acc then
    v_winner := 'BLUE';
  elsif v_orange_acc > v_blue_acc then
    v_winner := 'ORANGE';
  elsif v_blue_avg_ms > 0 and v_orange_avg_ms > 0 and v_blue_avg_ms <> v_orange_avg_ms then
    v_winner := case when v_blue_avg_ms < v_orange_avg_ms then 'BLUE' else 'ORANGE' end;
  else
    v_winner := 'TIE';
  end if;

  -- Commit final student scores into game_scores atomically in the same transaction
  insert into public.game_scores (
    game_id, room_code, player_id, student_name, team_id,
    score, max_score, correct_count, total_questions, won, details
  )
  select
    'sat_challenge',
    p_room_code,
    p->>'playerId',
    coalesce(p->>'studentName', 'Student'),
    p->>'teamId',
    coalesce((
      select sum(coalesce((s->>'pointsAwarded')::integer, case when (s->>'isCorrect')::boolean then 100 else 0 end))
      from jsonb_array_elements(v_room.submissions) as s
      where s->>'playerId' = p->>'playerId'
    ), 0),
    v_total * 100,
    coalesce((
      select count(*)
      from jsonb_array_elements(v_room.submissions) as s
      where s->>'playerId' = p->>'playerId' and (s->>'isCorrect')::boolean
    ), 0)::integer,
    v_total,
    (v_winner = p->>'teamId'),
    jsonb_build_object('roomCode', p_room_code, 'assessmentName', v_room.assessment_name)
  from jsonb_array_elements(v_room.participants) as p
  on conflict (game_id, room_code, player_id) where room_code is not null do nothing;

  update public.sat_battle_rooms
  set status = 'finished',
      total_questions = v_total,
      blue_score = v_blue_score,
      orange_score = v_orange_score,
      blue_energy = v_blue_energy,
      orange_energy = v_orange_energy,
      winner_team = v_winner,
      finished_at = coalesce(v_room.finished_at, now()),
      state_version = v_room.state_version + 1,
      updated_at = now()
  where room_code = p_room_code
  returning * into v_room;

  return v_room;
end;
$$;

