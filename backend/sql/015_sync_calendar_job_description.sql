CREATE OR REPLACE FUNCTION sync_calendar_to_target_job() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  local_day date;
  match_id uuid;
  saved_description text;
BEGIN
  IF pg_trigger_depth() > 1 THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    UPDATE target_jobs SET interview_date = NULL, updated_at = CURRENT_TIMESTAMP
      WHERE id = OLD.target_job_id AND user_id = OLD.user_id;
    RETURN OLD;
  END IF;
  local_day := (NEW.scheduled_at AT TIME ZONE 'America/Los_Angeles')::date;
  IF NEW.target_job_id IS NULL THEN
    -- Reuse an existing unlinked job only on an unambiguous exact match.
    SELECT (array_agg(t.id))[1] INTO match_id
      FROM target_jobs t
      WHERE t.user_id = NEW.user_id AND t.interview_date = local_day
        AND lower(trim(t.job_title)) = lower(trim(NEW.job_title))
        AND lower(trim(coalesce(t.company,''))) = lower(trim(coalesce(NEW.company,'')))
        AND NOT EXISTS (SELECT 1 FROM scheduled_interviews s WHERE s.target_job_id = t.id)
      HAVING count(*) = 1;
    IF match_id IS NULL THEN
      INSERT INTO target_jobs (user_id, job_title, company, description, interview_date)
      VALUES (NEW.user_id, NEW.job_title, NEW.company, coalesce(NEW.notes, ''), local_day)
      RETURNING id INTO match_id;
    END IF;
    NEW.target_job_id := match_id;
    -- Preserve an existing description when linking a blank appointment.
    IF nullif(trim(NEW.notes), '') IS NULL THEN
      SELECT description INTO saved_description FROM target_jobs
        WHERE id = match_id AND user_id = NEW.user_id;
      NEW.notes := nullif(saved_description, '');
    END IF;
  END IF;
  UPDATE target_jobs SET job_title = NEW.job_title, company = NEW.company,
    description = coalesce(NEW.notes, ''), interview_date = local_day, updated_at = CURRENT_TIMESTAMP
    WHERE id = NEW.target_job_id AND user_id = NEW.user_id
      AND (job_title IS DISTINCT FROM NEW.job_title OR company IS DISTINCT FROM NEW.company
           OR interview_date IS DISTINCT FROM local_day
           OR description IS DISTINCT FROM coalesce(NEW.notes, ''));
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION sync_target_job_to_calendar() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF pg_trigger_depth() > 1 THEN RETURN NEW; END IF;
  IF NEW.interview_date IS NULL THEN
    DELETE FROM scheduled_interviews WHERE target_job_id = NEW.id AND user_id = NEW.user_id;
    RETURN NEW;
  END IF;
  UPDATE scheduled_interviews SET job_title = NEW.job_title, company = NEW.company,
    notes = nullif(NEW.description, ''),
    scheduled_at = (NEW.interview_date + (scheduled_at AT TIME ZONE 'America/Los_Angeles')::time)
      AT TIME ZONE 'America/Los_Angeles', updated_at = CURRENT_TIMESTAMP
    WHERE target_job_id = NEW.id AND user_id = NEW.user_id;
  IF NOT FOUND THEN
    INSERT INTO scheduled_interviews (user_id, target_job_id, job_title, company, scheduled_at,
      interview_type, duration_minutes, notes, checklist)
    VALUES (NEW.user_id, NEW.id, NEW.job_title, NEW.company,
      (NEW.interview_date + time '10:00') AT TIME ZONE 'America/Los_Angeles',
      'technical', 45, nullif(NEW.description, ''), jsonb_build_array(
        jsonb_build_object('id',gen_random_uuid(),'label','Review STAR method examples','done',false),
        jsonb_build_object('id',gen_random_uuid(),'label','Test microphone and camera','done',false),
        jsonb_build_object('id',gen_random_uuid(),'label','Update resume details in profile','done',false),
        jsonb_build_object('id',gen_random_uuid(),'label','Research the company','done',false)));
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS calendar_target_job_sync ON scheduled_interviews;
CREATE TRIGGER calendar_target_job_sync BEFORE INSERT OR UPDATE OR DELETE ON scheduled_interviews
  FOR EACH ROW EXECUTE FUNCTION sync_calendar_to_target_job();
DROP TRIGGER IF EXISTS target_job_calendar_sync ON target_jobs;
CREATE TRIGGER target_job_calendar_sync AFTER INSERT OR UPDATE OF interview_date, job_title, company, description ON target_jobs
  FOR EACH ROW EXECUTE FUNCTION sync_target_job_to_calendar();

-- Existing target descriptions take precedence; otherwise import calendar text.
UPDATE target_jobs t SET description = s.notes
FROM scheduled_interviews s
WHERE s.target_job_id = t.id AND s.user_id = t.user_id
  AND nullif(trim(t.description), '') IS NULL
  AND nullif(trim(s.notes), '') IS NOT NULL;
UPDATE target_jobs t SET description = t.description
WHERE EXISTS (SELECT 1 FROM scheduled_interviews s
  WHERE s.target_job_id = t.id AND s.user_id = t.user_id
    AND s.notes IS DISTINCT FROM nullif(t.description, ''));
