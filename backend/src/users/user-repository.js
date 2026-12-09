const crypto = require("crypto");
const { createPool } = require("../db/postgres");

async function getOrCreateUser({
  cognitoSub,
  email,
  displayName = null,
}) {
  if (!cognitoSub) {
    throw new Error("cognitoSub is required");
  }

  if (!email) {
    throw new Error("email is required");
  }

  const pool = await createPool();

  try {
    // First try to find an existing user by Cognito identity.
    const existingUser = await pool.query(
      `
        SELECT
          id,
          email,
          display_name,
          role,
          account_status,
          access_tier,
          cognito_sub,
          created_at
        FROM users
        WHERE cognito_sub = $1
        LIMIT 1
      `,
      [cognitoSub]
    );

    if (existingUser.rows.length > 0) {
      return existingUser.rows[0];
    }

    // If this is the user's first authenticated visit,
    // create their application-level user record.
    const userId = crypto.randomUUID();

    const newUser = await pool.query(
      `
        INSERT INTO users (
          id,
          email,
          display_name,
          cognito_sub
        )
        SELECT $1, $2, $3, $4
        WHERE NOT EXISTS (SELECT 1 FROM deleted_account_subjects WHERE subject_hash = $5)
        RETURNING
          id,
          email,
          display_name,
          role,
          account_status,
          access_tier,
          cognito_sub,
          created_at
      `,
      [userId, email, displayName, cognitoSub, crypto.createHash("sha256").update(cognitoSub).digest("hex")]
    );

    if (!newUser.rows[0]) throw new Error("Account has been deleted");
    return newUser.rows[0];
  } finally {
    await pool.end();
  }
}

module.exports = {
  getOrCreateUser,
};