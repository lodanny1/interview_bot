require("dotenv").config();

const { createPool } = require("./db/postgres");
const express = require("express");

const { verifyIdToken } = require("./auth/verify-id-token");
const { getOrCreateUser } = require("./users/user-repository");
const {
  getUserProfile,
  upsertUserProfile,
} = require("./users/user-profile-repository");
const {
  validateUserSetup,
  isSetupComplete,
} = require("./users/user-setup");
const {
  validateSetupTargetJob,
  saveSetupTargetJob,
} = require("./users/setup-target-job");
const { requireActiveUser } = require("./auth/require-active-user");
const {
  validateTargetJob,
} = require("./target-jobs/target-job-validation");
const {
  getTargetJob,
  getTargetJobById,
  listTargetJobs,
  createTargetJob,
  updateTargetJobById,
  deleteTargetJobById,
  upsertTargetJob,
  deleteTargetJob,
} = require("./target-jobs/target-job-repository");
const { createResumeRouter } = require("./resumes/resume-routes");
const resumeRepository = require("./resumes/resume-repository");
const resumeStorage = require("./resumes/resume-storage");
const resumeExtractionService = require("./resumes/resume-extraction-service");
const { createResumeReviewRouter } = require("./resumes/resume-review-routes");
const resumeReviewRepository = require("./resumes/resume-review-repository");
const { createKnowledgeRouter } = require("./knowledge/knowledge-routes");

const { createInterviewRouter } = require("./interview/interview-routes");
const interviewAudioStorage = require("./interview/interview-audio-storage");
const interviewRepository = require("./interview/interview-repository");
const interviewAiService = require("./interview/interview-ai-service");
const interviewResumeContextService = require("./interview/resume-context-service");
const interviewKnowledge = require("./interview/interview-knowledge");
const { createTranscriptionRouter } = require("./transcription/transcription-routes");
const { createTranscribePresigner } = require("./transcription/transcribe-presigner");
const { createFeedbackReportRouter } = require("./feedback/feedback-report-routes");
const feedbackReportRepository = require("./feedback/feedback-report-repository");
const { createFeedbackReportService } = require("./feedback/feedback-report-service");
const { createReadinessRouter } = require("./readiness/readiness-routes");
const readinessRepository = require("./readiness/readiness-repository");
const { createScheduledInterviewRouter } = require("./calendar/scheduled-interview-routes");
const scheduledInterviewRepository = require("./calendar/scheduled-interview-repository");

const { createAccountRouter } = require("./users/account-routes");
const { updateSubscription, createDeleteAccount } = require("./users/account-service");

const app = express();
app.disable("x-powered-by");

const PORT = process.env.PORT || 4000;

app.use(express.json());
app.use(createAccountRouter({ requireActiveUser, verifyIdToken, updateSubscription, deleteAccount: createDeleteAccount() }));

app.get("/health", (req, res) => {
  res.json({
    status: "ok",
    service: "interview-bot-backend",
  });
});

app.patch("/me/profile", async (req, res) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader?.startsWith("Bearer ")) {
      return res.status(401).json({
        error: "Missing authentication token",
      });
    }

    const idToken = authHeader.slice("Bearer ".length);

    const payload = await verifyIdToken(idToken);

    const user = await getOrCreateUser({
      cognitoSub: payload.sub,
      email: payload.email,
      displayName: payload.name || payload.email,
    });

    if (user.account_status !== "ACTIVE") {
      return res.status(403).json({
        error: "Account is disabled",
      });
    }

    const {
      fullName,
      role,
    } = req.body;

    if (
      typeof fullName !== "string" ||
      !fullName.trim()
    ) {
      return res.status(400).json({
        error: "Full name is required",
      });
    }

    if (typeof role !== "string") {
      return res.status(400).json({
        error: "Role must be a string",
      });
    }

    const existingProfile =
      await getUserProfile(user.id);

    const pool = await createPool();

    try {
      await pool.query(
        `
        UPDATE public.users
        SET display_name = $1
        WHERE id = $2
        `,
        [fullName.trim(), user.id]
      );
    } finally {
      await pool.end();
    }

    const profile = await upsertUserProfile({
      userId: user.id,
      targetRole: role.trim() || null,

      targetCompany:
        existingProfile?.target_company ?? null,

      experienceLevel:
        existingProfile?.experience_level ?? null,

      focusAreas:
        existingProfile?.focus_areas ?? null,

      bio:
        existingProfile?.bio ?? null,
    });

    return res.json({
      user: {
        ...user,
        display_name: fullName.trim(),
      },
      profile,
    });
  } catch (error) {
    console.error("PATCH /me/profile failed:", error);

    return res.status(500).json({
      error: "Unable to update profile",
    });
  }
});

