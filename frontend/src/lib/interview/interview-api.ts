// Server-side calls to the backend for Start Interview Session (Issue #51).
//   POST /interviews      -> start a session from the setup config
//   GET  /interviews/:id  -> load a session (config + transcript so far)
//
// The routes and response shape below are a GUESS until the backend contract is confirmed.
// Everything you might need to change is marked "CONTRACT".
import "server-only";

import type {
  ActiveInterviewSession,
  InterviewMessage,
  InterviewMode,
  StartInterviewInput,
} from "@/types/interview";
import { INTERVIEW_MODES } from "./interview-options";
import { createMockSession, getMockSession } from "./interview-mock";
import type { InterviewFieldErrors } from "./interview-validation";

export type StartInterviewResult =
  | { ok: true; session: ActiveInterviewSession }
  | {
      ok: false;
      reason: "unauthenticated" | "invalid" | "unavailable" | "upgrade";
      requiredTier?: "STANDARD" | "PRO";
      upgradeMessage?: string;
      fieldErrors?: InterviewFieldErrors;
    };

export type LoadInterviewResult =
  | { ok: true; session: ActiveInterviewSession }
  | { ok: false; reason: "unauthenticated" | "not-found" | "unavailable" };

function backendUrl(): string | null {
  return process.env.BACKEND_URL || null;
}

// Local development only: USE_MOCK_DATA=true skips the backend entirely.
// Never active in production builds.
export function isInterviewMockMode(): boolean {
  return process.env.NODE_ENV !== "production" && process.env.USE_MOCK_DATA === "true";
}

// CONTRACT: the JSON body sent to POST /interviews.
// If the backend wants different enum values or field names, map them here.
function toRequestBody(input: StartInterviewInput): unknown {
  return input;
}

function isInterviewMode(value: unknown): value is InterviewMode {
  return typeof value === "string" && (INTERVIEW_MODES as string[]).includes(value);
}

// Word-level timing for spoken answers (#23). Returns undefined for anything
// missing or malformed, so bad timing never fails the whole session load; the
// Speech Analysis card then shows "unavailable" instead of made-up numbers.
function parseWords(raw: unknown): InterviewMessage["words"] {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;

  const words: NonNullable<InterviewMessage["words"]> = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") return undefined;
    const w = item as Record<string, unknown>;
    if (
      typeof w.text !== "string" ||
      typeof w.start !== "number" ||
      typeof w.end !== "number"
    ) {
      return undefined;
    }
    words.push({ text: w.text, start: w.start, end: w.end });
  }
  return words;
}

function parseMessage(raw: unknown): InterviewMessage | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as Record<string, unknown>;
  if (m.role !== "interviewer" && m.role !== "candidate") return null;
  if (typeof m.content !== "string") return null;
  if (typeof m.id !== "string" && typeof m.id !== "number") return null;

  const parsed = new Date(m.timestamp as string | number);
  const words = m.role === "candidate" ? parseWords(m.words) : undefined;
  return {
    id: String(m.id),
    role: m.role,
    content: m.content,
    timestamp: Number.isNaN(parsed.getTime()) ? new Date() : parsed,
    ...(words && { words }),
  };
}

// CONTRACT: accepts either { session: {...} } or the session object itself.
// Returns null for a malformed body so a bad 200 becomes "unavailable" instead of a crash.
function parseSession(raw: unknown): ActiveInterviewSession | null {
  if (!raw || typeof raw !== "object") return null;
  const wrapper = raw as Record<string, unknown>;
  const body = (wrapper.session ?? wrapper) as Record<string, unknown>;
  if (!body || typeof body !== "object") return null;

  if (typeof body.id !== "string" || !body.id) return null;
  if (!isInterviewMode(body.mode)) return null;

  const messages = Array.isArray(body.messages)
    ? body.messages.map(parseMessage).filter((m): m is InterviewMessage => m !== null)
    : [];

  return {
    id: body.id,
    title: typeof body.title === "string" && body.title ? body.title : "Interview",
    mode: body.mode,
    status:
      body.status === "PAUSED" ||
      body.status === "COMPLETED" ||
      body.status === "ABANDONED"
    ? body.status
    : "ACTIVE",
    startedAt:
      typeof body.startedAt === "string"
        ? body.startedAt
        : new Date().toISOString(),
    endsAt:
      typeof body.endsAt === "string"
        ? body.endsAt
        : new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    pausedAt:
      typeof body.pausedAt === "string" ? body.pausedAt : null,
    remainingSeconds:
      typeof body.remainingSeconds === "number"
        ? body.remainingSeconds
        : null,
    durationMinutes:
      typeof body.durationMinutes === "number"
        ? body.durationMinutes
        : 30,
    completionReason:
      body.completionReason === "USER_ENDED" ||
      body.completionReason === "TIME_LIMIT" ||
      body.completionReason === "ABANDONED"
        ? body.completionReason
        : null,
    messages,
  };
}

