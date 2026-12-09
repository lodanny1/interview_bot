-- Independently generated presentation results survive scoring failures.
CREATE TABLE IF NOT EXISTS interview_presentation_results (
  session_id UUID PRIMARY KEY REFERENCES interview_sessions(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  filler_metrics JSONB,
  visual_coaching JSONB,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
GRANT SELECT, INSERT, UPDATE ON interview_presentation_results TO interview_bot_app;
