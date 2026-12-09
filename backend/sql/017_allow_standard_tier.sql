-- Keep the existing PREMIUM storage value for Pro. Add Standard without
-- rewriting accounts or narrowing previously accepted subscription values.
DO $$
DECLARE
  col RECORD;
  c RECORD;
BEGIN
  SELECT a.attnum, t.typtype, t.typname, n.nspname INTO col
  FROM pg_attribute a JOIN pg_type t ON t.oid = a.atttypid
  JOIN pg_namespace n ON n.oid = t.typnamespace
  WHERE a.attrelid = 'users'::regclass AND a.attname = 'access_tier' AND NOT a.attisdropped;
  IF NOT FOUND THEN RAISE EXCEPTION 'users.access_tier not found'; END IF;
  IF col.typtype = 'e' THEN
    EXECUTE format('ALTER TYPE %I.%I ADD VALUE IF NOT EXISTS %L', col.nspname, col.typname, 'STANDARD');
  ELSIF col.typtype <> 'b' THEN
    RAISE EXCEPTION 'Unexpected access_tier type; inspect the live schema before proceeding';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'users' AND column_name = 'access_tier'
      AND character_maximum_length < 8) THEN
    RAISE EXCEPTION 'access_tier column is too short for STANDARD; inspect schema';
  END IF;
  FOR c IN SELECT conname, pg_get_expr(conbin, conrelid) AS expr
    FROM pg_constraint
    WHERE conrelid = 'users'::regclass AND contype = 'c'
      AND conkey = ARRAY[col.attnum]::smallint[]
  LOOP
    -- Widen only a recognizable tier allow-list. Preserve all old values.
    IF position('BASIC' in c.expr) > 0 AND position('PREMIUM' in c.expr) > 0
       AND position('STANDARD' in c.expr) = 0 THEN
      EXECUTE format('ALTER TABLE users DROP CONSTRAINT %I', c.conname);
      EXECUTE format('ALTER TABLE users ADD CONSTRAINT %I CHECK ((%s) OR access_tier::text = %L)', c.conname, c.expr, 'STANDARD');
    END IF;
  END LOOP;
END $$;