export async function startInterviewSession(
  idToken: string,
  input: StartInterviewInput
): Promise<StartInterviewResult> {
  if (isInterviewMockMode()) {
    return { ok: true, session: createMockSession(input) };
  }

  const base = backendUrl();
  if (!base) {
    console.error("BACKEND_URL is not configured.");
    return { ok: false, reason: "unavailable" };
  }

  try {
    const response = await fetch(`${base}/interviews`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${idToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(toRequestBody(input)),
      cache: "no-store",
    });

    if (response.ok) {
      const session = parseSession(await response.json().catch(() => null));
      if (!session) {
        console.error("Starting interview returned an unexpected response body.");
        return { ok: false, reason: "unavailable" };
      }
      return { ok: true, session };
    }

    if (response.status === 402) {
      const data = await response.json().catch(() => ({}));
      return { ok: false, reason: "upgrade", requiredTier: data.requiredTier === "PRO" ? "PRO" : "STANDARD", upgradeMessage: typeof data.error === "string" ? data.error : "Upgrade your plan to continue." };
    }
    if (response.status === 401 || response.status === 403) {
      return { ok: false, reason: "unauthenticated" };
    }

    if (response.status === 400 || response.status === 422) {
      const data = (await response.json().catch(() => ({}))) as {
        fieldErrors?: InterviewFieldErrors;
      };
      return { ok: false, reason: "invalid", fieldErrors: data.fieldErrors };
    }

    console.error(`Starting interview failed with status ${response.status}`);
    return { ok: false, reason: "unavailable" };
  } catch (error) {
    // Network failure or the backend is down.
    console.error("Starting interview failed:", error);
    return { ok: false, reason: "unavailable" };
  }
}

export async function loadInterviewSession(
  idToken: string,
  id: string
): Promise<LoadInterviewResult> {
  if (isInterviewMockMode()) {
    const session = getMockSession(id);
    return session ? { ok: true, session } : { ok: false, reason: "not-found" };
  }

  const base = backendUrl();
  if (!base) {
    console.error("BACKEND_URL is not configured.");
    return { ok: false, reason: "unavailable" };
  }

  try {
    const response = await fetch(`${base}/interviews/${encodeURIComponent(id)}`, {
      method: "GET",
      headers: { Authorization: `Bearer ${idToken}` },
      cache: "no-store",
    });

    if (response.status === 401 || response.status === 403) {
      return { ok: false, reason: "unauthenticated" };
    }
    if (response.status === 404) {
      return { ok: false, reason: "not-found" };
    }
    if (!response.ok) {
      console.error(`Loading interview failed with status ${response.status}`);
      return { ok: false, reason: "unavailable" };
    }

    const session = parseSession(await response.json().catch(() => null));
    if (!session) {
      console.error("Loading interview returned an unexpected response body.");
      return { ok: false, reason: "unavailable" };
    }
    return { ok: true, session };
  } catch (error) {
    console.error("Loading interview failed:", error);
    return { ok: false, reason: "unavailable" };
  }
}

export type UpdateInterviewPauseResult =
  | { ok: true; session: ActiveInterviewSession }
  | {
      ok: false;
      reason:
        | "unauthenticated"
        | "not-found"
        | "inactive"
        | "unavailable";
    };

