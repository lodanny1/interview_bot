// Interview Readiness Summary (Issue #34).
//
// Routes:
//   GET /interviews/:id/readiness   readiness for the interview this practice
//                                   session is attached to, as of this session
//   PUT /interviews/:id/target-job  attach a finished session to a target job
//                                   ({ targetJobId }) or detach it ({ targetJobId: null })
//   GET /me/readiness               current readiness for each target job that
//                                   has an interview date or attached practice
//
// GET /interviews/:id/readiness -> { readiness: { sessionId, status, targetJob,
//   summary, computedAt, sessionFeedback } }. status is one of:
//   not_completed     the session is still active or paused
//   not_attached      the session isn't attached to a target job
//   pending_feedback  this session's feedback report isn't finished yet
//   no_scores         attached, but no practice session has a usable score yet
//   ready             summary holds the readiness result
//
// The summary for a ready session is stored with it (interview_readiness_summaries)
// and recalculated only when its inputs change.
//
// Dependencies are injected so these routes can be tested without a database.

const express = require("express");
const { allows } = require("../users/subscription-policy");

const { calculateReadiness } = require("./readiness-calculator");

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const UNFINISHED_STATUSES = new Set(["ACTIVE", "PAUSED"]);

// This session's report is still on its way, so readiness would change in a
// moment; wait instead of showing a result that leaves it out.
const FEEDBACK_IN_PROGRESS = new Set([null, "GENERATING"]);

const FEEDBACK_STATUS_NAMES = {
  GENERATING: "generating",
  READY: "ready",
  UNAVAILABLE: "unavailable",
  FAILED: "failed",
};

function toTargetJob(row) {
  if (!row) return null;

  return {
    id: row.id,
    jobTitle: row.job_title,
    company: row.company || null,
    interviewDate: row.interview_date || null,
  };
}

