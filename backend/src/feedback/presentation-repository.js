const { createPool } = require("../db/postgres");

async function getPresentationResult(userId, sessionId) {
  const pool = await createPool();
  try {
    const result = await pool.query(`
      SELECT filler_metrics, visual_coaching
      FROM interview_presentation_results
      WHERE user_id = $1 AND session_id = $2
    `, [userId, sessionId]);
    return result.rows[0] || null;
  } finally {
    await pool.end();
  }
}

async function savePresentationResult({ userId, sessionId, presentation }) {
  const filler = presentation.fillerMetrics?.status === "ready"
    ? presentation.fillerMetrics : null;
  const coaching = presentation.visualFeedback?.coaching;
  const visual = coaching?.status === "ready" && coaching.version === 2
    ? coaching : null;
  if (!filler && !visual) return;
  const pool = await createPool();
  try {
    await pool.query(`
      INSERT INTO interview_presentation_results
        (session_id, user_id, filler_metrics, visual_coaching)
      SELECT id, user_id, $3::jsonb, $4::jsonb
      FROM interview_sessions
      WHERE id = $1 AND user_id = $2 AND status IN ('COMPLETED', 'ABANDONED')
      ON CONFLICT (session_id) DO UPDATE SET
        filler_metrics = COALESCE(interview_presentation_results.filler_metrics, EXCLUDED.filler_metrics),
        visual_coaching = COALESCE(interview_presentation_results.visual_coaching, EXCLUDED.visual_coaching),
        updated_at = CURRENT_TIMESTAMP
      WHERE interview_presentation_results.user_id = EXCLUDED.user_id
    `, [sessionId, userId, filler, visual]);
  } finally {
    await pool.end();
  }
}

module.exports = { getPresentationResult, savePresentationResult };
