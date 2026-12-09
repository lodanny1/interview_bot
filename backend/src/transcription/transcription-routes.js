// Speech-to-text for spoken answers (Issue #25 follow-up).
//
//   POST /interviews/:id/transcription
//     Returns a signed Amazon Transcribe streaming URL for the user's own
//     ACTIVE interview: { url, expiresAt, languageCode, mediaEncoding,
//     sampleRate }. The browser opens the WebSocket itself; no audio passes
//     through this server and none is stored. The transcript is saved later
//     as a normal answer through POST /interviews/:id/messages.

const express = require("express");

function createTranscriptionRouter({
  requireActiveUser,
  repository,
  presigner,
  logger = console,
}) {
  const router = express.Router();

  router.post("/interviews/:id/transcription", async (req, res) => {
    const auth = await requireActiveUser(req);

    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }

    let session;

    try {
      session = await repository.getInterviewSession(
        auth.user.id,
        req.params.id,
      );
    } catch (error) {
      logger.error("Transcription session lookup failed:", error);
      return res
        .status(500)
        .json({ error: "Unable to load interview session" });
    }

    if (!session) {
      return res.status(404).json({ error: "Interview session not found" });
    }

    if (session.mode === "text") return res.status(403).json({ error: "Speech-to-text requires a voice or video interview" });

    // Paused and finished interviews don't take answers, so they get no URL.
    if (session.status !== "ACTIVE") {
      return res
        .status(409)
        .json({ error: "Interview session is not active" });
    }

    try {
      const stream = await presigner.createStreamUrl();

      res.set("Cache-Control", "no-store");
      return res.json(stream);
    } catch (error) {
      logger.error("Transcribe URL signing failed:", error);
      return res
        .status(503)
        .json({ error: "Speech-to-text is unavailable right now" });
    }
  });

  return router;
}

module.exports = { createTranscriptionRouter };
