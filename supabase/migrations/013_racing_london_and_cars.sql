-- Migration 013: Add PolyCraft GT & Red Bull AMG GT3 car types and 50-player room capacity
DO $$
DECLARE
  c_name text;
BEGIN
  IF to_regclass('public.racing_game_players') IS NOT NULL THEN
    FOR c_name IN
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'public.racing_game_players'::regclass
        AND contype = 'c'
        AND pg_get_constraintdef(oid) ILIKE '%car_type%'
    LOOP
      EXECUTE format('ALTER TABLE public.racing_game_players DROP CONSTRAINT %I', c_name);
    END LOOP;

    ALTER TABLE public.racing_game_players
      ADD CONSTRAINT racing_game_players_car_type_check
      CHECK (car_type IN ('sports', 'supercar', 'muscle', 'suv', 'sedan', 'polycraft', 'amg_gt3'));
  END IF;

  IF to_regclass('public.racing_game_rooms') IS NOT NULL THEN
    FOR c_name IN
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'public.racing_game_rooms'::regclass
        AND contype = 'c'
        AND pg_get_constraintdef(oid) ILIKE '%max_players%'
    LOOP
      EXECUTE format('ALTER TABLE public.racing_game_rooms DROP CONSTRAINT %I', c_name);
    END LOOP;

    ALTER TABLE public.racing_game_rooms
      ALTER COLUMN max_players SET DEFAULT 50;

    ALTER TABLE public.racing_game_rooms
      ADD CONSTRAINT racing_game_rooms_max_players_check
      CHECK (max_players >= 2 AND max_players <= 64);
  END IF;
END $$;
