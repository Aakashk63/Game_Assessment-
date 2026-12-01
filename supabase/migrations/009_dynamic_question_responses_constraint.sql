-- EduGames Arena Migration 009: Allow dynamic question_id ranges (>10) in question_responses and sat_answer_keys

alter table public.question_responses
  drop constraint if exists question_responses_question_id_check;

alter table public.question_responses
  add constraint question_responses_question_id_check
  check (question_id >= 1 and question_id <= 500);

alter table public.sat_answer_keys
  drop constraint if exists sat_answer_keys_question_id_check;

alter table public.sat_answer_keys
  add constraint sat_answer_keys_question_id_check
  check (question_id >= 1 and question_id <= 500);

