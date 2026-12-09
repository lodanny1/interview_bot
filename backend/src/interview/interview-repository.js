const { allows, enforceMode, upgradeError } = require("../users/subscription-policy");
const { createPool } = require("../db/postgres");

const SESSION_COLUMNS = `
  id,
  user_id,
  resume_id,
  goal,
  title,
  focus_area,
  mode,
  industry,
  role_level,
  experience_level,
  job_description,
  status,
  started_at,
  ends_at,
  duration_minutes,
  paused_at,
  remaining_seconds,
  created_at,
  updated_at,
  completed_at,
  completion_reason,
  prompt_input
`;

// promptInput and knowledgeSummary come from interview-knowledge.js (Issue
// #16); the columns are added by backend/sql/007_add_interview_knowledge.sql.
// targetJobId attaches the session to a target job's interview (Issue #34,
// backend/sql/012_add_interview_readiness.sql). The caller must have checked
// that the target job belongs to userId.
async function createInterviewSession({
  userId,
  resumeId = null,
  goal,
  title,
  focusArea,
  mode,
  industry = null,
  roleLevel = null,
  experienceLevel = null,
  jobDescription = null,
  promptInput = null,
  knowledgeSummary = null,
  targetJobId = null,
  enforceSubscription = false,
}) {
  if (!userId) {
    throw new Error("userId is required");
  }

  if (!goal) {
    throw new Error("goal is required");
  }

  if (!title) {
    throw new Error("title is required");
  }

  if (!focusArea) {
    throw new Error("focusArea is required");
  }

  if (!mode) {
    throw new Error("mode is required");
  }

  const pool = await createPool();

  let client;
  try {
    if (enforceSubscription) {
      client = await pool.connect();
      await client.query("BEGIN");
      // Serialize starts per user, including concurrent requests and tier changes.
      const account = await client.query("SELECT access_tier FROM users WHERE id = $1 FOR UPDATE", [userId]);
      if (!account.rows[0]) throw new Error("User not found");
      const tier = account.rows[0].access_tier;
      enforceMode(tier, mode);
      if (!allows(tier, "STANDARD")) {
        const usage = await client.query(`SELECT count(*)::int AS count FROM interview_sessions
          WHERE user_id = $1 AND started_at >= (date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')`, [userId]);
        if (usage.rows[0].count >= 5) throw upgradeError("STANDARD", "More than five mock interviews per UTC calendar month");
      }
    }
    const result = await (client || pool).query(
      `
        INSERT INTO interview_sessions (
          user_id,
          resume_id,
          goal,
          title,
          focus_area,
          mode,
          industry,
          role_level,
          experience_level,
          job_description,
          prompt_input,
          knowledge_summary,
          target_job_id
        )
        VALUES (
          $1, $2, $3, $4, $5,
          $6, $7, $8, $9, $10,
          $11, $12, $13
        )
        RETURNING ${SESSION_COLUMNS}
      `,
      [
        userId,
        resumeId,
        goal,
        title,
        focusArea,
        mode,
        industry,
        roleLevel,
        experienceLevel,
        jobDescription,
        promptInput,
        knowledgeSummary,
        targetJobId,
      ]
    );

    if (client) await client.query("COMMIT");
    return result.rows[0];
  } catch (error) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    if (client) client.release();
    await pool.end();
  }
}

async function getInterviewSession(userId, sessionId) {
  if (!userId) {
    throw new Error("userId is required");
  }

  if (!sessionId) {
    throw new Error("sessionId is required");
  }

  const pool = await createPool();

  try {
    const result = await pool.query(
      `
        SELECT ${SESSION_COLUMNS}
        FROM interview_sessions
        WHERE id = $1
          AND user_id = $2
        LIMIT 1
      `,
      [sessionId, userId]
    );

    return result.rows[0] || null;
  } finally {
    await pool.end();
  }
}

async function createInterviewRecording({
  sessionId,
  questionMessageId,
  s3Key,
  contentType,
  sizeBytes,
}) {
  if (
    !sessionId ||
    !questionMessageId ||
    !s3Key ||
    !contentType ||
    !Number.isInteger(sizeBytes) ||
    sizeBytes <= 0
  ) {
    throw new Error("Valid recording details are required");
  }

  const pool = await createPool();

  try {
    const result = await pool.query(
      `
        INSERT INTO interview_recordings (
          session_id,
          question_message_id,
          s3_key,
          content_type,
          size_bytes
        )
        VALUES ($1, $2, $3, $4, $5)
        RETURNING
          id,
          session_id,
          question_message_id,
          content_type,
          size_bytes,
          uploaded_at
      `,
      [sessionId, questionMessageId, s3Key, contentType, sizeBytes],
    );

    return result.rows[0];
  } finally {
    await pool.end();
  }
}

