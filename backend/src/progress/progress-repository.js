// Storage reads for Performance Progress Tracking (Issue #36).
//
// Progress is built from data that is already saved with each completed
// interview: the session row (interview_sessions) and its feedback report
// (interview_feedback_reports, Issue #30). Only the fields progress needs are
// pulled out of the report JSON, so the full transcript feedback isn't loaded.

const { createPool } = require("../db/postgres");

// Keeps the response bounded for heavy users; the most recent are kept.
const MAX_PROGRESS_INTERVIEWS = 100;

async function listCompletedInterviewsWithScores(userId) {
  if (!userId) {
    throw new Error("userId is required");
  }

  const pool = await createPool();

  try {
    const result = await pool.query(
      `
        SELECT *
        FROM (
          SELECT
            s.id AS session_id,
            s.title,
            s.focus_area,
            s.mode,
            s.created_at,
            s.completed_at,
            r.status AS report_status,
            r.unavailable_reason,
            r.generated_at,
            CASE
              WHEN jsonb_typeof(r.report -> 'overallScore') = 'number'
                THEN (r.report ->> 'overallScore')::numeric
            END AS overall_score_raw,
            r.report -> 'categories' AS categories,
            CASE
              WHEN jsonb_typeof(r.report -> 'questionsAnswered') = 'number'
                THEN (r.report ->> 'questionsAnswered')::numeric
            END AS questions_answered_raw,
            r.report -> 'fillerMetrics' AS filler_metrics
          FROM interview_sessions s
          LEFT JOIN interview_feedback_reports r
            ON r.session_id = s.id
           AND r.user_id = s.user_id
          WHERE s.user_id = $1
            AND s.status = 'COMPLETED'
          ORDER BY COALESCE(s.completed_at, s.created_at) DESC
          LIMIT $2
        ) recent
        ORDER BY COALESCE(completed_at, created_at) ASC
      `,
      [userId, MAX_PROGRESS_INTERVIEWS]
    );

    // pg returns numeric as strings; convert, keeping non-integers as-is so
    // the service can reject them.
    return result.rows.map(({ overall_score_raw, questions_answered_raw, ...row }) => ({
      ...row,
      overall_score: overall_score_raw === null ? null : Number(overall_score_raw),
      questions_answered:
        questions_answered_raw === null ? null : Number(questions_answered_raw),
    }));
  } finally {
    await pool.end();
  }
}

module.exports = {
  MAX_PROGRESS_INTERVIEWS,
  listCompletedInterviewsWithScores,
};
