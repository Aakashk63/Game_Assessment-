-- EduGames Arena Migration 010: Content-Based Answer Validation (Shuffled-Option Safe),
-- Full Realtime Replica Identity, Dynamic Max Marks, and Concurrency Indexes.

alter table public.sat_battle_rooms replica identity full;

create index if not exists idx_game_scores_recorded_at
  on public.game_scores (recorded_at desc);

create index if not exists idx_game_answers_submitted_at
  on public.game_question_answers (submitted_at desc);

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
  v_has_custom_bank boolean := false;
  v_q_obj jsonb;
  v_key_entry jsonb;
  v_auth_correct text := '';
  v_auth_q_text text := '';
  v_auth_sel_text text := coalesce(p_selected_text, '');
  v_auth_corr_text text := '';
  v_norm_sel text := '';
  v_norm_corr text := '';
  v_q_points integer := 100;
  v_is_correct boolean := false;
  v_points integer := 0;
  v_total_q integer := 10;
  v_max_pts numeric := 1000;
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

  select questions, answer_key into v_custom_bank
  from public.custom_question_banks
  where game_id = 'sat_challenge'
  limit 1;

  v_has_custom_bank := found and v_custom_bank.questions is not null and jsonb_array_length(v_custom_bank.questions) > 0;

  if v_has_custom_bank then
    v_total_q := greatest(1, jsonb_array_length(v_custom_bank.questions));
    select coalesce(sum(greatest(1, coalesce((q->>'points')::numeric, 100))), v_total_q * 100)
    into v_max_pts
    from jsonb_array_elements(v_custom_bank.questions) as q;

    select elem into v_q_obj
    from jsonb_array_elements(v_custom_bank.questions) as elem
    where (elem->>'id')::integer = p_question_id
    limit 1;

    v_key_entry := case
      when v_custom_bank.answer_key is not null and (v_custom_bank.answer_key ? p_question_id::text)
        then v_custom_bank.answer_key->(p_question_id::text)
      else null
    end;

    if v_q_obj is not null then
      v_auth_q_text := coalesce(v_q_obj->>'question', '');
      v_q_points := greatest(1, coalesce((v_q_obj->>'points')::integer, 100));

      -- Prefer exact option text clicked by client (works even when options are shuffled); fallback to letter lookup
      if nullif(btrim(coalesce(p_selected_text, '')), '') is not null then
        v_auth_sel_text := btrim(p_selected_text);
      else
        select opt->>'text' into v_auth_sel_text
        from jsonb_array_elements(coalesce(v_q_obj->'options', '[]'::jsonb)) as opt
        where upper(opt->>'letter') = upper(p_selected_option)
        limit 1;
      end if;

      if v_key_entry is not null then
        v_auth_correct := upper(coalesce(v_key_entry->>'letter', ''));
        v_auth_corr_text := coalesce(
          nullif(btrim(coalesce(v_key_entry->>'correctText', '')), ''),
          nullif(btrim(coalesce(v_key_entry->>'text', '')), ''),
          ''
        );
        if v_auth_corr_text = '' and v_auth_correct <> '' then
          select opt->>'text' into v_auth_corr_text
          from jsonb_array_elements(coalesce(v_q_obj->'options', '[]'::jsonb)) as opt
          where upper(opt->>'letter') = v_auth_correct
          limit 1;
        end if;
        if v_auth_correct = '' and v_auth_corr_text <> '' then
          select upper(opt->>'letter') into v_auth_correct
          from jsonb_array_elements(coalesce(v_q_obj->'options', '[]'::jsonb)) as opt
          where lower(btrim(regexp_replace(coalesce(opt->>'text', ''), '\s+', ' ', 'g')))
              = lower(btrim(regexp_replace(v_auth_corr_text, '\s+', ' ', 'g')))
          limit 1;
        end if;
      end if;

      v_norm_sel := lower(btrim(regexp_replace(coalesce(v_auth_sel_text, ''), '\s+', ' ', 'g')));
      v_norm_corr := lower(btrim(regexp_replace(coalesce(v_auth_corr_text, ''), '\s+', ' ', 'g')));

      if v_norm_corr <> '' and v_norm_sel <> '' then
        v_is_correct := (v_norm_sel = v_norm_corr);
      elsif v_auth_correct <> '' then
        v_is_correct := (upper(coalesce(p_selected_option, '')) = v_auth_correct);
      else
        v_is_correct := false;
      end if;
    else
      v_is_correct := false;
    end if;
  else
    v_total_q := greatest(1, coalesce(v_room.total_questions, 10));
    v_max_pts := v_total_q * 100;

    select upper(correct_option), coalesce(correct_text, '')
    into v_auth_correct, v_auth_corr_text
    from public.sat_answer_key
    where question_id = p_question_id
    limit 1;

    if v_auth_corr_text <> '' and nullif(btrim(coalesce(p_selected_text, '')), '') is not null then
      v_norm_sel := lower(btrim(regexp_replace(p_selected_text, '\s+', ' ', 'g')));
      v_norm_corr := lower(btrim(regexp_replace(v_auth_corr_text, '\s+', ' ', 'g')));
      v_is_correct := (v_norm_sel = v_norm_corr);
    elsif v_auth_correct is not null then
      v_is_correct := (upper(coalesce(p_selected_option, '')) = v_auth_correct);
    else
      v_auth_correct := upper(coalesce(p_correct_option, 'A'));
      v_is_correct := coalesce(p_is_correct, false);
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
    'selectedOption', upper(coalesce(p_selected_option, 'A')),
    'selectedText', coalesce(nullif(v_auth_sel_text, ''), p_selected_text, ''),
    'isCorrect', v_is_correct,
    'correctOption', coalesce(nullif(v_auth_correct, ''), p_correct_option, 'A'),
    'correctText', coalesce(nullif(v_auth_corr_text, ''), p_correct_text, ''),
    'pointsAwarded', v_points,
    'submittedAt', v_now_ms,
    'responseTimeMs', greatest(250, v_now_ms - coalesce(v_room.question_started_at, v_now_ms - 1500))
  );

  v_subs := v_room.submissions || jsonb_build_array(v_new_sub);

  insert into public.game_question_answers (
    game_id, room_code, player_id, student_name, team_id,
    question_id, question_text, selected_option, selected_text,
    correct_option, correct_text, is_correct, points_awarded
  ) values (
    'sat_challenge', p_room_code, p_player_id, v_name, v_team,
    p_question_id::text, v_auth_q_text, upper(coalesce(p_selected_option, 'A')),
    coalesce(nullif(v_auth_sel_text, ''), p_selected_text, ''),
    coalesce(nullif(v_auth_correct, ''), p_correct_option, 'A'),
    coalesce(nullif(v_auth_corr_text, ''), p_correct_text, ''),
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
  v_blue_energy := least(100, greatest(0, round((v_blue_score::numeric / greatest(1, v_max_pts)) * 100)::integer));
  v_orange_energy := least(100, greatest(0, round((v_orange_score::numeric / greatest(1, v_max_pts)) * 100)::integer));

  update public.sat_battle_rooms
  set submissions = v_subs,
      blue_score = v_blue_score,
      orange_score = v_orange_score,
      blue_energy = v_blue_energy,
      orange_energy = v_orange_energy,
      state_version = coalesce(v_room.state_version, 1) + 1,
      updated_at = now()
  where room_code = p_room_code
  returning * into v_room;

  return v_room;
end;
$$;

grant execute on function public.submit_sat_battle_answer(text, text, integer, text, text, boolean, text, text, integer) to anon, authenticated;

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
  v_max_pts numeric := 1000;
  v_bank_questions jsonb;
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

  select questions into v_bank_questions
  from public.custom_question_banks
  where game_id = 'sat_challenge'
  limit 1;

  v_total := greatest(
    coalesce(p_total_questions, v_room.total_questions, 10),
    coalesce(v_room.total_questions, 10)
  );
  v_total := least(200, greatest(1, v_total));

  if v_bank_questions is not null and jsonb_array_length(v_bank_questions) > 0 then
    select coalesce(sum(greatest(1, coalesce((q->>'points')::numeric, 100))), v_total * 100)
    into v_max_pts
    from jsonb_array_elements(v_bank_questions) as q;
  else
    v_max_pts := v_total * 100;
  end if;

  if p_expected_index + 1 < v_total then
    update public.sat_battle_rooms
    set status = 'playing',
        total_questions = v_total,
        current_question_index = p_expected_index + 1,
        question_started_at = v_now_ms,
        state_version = coalesce(v_room.state_version, 1) + 1,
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
  v_blue_energy := least(100, greatest(0, round((v_blue_score::numeric / greatest(1, v_max_pts)) * 100)::integer));
  v_orange_energy := least(100, greatest(0, round((v_orange_score::numeric / greatest(1, v_max_pts)) * 100)::integer));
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

  insert into public.game_scores (
    game_id, room_code, player_id, student_name, team_id,
    score, max_score, correct_count, total_questions, won, details
  )
  select
    'sat_challenge',
    p_room_code,
    p->>'playerId',
    coalesce(p->>'studentName', 'Student'),
    coalesce(nullif(p->>'teamId', ''), 'BLUE'),
    coalesce((
      select sum(coalesce((s->>'pointsAwarded')::integer, case when (s->>'isCorrect')::boolean then 100 else 0 end))
      from jsonb_array_elements(v_room.submissions) as s
      where s->>'playerId' = p->>'playerId'
    ), 0),
    greatest(100, v_max_pts::integer),
    coalesce((
      select count(*)
      from jsonb_array_elements(v_room.submissions) as s
      where s->>'playerId' = p->>'playerId' and (s->>'isCorrect')::boolean
    ), 0)::integer,
    v_total,
    (v_winner = coalesce(nullif(p->>'teamId', ''), 'BLUE')),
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
      state_version = coalesce(v_room.state_version, 1) + 1,
      updated_at = now()
  where room_code = p_room_code
  returning * into v_room;

  return v_room;
end;
$$;

grant execute on function public.advance_sat_battle_question(text, integer, integer) to anon, authenticated;