app.get("/me", async (req, res) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        error: "Missing or invalid Authorization header",
      });
    }

    const token = authHeader.substring("Bearer ".length);

    const payload = await verifyIdToken(token);

    const user = await getOrCreateUser({
      cognitoSub: payload.sub,
      email: payload.email,
      displayName: payload.name || payload.email,
    });

    if (user.account_status !== "ACTIVE") {
      return res.status(403).json({
        error: "Account is not active",
      });
    }

    const profile = await getUserProfile(user.id);

    return res.status(200).json({
      user,
      profile,
      setupCompleted: isSetupComplete(profile),
    });
  } catch (error) {
    console.error("GET /me failed:", error);

    return res.status(401).json({
      error: "Authentication failed",
    });
  }
});

// Complete User Setup (Issue #05). Saves the personalization fields from the
// setup page. Required: targetRole, focusAreas.
app.put("/me/setup", async (req, res) => {
  let user;

  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        error: "Missing or invalid Authorization header",
      });
    }

    const token = authHeader.substring("Bearer ".length);
    const payload = await verifyIdToken(token);

    user = await getOrCreateUser({
      cognitoSub: payload.sub,
      email: payload.email,
      displayName: payload.name || payload.email,
    });
  } catch (error) {
    console.error("PUT /me/setup auth failed:", error);

    return res.status(401).json({
      error: "Authentication failed",
    });
  }

  if (user.account_status !== "ACTIVE") {
    return res.status(403).json({
      error: "Account is disabled",
    });
  }

  const validation = validateUserSetup(req.body);
  // The optional job description makes the setup's role and company a target job.
  const jobValidation = validateSetupTargetJob(req.body);

  if (!validation.ok || !jobValidation.ok) {
    return res.status(400).json({
      error: "Some setup information is missing or invalid",
      fieldErrors: {
        ...(validation.ok ? {} : validation.fieldErrors),
        ...(jobValidation.ok ? {} : jobValidation.fieldErrors),
      },
    });
  }

  let profile;

  try {
    // The setup page no longer asks for experience level, so keep any value
    // already saved instead of clearing it.
    const existingProfile = await getUserProfile(user.id);

    profile = await upsertUserProfile({
      userId: user.id,
      experienceLevel: existingProfile?.experience_level ?? null,
      ...validation.data,
    });
  } catch (error) {
    console.error("PUT /me/setup failed:", error);

    return res.status(500).json({
      error: "Unable to save setup information",
    });
  }

  try {
    // Saved to target_jobs, so it appears on the Target Jobs page.
    const targetJob = jobValidation.job
      ? await saveSetupTargetJob({
          userId: user.id,
          job: jobValidation.job,
          repository: { listTargetJobs, createTargetJob, updateTargetJobById },
        })
      : null;

    return res.status(200).json({
      profile,
      targetJob,
      setupCompleted: isSetupComplete(profile),
    });
  } catch (error) {
    // The profile is saved; only the target job failed. Retrying setup saves
    // it again without making a duplicate.
    console.error("PUT /me/setup target job failed:", error);

    return res.status(500).json({
      error: "Unable to save target job",
    });
  }
});

// Multiple Target Jobs
app.get("/me/target-jobs", async (req, res) => {
  const auth = await requireActiveUser(req);

  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error });
  }

  try {
    const targetJobs = await listTargetJobs(auth.user.id);
    return res.status(200).json({ targetJobs });
  } catch (error) {
    console.error("GET /me/target-jobs failed:", error);
    return res.status(500).json({
      error: "Unable to load target jobs",
    });
  }
});

app.post("/me/target-jobs", async (req, res) => {
  const auth = await requireActiveUser(req);

  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error });
  }

  const validation = validateTargetJob(req.body);

  if (!validation.ok) {
    return res.status(400).json({
      error: "Some target job information is missing or invalid",
      fieldErrors: validation.fieldErrors,
    });
  }

  try {
    const targetJob = await createTargetJob({
      userId: auth.user.id,
      ...validation.data,
    });

    return res.status(201).json({ targetJob });
  } catch (error) {
    console.error("POST /me/target-jobs failed:", error);
    return res.status(500).json({
      error: "Unable to save target job",
    });
  }
});

app.put("/me/target-jobs/:targetJobId", async (req, res) => {
  const auth = await requireActiveUser(req);
  if (!auth.ok) return res.status(auth.status).json({ error: auth.error });
  const validation = validateTargetJob(req.body);
  if (!validation.ok) return res.status(400).json({
    error: "Some target job information is missing or invalid",
    fieldErrors: validation.fieldErrors,
  });
  try {
    const targetJob = await updateTargetJobById({
      userId: auth.user.id,
      targetJobId: req.params.targetJobId,
      ...validation.data,
    });
    if (!targetJob) return res.status(404).json({ error: "Target job not found" });
    return res.status(200).json({ targetJob });
  } catch (error) {
    if (error.code === "22P02") return res.status(400).json({ error: "Invalid target job id" });
    console.error("PUT /me/target-jobs/:targetJobId failed:", error);
    return res.status(500).json({ error: "Unable to update target job" });
  }
});