// JSONB doesn't keep key order, so compare objects with sorted keys.
function stableStringify(value) {
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(",")}]`;
  }

  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`)
      .join(",")}}`;
  }

  return JSON.stringify(value);
}

function compareInterviewDates(a, b) {
  // Dated interviews first, soonest first; undated last.
  if (a.interviewDate && b.interviewDate) {
    return a.interviewDate.localeCompare(b.interviewDate);
  }
  if (a.interviewDate) return -1;
  if (b.interviewDate) return 1;
  return a.jobTitle.localeCompare(b.jobTitle);
}

function createReadinessRouter({
  requireActiveUser,
  repository,
  getTargetJobById,
  listTargetJobs,
  logger = console,
}) {
  const router = express.Router();

  async function authenticate(req, res) {
    const auth = await requireActiveUser(req);

    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return null;
    }

    return auth.user;
  }

  function notFound(res) {
    return res.status(404).json({
      error: "Interview session not found",
      code: "not_found",
    });
  }

  function response(sessionId, status, extra = {}) {
    return {
      sessionId,
      status,
      targetJob: null,
      summary: null,
      computedAt: null,
      sessionFeedback: null,
      ...extra,
    };
  }

  // Returns the stored snapshot when it still matches the calculation, or
  // stores the new one.
  async function storedSummary(userId, sessionId, targetJobId, summary) {
    const existing = await repository.getReadinessSnapshot(userId, sessionId);

    if (
      existing &&
      existing.target_job_id === targetJobId &&
      stableStringify(existing.summary) === stableStringify(summary)
    ) {
      return existing;
    }

    return repository.saveReadinessSnapshot({
      userId,
      sessionId,
      targetJobId,
      summary,
    });
  }

  router.get("/interviews/:id/readiness", async (req, res) => {
    const user = await authenticate(req, res);
    if (!user) return;

    const sessionId = req.params.id;
    if (!UUID_PATTERN.test(sessionId)) return notFound(res);

    try {
      const session = await repository.getSessionAttachment(user.id, sessionId);
      if (!session) return notFound(res);

      if (UNFINISHED_STATUSES.has(session.status)) {
        return res.status(200).json({ readiness: response(sessionId, "not_completed") });
      }

      const sessionFeedback = session.feedbackStatus
        ? FEEDBACK_STATUS_NAMES[session.feedbackStatus] || "failed"
        : "not_generated";

      if (!session.targetJobId) {
        return res
          .status(200)
          .json({ readiness: response(sessionId, "not_attached", { sessionFeedback }) });
      }

      const targetJobRow = await getTargetJobById(user.id, session.targetJobId);

      // The column is set to NULL when a target job is deleted, so this only
      // happens in a race with that delete.
      if (!targetJobRow) {
        return res
          .status(200)
          .json({ readiness: response(sessionId, "not_attached", { sessionFeedback }) });
      }

      const targetJob = toTargetJob(targetJobRow);

      if (FEEDBACK_IN_PROGRESS.has(session.feedbackStatus)) {
        return res.status(200).json({
          readiness: response(sessionId, "pending_feedback", { targetJob, sessionFeedback }),
        });
      }

      const sessions = await repository.listSessionsForTargetJob(user.id, targetJob.id);
      const summary = calculateReadiness(sessions, { asOfSessionId: sessionId });

      if (summary.status !== "ready") {
        return res.status(200).json({
          readiness: response(sessionId, "no_scores", { targetJob, summary, sessionFeedback }),
        });
      }

      const saved = await storedSummary(user.id, sessionId, targetJob.id, summary);

      return res.status(200).json({
        readiness: response(sessionId, "ready", {
          targetJob,
          summary: saved?.summary || summary,
          computedAt: saved?.computed_at || null,
          sessionFeedback,
        }),
      });
    } catch (error) {
      logger.error("GET /interviews/:id/readiness failed:", error);

      return res.status(500).json({
        error: "Unable to load interview readiness",
        code: "unavailable",
      });
    }
  });

  router.put("/interviews/:id/target-job", async (req, res) => {
    const user = await authenticate(req, res);
    if (!user) return;

    const sessionId = req.params.id;
    if (!UUID_PATTERN.test(sessionId)) return notFound(res);

    // targetJobId must be sent: a target job id to attach, or null to detach.
    // A missing field is rejected so a malformed request can't detach.
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const raw = body.targetJobId;
    const detach = raw === null;
    const targetJobId = typeof raw === "string" ? raw.trim() : "";

    if (!detach && !UUID_PATTERN.test(targetJobId)) {
      return res.status(400).json({ error: "Invalid target job", code: "invalid" });
    }

    try {
      const session = await repository.getSessionAttachment(user.id, sessionId);
      if (!session) return notFound(res);

      if (UNFINISHED_STATUSES.has(session.status)) {
        return res.status(409).json({
          error: "Finish the interview before attaching it to an interview date",
          code: "not_completed",
        });
      }

      if (!detach && !(await getTargetJobById(user.id, targetJobId))) {
        return res.status(404).json({
          error: "Target job not found",
          code: "target_job_not_found",
        });
      }

      const updated = await repository.setSessionTargetJob({
        userId: user.id,
        sessionId,
        targetJobId: detach ? null : targetJobId,
      });

      // The checks above passed, so this is a race with a delete or a status
      // change; report it as not found rather than guessing.
      if (!updated) return notFound(res);

      return res.status(200).json({
        session: { id: updated.id, targetJobId: updated.targetJobId },
      });
    } catch (error) {
      logger.error("PUT /interviews/:id/target-job failed:", error);

      return res.status(500).json({
        error: "Unable to attach this interview",
        code: "unavailable",
      });
    }
  });

  router.get("/me/readiness", async (req, res) => {
    const user = await authenticate(req, res);
    if (!user) return;

    try {
      const [targetJobRows, sessions] = await Promise.all([
        listTargetJobs(user.id),
        repository.listAttachedSessions(user.id),
      ]);

      const byJob = new Map();

      for (const session of sessions) {
        const list = byJob.get(session.targetJobId) || [];
        list.push(session);
        byJob.set(session.targetJobId, list);
      }

      const readiness = (Array.isArray(targetJobRows) ? targetJobRows : [])
        .map(toTargetJob)
        .filter((job) => job && (job.interviewDate || byJob.has(job.id)))
        .sort(compareInterviewDates)
        .map((targetJob) => ({
          targetJob,
          summary: calculateReadiness(byJob.get(targetJob.id) || []),
        }));

      return res.status(200).json({ readiness });
    } catch (error) {
      logger.error("GET /me/readiness failed:", error);

      return res.status(500).json({
        error: "Unable to load interview readiness",
        code: "unavailable",
      });
    }
  });

  router.get("/me/progress", async (req, res) => {
    const user = await authenticate(req, res);
    if (!user) return;
    try {
      const [jobs, sessions] = await Promise.all([
        listTargetJobs(user.id), repository.listProgressSessions(user.id),
      ]);
      const targets = jobs.map(toTargetJob).sort(compareInterviewDates);
      const groups = [...targets, { id: null, jobTitle: "General practice", company: null, interviewDate: null }];
      const { buildVisualFeedback } = require("../feedback/visual-feedback");
      const progress = groups.map(target => {
        const related = sessions.filter(s => s.targetJobId === target.id);
        return {
          target,
          summary: calculateReadiness(related),
          sessions: related.map(session => {
            const visual = session.mode === "avatar" ? buildVisualFeedback(session.answers) : null;
            const report = session.feedbackStatus === "READY" ? session.report : null;
            return {
              id: session.id, title: session.title, mode: session.mode,
              status: session.status, completedAt: session.completedAt || session.startedAt,
              feedbackStatus: session.feedbackStatus,
              report: report ? { overallScore: report.overallScore, summary: report.summary,
                categories: report.categories, strengths: report.strengths,
                improvements: report.improvements, fillerMetrics: allows(user.access_tier, "PRO") ? report.fillerMetrics : null } : null,
              fillerMetrics: allows(user.access_tier, "PRO") ? session.presentationFillerMetrics || report?.fillerMetrics || null : null,
              // Word timings are used only by the server-rendered progress page.
              answers: allows(user.access_tier, "PRO") ? session.answers.map(({ words }) => ({ role: "candidate", words })) : [],
              gaze: allows(user.access_tier, "PRO") && visual?.status === "ready" ? visual.cameraFacingPercentage : null,
            };
          }),
        };
      });
      res.set("Cache-Control", "private, no-store");
      return res.json({ progress });
    } catch (error) {
      logger.error("GET /me/progress failed:", error);
      return res.status(500).json({ error: "Unable to load interview progress" });
    }
  });

  return router;
}

module.exports = {
  createReadinessRouter,
  stableStringify,
};
