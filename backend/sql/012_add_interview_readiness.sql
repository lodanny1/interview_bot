-- Issue #34: Interview Readiness Summary.
-- Readiness is tracked toward a real interview date. The date is stored on the
-- target job, and practice sessions are attached to that target job, either
-- at setup ("Prepare for a Specific Interview") or later from a finished
-- interview's page.
--
--   target_jobs.interview_date        the real interview's date (optional)
--   interview_sessions.target_job_id  the target job this practice counts toward;
--                                     deleting the target job detaches its sessions
--   interview_readiness_summaries     the readiness result stored with each finished
--                                     practice session that is attached: readiness
--                                     for that interview as of that session.
--                                     Recalculated when its inputs change (for
--                                     example, a report becomes ready or a session
--                                     is attached). Deleting the session deletes it.
--
-- Needs 008 (target_jobs.id primary key) and 009 (interview_feedback_reports).

ALTER TABLE target_jobs
  ADD COLUMN IF NOT EXISTS interview_date DATE;

ALTER TABLE interview_sessions
  ADD COLUMN IF NOT EXISTS target_job_id UUID
    REFERENCES target_jobs(id)
    ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_interview_sessions_target_job_id
  ON interview_sessions(target_job_id);

CREATE TABLE IF NOT EXISTS interview_readiness_summaries (
  session_id UUID PRIMARY KEY
    REFERENCES interview_sessions(id)
    ON DELETE CASCADE,

  user_id UUID NOT NULL
    REFERENCES users(id)
    ON DELETE CASCADE,

  target_job_id UUID
    REFERENCES target_jobs(id)
    ON DELETE SET NULL,

  summary JSONB NOT NULL,
  computed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_interview_readiness_summaries_user_id
  ON interview_readiness_summaries(user_id);

CREATE INDEX IF NOT EXISTS idx_interview_readiness_summaries_target_job_id
  ON interview_readiness_summaries(target_job_id);
