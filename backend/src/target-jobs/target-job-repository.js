const { createPool } = require("../db/postgres");

// interview_date (Issue #34, migration 012) is returned as a plain
// "YYYY-MM-DD" string. pg would otherwise turn a DATE into a JavaScript Date at
// local midnight, which can shift the day depending on the server's time zone.
const COLUMNS = `
  id,
  user_id,
  job_title,
  company,
  description,
  industry, role_level, experience_level,
  to_char(interview_date, 'YYYY-MM-DD') AS interview_date,
  created_at,
  updated_at
`;

async function listTargetJobs(userId) {
  if (!userId) throw new Error("userId is required");

  const pool = await createPool();

  try {
    const result = await pool.query(
      `
        SELECT ${COLUMNS},
          (SELECT s.interview_type FROM scheduled_interviews s
           WHERE s.target_job_id = target_jobs.id AND s.user_id = target_jobs.user_id) AS interview_type
        FROM target_jobs
        WHERE user_id = $1
        ORDER BY updated_at DESC
      `,
      [userId]
    );

    return result.rows;
  } finally {
    await pool.end();
  }
}

async function getTargetJob(userId) {
  const jobs = await listTargetJobs(userId);
  return jobs[0] || null;
}

async function getTargetJobById(userId, targetJobId) {
  if (!userId) throw new Error("userId is required");
  if (!targetJobId) throw new Error("targetJobId is required");

  const pool = await createPool();

  try {
    const result = await pool.query(
      `
        SELECT ${COLUMNS}
        FROM target_jobs
        WHERE id = $1
          AND user_id = $2
        LIMIT 1
      `,
      [targetJobId, userId]
    );

    return result.rows[0] || null;
  } finally {
    await pool.end();
  }
}

async function createTargetJob({
  userId,
  jobTitle,
  company = null,
  description,
  interviewDate = null,
  industry = null, roleLevel = null, experienceLevel = null,
}) {
  if (!userId) throw new Error("userId is required");

  const pool = await createPool();

  try {
    const result = await pool.query(
      `
        INSERT INTO target_jobs (
          user_id,
          job_title,
          company,
          description,
          interview_date, industry, role_level, experience_level
        )
        VALUES ($1, $2, $3, $4, $5::date, $6, $7, $8)
        RETURNING ${COLUMNS}
      `,
      [userId, jobTitle, company, description, interviewDate, industry, roleLevel, experienceLevel]
    );

    return result.rows[0];
  } finally {
    await pool.end();
  }
}

// interviewDate: a "YYYY-MM-DD" string, null to clear it, or undefined to keep
// the saved date (for example when setup updates the job, Issue #34).
async function updateTargetJobById({
  userId,
  targetJobId,
  jobTitle,
  company = null,
  description,
  interviewDate,
  industry, roleLevel, experienceLevel,
}) {
  if (!userId || !targetJobId) throw new Error("userId and targetJobId are required");
  const pool = await createPool();
  try {
    const result = await pool.query(
      `UPDATE target_jobs
       SET job_title = $3, company = $4, description = $5,
           interview_date = CASE WHEN $6::boolean THEN $7::date ELSE interview_date END,
           industry = CASE WHEN $8::boolean THEN $9::text ELSE industry END,
           role_level = CASE WHEN $10::boolean THEN $11::text ELSE role_level END,
           experience_level = CASE WHEN $12::boolean THEN $13::text ELSE experience_level END,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND user_id = $2
       RETURNING ${COLUMNS}`,
      [
        targetJobId,
        userId,
        jobTitle,
        company,
        description,
        interviewDate !== undefined,
        interviewDate ?? null,
        industry !== undefined, industry ?? null,
        roleLevel !== undefined, roleLevel ?? null,
        experienceLevel !== undefined, experienceLevel ?? null,
      ]
    );
    return result.rows[0] || null;
  } finally {
    await pool.end();
  }
}

async function deleteTargetJobById(userId, targetJobId) {
  if (!userId) throw new Error("userId is required");
  if (!targetJobId) throw new Error("targetJobId is required");

  const pool = await createPool();

  try {
    const result = await pool.query(
      `
        DELETE FROM target_jobs
        WHERE id = $1
          AND user_id = $2
      `,
      [targetJobId, userId]
    );

    return result.rowCount > 0;
  } finally {
    await pool.end();
  }
}

// Legacy compatibility.
const upsertTargetJob = createTargetJob;

async function deleteTargetJob(userId) {
  if (!userId) throw new Error("userId is required");

  const pool = await createPool();

  try {
    const result = await pool.query(
      "DELETE FROM target_jobs WHERE user_id = $1",
      [userId]
    );

    return result.rowCount > 0;
  } finally {
    await pool.end();
  }
}

module.exports = {
  listTargetJobs,
  getTargetJob,
  getTargetJobById,
  createTargetJob,
  updateTargetJobById,
  deleteTargetJobById,

  // Legacy exports
  upsertTargetJob,
  deleteTargetJob,
};
