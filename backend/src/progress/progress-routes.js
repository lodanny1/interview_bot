// Performance Progress Tracking (Issue #36).
//
// Routes:
//   GET /progress  -> the signed-in user's performance across completed interviews
//
// Response: { progress } (see progress-service.js for its shape and statuses).
// Read-only: it never calls the AI or creates reports, so it is safe to load
// as often as the page needs.
//
// Dependencies are injected so the route can be tested without a database.

const express = require("express");

const { buildPerformanceProgress } = require("./progress-service");

function createProgressRouter({
  requireActiveUser,
  progressRepository,
  logger = console,
  now = () => new Date(),
}) {
  const router = express.Router();

  router.get("/progress", async (req, res) => {
    const auth = await requireActiveUser(req);

    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }

    res.set("Cache-Control", "private, no-store");

    try {
      const rows = await progressRepository.listCompletedInterviewsWithScores(auth.user.id);
      const progress = buildPerformanceProgress(rows, { now: now() });

      return res.status(200).json({ progress });
    } catch (error) {
      logger.error("GET /progress failed:", error);

      return res.status(500).json({
        error: "Unable to load performance progress",
        code: "unavailable",
      });
    }
  });

  return router;
}

module.exports = {
  createProgressRouter,
};
