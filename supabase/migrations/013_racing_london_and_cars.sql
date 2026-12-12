-- Migration 013: Add PolyCraft GT & Red Bull AMG GT3 car types to Open-World Racing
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
END $$;
