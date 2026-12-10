-- Migration 011: Isolated System Design Word Puzzle (20 Seconds Challenge)
-- Strictly isolated tables, indexes, constraints, RLS, and SECURITY DEFINER RPCs.
-- Zero modifications to existing game tables or leaderboards.

-- 1. Question Bank Table
CREATE TABLE IF NOT EXISTS public.word_puzzle_questions (
  id bigserial PRIMARY KEY,
  question text NOT NULL CHECK (char_length(btrim(question)) >= 5),
  answer text NOT NULL CHECK (char_length(regexp_replace(answer, '\s+', '', 'g')) >= 2),
  normalized_question text GENERATED ALWAYS AS (lower(regexp_replace(btrim(question), '\s+', ' ', 'g'))) STORED,
  normalized_answer text GENERATED ALWAYS AS (upper(regexp_replace(btrim(answer), '\s+', ' ', 'g'))) STORED,
  category text NOT NULL CHECK (category IN (
    'Functional Requirements and Non-Functional Requirements',
    'Client-Server Architecture',
    'IP Address',
    'DNS',
    'Authentication',
    'Authorization',
    'Scalability',
    'Load Balancing',
    'Database',
    'API',
    'Rate Limiting',
    'CDN',
    'TCP vs UDP',
    'Caching',
    'Database Replication',
    'Database Sharding',
    'CAP Theorem',
    'Fault Tolerance'
  )),
  difficulty text NOT NULL DEFAULT 'Medium' CHECK (difficulty IN ('Easy', 'Medium', 'Hard')),
  points integer NOT NULL DEFAULT 10 CHECK (points > 0 AND points <= 1000),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_word_puzzle_question_answer
  ON public.word_puzzle_questions (normalized_question, normalized_answer);

CREATE INDEX IF NOT EXISTS idx_word_puzzle_questions_active_category
  ON public.word_puzzle_questions (is_active, category, id);

-- 1b. Isolated Global Word Puzzle Settings (e.g. Admin-Configurable Timer)
CREATE TABLE IF NOT EXISTS public.word_puzzle_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  timer_seconds integer NOT NULL DEFAULT 20 CHECK (timer_seconds >= 5 AND timer_seconds <= 300),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.word_puzzle_settings (id, timer_seconds)
VALUES (1, 20)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.word_puzzle_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.word_puzzle_settings FROM anon, authenticated;

-- 2. Isolated Game Sessions Table
CREATE TABLE IF NOT EXISTS public.word_puzzle_sessions (
  session_id text PRIMARY KEY,
  player_id text NOT NULL,
  student_name text NOT NULL CHECK (char_length(btrim(student_name)) >= 1),
  question_ids bigint[] NOT NULL DEFAULT '{}',
  revealed_indices jsonb NOT NULL DEFAULT '{}'::jsonb,
  timer_seconds integer NOT NULL DEFAULT 20 CHECK (timer_seconds >= 5 AND timer_seconds <= 300),
  total_questions integer NOT NULL DEFAULT 0 CHECK (total_questions >= 0),
  questions_attempted integer NOT NULL DEFAULT 0 CHECK (questions_attempted >= 0),
  correct_answers integer NOT NULL DEFAULT 0 CHECK (correct_answers >= 0),
  incorrect_answers integer NOT NULL DEFAULT 0 CHECK (incorrect_answers >= 0),
  unanswered_questions integer NOT NULL DEFAULT 0 CHECK (unanswered_questions >= 0),
  total_score integer NOT NULL DEFAULT 0 CHECK (total_score >= 0),
  accuracy numeric(5,2) NOT NULL DEFAULT 0 CHECK (accuracy >= 0 AND accuracy <= 100),
  status text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed')),
  current_question_started_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_word_puzzle_sessions_player
  ON public.word_puzzle_sessions (player_id, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_word_puzzle_sessions_status
  ON public.word_puzzle_sessions (status, started_at DESC);

-- 3. Isolated Responses Table
CREATE TABLE IF NOT EXISTS public.word_puzzle_responses (
  id bigserial PRIMARY KEY,
  session_id text NOT NULL REFERENCES public.word_puzzle_sessions(session_id) ON DELETE CASCADE,
  user_id text NOT NULL,
  question_id bigint NOT NULL REFERENCES public.word_puzzle_questions(id) ON DELETE CASCADE,
  submitted_answer text NOT NULL DEFAULT '',
  is_correct boolean NOT NULL DEFAULT false,
  is_unanswered boolean NOT NULL DEFAULT false,
  is_locked boolean NOT NULL DEFAULT false,
  attempt_count integer NOT NULL DEFAULT 1 CHECK (attempt_count >= 1),
  time_taken_seconds integer NOT NULL DEFAULT 0 CHECK (time_taken_seconds >= 0 AND time_taken_seconds <= 300),
  points_earned integer NOT NULL DEFAULT 0 CHECK (points_earned >= 0),
  completed_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_word_puzzle_session_question UNIQUE (session_id, question_id)
);

CREATE INDEX IF NOT EXISTS idx_word_puzzle_responses_session
  ON public.word_puzzle_responses (session_id);

CREATE INDEX IF NOT EXISTS idx_word_puzzle_responses_user
  ON public.word_puzzle_responses (user_id, completed_at DESC);

CREATE INDEX IF NOT EXISTS idx_word_puzzle_responses_question
  ON public.word_puzzle_responses (question_id);

-- 4. Enable Row-Level Security & Lock Down Direct Table Access
-- Students NEVER get direct SELECT on word_puzzle_questions (prevents answer leakage).
ALTER TABLE public.word_puzzle_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.word_puzzle_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.word_puzzle_responses ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.word_puzzle_questions FROM anon, authenticated;
REVOKE ALL ON public.word_puzzle_sessions FROM anon, authenticated;
REVOKE ALL ON public.word_puzzle_responses FROM anon, authenticated;

-- Helper: Pick exactly one random non-space character index (0-based) for an answer
CREATE OR REPLACE FUNCTION public._wp_pick_revealed_index(p_answer text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean text := upper(regexp_replace(btrim(coalesce(p_answer, '')), '\s+', ' ', 'g'));
  v_len integer := char_length(v_clean);
  v_indices integer[] := '{}';
  v_i integer;
BEGIN
  FOR v_i IN 1..v_len LOOP
    IF substr(v_clean, v_i, 1) <> ' ' THEN
      v_indices := array_append(v_indices, v_i - 1);
    END IF;
  END LOOP;

  IF array_length(v_indices, 1) IS NULL THEN
    RETURN 0;
  END IF;

  RETURN v_indices[1 + floor(random() * array_length(v_indices, 1))::integer];
END;
$$;

REVOKE ALL ON FUNCTION public._wp_pick_revealed_index(text) FROM PUBLIC;

-- Helper: Validate Admin Passcode inside SECURITY DEFINER RPCs
CREATE OR REPLACE FUNCTION public._wp_assert_admin(p_admin_code text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF upper(btrim(coalesce(p_admin_code, ''))) NOT IN ('ADMIN2026', 'DEMO2026') THEN
    RAISE EXCEPTION 'Unauthorized admin access' USING ERRCODE = '42501';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public._wp_assert_admin(text) FROM PUBLIC;

-- Public/Student RPC: Read current timer setting cleanly
CREATE OR REPLACE FUNCTION public.get_word_puzzle_settings()
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'timerSeconds', coalesce((SELECT s.timer_seconds FROM public.word_puzzle_settings s WHERE s.id = 1), 20)
  );
$$;

REVOKE ALL ON FUNCTION public.get_word_puzzle_settings() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_word_puzzle_settings() TO anon, authenticated;

-- Admin RPC: Update Word Puzzle Timer Setting (5..300s)
CREATE OR REPLACE FUNCTION public.admin_set_word_puzzle_timer(
  p_admin_code text,
  p_timer_seconds integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_timer integer := coalesce(p_timer_seconds, 20);
BEGIN
  PERFORM public._wp_assert_admin(p_admin_code);

  IF v_timer < 5 OR v_timer > 300 THEN
    RAISE EXCEPTION 'Timer seconds must be between 5 and 300 seconds.';
  END IF;

  INSERT INTO public.word_puzzle_settings (id, timer_seconds, updated_at)
  VALUES (1, v_timer, now())
  ON CONFLICT (id) DO UPDATE SET
    timer_seconds = EXCLUDED.timer_seconds,
    updated_at = now();

  RETURN jsonb_build_object('timerSeconds', v_timer);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_word_puzzle_timer(text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_set_word_puzzle_timer(text, integer) TO anon, authenticated;

-- Admin RPC: List all questions + counts + timer
CREATE OR REPLACE FUNCTION public.admin_list_word_puzzle_questions(p_admin_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rows jsonb;
  v_total integer;
  v_active integer;
  v_timer integer;
BEGIN
  PERFORM public._wp_assert_admin(p_admin_code);

  SELECT coalesce((SELECT timer_seconds FROM public.word_puzzle_settings WHERE id = 1), 20) INTO v_timer;

  SELECT
    coalesce(jsonb_agg(jsonb_build_object(
      'id', q.id,
      'question', q.question,
      'answer', q.normalized_answer,
      'category', q.category,
      'difficulty', q.difficulty,
      'points', q.points,
      'isActive', q.is_active,
      'createdAt', q.created_at,
      'updatedAt', q.updated_at
    ) ORDER BY q.id DESC), '[]'::jsonb),
    count(*)::integer,
    count(*) FILTER (WHERE q.is_active)::integer
  INTO v_rows, v_total, v_active
  FROM public.word_puzzle_questions q;

  RETURN jsonb_build_object(
    'questions', v_rows,
    'timerSeconds', v_timer,
    'summary', jsonb_build_object(
      'total', v_total,
      'active', v_active,
      'inactive', v_total - v_active
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_word_puzzle_questions(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_list_word_puzzle_questions(text) TO anon, authenticated;

-- Admin RPC: Create or Update a Question
CREATE OR REPLACE FUNCTION public.admin_save_word_puzzle_question(
  p_admin_code text,
  p_id bigint DEFAULT NULL,
  p_question text DEFAULT '',
  p_answer text DEFAULT '',
  p_category text DEFAULT '',
  p_difficulty text DEFAULT 'Medium',
  p_points integer DEFAULT 10,
  p_is_active boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_question text := regexp_replace(btrim(coalesce(p_question, '')), '\s+', ' ', 'g');
  v_answer text := upper(regexp_replace(btrim(coalesce(p_answer, '')), '\s+', ' ', 'g'));
  v_saved public.word_puzzle_questions%ROWTYPE;
BEGIN
  PERFORM public._wp_assert_admin(p_admin_code);

  IF char_length(v_question) < 5 THEN
    RAISE EXCEPTION 'Question text must be at least 5 characters.';
  END IF;
  IF char_length(regexp_replace(v_answer, '\s+', '', 'g')) < 2 THEN
    RAISE EXCEPTION 'Answer must contain at least 2 non-space characters.';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.word_puzzle_questions (question, answer, category, difficulty, points, is_active)
    VALUES (v_question, v_answer, p_category, coalesce(p_difficulty, 'Medium'), coalesce(p_points, 10), coalesce(p_is_active, true))
    RETURNING * INTO v_saved;
  ELSE
    UPDATE public.word_puzzle_questions
    SET
      question = v_question,
      answer = v_answer,
      category = p_category,
      difficulty = coalesce(p_difficulty, 'Medium'),
      points = coalesce(p_points, 10),
      is_active = coalesce(p_is_active, true),
      updated_at = now()
    WHERE id = p_id
    RETURNING * INTO v_saved;

    IF v_saved.id IS NULL THEN
      RAISE EXCEPTION 'Word puzzle question % not found.', p_id;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'id', v_saved.id,
    'question', v_saved.question,
    'answer', v_saved.normalized_answer,
    'category', v_saved.category,
    'difficulty', v_saved.difficulty,
    'points', v_saved.points,
    'isActive', v_saved.is_active,
    'createdAt', v_saved.created_at,
    'updatedAt', v_saved.updated_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_save_word_puzzle_question(text, bigint, text, text, text, text, integer, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_save_word_puzzle_question(text, bigint, text, text, text, text, integer, boolean) TO anon, authenticated;

-- Admin RPC: Toggle Active Status
CREATE OR REPLACE FUNCTION public.admin_toggle_word_puzzle_question(
  p_admin_code text,
  p_id bigint,
  p_is_active boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_saved public.word_puzzle_questions%ROWTYPE;
BEGIN
  PERFORM public._wp_assert_admin(p_admin_code);

  UPDATE public.word_puzzle_questions
  SET is_active = coalesce(p_is_active, NOT is_active), updated_at = now()
  WHERE id = p_id
  RETURNING * INTO v_saved;

  IF v_saved.id IS NULL THEN
    RAISE EXCEPTION 'Question % not found.', p_id;
  END IF;

  RETURN jsonb_build_object(
    'id', v_saved.id,
    'isActive', v_saved.is_active,
    'updatedAt', v_saved.updated_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_toggle_word_puzzle_question(text, bigint, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_toggle_word_puzzle_question(text, bigint, boolean) TO anon, authenticated;

-- Admin RPC: Delete Question
CREATE OR REPLACE FUNCTION public.admin_delete_word_puzzle_question(
  p_admin_code text,
  p_id bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted bigint;
BEGIN
  PERFORM public._wp_assert_admin(p_admin_code);

  DELETE FROM public.word_puzzle_questions WHERE id = p_id RETURNING id INTO v_deleted;
  IF v_deleted IS NULL THEN
    RAISE EXCEPTION 'Question % not found.', p_id;
  END IF;

  RETURN jsonb_build_object('deleted', true, 'id', v_deleted);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_delete_word_puzzle_question(text, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_delete_word_puzzle_question(text, bigint) TO anon, authenticated;

-- Admin RPC: Transactional Bulk Import with Duplicate Detection
CREATE OR REPLACE FUNCTION public.admin_import_word_puzzle_questions(
  p_admin_code text,
  p_rows jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item jsonb;
  v_idx integer := 0;
  v_inserted integer := 0;
  v_duplicates integer := 0;
  v_failed integer := 0;
  v_errors jsonb := '[]'::jsonb;
  v_q text;
  v_a text;
  v_cat text;
  v_diff text;
  v_pts integer;
  v_new_id bigint;
BEGIN
  PERFORM public._wp_assert_admin(p_admin_code);

  IF jsonb_typeof(p_rows) <> 'array' THEN
    RAISE EXCEPTION 'Expected JSON array of rows.';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
    v_idx := v_idx + 1;
    v_q := regexp_replace(btrim(coalesce(v_item->>'question', '')), '\s+', ' ', 'g');
    v_a := upper(regexp_replace(btrim(coalesce(v_item->>'answer', '')), '\s+', ' ', 'g'));
    v_cat := btrim(coalesce(v_item->>'category', ''));
    v_diff := initcap(btrim(coalesce(NULLIF(v_item->>'difficulty', ''), 'Medium')));
    BEGIN
      v_pts := coalesce(NULLIF(btrim(coalesce(v_item->>'points', '')), '')::integer, 10);
    EXCEPTION WHEN OTHERS THEN
      v_pts := -1;
    END;

    IF char_length(v_q) < 5 OR char_length(regexp_replace(v_a, '\s+', '', 'g')) < 2 OR v_pts <= 0 THEN
      v_failed := v_failed + 1;
      v_errors := v_errors || jsonb_build_object('row', v_idx, 'error', 'Invalid question, answer, or points');
      CONTINUE;
    END IF;

    BEGIN
      INSERT INTO public.word_puzzle_questions (question, answer, category, difficulty, points, is_active)
      VALUES (v_q, v_a, v_cat, v_diff, v_pts, coalesce((v_item->>'isActive')::boolean, true))
      ON CONFLICT (normalized_question, normalized_answer) DO NOTHING
      RETURNING id INTO v_new_id;

      IF v_new_id IS NULL THEN
        v_duplicates := v_duplicates + 1;
      ELSE
        v_inserted := v_inserted + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      v_failed := v_failed + 1;
      v_errors := v_errors || jsonb_build_object('row', v_idx, 'error', SQLERRM);
    END;
  END LOOP;

  RETURN jsonb_build_object(
    'inserted', v_inserted,
    'duplicates', v_duplicates,
    'failed', v_failed,
    'errors', v_errors
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_import_word_puzzle_questions(text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_import_word_puzzle_questions(text, jsonb) TO anon, authenticated;

-- Student RPC: Start or Resume an Isolated Session (NEVER returns answer before submission)
CREATE OR REPLACE FUNCTION public.start_word_puzzle_session(
  p_session_id text,
  p_player_id text,
  p_student_name text,
  p_category text DEFAULT NULL,
  p_limit integer DEFAULT 10
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_session public.word_puzzle_sessions%ROWTYPE;
  v_qids bigint[] := '{}';
  v_revealed jsonb := '{}'::jsonb;
  v_q record;
  v_questions jsonb := '[]'::jsonb;
  v_mask jsonb;
  v_clean_ans text;
  v_rev_idx integer;
  v_i integer;
  v_timer integer;
BEGIN
  SELECT * INTO v_session FROM public.word_puzzle_sessions WHERE session_id = p_session_id;

  IF v_session.session_id IS NULL THEN
    SELECT coalesce((SELECT timer_seconds FROM public.word_puzzle_settings WHERE id = 1), 20) INTO v_timer;

    FOR v_q IN
      SELECT q.*
      FROM public.word_puzzle_questions q
      WHERE q.is_active = true
        AND (p_category IS NULL OR btrim(p_category) = '' OR p_category = 'ALL' OR q.category = p_category)
      ORDER BY random()
      LIMIT greatest(1, least(coalesce(p_limit, 10), 50))
    LOOP
      v_qids := array_append(v_qids, v_q.id);
      v_rev_idx := public._wp_pick_revealed_index(v_q.normalized_answer);
      v_revealed := v_revealed || jsonb_build_object(v_q.id::text, v_rev_idx);
    END LOOP;

    IF coalesce(array_length(v_qids, 1), 0) = 0 THEN
      RAISE EXCEPTION 'No active System Design Word Puzzle questions are available yet.';
    END IF;

    INSERT INTO public.word_puzzle_sessions (
      session_id, player_id, student_name, question_ids, revealed_indices, timer_seconds, total_questions
    ) VALUES (
      p_session_id,
      coalesce(NULLIF(btrim(p_player_id), ''), p_session_id),
      coalesce(NULLIF(btrim(p_student_name), ''), 'Student'),
      v_qids,
      v_revealed,
      v_timer,
      array_length(v_qids, 1)
    )
    RETURNING * INTO v_session;
  END IF;

  FOR v_q IN
    SELECT q.id, q.question, q.normalized_answer, q.category, q.difficulty, q.points, ord.idx
    FROM unnest(v_session.question_ids) WITH ORDINALITY AS ord(qid, idx)
    JOIN public.word_puzzle_questions q ON q.id = ord.qid
    ORDER BY ord.idx
  LOOP
    v_clean_ans := v_q.normalized_answer;
    v_rev_idx := coalesce((v_session.revealed_indices->>v_q.id::text)::integer, 0);
    v_mask := '[]'::jsonb;
    FOR v_i IN 1..char_length(v_clean_ans) LOOP
      IF substr(v_clean_ans, v_i, 1) = ' ' THEN
        v_mask := v_mask || jsonb_build_object('index', v_i - 1, 'isSpace', true, 'revealed', false, 'char', NULL);
      ELSIF (v_i - 1) = v_rev_idx THEN
        v_mask := v_mask || jsonb_build_object('index', v_i - 1, 'isSpace', false, 'revealed', true, 'char', substr(v_clean_ans, v_i, 1));
      ELSE
        v_mask := v_mask || jsonb_build_object('index', v_i - 1, 'isSpace', false, 'revealed', false, 'char', NULL);
      END IF;
    END LOOP;

    v_questions := v_questions || jsonb_build_object(
      'id', v_q.id,
      'question', v_q.question,
      'category', v_q.category,
      'difficulty', v_q.difficulty,
      'points', v_q.points,
      'revealedIndex', v_rev_idx,
      'answerLength', char_length(v_clean_ans),
      'boxes', v_mask
    );
  END LOOP;

  RETURN jsonb_build_object(
    'sessionId', v_session.session_id,
    'playerId', v_session.player_id,
    'studentName', v_session.student_name,
    'timerSeconds', v_session.timer_seconds,
    'totalQuestions', v_session.total_questions,
    'questionsAttempted', v_session.questions_attempted,
    'correctAnswers', v_session.correct_answers,
    'incorrectAnswers', v_session.incorrect_answers,
    'unansweredQuestions', v_session.unanswered_questions,
    'totalScore', v_session.total_score,
    'accuracy', v_session.accuracy,
    'status', v_session.status,
    'questions', v_questions,
    'completedQuestionIds', coalesce((
      SELECT jsonb_agg(r.question_id)
      FROM public.word_puzzle_responses r
      WHERE r.session_id = v_session.session_id AND r.is_locked = true
    ), '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.start_word_puzzle_session(text, text, text, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.start_word_puzzle_session(text, text, text, text, integer) TO anon, authenticated;

-- Student RPC: Submit Answer or Handle 20s Timeout Atomically
CREATE OR REPLACE FUNCTION public.submit_word_puzzle_answer(
  p_session_id text,
  p_user_id text,
  p_question_id bigint,
  p_submitted_answer text DEFAULT '',
  p_time_taken_seconds integer DEFAULT 0,
  p_mode text DEFAULT 'submit'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_session public.word_puzzle_sessions%ROWTYPE;
  v_question public.word_puzzle_questions%ROWTYPE;
  v_existing public.word_puzzle_responses%ROWTYPE;
  v_clean_sub text := upper(regexp_replace(btrim(coalesce(p_submitted_answer, '')), '\s+', ' ', 'g'));
  v_limit integer := 20;
  v_clamped_time integer := 0;
  v_is_timeout boolean := (lower(coalesce(p_mode, 'submit')) = 'timeout');
  v_is_correct boolean := false;
  v_attempted integer;
  v_correct integer;
  v_incorrect integer;
  v_unanswered integer;
  v_score integer;
  v_acc numeric(5,2);
  v_done integer;
  v_new_status text;
BEGIN
  SELECT * INTO v_session FROM public.word_puzzle_sessions WHERE session_id = p_session_id FOR UPDATE;
  IF v_session.session_id IS NULL THEN
    RAISE EXCEPTION 'Word puzzle session not found.';
  END IF;

  v_limit := greatest(5, least(coalesce(v_session.timer_seconds, 20), 300));
  v_clamped_time := greatest(0, least(coalesce(p_time_taken_seconds, 0), v_limit));

  IF NOT (p_question_id = ANY(v_session.question_ids)) THEN
    RAISE EXCEPTION 'Question % does not belong to this session.', p_question_id;
  END IF;

  SELECT * INTO v_question FROM public.word_puzzle_questions WHERE id = p_question_id;
  SELECT * INTO v_existing FROM public.word_puzzle_responses WHERE session_id = p_session_id AND question_id = p_question_id FOR UPDATE;

  -- Reject duplicate/post-expiry submissions once finalized
  IF v_existing.id IS NOT NULL AND v_existing.is_locked THEN
    RETURN jsonb_build_object(
      'alreadyFinalized', true,
      'isCorrect', v_existing.is_correct,
      'isUnanswered', v_existing.is_unanswered,
      'locked', true,
      'pointsEarned', v_existing.points_earned,
      'correctAnswer', v_question.normalized_answer,
      'sessionSummary', jsonb_build_object(
        'totalQuestions', v_session.total_questions,
        'questionsAttempted', v_session.questions_attempted,
        'correctAnswers', v_session.correct_answers,
        'incorrectAnswers', v_session.incorrect_answers,
        'unansweredQuestions', v_session.unanswered_questions,
        'totalScore', v_session.total_score,
        'accuracy', v_session.accuracy,
        'status', v_session.status
      )
    );
  END IF;

  -- Reject submissions claiming > v_limit unless finalizing as timeout
  IF NOT v_is_timeout AND coalesce(p_time_taken_seconds, 0) > v_limit THEN
    v_is_timeout := true;
  END IF;

  IF NOT v_is_timeout THEN
    v_is_correct := (v_clean_sub <> '' AND v_clean_sub = v_question.normalized_answer);

    IF v_existing.id IS NULL THEN
      INSERT INTO public.word_puzzle_responses (
        session_id, user_id, question_id, submitted_answer,
        is_correct, is_unanswered, is_locked, attempt_count, time_taken_seconds, points_earned, completed_at
      ) VALUES (
        p_session_id, p_user_id, p_question_id, v_clean_sub,
        v_is_correct, false, v_is_correct, 1, v_clamped_time,
        CASE WHEN v_is_correct THEN v_question.points ELSE 0 END,
        now()
      );
    ELSE
      UPDATE public.word_puzzle_responses
      SET
        submitted_answer = v_clean_sub,
        is_correct = v_is_correct,
        is_unanswered = false,
        is_locked = v_is_correct,
        attempt_count = v_existing.attempt_count + 1,
        time_taken_seconds = v_clamped_time,
        points_earned = CASE WHEN v_is_correct THEN v_question.points ELSE 0 END,
        completed_at = now()
      WHERE id = v_existing.id;
    END IF;
  ELSE
    -- Timeout: lock question without revealing duplicate points; preserve incorrect status only if an actual wrong attempt was already made, else unanswered
    IF v_existing.id IS NULL OR btrim(v_existing.submitted_answer) = '' THEN
      INSERT INTO public.word_puzzle_responses (
        session_id, user_id, question_id, submitted_answer,
        is_correct, is_unanswered, is_locked, attempt_count, time_taken_seconds, points_earned, completed_at
      ) VALUES (
        p_session_id, p_user_id, p_question_id, '',
        false, true, true, 1, v_limit, 0, now()
      )
      ON CONFLICT (session_id, question_id) DO UPDATE SET
        submitted_answer = '',
        is_correct = false,
        is_unanswered = true,
        is_locked = true,
        time_taken_seconds = v_limit,
        points_earned = 0,
        completed_at = now();
    ELSE
      UPDATE public.word_puzzle_responses
      SET is_locked = true, time_taken_seconds = v_limit, completed_at = now()
      WHERE id = v_existing.id;
    END IF;
  END IF;

  -- Recompute atomic session summary from committed responses
  SELECT
    count(*) FILTER (WHERE r.is_locked AND NOT r.is_unanswered)::integer,
    count(*) FILTER (WHERE r.is_locked AND r.is_correct)::integer,
    count(*) FILTER (WHERE r.is_locked AND NOT r.is_correct AND NOT r.is_unanswered)::integer,
    count(*) FILTER (WHERE r.is_locked AND r.is_unanswered)::integer,
    coalesce(sum(r.points_earned) FILTER (WHERE r.is_locked), 0)::integer,
    count(*) FILTER (WHERE r.is_locked)::integer
  INTO v_attempted, v_correct, v_incorrect, v_unanswered, v_score, v_done
  FROM public.word_puzzle_responses r
  WHERE r.session_id = p_session_id;

  v_acc := CASE
    WHEN v_session.total_questions > 0 THEN round((v_correct::numeric / v_session.total_questions::numeric) * 100, 2)
    ELSE 0
  END;

  v_new_status := CASE WHEN v_done >= v_session.total_questions AND v_session.total_questions > 0 THEN 'completed' ELSE 'in_progress' END;

  UPDATE public.word_puzzle_sessions
  SET
    questions_attempted = v_attempted,
    correct_answers = v_correct,
    incorrect_answers = v_incorrect,
    unanswered_questions = v_unanswered,
    total_score = v_score,
    accuracy = v_acc,
    status = v_new_status,
    completed_at = CASE WHEN v_new_status = 'completed' THEN coalesce(completed_at, now()) ELSE completed_at END
  WHERE session_id = p_session_id;

  RETURN jsonb_build_object(
    'alreadyFinalized', false,
    'isCorrect', v_is_correct,
    'isUnanswered', (v_is_timeout AND (v_existing.id IS NULL OR btrim(v_existing.submitted_answer) = '')),
    'locked', (v_is_correct OR v_is_timeout),
    'pointsEarned', CASE WHEN v_is_correct THEN v_question.points ELSE 0 END,
    'correctAnswer', CASE WHEN (v_is_correct OR v_is_timeout) THEN v_question.normalized_answer ELSE NULL END,
    'sessionSummary', jsonb_build_object(
      'totalQuestions', v_session.total_questions,
      'questionsAttempted', v_attempted,
      'correctAnswers', v_correct,
      'incorrectAnswers', v_incorrect,
      'unansweredQuestions', v_unanswered,
      'totalScore', v_score,
      'accuracy', v_acc,
      'status', v_new_status,
      'completedAt', now()
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_word_puzzle_answer(text, text, bigint, text, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_word_puzzle_answer(text, text, bigint, text, integer, text) TO anon, authenticated;

-- 5. Seed Idempotent Default Questions Covering All 18 System Design Categories
INSERT INTO public.word_puzzle_questions (question, answer, category, difficulty, points, is_active)
VALUES
  ('Which requirements describe what a system should do, such as features and user workflows?', 'FUNCTIONAL', 'Functional Requirements and Non-Functional Requirements', 'Easy', 10, true),
  ('Which architecture allows a client to send requests to a server and receive responses?', 'CLIENT', 'Client-Server Architecture', 'Easy', 10, true),
  ('Which numerical label uniquely identifies a device on a computer network?', 'IP ADDRESS', 'IP Address', 'Easy', 10, true),
  ('Which internet service translates human-readable domain names into IP addresses?', 'DNS', 'DNS', 'Easy', 10, true),
  ('Which security process verifies who a user is using credentials such as tokens or passwords?', 'AUTHENTICATION', 'Authentication', 'Medium', 15, true),
  ('Which security mechanism checks what actions or resources an authenticated user is permitted to access?', 'AUTHORIZATION', 'Authorization', 'Medium', 15, true),
  ('Which system property describes the ability to handle growing workloads smoothly by adding resources?', 'SCALABILITY', 'Scalability', 'Easy', 10, true),
  ('Which component distributes incoming network traffic evenly across multiple backend servers?', 'LOAD BALANCING', 'Load Balancing', 'Medium', 10, true),
  ('Which structured software system persistently stores, indexes, and queries application data?', 'DATABASE', 'Database', 'Easy', 10, true),
  ('Which contract defines endpoints, payloads, and methods for software applications to communicate?', 'API', 'API', 'Easy', 10, true),
  ('Which protection technique restricts how many requests a user or IP can make within a time window?', 'RATE LIMITING', 'Rate Limiting', 'Medium', 15, true),
  ('Which globally distributed network caches static assets close to users for low latency?', 'CDN', 'CDN', 'Easy', 10, true),
  ('Which transport protocol guarantees reliable, ordered delivery with handshakes rather than best-effort packets?', 'TCP', 'TCP vs UDP', 'Easy', 10, true),
  ('Which high-speed memory layer stores frequently accessed data temporarily to reduce database load?', 'CACHING', 'Caching', 'Easy', 10, true),
  ('Which database pattern continuously copies data from a primary node to read replicas?', 'REPLICATION', 'Database Replication', 'Medium', 15, true),
  ('Which horizontal partitioning technique splits large datasets across multiple database instances?', 'SHARDING', 'Database Sharding', 'Medium', 15, true),
  ('Which distributed systems theorem states you can guarantee at most two of Consistency, Availability, and Partition Tolerance?', 'CAP THEOREM', 'CAP Theorem', 'Hard', 20, true),
  ('Which architectural capability enables a system to keep operating seamlessly despite hardware or node failures?', 'FAULT TOLERANCE', 'Fault Tolerance', 'Hard', 20, true)
ON CONFLICT (normalized_question, normalized_answer) DO NOTHING;
