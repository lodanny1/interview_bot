// Storage for Interview Readiness Summary (Issue #34).
// Columns and table: backend/sql/012_add_interview_readiness.sql
//
// Readiness only reads interview sessions and feedback reports. The one change
// it makes to a session is which target job it is attached to, and only for
// finished sessions, so an interview in progress is never touched.

const { createPool } = require("../db/postgres");

async function withPool(run) {
  const pool = await createPool();

  try {
    return await run(pool);
  } finally {
    await pool.end();
  }
}

function toAttachedSession(row) {
  return {
    id: row.id,
    targetJobId: row.target_job_id,
    title: row.title,
    status: row.status,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    feedbackStatus: row.feedback_status || null,
    report: row.report || null,
  };
}

// Sessions with their feedback report (if any). Only the columns readiness needs.
const ATTACHED_SESSION_SELECT = `
  SELECT
    s.id,
    s.target_job_id,
    s.title,
    s.status,
    s.started_at,
    s.completed_at,
    r.status AS feedback_status,
    r.report
  FROM interview_sessions s
  LEFT JOIN interview_feedback_reports r
    ON r.session_id = s.id
   AND r.user_id = s.user_id
`;

async function getSessionAttachment(userId, sessionId) {
  if (!userId || !sessionId) {
    throw new Error("userId and sessionId are required");
  }

  return withPool(async (pool) => {
    const result = await pool.query(
      `
        SELECT
          s.id,
          s.status,
          s.target_job_id,
          r.status AS feedback_status
        FROM interview_sessions s
        LEFT JOIN interview_feedback_reports r
          ON r.session_id = s.id
         AND r.user_id = s.user_id
        WHERE s.id = $1
          AND s.user_id = $2
        LIMIT 1
      `,
      [sessionId, userId]
    );

    const row = result.rows[0];
    if (!row) return null;

    return {
      id: row.id,
      status: row.status,
      targetJobId: row.target_job_id,
      feedbackStatus: row.feedback_status || null,
    };
  });
}

async function listSessionsForTargetJob(userId, targetJobId) {
  if (!userId || !targetJobId) {
    throw new Error("userId and targetJobId are required");
  }

  return withPool(async (pool) => {
    const result = await pool.query(
      `
        ${ATTACHED_SESSION_SELECT}
        WHERE s.user_id = $1
          AND s.target_job_id = $2
      `,
      [userId, targetJobId]
    );

    return result.rows.map(toAttachedSession);
  });
}

// Every attached session for the user, for the readiness of all their
// target jobs at once.
async function listAttachedSessions(userId) {
  if (!userId) throw new Error("userId is required");

  return withPool(async (pool) => {
    const result = await pool.query(
      `
        ${ATTACHED_SESSION_SELECT}
        WHERE s.user_id = $1
          AND s.target_job_id IS NOT NULL
      `,
      [userId]
    );

    return result.rows.map(toAttachedSession);
  });
}

// Attaches a finished session to one of the user's target jobs, or detaches
// it when targetJobId is null. Returns the session's id and target job, or
// null when the session isn't the user's, isn't finished, or the target job
// isn't the user's. The session's readiness snapshot is removed in the same
// transaction because it was for the old attachment.
async function setSessionTargetJob({ userId, sessionId, targetJobId }) {
  if (!userId || !sessionId) {
    throw new Error("userId and sessionId are required");
  }

  return withPool(async (pool) => {
    const client = typeof pool.connect === "function" ? await pool.connect() : pool;

    try {
      await client.query("BEGIN");

      const result = await client.query(
        `
          UPDATE interview_sessions
          SET target_job_id = $3::uuid
          WHERE id = $1
            AND user_id = $2
            AND status IN ('COMPLETED', 'ABANDONED')
            AND (
              $3::uuid IS NULL
              OR EXISTS (
                SELECT 1
                FROM target_jobs
                WHERE id = $3::uuid
                  AND user_id = $2
              )
            )
          RETURNING id, target_job_id
        `,
        [sessionId, userId, targetJobId || null]
      );

      const row = result.rows[0] || null;

      if (row) {
        await client.query(
          `
            DELETE FROM interview_readiness_summaries
            WHERE session_id = $1
              AND user_id = $2
          `,
          [sessionId, userId]
        );
      }

      await client.query("COMMIT");

      return row ? { id: row.id, targetJobId: row.target_job_id } : null;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      if (client !== pool && typeof client.release === "function") {
        client.release();
      }
    }
  });
}

async function getReadinessSnapshot(userId, sessionId) {
  if (!userId || !sessionId) {
    throw new Error("userId and sessionId are required");
  }

  return withPool(async (pool) => {
    const result = await pool.query(
      `
        SELECT session_id, target_job_id, summary, computed_at
        FROM interview_readiness_summaries
        WHERE session_id = $1
          AND user_id = $2
        LIMIT 1
      `,
      [sessionId, userId]
    );

    return result.rows[0] || null;
  });
}

async function saveReadinessSnapshot({ userId, sessionId, targetJobId, summary }) {
  if (!userId || !sessionId || !targetJobId || !summary) {
    throw new Error("userId, sessionId, targetJobId and summary are required");
  }

  return withPool(async (pool) => {
    const result = await pool.query(
      `
        INSERT INTO interview_readiness_summaries (
          session_id,
          user_id,
          target_job_id,
          summary
        )
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (session_id) DO UPDATE
        SET
          target_job_id = EXCLUDED.target_job_id,
          summary = EXCLUDED.summary,
          computed_at = CURRENT_TIMESTAMP
        WHERE interview_readiness_summaries.user_id = EXCLUDED.user_id
        RETURNING session_id, target_job_id, summary, computed_at
      `,
      [sessionId, userId, targetJobId, summary]
    );

    return result.rows[0] || null;
  });
}

// Read-only progress inputs; never generate feedback while browsing history.
async function listProgressSessions(userId) {
  if (!userId) throw new Error("userId is required");
  return withPool(async (pool) => {
    const result = await pool.query(`
      SELECT s.id, s.target_job_id, s.title, s.status, s.started_at,
        s.completed_at, s.mode, s.focus_area, r.status AS feedback_status,
        CASE WHEN r.status = 'READY' THEN r.report ELSE NULL END AS report,
        p.filler_metrics AS presentation_filler_metrics,
        COALESCE(m.answers, '[]'::jsonb) AS answers
      FROM interview_sessions s
      LEFT JOIN interview_feedback_reports r
        ON r.session_id = s.id AND r.user_id = s.user_id
      LEFT JOIN interview_presentation_results p
        ON p.session_id = s.id AND p.user_id = s.user_id
      LEFT JOIN LATERAL (
        SELECT jsonb_agg(jsonb_build_object('id', id, 'role', role,
          'words', words, 'visual_metrics', visual_metrics)
          ORDER BY created_at, id) AS answers
        FROM interview_messages
        WHERE session_id = s.id AND role = 'candidate'
      ) m ON true
      WHERE s.user_id = $1 AND s.status IN ('COMPLETED', 'ABANDONED')
      ORDER BY COALESCE(s.completed_at, s.started_at), s.id
    `, [userId]);
    return result.rows.map(row => ({
      ...toAttachedSession(row), mode: row.mode,
      focusArea: row.focus_area, answers: row.answers,
      presentationFillerMetrics: row.presentation_filler_metrics,
    }));
  });
}

module.exports = {
  listProgressSessions,
  getReadinessSnapshot,
  getSessionAttachment,
  listAttachedSessions,
  listSessionsForTargetJob,
  saveReadinessSnapshot,
  setSessionTargetJob,
};
