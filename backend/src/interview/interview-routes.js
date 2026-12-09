const { codingEligible, codingState, CODING_PREFIX, SUBMISSION_PREFIX, enforceInterviewAction, explicitExit, candidateGreetingName, introductionMessage } = require("./interview-actions");
const {
  synthesizeInterviewerSpeech,
} = require("./interview-polly-service");

const express = require("express");
const { enforceMode, filterMessages } = require("../users/subscription-policy");
const crypto = require("crypto");
const { sanitizeWords } = require("./word-timing");
const { sanitizeVisualMetrics } = require("./visual-metrics");

function createInterviewRouter({
  requireActiveUser,
  repository,
  aiService,
  audioStorage,
  resumeContextService = null,
  getTargetJob = null,
  getTargetJobById = null,
  knowledgeService = null,
  logger = console,
}) {
  const router = express.Router();

  function toMessageResponse(message) {
    return {
      id: message.id,
      role: message.role,
      content: message.content,
      timestamp: message.created_at,
      // Word timing for spoken answers (#23). Omitted when there is none.
      ...(message.words ? { words: message.words } : {}),
      ...(message.visual_metrics
        ? { visualMetrics: message.visual_metrics }
        : {}),
    };
  }

  function toSessionResponse(session, messages = []) {
    return {
      id: session.id,
      title: session.title,
      mode: session.mode,
      status: session.status,
      startedAt: session.started_at,
      pausedAt: session.paused_at,
      remainingSeconds: session.remaining_seconds,
      endsAt: session.ends_at,
      durationMinutes: session.duration_minutes,
      completionReason: session.completion_reason,
      messages: messages.map(toMessageResponse),
    };
  }

  function validateStartInterview(body) {
    const fieldErrors = {};

    const goal =
      typeof body?.goal === "string"
        ? body.goal.trim()
        : "";

    const title =
      typeof body?.title === "string"
        ? body.title.trim()
        : "";

    const focusArea =
      typeof body?.focusArea === "string"
        ? body.focusArea.trim()
        : "";

    const mode =
      typeof body?.mode === "string"
        ? body.mode.trim()
        : "";

    if (!["general", "specific"].includes(goal)) {
      fieldErrors.goal = "Choose a practice goal.";
    }

    if (!title) {
      fieldErrors.title = "Enter an interview name.";
    } else if (title.length > 100) {
      fieldErrors.title =
        "Keep the name under 100 characters.";
    }

    if (!focusArea) {
      fieldErrors.focusArea =
        "Choose a focus area.";
    }

    if (!["text", "voice", "avatar"].includes(mode)) {
      fieldErrors.mode =
        "Choose a simulation mode.";
    }

    const jobDescription =
      typeof body?.jobDescription === "string"
        ? body.jobDescription.trim()
        : "";

    // Long text boxes share one 10,000-character limit across the app.
    if (jobDescription.length > 10000) {
      fieldErrors.jobDescription =
        "Keep the job description under 10,000 characters.";
    }

    if (Object.keys(fieldErrors).length > 0) {
      return {
        ok: false,
        fieldErrors,
      };
    }

    return {
      ok: true,
      data: {
        goal,
        title,
        focusArea,
        mode,
        industry:
          typeof body?.industry === "string" &&
          body.industry.trim()
            ? body.industry.trim()
            : null,
        roleLevel:
          typeof body?.roleLevel === "string" &&
          body.roleLevel.trim()
            ? body.roleLevel.trim()
            : null,
        experienceLevel:
          typeof body?.experienceLevel === "string" &&
          body.experienceLevel.trim()
            ? body.experienceLevel.trim()
            : null,
        jobDescription:
          jobDescription || null,
        resumeId:
          typeof body?.resumeId === "string" &&
          body.resumeId.trim()
            ? body.resumeId.trim()
            : null,
        targetJobId:
          typeof body?.targetJobId === "string" &&
          body.targetJobId.trim()
            ? body.targetJobId.trim()
            : null,
      },
    };
  }

  // The prompt inputs used before Issue #16: the role level as the role and
  // no company.
  function basicPromptInput({ roleLevel, focusArea }) {
    return {
      role: roleLevel,
      company: null,
      interviewType: focusArea,
    };
  }

  // Role & Company Knowledge Retrieval (Issue #16). With knowledgeService,
  // the interview uses the saved target job's title and company plus the
  // matching interview notes. The result is stored on the session so every
  // later question uses the same notes. Returns null without knowledgeService.
  async function prepareKnowledge(userId, setup) {
    if (!knowledgeService) {
      return null;
    }

    // "general" practice ignores the target job, so it isn't loaded.
    let targetJob = null;

    if (setup.goal === "specific") {
      if (setup.targetJobId && getTargetJobById) {
        targetJob = await getTargetJobById(
          userId,
          setup.targetJobId
        );

        if (!targetJob) {
          const error = new Error("Target job not found");
          error.code = "TARGET_JOB_NOT_FOUND";
          throw error;
        }
      } else if (getTargetJob) {
        targetJob = await getTargetJob(userId);
      }
    }

    const prepared =
      knowledgeService.prepareInterviewKnowledge({
        // A saved target job is authoritative; don't let stale form text
        // override its latest description during interview creation.
        setup: setup.targetJobId ? { ...setup, jobDescription: null } : setup,
        targetJob,
      });

    return {
      promptInput: {
        ...prepared.promptInput,
        // Without a job title, keep the role level as before.
        role:
          prepared.promptInput.role ||
          setup.roleLevel,
      },
      knowledgeSummary:
        knowledgeService.knowledgeSummary(
          prepared.knowledge
        ),
      // Interview Readiness Summary (Issue #34): a target job the user picked
      // in setup attaches this practice to that job's interview. Only a job
      // that was loaded for this user is used, never the id from the request.
      targetJobId:
        setup.goal === "specific" &&
        setup.targetJobId &&
        targetJob &&
        targetJob.id === setup.targetJobId
          ? targetJob.id
          : null,
    };
  }

  // The prompt input stored when the session started, or the basic one for
  // sessions started before prompt_input existed.
  function promptInputFor(session) {
    if (
      session.prompt_input &&
      typeof session.prompt_input === "object"
    ) {
      return session.prompt_input;
    }

    return basicPromptInput({
      roleLevel: session.role_level,
      focusArea: session.focus_area,
    });
  }

  // A closing needs no notes, only the same role, company and type.
  function closingInputFor(session) {
    const {
      role,
      company,
      interviewType,
    } = promptInputFor(session);

    return {
      role,
      company,
      interviewType,
    };
  }

  router.get("/interviews", async (req, res) => {
    const auth = await requireActiveUser(req);

    if (!auth.ok) {
      return res
        .status(auth.status)
        .json({ error: auth.error });
    }

    try {
      const sessions =
        await repository.listInterviewSessions(
          auth.user.id
        );

      return res.status(200).json({
        sessions: sessions.map((session) => ({
          id: session.id,
          title: session.title,
          mode: session.mode,
          industry: session.industry,
          role: session.role_level,
          status: session.status,
          durationMinutes:
            session.duration_minutes,
          startedAt: session.started_at,
          completedAt:
            session.completed_at,
          completionReason:
            session.completion_reason,
        })),
      });
    } catch (error) {
      logger.error(
        "GET /interviews failed:",
        error
      );

      return res.status(500).json({
        error:
          "Unable to load interview history",
      });
    }
  });

  router.post("/interviews", async (req, res) => {
    const auth = await requireActiveUser(req);

    if (!auth.ok) {
      return res
        .status(auth.status)
        .json({ error: auth.error });
    }

    const validation =
      validateStartInterview(req.body);

    if (!validation.ok) {
      return res.status(400).json({
        error:
          "Some interview information is missing or invalid",
        fieldErrors: validation.fieldErrors,
      });
    }

    let session;

    try {
      enforceMode(auth.user.access_tier, validation.data.mode);
      const knowledge = await prepareKnowledge(
        auth.user.id,
        validation.data
      );

      const promptInput = knowledge
        ? knowledge.promptInput
        : basicPromptInput(validation.data);

      session =
        await repository.createInterviewSession({
          userId: auth.user.id,
          ...validation.data,
          ...(knowledge && {
            promptInput: knowledge.promptInput,
            knowledgeSummary:
              knowledge.knowledgeSummary,
          }),
          // Replaces the unchecked targetJobId from the request (Issue #34).
          targetJobId: knowledge?.targetJobId ?? null,
        });

      const openingPrompt = { ...promptInput, title: validation.data.title };
      const personalizedIntro = Boolean(candidateGreetingName(auth.user.display_name)) || codingEligible(openingPrompt);
      // Validate the selected resume as before; later turns still load its context.
      if (personalizedIntro && validation.data.resumeId && resumeContextService) {
        await resumeContextService.getResumeContext({ userId: auth.user.id, resumeId: validation.data.resumeId, extractIfNeeded: true });
      }
      const aiResponse = personalizedIntro
        ? { text: introductionMessage(auth.user.display_name, openingPrompt) }
        : validation.data.resumeId
          ? await aiService.generateResumePersonalizedQuestion({
              userId: auth.user.id,
              resumeId: validation.data.resumeId,
              ...promptInput,
            })
          : await aiService.generateOpeningQuestion({
              ...promptInput,
              resumeContext: null,
            });

      const openingMessage =
        await repository.addInterviewMessage({
          sessionId: session.id,
          role: "interviewer",
          content: aiResponse.text,
        });

      return res.status(201).json({
        session: toSessionResponse(
          session,
          [openingMessage]
        ),
      });
    } catch (error) {
      if (error.code === "upgrade_required") return res.status(402).json({ error: error.message, code: error.code, requiredTier: error.requiredTier });
      logger.error(
        "POST /interviews failed:",
        error
      );

      return res.status(500).json({
        error:
          "Unable to start interview session",
      });
    }
  });

  router.post(
    "/interviews/:id/messages",
    async (req, res) => {
      const auth =
        await requireActiveUser(req);

      if (!auth.ok) {
        return res
          .status(auth.status)
          .json({ error: auth.error });
      }

      const content =
        typeof req.body?.content === "string"
          ? req.body.content.trim()
          : "";

      if (!content) {
        return res.status(400).json({
          error: "Response content is required",
        });
      }

      // Optional word timing from speech-to-text. Invalid timing is dropped, not
      // rejected, so a voice processing problem never blocks the answer itself.
      let words = sanitizeWords(req.body?.words);

      try {
        const session =
          await repository.getInterviewSession(
            auth.user.id,
            req.params.id
          );

        if (!session) {
          return res.status(404).json({
            error:
              "Interview session not found",
          });
        }

        if (session.status !== "ACTIVE") {
          return res.status(409).json({
            error:
              "Interview session is not active",
          });
        }

        if (session.mode === "text") words = null;
        const previousMessages = session.mode === "avatar" ? await repository.getInterviewMessages(session.id) : [];
        const codingOpen = codingState(previousMessages.map(message => ({ role: message.role === "interviewer" ? "assistant" : "user", content: message.content }))).active;
        const visualMetrics = session.mode === "avatar" && !codingOpen && !content.startsWith(SUBMISSION_PREFIX)
          ? sanitizeVisualMetrics(req.body?.visualMetrics)
          : null;

        if (session.mode === "avatar") {
          console.log("[Visual debug]", {
            received: Boolean(req.body?.visualMetrics),
            version: req.body?.visualMetrics?.version,
            samples: req.body?.visualMetrics?.samples,
            faceSamples: req.body?.visualMetrics?.faceSamples,
            postureSamples: req.body?.visualMetrics?.postureSamples,
            handSamples: req.body?.visualMetrics?.handSamples,
            expressionSamples: req.body?.visualMetrics?.expressionSamples,
            accepted: Boolean(visualMetrics),
          });
        }

        const candidateMessage =
          await repository.addInterviewMessage({
            sessionId: session.id,
            role: "candidate",
            content,
            ...(words && { words }),
            ...(visualMetrics && { visualMetrics }),
          });

        const transcript =
          await repository.getInterviewMessages(
            session.id
          );

        const conversation =
          transcript.map((message) => ({
            role:
              message.role === "interviewer"
                ? "assistant"
                : "user",
            content: message.content,
          }));

        const timeState =
          repository.getInterviewTimeState
            ? await repository.getInterviewTimeState(
                auth.user.id,
                session.id
              )
            : { expired: false };

        if (timeState?.expired) {
          const closingResponse =
            await aiService.generateClosingStatement({
              ...closingInputFor(session),
              conversation,
            });

          const closingMessage =
            await repository.addInterviewMessage({
              sessionId: session.id,
              role: "interviewer",
              content: closingResponse.text,
            });

          await repository.completeInterviewSession({
            userId: auth.user.id,
            sessionId: session.id,
            reason: "TIME_LIMIT",
          });

          return res.status(201).json({
            messages: [
              toMessageResponse(
                candidateMessage
              ),
              toMessageResponse(
                closingMessage
              ),
            ],
            completed: true,
            completionReason: "TIME_LIMIT",
          });
        }

        let resumeContext = null;

        if (
          session.resume_id &&
          resumeContextService
        ) {
          const resumeResult =
            await resumeContextService.getResumeContext({
              userId: auth.user.id,
              resumeId: session.resume_id,
            });

          resumeContext = JSON.stringify(
            resumeResult.context,
            null,
            2
          );
        }

        const prompt = {
          ...promptInputFor(session),
          ...(session.title && { title: session.title }),
          ...(session.industry && { industry: session.industry }),
          ...(session.role_level && { roleLevel: session.role_level }),
          ...(session.experience_level && { experienceLevel: session.experience_level }),
        };
        const generatedResponse = explicitExit(content)
          ? { intent: "END_INTERVIEW", text: "Of course. Thanks for taking the time to practice today. Good luck, and take care!" }
          : await aiService.generateFollowUpQuestion({
            ...prompt,
            resumeContext,
            conversation,
            ...(visualMetrics && {
              currentVisualMetrics: visualMetrics,
            }),
          });

        const aiResponse = enforceInterviewAction(generatedResponse, conversation, prompt);
        const prior = conversation.slice(0, -1);
        const codingAllowed = codingEligible(prompt) && !codingState(prior).used;
        const text = aiResponse.text.startsWith(CODING_PREFIX) && !codingAllowed
          ? "Let's discuss a technical challenge relevant to your role. How would you approach it?"
          : aiResponse.text;
        const interviewerMessage =
          await repository.addInterviewMessage({
            sessionId: session.id,
            role: "interviewer",
            content: text,
          });

        if (aiResponse.intent === "END_INTERVIEW") {
          const completed = await repository.completeInterviewSession({ userId: auth.user.id, sessionId: session.id, reason: "USER_ENDED" });
          if (!completed) return res.status(409).json({ error: "Interview session is not active" });
          return res.status(201).json({ messages: [toMessageResponse(candidateMessage), toMessageResponse(interviewerMessage)], completed: true, completionReason: "USER_ENDED" });
        }

        return res.status(201).json({
          messages: [
            toMessageResponse(
              candidateMessage
            ),
            toMessageResponse(
              interviewerMessage
            ),
          ],
        });
      } catch (error) {
        logger.error(
          "POST /interviews/:id/messages failed:",
          error
        );

        return res.status(500).json({
          error:
            "Unable to submit interview response",
        });
      }
    }
  );

  router.post("/interviews/:id/pause", async (req, res) => {
    const auth = await requireActiveUser(req);

  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error });
  }

  try {
    const current = await repository.getInterviewSession(
      auth.user.id,
      req.params.id,
    );

    if (!current) {
      return res.status(404).json({ error: "Interview session not found" });
    }

    if (current.status === "PAUSED") {
      return res.status(200).json({ session: toSessionResponse(current) });
    }

    if (current.status !== "ACTIVE") {
      return res.status(409).json({ error: "Interview session is not active" });
    }

    const paused = await repository.pauseInterviewSession({
      userId: auth.user.id,
      sessionId: req.params.id,
    });

    if (!paused) {
      return res.status(409).json({ error: "Interview session could not be paused" });
    }

    return res.status(200).json({ session: toSessionResponse(paused) });
  } catch (error) {
    logger.error("POST /interviews/:id/pause failed:", error);
    return res.status(500).json({ error: "Unable to pause interview session" });
  }
});

