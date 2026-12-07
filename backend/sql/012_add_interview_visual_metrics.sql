BEGIN;

ALTER TABLE interview_messages
ADD COLUMN IF NOT EXISTS visual_metrics JSONB;

COMMIT;
