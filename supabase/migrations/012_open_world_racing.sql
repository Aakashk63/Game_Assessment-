-- Migration 012: Isolated System Design: Open World Racing Challenge
-- Strictly isolated tables, constraints, indexes, RLS, and SECURITY DEFINER RPCs.
-- Zero modifications to any existing game tables or leaderboards.

-- 1. Question Bank Table (MCQ A-D)
CREATE TABLE IF NOT EXISTS public.racing_game_questions (
  id bigserial PRIMARY KEY,
  question text NOT NULL CHECK (char_length(btrim(question)) >= 5),
  normalized_question text GENERATED ALWAYS AS (lower(regexp_replace(btrim(question), '\s+', ' ', 'g'))) STORED,
  option_a text NOT NULL CHECK (char_length(btrim(option_a)) >= 1),
  option_b text NOT NULL CHECK (char_length(btrim(option_b)) >= 1),
  option_c text NOT NULL CHECK (char_length(btrim(option_c)) >= 1),
  option_d text NOT NULL CHECK (char_length(btrim(option_d)) >= 1),
  correct_answer text NOT NULL CHECK (correct_answer IN ('A', 'B', 'C', 'D')),
  category text NOT NULL,
  difficulty text NOT NULL DEFAULT 'Medium' CHECK (difficulty IN ('Easy', 'Medium', 'Hard')),
  points integer NOT NULL DEFAULT 10 CHECK (points > 0 AND points <= 1000),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_racing_question_dedupe
  ON public.racing_game_questions (normalized_question, correct_answer);

CREATE INDEX IF NOT EXISTS idx_racing_questions_active_cat
  ON public.racing_game_questions (is_active, category, id);

-- 2. Rooms Table (Mandatory Multiplayer)
CREATE TABLE IF NOT EXISTS public.racing_game_rooms (
  room_id text PRIMARY KEY,
  room_code text UNIQUE NOT NULL CHECK (char_length(room_code) = 6),
  creator_player_id text NOT NULL,
  status text NOT NULL DEFAULT 'lobby' CHECK (status IN ('lobby', 'racing', 'completed', 'abandoned')),
  question_ids bigint[] NOT NULL DEFAULT '{}',
  question_set_name text NOT NULL DEFAULT 'All Active System Design Topics',
  max_players integer NOT NULL DEFAULT 16 CHECK (max_players >= 2 AND max_players <= 32),
  weather_mode text NOT NULL DEFAULT 'dynamic',
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_racing_rooms_code
  ON public.racing_game_rooms (room_code);

-- 3. Players in Room
CREATE TABLE IF NOT EXISTS public.racing_game_players (
  id bigserial PRIMARY KEY,
  room_id text NOT NULL REFERENCES public.racing_game_rooms(room_id) ON DELETE CASCADE,
  player_id text NOT NULL,
  student_name text NOT NULL CHECK (char_length(btrim(student_name)) >= 1),
  car_type text NOT NULL DEFAULT 'sports' CHECK (car_type IN ('sports', 'supercar', 'muscle', 'suv', 'sedan')),
  car_color text NOT NULL DEFAULT '#2563eb',
  is_creator boolean NOT NULL DEFAULT false,
  is_ready boolean NOT NULL DEFAULT false,
  connected boolean NOT NULL DEFAULT true,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  joined_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_racing_room_player UNIQUE (room_id, player_id)
);

CREATE INDEX IF NOT EXISTS idx_racing_players_room
  ON public.racing_game_players (room_id, joined_at);

-- 4. Individual Educational Racing Sessions
CREATE TABLE IF NOT EXISTS public.racing_game_sessions (
  session_id text PRIMARY KEY,
  room_id text NOT NULL REFERENCES public.racing_game_rooms(room_id) ON DELETE CASCADE,
  player_id text NOT NULL,
  assigned_question_ids bigint[] NOT NULL DEFAULT '{}',
  current_question_index integer NOT NULL DEFAULT 0 CHECK (current_question_index >= 0),
  phase text NOT NULL DEFAULT 'driving' CHECK (
    phase IN ('driving', 'question', 'breakdown', 'repair', 'final_drive', 'endpoint_approach', 'completed')
  ),
  drive_duration_seconds integer NOT NULL DEFAULT 20 CHECK (drive_duration_seconds IN (15, 20)),
  drive_started_at timestamptz NOT NULL DEFAULT now(),
  drive_deadline_at timestamptz NOT NULL DEFAULT (now() + interval '20 seconds'),
  score integer NOT NULL DEFAULT 0 CHECK (score >= 0),
  correct_count integer NOT NULL DEFAULT 0 CHECK (correct_count >= 0),
  wrong_attempts integer NOT NULL DEFAULT 0 CHECK (wrong_attempts >= 0),
  repair_count integer NOT NULL DEFAULT 0 CHECK (repair_count >= 0),
  total_driving_seconds integer NOT NULL DEFAULT 0 CHECK (total_driving_seconds >= 0),
  finish_position integer,
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  CONSTRAINT uq_racing_session_room_player UNIQUE (room_id, player_id)
);

CREATE INDEX IF NOT EXISTS idx_racing_sessions_room
  ON public.racing_game_sessions (room_id, score DESC);

-- 5. Question Answers Audit & Duplicate Prevention
CREATE TABLE IF NOT EXISTS public.racing_game_answers (
  id bigserial PRIMARY KEY,
  session_id text NOT NULL REFERENCES public.racing_game_sessions(session_id) ON DELETE CASCADE,
  room_id text NOT NULL,
  player_id text NOT NULL,
  question_id bigint NOT NULL REFERENCES public.racing_game_questions(id) ON DELETE CASCADE,
  attempt_number integer NOT NULL DEFAULT 1 CHECK (attempt_number >= 1),
  selected_option text NOT NULL CHECK (selected_option IN ('A', 'B', 'C', 'D')),
  is_correct boolean NOT NULL,
  points_awarded integer NOT NULL DEFAULT 0 CHECK (points_awarded >= 0),
  answered_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_racing_answer_attempt UNIQUE (session_id, question_id, attempt_number)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_racing_answer_correct_once
  ON public.racing_game_answers (session_id, question_id)
  WHERE is_correct = true;

CREATE INDEX IF NOT EXISTS idx_racing_answers_session
  ON public.racing_game_answers (session_id, question_id);

-- 6. Latest Vehicle Telemetry Snapshot (For Reconnect + Fallback Sync)
CREATE TABLE IF NOT EXISTS public.racing_game_vehicle_states (
  room_id text NOT NULL REFERENCES public.racing_game_rooms(room_id) ON DELETE CASCADE,
  player_id text NOT NULL,
  car_type text NOT NULL DEFAULT 'sports',
  car_color text NOT NULL DEFAULT '#2563eb',
  pos_x double precision NOT NULL DEFAULT 0,
  pos_y double precision NOT NULL DEFAULT 0.8,
  pos_z double precision NOT NULL DEFAULT 0,
  rot_y double precision NOT NULL DEFAULT 0,
  speed_kmh double precision NOT NULL DEFAULT 0,
  gear integer NOT NULL DEFAULT 1,
  steering_angle double precision NOT NULL DEFAULT 0,
  is_braking boolean NOT NULL DEFAULT false,
  is_damaged boolean NOT NULL DEFAULT false,
  repair_progress integer NOT NULL DEFAULT 100,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, player_id)
);

-- 7. Live Room Leaderboard Projection
CREATE TABLE IF NOT EXISTS public.racing_game_progress (
  room_id text NOT NULL REFERENCES public.racing_game_rooms(room_id) ON DELETE CASCADE,
  player_id text NOT NULL,
  student_name text NOT NULL,
  current_question_index integer NOT NULL DEFAULT 0,
  total_questions integer NOT NULL DEFAULT 0,
  correct_count integer NOT NULL DEFAULT 0,
  wrong_attempts integer NOT NULL DEFAULT 0,
  repair_count integer NOT NULL DEFAULT 0,
  score integer NOT NULL DEFAULT 0,
  phase text NOT NULL DEFAULT 'driving',
  reached_endpoint boolean NOT NULL DEFAULT false,
  finish_position integer,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, player_id)
);

CREATE INDEX IF NOT EXISTS idx_racing_progress_board
  ON public.racing_game_progress (room_id, score DESC, correct_count DESC);

-- Enable RLS on every table & lock down direct table access
ALTER TABLE public.racing_game_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.racing_game_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.racing_game_players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.racing_game_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.racing_game_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.racing_game_vehicle_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.racing_game_progress ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.racing_game_questions FROM anon, authenticated;
REVOKE ALL ON public.racing_game_rooms FROM anon, authenticated;
REVOKE ALL ON public.racing_game_players FROM anon, authenticated;
REVOKE ALL ON public.racing_game_sessions FROM anon, authenticated;
REVOKE ALL ON public.racing_game_answers FROM anon, authenticated;
REVOKE ALL ON public.racing_game_vehicle_states FROM anon, authenticated;
REVOKE ALL ON public.racing_game_progress FROM anon, authenticated;

-- Admin Passcode Guard Helper
CREATE OR REPLACE FUNCTION public._racing_assert_admin(p_admin_code text)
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

REVOKE ALL ON FUNCTION public._racing_assert_admin(text) FROM PUBLIC;

-- Admin RPC: List Questions
CREATE OR REPLACE FUNCTION public.admin_list_racing_questions(p_admin_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rows jsonb;
  v_total integer;
  v_active integer;
BEGIN
  PERFORM public._racing_assert_admin(p_admin_code);

  SELECT
    coalesce(jsonb_agg(jsonb_build_object(
      'id', q.id,
      'question', q.question,
      'optionA', q.option_a,
      'optionB', q.option_b,
      'optionC', q.option_c,
      'optionD', q.option_d,
      'correctAnswer', q.correct_answer,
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
  FROM public.racing_game_questions q;

  RETURN jsonb_build_object(
    'questions', v_rows,
    'summary', jsonb_build_object(
      'total', v_total,
      'active', v_active,
      'inactive', v_total - v_active
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_racing_questions(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_list_racing_questions(text) TO anon, authenticated;

-- Admin RPC: Create or Update Question
CREATE OR REPLACE FUNCTION public.admin_save_racing_question(
  p_admin_code text,
  p_id bigint DEFAULT NULL,
  p_question text DEFAULT '',
  p_option_a text DEFAULT '',
  p_option_b text DEFAULT '',
  p_option_c text DEFAULT '',
  p_option_d text DEFAULT '',
  p_correct_answer text DEFAULT 'A',
  p_category text DEFAULT 'Scalability',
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
  v_q text := regexp_replace(btrim(coalesce(p_question, '')), '\s+', ' ', 'g');
  v_ans text := upper(btrim(coalesce(p_correct_answer, 'A')));
  v_saved public.racing_game_questions%ROWTYPE;
BEGIN
  PERFORM public._racing_assert_admin(p_admin_code);

  IF p_id IS NULL THEN
    INSERT INTO public.racing_game_questions (
      question, option_a, option_b, option_c, option_d, correct_answer, category, difficulty, points, is_active
    ) VALUES (
      v_q, btrim(p_option_a), btrim(p_option_b), btrim(p_option_c), btrim(p_option_d),
      v_ans, btrim(p_category), coalesce(p_difficulty, 'Medium'), coalesce(p_points, 10), coalesce(p_is_active, true)
    )
    RETURNING * INTO v_saved;
  ELSE
    UPDATE public.racing_game_questions
    SET
      question = v_q,
      option_a = btrim(p_option_a),
      option_b = btrim(p_option_b),
      option_c = btrim(p_option_c),
      option_d = btrim(p_option_d),
      correct_answer = v_ans,
      category = btrim(p_category),
      difficulty = coalesce(p_difficulty, 'Medium'),
      points = coalesce(p_points, 10),
      is_active = coalesce(p_is_active, true),
      updated_at = now()
    WHERE id = p_id
    RETURNING * INTO v_saved;

    IF v_saved.id IS NULL THEN
      RAISE EXCEPTION 'Racing question % not found.', p_id;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'id', v_saved.id,
    'question', v_saved.question,
    'optionA', v_saved.option_a,
    'optionB', v_saved.option_b,
    'optionC', v_saved.option_c,
    'optionD', v_saved.option_d,
    'correctAnswer', v_saved.correct_answer,
    'category', v_saved.category,
    'difficulty', v_saved.difficulty,
    'points', v_saved.points,
    'isActive', v_saved.is_active
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_save_racing_question(text, bigint, text, text, text, text, text, text, text, text, integer, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_save_racing_question(text, bigint, text, text, text, text, text, text, text, text, integer, boolean) TO anon, authenticated;

-- Admin RPC: Toggle Active
CREATE OR REPLACE FUNCTION public.admin_toggle_racing_question(p_admin_code text, p_id bigint, p_is_active boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_saved public.racing_game_questions%ROWTYPE;
BEGIN
  PERFORM public._racing_assert_admin(p_admin_code);
  UPDATE public.racing_game_questions
  SET is_active = coalesce(p_is_active, NOT is_active), updated_at = now()
  WHERE id = p_id
  RETURNING * INTO v_saved;
  IF v_saved.id IS NULL THEN
    RAISE EXCEPTION 'Question % not found.', p_id;
  END IF;
  RETURN jsonb_build_object('id', v_saved.id, 'isActive', v_saved.is_active);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_toggle_racing_question(text, bigint, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_toggle_racing_question(text, bigint, boolean) TO anon, authenticated;

-- Admin RPC: Delete Question
CREATE OR REPLACE FUNCTION public.admin_delete_racing_question(p_admin_code text, p_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted bigint;
BEGIN
  PERFORM public._racing_assert_admin(p_admin_code);
  DELETE FROM public.racing_game_questions WHERE id = p_id RETURNING id INTO v_deleted;
  IF v_deleted IS NULL THEN
    RAISE EXCEPTION 'Question % not found.', p_id;
  END IF;
  RETURN jsonb_build_object('deleted', true, 'id', v_deleted);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_delete_racing_question(text, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_delete_racing_question(text, bigint) TO anon, authenticated;

-- Admin RPC: Transactional CSV/Excel Import
CREATE OR REPLACE FUNCTION public.admin_import_racing_questions(p_admin_code text, p_rows jsonb)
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
  v_new_id bigint;
BEGIN
  PERFORM public._racing_assert_admin(p_admin_code);
  IF jsonb_typeof(p_rows) <> 'array' THEN
    RAISE EXCEPTION 'Expected JSON array of rows.';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
    v_idx := v_idx + 1;
    BEGIN
      INSERT INTO public.racing_game_questions (
        question, option_a, option_b, option_c, option_d, correct_answer, category, difficulty, points, is_active
      ) VALUES (
        regexp_replace(btrim(v_item->>'question'), '\s+', ' ', 'g'),
        btrim(v_item->>'optionA'),
        btrim(v_item->>'optionB'),
        btrim(v_item->>'optionC'),
        btrim(v_item->>'optionD'),
        upper(btrim(v_item->>'correctAnswer')),
        btrim(v_item->>'category'),
        initcap(btrim(coalesce(NULLIF(v_item->>'difficulty', ''), 'Medium'))),
        coalesce((v_item->>'points')::integer, 10),
        coalesce((v_item->>'isActive')::boolean, true)
      )
      ON CONFLICT (normalized_question, correct_answer) DO NOTHING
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

  RETURN jsonb_build_object('inserted', v_inserted, 'duplicates', v_duplicates, 'failed', v_failed, 'errors', v_errors);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_import_racing_questions(text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_import_racing_questions(text, jsonb) TO anon, authenticated;

-- Seed 18 Active System Design Questions
INSERT INTO public.racing_game_questions (
  question, option_a, option_b, option_c, option_d, correct_answer, category, difficulty, points, is_active
)
VALUES
  ('Which component distributes incoming network traffic across multiple backend servers?', 'Database', 'Load Balancer', 'CDN', 'API', 'B', 'Load Balancing', 'Medium', 10, true),
  ('Which internet system translates human-readable domain names into IP addresses?', 'DHCP', 'DNS', 'BGP', 'NAT', 'B', 'DNS', 'Easy', 10, true),
  ('Which layer stores frequently accessed read data in fast memory to lower latency?', 'Message Queue', 'Cache Layer', 'Object Storage', 'DNS Resolver', 'B', 'Caching', 'Easy', 10, true),
  ('According to the CAP Theorem, during a network partition a distributed system must choose between which two guarantees?', 'Consistency and Availability', 'Cost and Scalability', 'Throughput and Durability', 'Latency and Bandwidth', 'A', 'CAP Theorem', 'Hard', 20, true),
  ('Which horizontal scaling strategy partitions a large database across separate database servers?', 'Vertical Indexing', 'Database Sharding', 'Connection Pooling', 'Log Compaction', 'B', 'Database Sharding', 'Medium', 15, true),
  ('Which mechanism protects APIs from abuse by capping requests per client over a time window?', 'Rate Limiting', 'Replication', 'Read-Ahead', 'TLS Pinning', 'A', 'Rate Limiting', 'Medium', 15, true),
  ('Which globally distributed edge network serves static images, videos, and scripts closer to users?', 'Load Balancer', 'CDN', 'Primary Key Index', 'Reverse Shell', 'B', 'CDN', 'Easy', 10, true),
  ('Which security process verifies who a user is using credentials or cryptographic tokens?', 'Authorization', 'Sharding', 'Authentication', 'Hashing', 'C', 'Authentication', 'Medium', 15, true),
  ('Which security check determines what resources an already verified user is allowed to access?', 'Authentication', 'Authorization', 'Federation', 'Load Shedding', 'B', 'Authorization', 'Medium', 15, true),
  ('Which database architecture maintains read replicas synchronized from a primary writer node?', 'Database Sharding', 'Database Replication', 'TableDenormalization', 'Blob Chunking', 'B', 'Database Replication', 'Medium', 15, true),
  ('Which transport protocol guarantees ordered, reliable packet delivery with acknowledgements?', 'UDP', 'ICMP', 'TCP', 'ARP', 'C', 'TCP vs UDP', 'Easy', 10, true),
  ('Which quality ensures a distributed platform remains operational even when individual servers fail?', 'Fault Tolerance', 'Tight Coupling', 'Cold Start', 'Static Routing', 'A', 'Fault Tolerance', 'Hard', 20, true),
  ('What does latency or uptime SLO belong to during system specification?', 'Functional Requirements', 'Non-Functional Requirements', 'Database Trigger', 'Client Cookie', 'B', 'Functional Requirements and Non-Functional Requirements', 'Medium', 10, true),
  ('Which model has clients send requests across a network and wait for server responses?', 'Peer-Only Mesh', 'Client-Server Architecture', 'Monolithic Disk', 'Token Ring', 'B', 'Client-Server Architecture', 'Easy', 10, true),
  ('Which unique numerical identifier routes packets to a specific host on a network?', 'URL Path', 'IP Address', 'MIME Type', 'JWT Header', 'B', 'IP Address', 'Easy', 10, true),
  ('Which contract exposes structured HTTP endpoints and schemas so services can integrate cleanly?', 'RAID Controller', 'API', 'Swap Partition', 'ARP Table', 'B', 'API', 'Easy', 10, true),
  ('Which capacity attribute lets a platform handle growing user traffic without degraded latency?', 'Scalability', 'Immutability', 'Serialization', 'Obfuscation', 'A', 'Scalability', 'Easy', 10, true),
  ('Which engine enforces ACID transactions and indexed structured storage for application state?', 'Load Generator', 'Relational Database', 'Packet Sniffer', 'DNS Root', 'B', 'Database', 'Easy', 10, true)
ON CONFLICT (normalized_question, correct_answer) DO NOTHING;