async function addInterviewMessage({
  sessionId,
  role,
  content,
  // Word-level timing for spoken answers (#23): [{ text, start, end }]. Optional.
  words = null,
  visualMetrics = null,
}) {
  if (!sessionId) {
    throw new Error("sessionId is required");
  }

  if (role !== "interviewer" && role !== "candidate") {
    throw new Error("role must be interviewer or candidate");
  }

  if (typeof content !== "string" || !content.trim()) {
    throw new Error("content is required");
  }

  if (words !== null && words !== undefined && !Array.isArray(words)) {
    throw new Error("words must be an array");
  }

  const pool = await createPool();

  try {
    // Spoken answers with word timing (#23). Everything else uses the original
    // insert below, unchanged.
    if (role === "candidate" && visualMetrics) {
      const result = await pool.query(
        `
          INSERT INTO interview_messages (
            session_id,
            role,
            content,
            words,
            visual_metrics
          )
          VALUES ($1, $2, $3, $4::jsonb, $5::jsonb)
          RETURNING
            id,
            session_id,
            role,
            content,
            words,
            visual_metrics,
            created_at
        `,
        [
          sessionId,
          role,
          content.trim(),
          words && words.length > 0
            ? JSON.stringify(words)
            : null,
          JSON.stringify(visualMetrics),
        ]
      );

      return result.rows[0];
    }

    if (words && words.length > 0) {
      const withWords = await pool.query(
        `
          INSERT INTO interview_messages (
            session_id,
            role,
            content,
            words
          )
          VALUES ($1, $2, $3, $4::jsonb)
          RETURNING
            id,
            session_id,
            role,
            content,
            words,
            created_at
        `,
        [
          sessionId,
          role,
          content.trim(),
          JSON.stringify(words),
        ]
      );

      return withWords.rows[0];
    }

    const result = await pool.query(
      `
        INSERT INTO interview_messages (
          session_id,
          role,
          content
        )
        VALUES ($1, $2, $3)
        RETURNING
          id,
          session_id,
          role,
          content,
          created_at
      `,
      [
        sessionId,
        role,
        content.trim(),
      ]
    );

    return result.rows[0];
  } finally {
    await pool.end();
  }
}

async function getInterviewMessages(sessionId) {
  if (!sessionId) {
    throw new Error("sessionId is required");
  }

  const pool = await createPool();

  try {
    const result = await pool.query(
      `
        SELECT
          id,
          session_id,
          role,
          content,
          words,
          visual_metrics,
          created_at
        FROM interview_messages
        WHERE session_id = $1
        ORDER BY created_at ASC, id ASC
      `,
      [sessionId]
    );

    return result.rows;
  } finally {
    await pool.end();
  }
}

async function pauseInterviewSession({ userId, sessionId }) {
  if (!userId || !sessionId) {
    throw new Error("userId and sessionId are required");
  }

  const pool = await createPool();

  try {
    const result = await pool.query(
      `
        UPDATE interview_sessions
        SET
          status = 'PAUSED',
          paused_at = CURRENT_TIMESTAMP,
          remaining_seconds = GREATEST(
            0,
            CEIL(EXTRACT(EPOCH FROM (ends_at - CURRENT_TIMESTAMP)))
          )::INTEGER,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = $1
          AND user_id = $2
          AND status = 'ACTIVE'
        RETURNING *
      `,
      [sessionId, userId]
    );

    return result.rows[0] || null;
  } finally {
    await pool.end();
  }
}

async function resumeInterviewSession({ userId, sessionId }) {
  if (!userId || !sessionId) {
    throw new Error("userId and sessionId are required");
  }

  const pool = await createPool();

  try {
    const result = await pool.query(
      `
        UPDATE interview_sessions
        SET
          status = 'ACTIVE',
          ends_at = CURRENT_TIMESTAMP
            + (remaining_seconds * INTERVAL '1 second'),
          paused_at = NULL,
          remaining_seconds = NULL,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = $1
          AND user_id = $2
          AND status = 'PAUSED'
          AND remaining_seconds IS NOT NULL
        RETURNING *
      `,
      [sessionId, userId]
    );

    return result.rows[0] || null;
  } finally {
    await pool.end();
  }
}

module.exports = {
  createInterviewSession,
  getInterviewSession,
  addInterviewMessage,
  getInterviewMessages,
  completeInterviewSession,
  getInterviewTimeState,
  listInterviewSessions,
  pauseInterviewSession,
  resumeInterviewSession,
  createInterviewRecording,
};

async function completeInterviewSession({
  userId,
  sessionId,
  reason,
}) {
  if (!userId || !sessionId || !reason) {
    throw new Error(
      "userId, sessionId, and reason are required"
    );
  }

  const allowedReasons = new Set([
    "USER_ENDED",
    "TIME_LIMIT",
    "ABANDONED",
  ]);

  if (!allowedReasons.has(reason)) {
    throw new Error(
      "Invalid interview completion reason"
    );
  }

  const pool = await createPool();

  try {
    const result = await pool.query(
      `
        UPDATE interview_sessions
        SET
          status = $1,
          completion_reason = $2,
          completed_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = $3
          AND user_id = $4
          AND status = 'ACTIVE'
        RETURNING *
      `,
      [
        reason === "ABANDONED"
          ? "ABANDONED"
          : "COMPLETED",
        reason,
        sessionId,
        userId,
      ]
    );

    return result.rows[0] || null;
  } finally {
    await pool.end();
  }
}

async function getInterviewTimeState(
  userId,
  sessionId
) {
  if (!userId || !sessionId) {
    throw new Error(
      "userId and sessionId are required"
    );
  }

  const pool = await createPool();

  try {
    const result = await pool.query(
      `
        SELECT
          id,
          status,
          started_at,
          ends_at,
          duration_minutes,
          completion_reason,
          CURRENT_TIMESTAMP >= ends_at AS expired
        FROM interview_sessions
        WHERE id = $1
          AND user_id = $2
        LIMIT 1
      `,
      [sessionId, userId]
    );

    return result.rows[0] || null;
  } finally {
    await pool.end();
  }
}

async function listInterviewSessions(userId) {
  if (!userId) {
    throw new Error("userId is required");
  }

  const pool = await createPool();

  try {
    const result = await pool.query(
      `
        SELECT
          id,
          title,
          mode,
          industry,
          role_level,
          status,
          duration_minutes,
          started_at,
          completed_at,
          completion_reason
        FROM interview_sessions
        WHERE user_id = $1
        ORDER BY started_at DESC
      `,
      [userId]
    );

    return result.rows;
  } finally {
    await pool.end();
  }
}
