-- Phase 11 & 12: Player Sessions, SAT Assessment Results, Question Responses,
-- Secure Backend Answer Validation, and Admin Analytics Views

create table if not exists public.player_sessions (
  session_id text primary key,
  student_name text not null check (char_length(trim(student_name)) between 2 and 50),
  selected_game text not null check (
    selected_game in ('tug_of_war', 'online_tug', 'memory_arena', 'color_burst', 'sat_challenge')
  ),
  character_id text,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  status text not null default 'active' check (status in ('active', 'completed', 'abandoned'))
);

create index if not exists idx_player_sessions_game on public.player_sessions(selected_game);
create index if not exists idx_player_sessions_student on public.player_sessions(student_name);

create table if not exists public.assessment_results (
  id uuid primary key default gen_random_uuid(),
  session_id text not null unique references public.player_sessions(session_id) on delete cascade,
  student_name text not null,
  assessment_name text not null,
  total_questions integer not null check (total_questions > 0),
  correct_answers integer not null check (correct_answers >= 0),
  incorrect_answers integer not null check (incorrect_answers >= 0),
  total_score integer not null check (total_score >= 0),
  accuracy numeric(5, 2) not null check (accuracy >= 0 and accuracy <= 100),
  completion_time_seconds integer not null check (completion_time_seconds >= 0),
  submitted_at timestamptz not null default now()
);

create table if not exists public.question_responses (
  id uuid primary key default gen_random_uuid(),
  question_id integer not null check (question_id between 1 and 10),
  session_id text not null references public.player_sessions(session_id) on delete cascade,
  selected_answer text not null check (selected_answer in ('A', 'B', 'C', 'D')),
  is_correct boolean not null,
  submitted_at timestamptz not null default now(),
  unique (session_id, question_id)
);

-- Protected server-side SAT answer key table (no direct public SELECT)
create table if not exists public.sat_answer_keys (
  question_id integer primary key check (question_id between 1 and 10),
  correct_option text not null check (correct_option in ('A', 'B', 'C', 'D')),
  correct_text text not null,
  explanation text not null
);

insert into public.sat_answer_keys (question_id, correct_option, correct_text, explanation) values
  (1, 'C', '6', '2x - 5 = 7 -> 2x = 12 -> x = 6.'),
  (2, 'D', '88', '10% of 80 = 8; 80 + 8 = Rs 88.'),
  (3, 'D', '122', '50 + (12 * 6) = 50 + 72 = Rs 122.'),
  (4, 'A', '5', '5 + y = 10 -> y = 5.'),
  (5, 'C', '48', 'Each term doubles: 24 * 2 = 48.'),
  (6, 'C', 'Circle', 'Circle has no straight sides or vertices; the others are polygons.'),
  (7, 'B', '27 years', 'Sister is 24 when Arun is 12. When Arun is 15 (+3 years), sister is 27 years.'),
  (8, 'A', '2, 3, 1, 4', 'Wake up (2) -> Brush teeth (3) -> Eat breakfast (1) -> Get ready for school (4).'),
  (9, 'B', 'Saturday', '10 days = 1 week + 3 days. Wednesday + 3 days = Saturday.'),
  (10, 'C', '55', 'Pattern is a * (a + b): 5 * (5 + 6) = 55.')
on conflict (question_id) do update set
  correct_option = excluded.correct_option,
  correct_text = excluded.correct_text,
  explanation = excluded.explanation;

alter table public.player_sessions enable row level security;
alter table public.assessment_results enable row level security;
alter table public.question_responses enable row level security;
alter table public.sat_answer_keys enable row level security;

create policy "Allow session insert and update"
  on public.player_sessions for insert with check (true);
create policy "Allow session status updates"
  on public.player_sessions for update using (true);

create policy "Allow assessment result submission"
  on public.assessment_results for insert with check (true);

create policy "Allow question response submission"
  on public.question_responses for insert with check (true);

-- Secure RPC function to verify one answer without exposing sat_answer_keys table
create or replace function public.verify_sat_answer(p_question_id integer, p_selected_option text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.sat_answer_keys%rowtype;
begin
  select * into v_row from public.sat_answer_keys where question_id = p_question_id;
  if not found then
    raise exception 'Unknown SAT question id: %', p_question_id;
  end if;
  return jsonb_build_object(
    'is_correct', (upper(trim(p_selected_option)) = v_row.correct_option),
    'correct_option', v_row.correct_option,
    'correct_text', v_row.correct_text,
    'explanation', v_row.explanation
  );
end;
$$;

grant execute on function public.verify_sat_answer(integer, text) to anon, authenticated;

-- Admin Dashboard Readiness Views (Phase 12)
create or replace view public.admin_student_participation as
select
  s.student_name,
  s.selected_game,
  count(*) as total_sessions,
  count(*) filter (where s.status = 'completed') as completed_sessions,
  coalesce(sum(extract(epoch from (coalesce(s.ended_at, s.started_at) - s.started_at)))::integer, 0) as total_time_seconds,
  max(ar.total_score) as best_sat_score,
  round(avg(ar.accuracy), 2) as avg_sat_accuracy
from public.player_sessions s
left join public.assessment_results ar on ar.session_id = s.session_id
group by s.student_name, s.selected_game;

create or replace view public.admin_question_analytics as
select
  qr.question_id,
  count(*) as total_attempts,
  count(*) filter (where qr.is_correct) as correct_attempts,
  round(
    (count(*) filter (where qr.is_correct)::numeric / nullif(count(*), 0)) * 100,
    2
  ) as accuracy_percent
from public.question_responses qr
group by qr.question_id
order by qr.question_id;

