const { createHash } = require("node:crypto");
const { createPool } = require("../db/postgres");
const { fromIni } = require("@aws-sdk/credential-providers");
const { deleteResumeObject } = require("../resumes/resume-storage");
const { deleteInterviewAudio } = require("../interview/interview-audio-storage");

function subjectHash(sub) {
  return createHash("sha256").update(sub).digest("hex");
}

function accountError(status, message) {
  return Object.assign(new Error(message), { status });
}

// Deliberately use the immutable Cognito sub, not a client-supplied email or
// username that could later belong to a different registered account.
function cognitoIdentityService() {
  const { CognitoIdentityProviderClient, AdminGetUserCommand, AdminDeleteUserCommand } = require("@aws-sdk/client-cognito-identity-provider");
  const poolId = process.env.COGNITO_USER_POOL_ID;
  if (!poolId) throw new Error("Cognito user pool is not configured");
  const config = { region: poolId.split("_")[0] };
  if (process.env.AWS_PROFILE) config.credentials = fromIni({ profile: process.env.AWS_PROFILE });
  const client = new CognitoIdentityProviderClient(config);
  return {
    async verify(sub) {
      const result = await client.send(new AdminGetUserCommand({ UserPoolId: poolId, Username: sub }));
      if (result.UserAttributes?.find(a => a.Name === "sub")?.Value !== sub) {
        throw new Error("Cognito identity does not match authenticated subject");
      }
    },
    async remove(sub) {
      try {
        await this.verify(sub);
        await client.send(new AdminDeleteUserCommand({ UserPoolId: poolId, Username: sub }));
      } catch (error) {
        if (error.name !== "UserNotFoundException") throw error;
      }
    },
  };
}

async function updateSubscription(userId, tier) {
  if (!["BASIC", "STANDARD", "PRO"].includes(tier)) throw accountError(400, "Invalid subscription tier");
  const pool = await createPool();
  try {
    const result = await pool.query(
      "UPDATE users SET access_tier = $1 WHERE id = $2 AND account_status = 'ACTIVE' RETURNING access_tier",
      [tier === "PRO" ? "PREMIUM" : tier, userId]
    );
    if (!result.rows[0]) throw accountError(404, "Account not found");
    return result.rows[0].access_tier;
  } finally {
    await pool.end();
  }
}

function createDeleteAccount({ poolFactory = createPool, identityFactory = cognitoIdentityService, removeResume = deleteResumeObject, removeAudio = deleteInterviewAudio } = {}) {
  return async function deleteAccount(sub) {
    if (typeof sub !== "string" || !sub) throw accountError(401, "Invalid identity");
    const hash = subjectHash(sub);
    const identity = identityFactory();
    const pool = await poolFactory();
    try {
      const connection = await pool.connect();
      let pending;
      try {
        await connection.query("BEGIN");
        await connection.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [hash]);
        const existing = await connection.query("SELECT * FROM deleted_account_subjects WHERE subject_hash = $1", [hash]);
        pending = existing.rows[0];
        if (!pending) {
          const userResult = await connection.query("SELECT id, role FROM users WHERE cognito_sub = $1 FOR UPDATE", [sub]);
          const user = userResult.rows[0];
          if (!user) throw accountError(404, "Account not found");
          if (user.role === "ADMIN") throw accountError(403, "Administrator accounts cannot be deleted here.");
          // Verify Cognito identity and availability before any destructive DB work.
          await identity.verify(sub);
          const resumes = await connection.query("SELECT s3_key FROM resumes WHERE user_id = $1", [user.id]);
          const recordings = await connection.query(`SELECT r.s3_key FROM interview_recordings r JOIN interview_sessions s ON s.id = r.session_id WHERE s.user_id = $1`, [user.id]);
          const result = await connection.query(
            `INSERT INTO deleted_account_subjects(subject_hash, resume_keys, audio_keys)
             VALUES ($1, $2::jsonb, $3::jsonb) RETURNING *`,
            [hash, JSON.stringify(resumes.rows.map(r => r.s3_key)), JSON.stringify(recordings.rows.map(r => r.s3_key))]
          );
          pending = result.rows[0];
          await connection.query("DELETE FROM user_profiles WHERE user_id = $1", [user.id]);
          // Known interview, resume, calendar and report tables use cascading FKs.
          await connection.query("DELETE FROM users WHERE id = $1 AND cognito_sub = $2", [user.id, sub]);
        }
        await connection.query("COMMIT");
      } catch (error) {
        await connection.query("ROLLBACK");
        throw error;
      } finally {
        connection.release();
      }
      if (pending.cognito_deleted) return;
      // Object deletes are idempotent. Keep references until cleanup succeeds.
      // A failure must not be reported as a successful deletion.
      try {
        for (const key of pending.resume_keys) await removeResume(key);
        for (const key of pending.audio_keys) await removeAudio(key);
        await pool.query("UPDATE deleted_account_subjects SET resume_keys = '[]'::jsonb, audio_keys = '[]'::jsonb WHERE subject_hash = $1", [hash]);
        await identity.remove(sub);
        await pool.query("UPDATE deleted_account_subjects SET cognito_deleted = true WHERE subject_hash = $1", [hash]);
      } catch (error) {
        console.error("Account external cleanup failed:", error.name);
        throw accountError(503, "Account deletion started but cleanup is incomplete. Retry Delete Account without refreshing this page.");
      }
    } finally {
      await pool.end();
    }
  };
}

module.exports = { subjectHash, updateSubscription, createDeleteAccount };
