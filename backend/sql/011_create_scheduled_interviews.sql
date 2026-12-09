-- Issue #43: Manage Interview Calendar
-- Real interviews the user has coming up (not practice sessions; those live in
-- interview_sessions). Shown on the Calendar page.
--   interview_type   technical | behavioral | mixed | other
--   difficulty       easy | medium | hard (optional)
--   checklist        JSON array of { id, label, done } prep items
-- Deleting the user deletes their scheduled interviews.

CREATE TABLE IF NOT EXISTS scheduled_interviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  user_id UUID NOT NULL
    REFERENCES users(id)
    ON DELETE CASCADE,

  job_title TEXT NOT NULL,
  company TEXT,
  interview_type TEXT NOT NULL DEFAULT 'technical',
  difficulty TEXT,
  scheduled_at TIMESTAMPTZ NOT NULL,
  duration_minutes INTEGER NOT NULL DEFAULT 45,
  notes TEXT,
  checklist JSONB NOT NULL DEFAULT '[]'::jsonb,

  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT scheduled_interviews_type_check
    CHECK (interview_type IN ('technical', 'behavioral', 'mixed', 'other')),

  CONSTRAINT scheduled_interviews_difficulty_check
    CHECK (difficulty IS NULL OR difficulty IN ('easy', 'medium', 'hard')),

  CONSTRAINT scheduled_interviews_duration_check
    CHECK (duration_minutes BETWEEN 5 AND 480),

  CONSTRAINT scheduled_interviews_checklist_check
    CHECK (jsonb_typeof(checklist) = 'array')
);

CREATE INDEX IF NOT EXISTS idx_scheduled_interviews_user_time
  ON scheduled_interviews(user_id, scheduled_at);