router.post("/interviews/:id/resume", async (req, res) => {
  const auth = await requireActiveUser(req);

  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error });
  }

  try {
    const current = await repository.getInterviewSession(
      auth.user.id,
      req.params.id,
    );

    if (!current) {
      return res.status(404).json({ error: "Interview session not found" });
    }

    if (current.status === "ACTIVE") {
      return res.status(200).json({ session: toSessionResponse(current) });
    }

    if (current.status !== "PAUSED") {
      return res.status(409).json({ error: "Interview session is not paused" });
    }

    const resumed = await repository.resumeInterviewSession({
      userId: auth.user.id,
      sessionId: req.params.id,
    });

    if (!resumed) {
      return res.status(409).json({ error: "Interview session could not be resumed" });
    }

    return res.status(200).json({ session: toSessionResponse(resumed) });
  } catch (error) {
    logger.error("POST /interviews/:id/resume failed:", error);
    return res.status(500).json({ error: "Unable to resume interview session" });
  }
});

  const MAX_AUDIO_BYTES = 25 * 1024 * 1024;

  router.post(
    "/interviews/:id/recordings",
    express.raw({
      type: ["audio/webm", "audio/mp4"],
      limit: MAX_AUDIO_BYTES,
    }),
    async (req, res) => {
      const auth = await requireActiveUser(req);

      if (!auth.ok) {
        return res.status(auth.status).json({ error: auth.error });
      }

      const questionMessageId = req.query.questionMessageId;
      const contentType = (req.get("Content-Type") || "")
        .split(";")[0]
        .trim()
        .toLowerCase();

      if (!["audio/webm", "audio/mp4"].includes(contentType)) {
        return res.status(415).json({ error: "Unsupported audio format" });
      }

      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        return res.status(400).json({ error: "Audio recording is required" });
      }

      if (typeof questionMessageId !== "string") {
        return res.status(400).json({ error: "Question message ID is required" });
      }

      try {
        const session = await repository.getInterviewSession(
          auth.user.id,
          req.params.id,
        );

        if (!session) {
          return res.status(404).json({ error: "Interview session not found" });
        }

        if (session.status !== "ACTIVE") {
          return res.status(409).json({ error: "Interview session is not active" });
        }

        if (session.mode === "text") return res.status(403).json({ error: "Audio recording requires a voice or video interview" });
        const messages = await repository.getInterviewMessages(session.id);
        const latestMessage = messages[messages.length - 1];

        if (
          !latestMessage ||
          latestMessage.id !== questionMessageId ||
          latestMessage.role !== "interviewer"
        ) {
          return res.status(400).json({
            error: "The question does not match the current interview question",
          });
        }

        const extension = contentType === "audio/mp4" ? "mp4" : "webm";
        const s3Key =
          `interview-audio/${auth.user.id}/${session.id}/` +
          `${questionMessageId}/${crypto.randomUUID()}.${extension}`;

        try {
          await audioStorage.putInterviewAudio({
            key: s3Key,
            body: req.body,
            contentType,
          });
        } catch (error) {
          logger.error("Recording S3 upload failed:", error);
          return res.status(502).json({ error: "Unable to store recording" });
        }

        let recording;

        try {
          recording = await repository.createInterviewRecording({
            sessionId: session.id,
            questionMessageId,
            s3Key,
            contentType,
            sizeBytes: req.body.length,
          });
        } catch (error) {
          await audioStorage.deleteInterviewAudio(s3Key).catch(() => {});
          throw error;
        }

        return res.status(201).json({
          recording: {
            id: recording.id,
            sessionId: recording.session_id,
            questionMessageId: recording.question_message_id,
            status: "UPLOADED",
            uploadedAt: recording.uploaded_at,
          },
        });
      } catch (error) {
        logger.error("POST /interviews/:id/recordings failed:", error);
        return res.status(500).json({ error: "Unable to upload recording" });
      }
    },
  );

  router.post(
    "/interviews/:id/complete",
    async (req, res) => {
      const auth =
        await requireActiveUser(req);

      if (!auth.ok) {
        return res
          .status(auth.status)
          .json({ error: auth.error });
      }

      const reason =
        typeof req.body?.reason === "string"
          ? req.body.reason.trim()
          : "USER_ENDED";

      try {
        const session =
          await repository.getInterviewSession(
            auth.user.id,
            req.params.id
          );

        if (!session) {
          return res.status(404).json({
            error:
              "Interview session not found",
          });
        }

        if (session.status !== "ACTIVE") {
          return res.status(409).json({
            error:
              "Interview session is not active",
          });
        }

        let closingMessage = null;

        if (
          reason === "USER_ENDED" ||
          reason === "TIME_LIMIT"
        ) {
          const transcript =
            await repository.getInterviewMessages(
              session.id
            );

          const conversation =
            transcript.map((message) => ({
              role:
                message.role === "interviewer"
                  ? "assistant"
                  : "user",
              content: message.content,
            }));

          if (conversation.length > 0) {
            const closingResponse =
              await aiService.generateClosingStatement({
                ...closingInputFor(session),
                conversation,
                reason,
              });

            closingMessage =
              await repository.addInterviewMessage({
                sessionId: session.id,
                role: "interviewer",
                content: closingResponse.text,
              });
          }
        }

        const completed =
          await repository.completeInterviewSession({
            userId: auth.user.id,
            sessionId: session.id,
            reason,
          });

        if (!completed) {
          return res.status(409).json({
            error:
              "Interview session could not be completed",
          });
        }

        return res.status(200).json({
          session: toSessionResponse(
            completed,
            closingMessage
              ? [closingMessage]
              : []
          ),
          messages: closingMessage
            ? [
                toMessageResponse(
                  closingMessage
                ),
              ]
            : [],
        });
      } catch (error) {
        logger.error(
          "POST /interviews/:id/complete failed:",
          error
        );

        return res.status(500).json({
          error:
            "Unable to complete interview session",
        });
      }
    }
  );

  router.get(
    "/interviews/:id",
    async (req, res) => {
      const auth =
        await requireActiveUser(req);

      if (!auth.ok) {
        return res
          .status(auth.status)
          .json({ error: auth.error });
      }

      try {
        const session =
          await repository.getInterviewSession(
            auth.user.id,
            req.params.id
          );

        if (!session) {
          return res.status(404).json({
            error:
              "Interview session not found",
          });
        }

        const messages =
          await repository.getInterviewMessages(
            session.id
          );

        return res.status(200).json({
          session: toSessionResponse(
            session,
            ["ACTIVE", "PAUSED"].includes(session.status) ? messages : filterMessages(messages, auth.user.access_tier)
          ),
        });
      } catch (error) {
        logger.error(
          "GET /interviews/:id failed:",
          error
        );

        return res.status(500).json({
          error:
            "Unable to load interview session",
        });
      }
    }
  );

  router.post(
    "/interviews/:id/speech",
    async (req, res) => {
      const auth = await requireActiveUser(req);

      if (!auth.ok) {
        return res.status(auth.status).json({
          error: auth.error,
        });
      }

      const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

      const sessionId = req.params.id;
      const text = req.body?.text;

      if (
        !uuid.test(sessionId) ||
        typeof text !== "string" ||
        !text.trim() ||
        text.length > 3000
      ) {
        return res.status(400).json({
          error: "Invalid speech request",
        });
      }

      try {
        const session =
          await repository.getInterviewSession(
            auth.user.id,
            sessionId
          );

        if (!session) {
          return res.status(404).json({
            error: "Interview not found",
          });
        }

        if (!["voice", "avatar"].includes(session.mode)) {
          return res.status(400).json({
            error: "Speech unavailable for this interview mode",
          });
        }

        const messages =
          await repository.getInterviewMessages(session.id);

        const latest = [...messages].reverse().find(
          message =>
            message.role === "interviewer" &&
            typeof message.content === "string"
        );

        if (!latest || latest.content.trim() !== text.trim()) {
          return res.status(400).json({
            error: "Speech must match the latest interviewer message",
          });
        }

        const audio = await synthesizeInterviewerSpeech(
          latest.content.startsWith(CODING_PREFIX) ? latest.content.slice(CODING_PREFIX.length) : latest.content
        );

        res.set({
          "Content-Type": "audio/mpeg",
          "Cache-Control": "private, no-store",
          "Content-Length": String(audio.length),
        });

        return res.status(200).send(audio);
      } catch (error) {
        logger.error(
          "Interviewer speech synthesis failed:",
          error.name
        );

        return res.status(502).json({
          error: "Unable to generate interviewer speech",
        });
      }
    }
  );

  return router;
}

module.exports = {
  createInterviewRouter,
};
