-- ACID Protection & Authoritative Winner Tie-Breaking Migration
-- Ensures max 10 questions (index 0..9), immutable 'finished' state, and identical server-side results for all 4 players.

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
  v_total integer := least(10, greatest(1, coalesce(p_total_questions, 10)));
  v_blue_members integer;
  v_orange_members integer;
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

  -- Durability & Consistency: completed matches never revert to active states
  if v_room.status = 'finished' then
    return v_room;
  end if;

  -- Isolation & Idempotency: only advance from question_review at the exact expected index
  if v_room.status <> 'question_review' or v_room.current_question_index <> p_expected_index then
    return v_room;
  end if;

  if p_expected_index + 1 < v_total and p_expected_index + 1 <= 9 then
    update public.sat_battle_rooms
    set status = 'playing',
        current_question_index = p_expected_index + 1,
        question_started_at = v_now_ms,
        updated_at = now()
    where room_code = p_room_code
    returning * into v_room;
    return v_room;
  end if;

  -- Finalization transaction on Q10 (index 9): compute authoritative scores & winner atomically
  select
    greatest(1, count(*) filter (where elem->>'teamId' = 'BLUE')),
    greatest(1, count(*) filter (where elem->>'teamId' = 'ORANGE'))
  into v_blue_members, v_orange_members
  from jsonb_array_elements(v_room.participants) as elem;

  select
    count(*) filter (where s->>'teamId' = 'BLUE' and (s->>'isCorrect')::boolean),
    count(*) filter (where s->>'teamId' = 'ORANGE' and (s->>'isCorrect')::boolean),
    count(*) filter (where s->>'teamId' = 'BLUE'),
    count(*) filter (where s->>'teamId' = 'ORANGE'),
    coalesce(avg((s->>'responseTimeMs')::numeric) filter (where s->>'teamId' = 'BLUE'), 0),
    coalesce(avg((s->>'responseTimeMs')::numeric) filter (where s->>'teamId' = 'ORANGE'), 0)
  into v_blue_correct, v_orange_correct, v_blue_total, v_orange_total, v_blue_avg_ms, v_orange_avg_ms
  from jsonb_array_elements(v_room.submissions) as s;

  v_blue_score := round((coalesce(v_blue_correct, 0)::numeric / v_blue_members) * 100)::integer;
  v_orange_score := round((coalesce(v_orange_correct, 0)::numeric / v_orange_members) * 100)::integer;
  v_blue_energy := least(100, greatest(0, round(v_blue_score::numeric / 10)::integer));
  v_orange_energy := least(100, greatest(0, round(v_orange_score::numeric / 10)::integer));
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

  update public.sat_battle_rooms
  set status = 'finished',
      blue_score = v_blue_score,
      orange_score = v_orange_score,
      blue_energy = v_blue_energy,
      orange_energy = v_orange_energy,
      winner_team = v_winner,
      finished_at = coalesce(v_room.finished_at, now()),
      updated_at = now()
  where room_code = p_room_code
  returning * into v_room;

  return v_room;
end;
$$;

grant execute on function public.advance_sat_battle_question(text, integer, integer) to anon, authenticated;

