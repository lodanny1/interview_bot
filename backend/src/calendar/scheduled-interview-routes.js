// Manage Interview Calendar (Issue #43).
//
// Routes:
//   GET    /me/scheduled-interviews?from=<iso>&to=<iso>  -> { scheduledInterviews: [...] }
//   POST   /me/scheduled-interviews                      -> 201 { scheduledInterview }
//   PUT    /me/scheduled-interviews/:id                  -> { scheduledInterview }
//   DELETE /me/scheduled-interviews/:id                  -> 204
//
// Invalid input returns 400 { error, code: "invalid", fieldErrors }.
// Dependencies are injected so these routes can be tested without a database.

const express = require("express");

const { validateScheduledInterview } = require("./scheduled-interview-validation");

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toIso(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function toScheduledInterview(row) {
  return {
    id: row.id,
    targetJobId: row.target_job_id || null,
    jobTitle: row.job_title,
    company: row.company || null,
    interviewType: row.interview_type,
    difficulty: row.difficulty || null,
    scheduledAt: toIso(row.scheduled_at),
    durationMinutes: row.duration_minutes,
    notes: row.notes || null,
    checklist: Array.isArray(row.checklist) ? row.checklist : [],
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function parseRangeParam(value) {
  if (value === undefined) return { ok: true, value: null };
  if (typeof value !== "string") return { ok: false };
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return { ok: false };
  return { ok: true, value: date.toISOString() };
}

function createScheduledInterviewRouter({
  requireActiveUser,
  scheduledInterviewRepository,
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
    return res.status(404).json({ error: "Scheduled interview not found", code: "not_found" });
  }

  function invalid(res, fieldErrors) {
    return res.status(400).json({
      error: "Please fix the highlighted fields.",
      code: "invalid",
      fieldErrors,
    });
  }

  function failed(res, message) {
    return res.status(500).json({ error: message, code: "unavailable" });
  }

  router.get("/me/scheduled-interviews", async (req, res) => {
    const user = await authenticate(req, res);
    if (!user) return;

    const from = parseRangeParam(req.query.from);
    const to = parseRangeParam(req.query.to);
    if (!from.ok || !to.ok) {
      return invalid(res, { range: "from and to must be valid dates." });
    }

    try {
      const rows = await scheduledInterviewRepository.listScheduledInterviews(user.id, {
        from: from.value,
        to: to.value,
      });
      return res.status(200).json({ scheduledInterviews: rows.map(toScheduledInterview) });
    } catch (error) {
      logger.error("GET /me/scheduled-interviews failed:", error);
      return failed(res, "Unable to load scheduled interviews");
    }
  });

  router.post("/me/scheduled-interviews", async (req, res) => {
    const user = await authenticate(req, res);
    if (!user) return;

    const result = validateScheduledInterview(req.body);
    if (!result.ok) return invalid(res, result.fieldErrors);

    try {
      const row = await scheduledInterviewRepository.createScheduledInterview(
        user.id,
        result.value
      );
      return res.status(201).json({ scheduledInterview: toScheduledInterview(row) });
    } catch (error) {
      logger.error("POST /me/scheduled-interviews failed:", error);
      return failed(res, "Unable to save scheduled interview");
    }
  });

  router.put("/me/scheduled-interviews/:id", async (req, res) => {
    const user = await authenticate(req, res);
    if (!user) return;

    const { id } = req.params;
    if (!UUID_PATTERN.test(id)) return notFound(res);

    const result = validateScheduledInterview(req.body);
    if (!result.ok) return invalid(res, result.fieldErrors);

    try {
      const row = await scheduledInterviewRepository.updateScheduledInterview(
        user.id,
        id,
        result.value
      );
      if (!row) return notFound(res);
      return res.status(200).json({ scheduledInterview: toScheduledInterview(row) });
    } catch (error) {
      logger.error("PUT /me/scheduled-interviews/:id failed:", error);
      return failed(res, "Unable to update scheduled interview");
    }
  });

  router.delete("/me/scheduled-interviews/:id", async (req, res) => {
    const user = await authenticate(req, res);
    if (!user) return;

    const { id } = req.params;
    if (!UUID_PATTERN.test(id)) return notFound(res);

    try {
      const deleted = await scheduledInterviewRepository.deleteScheduledInterview(user.id, id);
      if (!deleted) return notFound(res);
      return res.status(204).end();
    } catch (error) {
      logger.error("DELETE /me/scheduled-interviews/:id failed:", error);
      return failed(res, "Unable to delete scheduled interview");
    }
  });

  return router;
}

module.exports = {
  createScheduledInterviewRouter,
  toScheduledInterview,
};