app.delete("/me/target-jobs/:targetJobId", async (req, res) => {
  const auth = await requireActiveUser(req);

  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error });
  }

  try {
    const deleted = await deleteTargetJobById(
      auth.user.id,
      req.params.targetJobId
    );

    if (!deleted) {
      return res.status(404).json({
        error: "Target job not found",
      });
    }

    return res.status(204).end();
  } catch (error) {
    console.error("DELETE /me/target-jobs/:targetJobId failed:", error);
    return res.status(500).json({
      error: "Unable to remove target job",
    });
  }
});

// Add Target Job Description (Issue #09). One target job per user.
app.get("/me/target-job", async (req, res) => {
  const auth = await requireActiveUser(req);

  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error });
  }

  try {
    const targetJob = await getTargetJob(auth.user.id);

    return res.status(200).json({ targetJob });
  } catch (error) {
    console.error("GET /me/target-job failed:", error);

    return res.status(500).json({
      error: "Unable to load target job",
    });
  }
});

app.put("/me/target-job", async (req, res) => {
  const auth = await requireActiveUser(req);

  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error });
  }

  const validation = validateTargetJob(req.body);

  if (!validation.ok) {
    return res.status(400).json({
      error: "Some target job information is missing or invalid",
      fieldErrors: validation.fieldErrors,
    });
  }

  try {
    const targetJob = await upsertTargetJob({
      userId: auth.user.id,
      ...validation.data,
    });

    return res.status(200).json({ targetJob });
  } catch (error) {
    console.error("PUT /me/target-job failed:", error);

    return res.status(500).json({
      error: "Unable to save target job",
    });
  }
});

app.delete("/me/target-job", async (req, res) => {
  const auth = await requireActiveUser(req);

  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error });
  }

  try {
    await deleteTargetJob(auth.user.id);

    return res.status(204).end();
  } catch (error) {
    console.error("DELETE /me/target-job failed:", error);

    return res.status(500).json({
      error: "Unable to remove target job",
    });
  }
});

// Upload Resume (Issue #06). Routes are in resumes/resume-routes.js.
app.use(
  createResumeRouter({
    requireActiveUser,
    repository: resumeRepository,
    storage: resumeStorage,
    extractionService: resumeExtractionService,
  })
);

// Review Resume Information (Issue #08). Routes are in resumes/resume-review-routes.js.
app.use(
  createResumeReviewRouter({
    requireActiveUser,
    repository: resumeReviewRepository,
  })
);

// Role & Company Knowledge Retrieval (Issue #16). Interview insights for the
// saved target job; routes are in knowledge/knowledge-routes.js.
app.use(
  createKnowledgeRouter({
    requireActiveUser,
    getTargetJob,
    getTargetJobById,
  })
);

app.use(
  createInterviewRouter({
    requireActiveUser,
    repository: { ...interviewRepository, createInterviewSession: input => interviewRepository.createInterviewSession({ ...input, enforceSubscription: true }) },
    aiService: interviewAiService,
    resumeContextService: interviewResumeContextService,
    audioStorage: interviewAudioStorage,
    // Role & Company Knowledge Retrieval (Issue #16).
    getTargetJob,
    getTargetJobById,
    knowledgeService: interviewKnowledge,
  })
);

// Speech-to-text for spoken answers (Issue #25 follow-up): signed Amazon
// Transcribe streaming URLs. Routes are in transcription/transcription-routes.js.
app.use(
  createTranscriptionRouter({
    requireActiveUser,
    repository: interviewRepository,
    presigner: createTranscribePresigner(),
  })
);

// Generate Feedback Report (Issue #30).
app.use(
  createFeedbackReportRouter({
    requireActiveUser,
    interviewRepository,
    feedbackRepository: feedbackReportRepository,
    feedbackService: createFeedbackReportService(),
  })
);

// Interview Readiness Summary (Issue #34). Routes are in readiness/readiness-routes.js.
app.use(
  createReadinessRouter({
    requireActiveUser,
    repository: readinessRepository,
    getTargetJobById,
    listTargetJobs,
  })
);

// Manage Interview Calendar (Issue #43).
app.use(
  createScheduledInterviewRouter({
    requireActiveUser,
    scheduledInterviewRepository,
  })
);

