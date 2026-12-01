-- EduGames Arena Migration 008: Atomic Row-Locked Lobby Ready & Team Balancing RPCs
-- Prevents lost-update overwrites when multiple players toggle Ready or host balances teams concurrently.

create or replace function public.toggle_sat_ready(
  p_room_code text,
  p_player_id text
)
returns public.sat_battle_rooms
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room public.sat_battle_rooms%rowtype;
  v_now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
  v_new_participants jsonb := '[]'::jsonb;
  v_elem jsonb;
begin
  select * into v_room from public.sat_battle_rooms where room_code = p_room_code for update;
  if not found then
    raise exception 'Battle room not found.';
  end if;

  for v_elem in select value from jsonb_array_elements(coalesce(v_room.participants, '[]'::jsonb))
  loop
    if v_elem->>'playerId' = p_player_id then
      v_elem := jsonb_set(v_elem, '{isReady}', to_jsonb(not coalesce((v_elem->>'isReady')::boolean, false)), true);
      v_elem := jsonb_set(v_elem, '{lastSeenAt}', to_jsonb(v_now_ms), true);
    end if;
    v_new_participants := v_new_participants || jsonb_build_array(v_elem);
  end loop;

  update public.sat_battle_rooms
  set participants = v_new_participants,
      state_version = coalesce(v_room.state_version, 1) + 1,
      updated_at = now()
  where room_code = p_room_code
  returning * into v_room;

  return v_room;
end;
$$;

grant execute on function public.toggle_sat_ready(text, text) to anon, authenticated;

create or replace function public.assign_sat_team(
  p_room_code text,
  p_target_player_id text,
  p_team_id text
)
returns public.sat_battle_rooms
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room public.sat_battle_rooms%rowtype;
  v_new_participants jsonb := '[]'::jsonb;
  v_elem jsonb;
begin
  if p_team_id not in ('BLUE', 'ORANGE') then
    raise exception 'Invalid team id: %', p_team_id;
  end if;

  select * into v_room from public.sat_battle_rooms where room_code = p_room_code for update;
  if not found then
    raise exception 'Battle room not found.';
  end if;

  for v_elem in select value from jsonb_array_elements(coalesce(v_room.participants, '[]'::jsonb))
  loop
    if v_elem->>'playerId' = p_target_player_id then
      v_elem := jsonb_set(v_elem, '{teamId}', to_jsonb(p_team_id), true);
    end if;
    v_new_participants := v_new_participants || jsonb_build_array(v_elem);
  end loop;

  update public.sat_battle_rooms
  set participants = v_new_participants,
      state_version = coalesce(v_room.state_version, 1) + 1,
      updated_at = now()
  where room_code = p_room_code
  returning * into v_room;

  return v_room;
end;
$$;

grant execute on function public.assign_sat_team(text, text, text) to anon, authenticated;

create or replace function public.balance_sat_teams(
  p_room_code text
)
returns public.sat_battle_rooms
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room public.sat_battle_rooms%rowtype;
  v_new_participants jsonb := '[]'::jsonb;
  v_elem jsonb;
  v_idx integer := 0;
begin
  select * into v_room from public.sat_battle_rooms where room_code = p_room_code for update;
  if not found then
    raise exception 'Battle room not found.';
  end if;

  for v_elem in select value from jsonb_array_elements(coalesce(v_room.participants, '[]'::jsonb))
  loop
    v_elem := jsonb_set(
      v_elem,
      '{teamId}',
      to_jsonb(case when (v_idx % 2) = 0 then 'BLUE' else 'ORANGE' end),
      true
    );
    v_new_participants := v_new_participants || jsonb_build_array(v_elem);
    v_idx := v_idx + 1;
  end loop;

  update public.sat_battle_rooms
  set participants = v_new_participants,
      state_version = coalesce(v_room.state_version, 1) + 1,
      updated_at = now()
  where room_code = p_room_code
  returning * into v_room;

  return v_room;
end;
$$;

grant execute on function public.balance_sat_teams(text) to anon, authenticated;

