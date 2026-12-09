-- Optional metadata; existing jobs and calendar-created jobs remain valid.
ALTER TABLE target_jobs
  ADD COLUMN IF NOT EXISTS industry text CHECK (industry IN ('tech', 'finance', 'healthcare', 'consulting')),
  ADD COLUMN IF NOT EXISTS role_level text CHECK (role_level IN ('intern', 'entry', 'mid', 'senior', 'lead')),
  ADD COLUMN IF NOT EXISTS experience_level text CHECK (experience_level IN ('0-1', '1-3', '3-5', '5-10', '10+'));