app.post("/auth/sync-user", async (req, res) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        error: "Missing or invalid Authorization header",
      });
    }

    const token = authHeader.substring("Bearer ".length);

    const payload = await verifyIdToken(token);

    const user = await getOrCreateUser({
      cognitoSub: payload.sub,
      email: payload.email,
      displayName: payload.name || payload.email,
  });

  if (user.account_status !== "ACTIVE") {
    return res.status(403).json({
      error: "Account is disabled",
    });
  }

  let profile = await getUserProfile(user.id);

    if (req.body?.targetRole) {
      profile = await upsertUserProfile({
        userId: user.id,
        targetRole: req.body.targetRole,
        targetCompany: profile?.target_company ?? null,
        experienceLevel: profile?.experience_level ?? null,
        focusAreas: profile?.focus_areas ?? null,
        bio: profile?.bio ?? null,
      });
    }

    return res.status(200).json({
      user,
      profile,
    });
  } catch (error) {
    console.error("sync-user failed:", error);

    return res.status(401).json({
      error: "Authentication failed",
    });
  }
});

app.get("/admin/users", async (req, res) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        error: "Missing or invalid Authorization header",
      });
    }

    const token = authHeader.substring("Bearer ".length);
    const payload = await verifyIdToken(token);

    const currentUser = await getOrCreateUser({
      cognitoSub: payload.sub,
      email: payload.email,
      displayName: payload.name || payload.email,
    });

    if (currentUser.role !== "ADMIN") {
      return res.status(403).json({
        error: "Administrator access required",
      });
    }

    const pool = await createPool();

    try {
      const result = await pool.query(`
        SELECT
          id,
          email,
          display_name,
          role,
          account_status,
          access_tier,
          created_at
        FROM users
        ORDER BY created_at DESC
      `);

      return res.status(200).json({
        users: result.rows,
      });
    } finally {
      await pool.end();
    }
  } catch (error) {
    console.error("GET /admin/users failed:", error);

    return res.status(401).json({
      error: "Authentication failed",
    });
  }
});

app.patch("/admin/users/:id/status", async (req, res) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        error: "Missing or invalid Authorization header",
      });
    }

    const token = authHeader.substring("Bearer ".length);
    const payload = await verifyIdToken(token);

    const currentUser = await getOrCreateUser({
      cognitoSub: payload.sub,
      email: payload.email,
      displayName: payload.name || payload.email,
    });

    if (currentUser.role !== "ADMIN") {
      return res.status(403).json({
        error: "Administrator access required",
      });
    }

    const { status } = req.body;

    if (!["ACTIVE", "DISABLED"].includes(status)) {
      return res.status(400).json({
        error: "Status must be ACTIVE or DISABLED",
      });
    }

    if (currentUser.id === req.params.id && status === "DISABLED") {
      return res.status(400).json({
        error: "Administrators cannot disable their own account",
      });
    }

    const pool = await createPool();

    try {
      const result = await pool.query(
        `
          UPDATE users
          SET account_status = $1
          WHERE id = $2
          RETURNING
            id,
            email,
            display_name,
            role,
            account_status,
            access_tier,
            created_at
        `,
        [status, req.params.id]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          error: "User not found",
        });
      }

      return res.status(200).json({
        user: result.rows[0],
      });
    } finally {
      await pool.end();
    }
  } catch (error) {
    console.error("PATCH /admin/users/:id/status failed:", error);

    return res.status(500).json({
      error: "Unable to update account status",
    });
  }
});

app.patch("/admin/users/:id/tier", async (req, res) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        error: "Missing or invalid Authorization header",
      });
    }

    const token = authHeader.substring("Bearer ".length);
    const payload = await verifyIdToken(token);

    const currentUser = await getOrCreateUser({
      cognitoSub: payload.sub,
      email: payload.email,
      displayName: payload.name || payload.email,
    });

    if (currentUser.role !== "ADMIN" || currentUser.account_status !== "ACTIVE") {
      return res.status(403).json({
        error: "Administrator access required",
      });
    }

    const { tier } = req.body;

    if (!["BASIC", "STANDARD", "PRO", "PREMIUM"].includes(tier)) {
      return res.status(400).json({
        error: "Tier must be BASIC, STANDARD or PRO",
      });
    }

    const pool = await createPool();

    try {
      const result = await pool.query(
        `
          UPDATE users
          SET access_tier = $1
          WHERE id = $2
          RETURNING
            id,
            email,
            display_name,
            role,
            account_status,
            access_tier,
            created_at
        `,
        [tier === "PRO" ? "PREMIUM" : tier, req.params.id]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          error: "User not found",
        });
      }

      return res.status(200).json({
        user: result.rows[0],
      });
    } finally {
      await pool.end();
    }
  } catch (error) {
    console.error("PATCH /admin/users/:id/tier failed:", error);

    return res.status(500).json({
      error: "Unable to update access tier",
    });
  }
});

app.listen(PORT, () => {
  console.log(`Backend listening on http://localhost:${PORT}`);
});