export async function updateInterviewPause(
  idToken: string,
  sessionId: string,
  action: "pause" | "resume",
): Promise<UpdateInterviewPauseResult> {
  const base = backendUrl();

  if (!base) {
    return { ok: false, reason: "unavailable" };
  }

  try {
    const response = await fetch(
      `${base}/interviews/${encodeURIComponent(sessionId)}/${action}`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${idToken}` },
        cache: "no-store",
      },
    );

    if (response.status === 401 || response.status === 403) {
      return { ok: false, reason: "unauthenticated" };
    }
    if (response.status === 404) {
      return { ok: false, reason: "not-found" };
    }
    if (response.status === 409) {
      return { ok: false, reason: "inactive" };
    }
    if (!response.ok) {
      return { ok: false, reason: "unavailable" };
    }

    const session = parseSession(await response.json().catch(() => null));

    return session
      ? { ok: true, session }
      : { ok: false, reason: "unavailable" };
  } catch (error) {
    console.error("Updating interview pause state failed:", error);
    return { ok: false, reason: "unavailable" };
  }
}

export type SendInterviewMessageResult =
  | {
      ok: true;
      messages: InterviewMessage[];
      completed: boolean;
      completionReason:
        | "TIME_LIMIT"
        | "USER_ENDED"
        | "ABANDONED"
        | null;
    }
  | {
      ok: false;
      reason:
        | "unauthenticated"
        | "not-found"
        | "inactive"
        | "invalid"
        | "unavailable";
    };

export async function sendInterviewMessage(
  idToken: string,
  sessionId: string,
  content: string,
  // Word timing from speech-to-text (#23). Omit for text answers.
  words?: Array<{ text: string; start: number; end: number }>,
  visualMetrics?: unknown
): Promise<SendInterviewMessageResult> {
  const base = backendUrl();

  if (!base) {
    console.error("BACKEND_URL is not configured.");
    return {
      ok: false,
      reason: "unavailable",
    };
  }

  try {
    const response = await fetch(
      `${base}/interviews/${encodeURIComponent(
        sessionId
      )}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${idToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          content,
          ...(words && words.length > 0 && { words }),
          ...(visualMetrics != null ? { visualMetrics } : {}),
        }),
        cache: "no-store",
      }
    );

    if (response.status === 401 || response.status === 403) {
      return {
        ok: false,
        reason: "unauthenticated",
      };
    }

    if (response.status === 404) {
      return {
        ok: false,
        reason: "not-found",
      };
    }

    if (response.status === 409) {
      return {
        ok: false,
        reason: "inactive",
      };
    }

    if (response.status === 400) {
      return {
        ok: false,
        reason: "invalid",
      };
    }

    if (!response.ok) {
      console.error(
        `Sending interview response failed with status ${response.status}`
      );

      return {
        ok: false,
        reason: "unavailable",
      };
    }

    const body = (await response
      .json()
      .catch(() => null)) as
      | {
          messages?: unknown;
          completed?: unknown;
          completionReason?: unknown;
        }
      | null;

    if (!body || !Array.isArray(body.messages)) {
      console.error(
        "Sending interview response returned an unexpected response body."
      );

      return {
        ok: false,
        reason: "unavailable",
      };
    }

    const messages = body.messages
      .map(parseMessage)
      .filter(
        (
          message: InterviewMessage | null
        ): message is InterviewMessage =>
          message !== null
      );

    if (messages.length !== body.messages.length) {
      console.error(
        "Sending interview response returned malformed messages."
      );

      return {
        ok: false,
        reason: "unavailable",
      };
    }

    return {
      ok: true,
      messages,
      completed: body.completed === true,
      completionReason:
        body.completionReason === "TIME_LIMIT" ||
        body.completionReason === "USER_ENDED" ||
        body.completionReason === "ABANDONED"
          ? body.completionReason
          : null,
    };
  } catch (error) {
    console.error(
      "Sending interview response failed:",
      error
    );

    return {
      ok: false,
      reason: "unavailable",
    };
  }
}

// Speech-to-text for spoken answers (Issue #25 follow-up).
//   POST /interviews/:id/transcription -> a signed Amazon Transcribe
//   streaming URL for the user's active interview.
// Mock mode returns { mock: true }; the browser then uses a scripted
// transcriber instead of AWS.
export type TranscriptionStream =
  | { mock: true }
  | { url: string; expiresAt: string | null };

export type TranscriptionStreamResult =
  | { ok: true; stream: TranscriptionStream }
  | {
      ok: false;
      reason: "unauthenticated" | "not-found" | "inactive" | "unavailable";
    };

