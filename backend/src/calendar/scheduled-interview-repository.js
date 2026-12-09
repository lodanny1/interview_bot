// Storage for Manage Interview Calendar (Issue #43).
// Table: backend/sql/011_create_scheduled_interviews.sql
// Every query is scoped to the user, so nobody can read or change another
// user's interviews.

const { createPool } = require("../db/postgres");

const COLUMNS = `
  id,
  target_job_id,
  job_title,
  company,
  interview_type,
  difficulty,
  scheduled_at,
  duration_minutes,
  notes,
  checklist,
  created_at,
  updated_at
`;

async function withPool(run) {
  const pool = await createPool();
  try {
    return await run(pool);
  } finally {
    await pool.end();
  }
}

// from / to are optional ISO timestamps; to is exclusive.
async function listScheduledInterviews(userId, { from = null, to = null } = {}) {
  if (!userId) throw new Error("userId is required");

  return withPool(async (pool) => {
    const result = await pool.query(
      `
        SELECT ${COLUMNS}
        FROM scheduled_interviews
        WHERE user_id = $1
          AND ($2::timestamptz IS NULL OR scheduled_at >= $2::timestamptz)
          AND ($3::timestamptz IS NULL OR scheduled_at < $3::timestamptz)
        ORDER BY scheduled_at ASC, created_at ASC
        LIMIT 500
      `,
      [userId, from, to]
    );
    return result.rows;
  });
}

async function getScheduledInterview(userId, id) {
  if (!userId || !id) throw new Error("userId and id are required");

  return withPool(async (pool) => {
    const result = await pool.query(
      `SELECT ${COLUMNS} FROM scheduled_interviews WHERE id = $1 AND user_id = $2 LIMIT 1`,
      [id, userId]
    );
    return result.rows[0] || null;
  });
}

async function createScheduledInterview(userId, value) {
  if (!userId) throw new Error("userId is required");

  return withPool(async (pool) => {
    const result = await pool.query(
      `
        INSERT INTO scheduled_interviews (
          user_id, job_title, company, interview_type, difficulty,
          scheduled_at, duration_minutes, notes, checklist
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
        RETURNING ${COLUMNS}
      `,
      [
        userId,
        value.jobTitle,
        value.company,
        value.interviewType,
        value.difficulty,
        value.scheduledAt,
        value.durationMinutes,
        value.notes,
        JSON.stringify(value.checklist),
      ]
    );
    return result.rows[0];
  });
}

// Returns the updated row, or null when it doesn't exist for this user.
async function updateScheduledInterview(userId, id, value) {
  if (!userId || !id) throw new Error("userId and id are required");

  return withPool(async (pool) => {
    const result = await pool.query(
      `
        UPDATE scheduled_interviews
        SET
          job_title = $3,
          company = $4,
          interview_type = $5,
          difficulty = $6,
          scheduled_at = $7,
          duration_minutes = $8,
          notes = $9,
          checklist = $10::jsonb,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = $1 AND user_id = $2
        RETURNING ${COLUMNS}
      `,
      [
        id,
        userId,
        value.jobTitle,
        value.company,
        value.interviewType,
        value.difficulty,
        value.scheduledAt,
        value.durationMinutes,
        value.notes,
        JSON.stringify(value.checklist),
      ]
    );
    return result.rows[0] || null;
  });
}

// Returns true when a row was deleted.
async function deleteScheduledInterview(userId, id) {
  if (!userId || !id) throw new Error("userId and id are required");

  return withPool(async (pool) => {
    const result = await pool.query(
      `DELETE FROM scheduled_interviews WHERE id = $1 AND user_id = $2`,
      [id, userId]
    );
    return result.rowCount > 0;
  });
}

module.exports = {
  listScheduledInterviews,
  getScheduledInterview,
  createScheduledInterview,
  updateScheduledInterview,
  deleteScheduledInterview,
};
