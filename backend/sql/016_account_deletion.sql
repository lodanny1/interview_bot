-- Retain only a hashed Cognito subject and pending object references to prevent
-- old ID tokens from recreating deleted users, and allow partial cleanup retry.
CREATE TABLE IF NOT EXISTS deleted_account_subjects (
  subject_hash TEXT PRIMARY KEY,
  resume_keys JSONB NOT NULL DEFAULT '[]'::jsonb,
  audio_keys JSONB NOT NULL DEFAULT '[]'::jsonb,
  cognito_deleted BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
GRANT SELECT, INSERT, UPDATE ON deleted_account_subjects TO interview_bot_app;
GRANT DELETE ON users, user_profiles TO interview_bot_app;

-- Enforce this in the database too, because the previous ECS deployment may
-- still be running while local testing takes place.
CREATE OR REPLACE FUNCTION prevent_deleted_account_recreation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM deleted_account_subjects
    WHERE subject_hash = encode(sha256(convert_to(NEW.cognito_sub::text, 'UTF8')), 'hex')) THEN
    RAISE EXCEPTION 'Account has been deleted' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS deleted_account_guard ON users;
CREATE TRIGGER deleted_account_guard BEFORE INSERT ON users
FOR EACH ROW EXECUTE FUNCTION prevent_deleted_account_recreation();