export async function getTranscriptionStream(
  idToken: string,
  sessionId: string
): Promise<TranscriptionStreamResult> {
  if (isInterviewMockMode()) {
    return { ok: true, stream: { mock: true } };
  }

  const base = backendUrl();

  if (!base) {
    console.error("BACKEND_URL is not configured.");
    return { ok: false, reason: "unavailable" };
  }

  try {
    const response = await fetch(
      `${base}/interviews/${encodeURIComponent(sessionId)}/transcription`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${idToken}` },
        cache: "no-store",
      }
    );

    if (response.status === 401 || response.status === 403) {
      return { ok: false, reason: "unauthenticated" };
    }

    if (response.status === 404) {
      return { ok: false, reason: "not-found" };
    }

    if (response.status === 409) {
      return { ok: false, reason: "inactive" };
    }

    if (!response.ok) {
      console.error(
        `Starting speech-to-text failed with status ${response.status}`
      );
      return { ok: false, reason: "unavailable" };
    }

    const body = (await response.json().catch(() => null)) as {
      url?: unknown;
      expiresAt?: unknown;
    } | null;

    if (typeof body?.url !== "string" || !body.url.startsWith("wss://")) {
      console.error("Starting speech-to-text returned an unexpected response body.");
      return { ok: false, reason: "unavailable" };
    }

    return {
      ok: true,
      stream: {
        url: body.url,
        expiresAt: typeof body.expiresAt === "string" ? body.expiresAt : null,
      },
    };
  } catch (error) {
    console.error("Starting speech-to-text failed:", error);
    return { ok: false, reason: "unavailable" };
  }
}

export type CompleteInterviewResult =
  | {
      ok: true;
      status: "COMPLETED" | "ABANDONED";
      completionReason:
        | "USER_ENDED"
        | "TIME_LIMIT"
        | "ABANDONED"
        | null;
      messages: InterviewMessage[];
    }
  | {
      ok: false;
      reason:
        | "unauthenticated"
        | "not-found"
        | "inactive"
        | "unavailable";
    };

export async function completeInterviewSession(
  idToken: string,
  sessionId: string,
  reason:
    | "USER_ENDED"
    | "TIME_LIMIT"
    | "ABANDONED" = "USER_ENDED"
): Promise<CompleteInterviewResult> {
  const base = backendUrl();

  if (!base) {
    return {
      ok: false,
      reason: "unavailable",
    };
  }

  try {
    const response = await fetch(
      `${base}/interviews/${encodeURIComponent(
        sessionId
      )}/complete`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${idToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          reason,
        }),
        cache: "no-store",
      }
    );

    if (
      response.status === 401 ||
      response.status === 403
    ) {
      return {
        ok: false,
        reason: "unauthenticated",
      };
    }

    if (response.status === 404) {
      return {
        ok: false,
        reason: "not-found",
      };
    }

    if (response.status === 409) {
      return {
        ok: false,
        reason: "inactive",
      };
    }

    if (!response.ok) {
      return {
        ok: false,
        reason: "unavailable",
      };
    }

    const body = await response
      .json()
      .catch(() => null);

    const session = body?.session;

    if (!session) {
      return {
        ok: false,
        reason: "unavailable",
      };
    }

    const rawMessages =
      Array.isArray(body?.messages)
        ? body.messages
        : [];

    const messages = rawMessages
      .map(parseMessage)
      .filter(
        (
          message: InterviewMessage | null
        ): message is InterviewMessage =>
          message !== null
      );

    return {
      ok: true,
      status:
        session.status === "ABANDONED"
          ? "ABANDONED"
          : "COMPLETED",
      completionReason:
        session.completionReason === "USER_ENDED" ||
        session.completionReason === "TIME_LIMIT" ||
        session.completionReason === "ABANDONED"
          ? session.completionReason
          : null,
      messages,
    };
  } catch (error) {
    console.error(
      "Completing interview failed:",
      error
    );

    return {
      ok: false,
      reason: "unavailable",
    };
  }
}

export type InterviewHistoryItem = {
  id: string;
  title: string;
  mode: InterviewMode;
  industry: string | null;
  role: string | null;
  status: "ACTIVE" | "COMPLETED" | "PAUSED" | "ABANDONED";
  durationMinutes: number;
  startedAt: string;
  completedAt: string | null;
  completionReason:
    | "USER_ENDED"
    | "TIME_LIMIT"
    | "ABANDONED"
    | null;
};

export type InterviewHistoryResult =
  | {
      ok: true;
      sessions: InterviewHistoryItem[];
    }
  | {
      ok: false;
      reason:
        | "unauthenticated"
        | "unavailable";
    };

export async function loadInterviewHistory(
  idToken: string
): Promise<InterviewHistoryResult> {
  const base = backendUrl();

  if (!base) {
    return {
      ok: false,
      reason: "unavailable",
    };
  }

  try {
    const response = await fetch(
      `${base}/interviews`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
        cache: "no-store",
      }
    );

    if (
      response.status === 401 ||
      response.status === 403
    ) {
      return {
        ok: false,
        reason: "unauthenticated",
      };
    }

    if (!response.ok) {
      return {
        ok: false,
        reason: "unavailable",
      };
    }

    const body = await response
      .json()
      .catch(() => null);

    const sessions =
      Array.isArray(body?.sessions)
        ? body.sessions
        : [];

    return {
      ok: true,
      sessions,
    };
  } catch (error) {
    console.error(
      "Loading interview history failed:",
      error
    );

    return {
      ok: false,
      reason: "unavailable",
    };
  }
}
