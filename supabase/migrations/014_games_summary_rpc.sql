-- Migration 014: Lightweight aggregate RPC for GET /api/games
-- Preserves existing RLS policies (SECURITY INVOKER) and avoids downloading 1,000 rows into Node memory.
-- Note: idx_game_scores_game_score already exists on (game_id, score desc, recorded_at desc) from migration 004.

create or replace function public.get_games_summary()
returns table (
  game_id text,
  total_plays bigint,
  top_student_name text,
  top_score integer
)
language sql
stable
security invoker
set search_path = public
as $$
  with agg as (
    select
      gs.game_id,
      count(*)::bigint as total_plays
    from public.game_scores gs
    group by gs.game_id
  ),
  top_per_game as (
    select distinct on (gs.game_id)
      gs.game_id,
      coalesce(nullif(btrim(gs.student_name), ''), 'Student') as top_student_name,
      coalesce(gs.score, 0)::integer as top_score
    from public.game_scores gs
    order by gs.game_id, gs.score desc nulls last, gs.recorded_at desc
  )
  select
    a.game_id,
    a.total_plays,
    t.top_student_name,
    t.top_score
  from agg a
  left join top_per_game t on t.game_id = a.game_id;
$$;

revoke all on function public.get_games_summary() from public;
grant execute on function public.get_games_summary()
to anon, authenticated, service_role;
