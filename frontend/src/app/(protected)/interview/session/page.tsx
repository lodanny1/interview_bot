"use client";

import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  Suspense,
} from "react";

import {
  BarChart3,
  Bot,
  MessageSquare,
  Mic,
  User,
  PhoneOff,
  Send,
  Square,
  Pause,
  Play,
} from "lucide-react";

import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import CodingWorkspace from "@/components/interview/CodingWorkspace";
import { getOpenCodingQuestion, interviewDialogue } from "@/lib/interview/coding-workspace";

import { cn } from "@/lib/utils";

import { SpokenAnswerPanel } from "@/components/interview/SpokenAnswerPanel";
import type { VisualMetrics } from "@/lib/visual-analysis/visual-metrics";
import VisualAnalysisPanel, {
  type CameraController,
} from "@/components/interview/VisualAnalysisPanel";
import { useInterviewerSpeech } from "@/lib/interview/use-interviewer-speech";
import { useSpokenAnswer } from "@/lib/speech-to-text/use-spoken-answer";

import type {
  ActiveInterviewSession,
  InterviewMessage,
  InterviewMode,
} from "@/types/interview";
import type { TranscriptWord } from "@/types/speech";

export default function InterviewSessionPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-screen items-center justify-center bg-app text-secondary">
          Loading...
        </div>
      }
    >
      <InterviewSessionContent />
    </Suspense>
  );
}

function InterviewSessionContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const sessionId = searchParams.get("id");

  const [session, setSession] = useState<ActiveInterviewSession | null>(null);

  const [mode, setMode] = useState<InterviewMode>("text");

  const [messages, setMessages] = useState<InterviewMessage[]>([]);
  const [conversationalExit, setConversationalExit] = useState(false);
  const requestInFlight = useRef(false);
  const openCodingQuestion = getOpenCodingQuestion(messages);
  const openFeedback = useCallback(() => {
    if (sessionId) router.push(`/interviews/${encodeURIComponent(sessionId)}`);
  }, [router, sessionId]);
  useEffect(() => {
    if (!conversationalExit || mode !== "text") return;
    const timer = window.setTimeout(openFeedback, 2200);
    return () => window.clearTimeout(timer);
  }, [conversationalExit, mode, openFeedback]);

  const currentQuestionId =
    [...messages].reverse().find((message) => message.role === "interviewer")
      ?.id ?? "";

  const [input, setInput] = useState("");

  const [sending, setSending] = useState(false);

  const [ending, setEnding] = useState(false);

  const [timeRemaining, setTimeRemaining] = useState(30 * 60);

  const [loading, setLoading] = useState(Boolean(sessionId));

  const [pausePending, setPausePending] = useState(false);

  const [error, setError] = useState<string | null>(
    sessionId ? null : "Interview session id is missing.",
  );

  const messagesEndRef = useRef<HTMLDivElement>(null);

  const sessionStatusRef = useRef<
    "ACTIVE" | "COMPLETED" | "PAUSED" | "ABANDONED"
  >("ACTIVE");

  useEffect(() => {
    if (!sessionId) {
      return;
    }

    const activeSessionId = sessionId;
    let cancelled = false;

    async function loadSession() {
      try {
        setLoading(true);
        setError(null);

        const response = await fetch(
          `/api/interview/session?id=${encodeURIComponent(activeSessionId)}`,
          {
            method: "GET",
            cache: "no-store",
          },
        );

        if (!response.ok) {
          const body = await response.json().catch(() => null);

          throw new Error(body?.error || "Unable to load interview session.");
        }

        const body = (await response.json()) as {
          session: ActiveInterviewSession;
        };

        if (cancelled) {
          return;
        }

        const loadedSession = {
          ...body.session,
          messages: body.session.messages.map((message) => ({
            ...message,
            timestamp: new Date(message.timestamp),
          })),
        };

        setSession(loadedSession);
        setMode(loadedSession.mode);
        setMessages(loadedSession.messages);

        const remainingSeconds =
          loadedSession.status === "PAUSED" &&
          loadedSession.remainingSeconds !== null
            ? loadedSession.remainingSeconds
            : Math.max(
                0,
                Math.ceil(
                  (new Date(loadedSession.endsAt).getTime() - Date.now()) /
                    1000,
                ),
              );

        setTimeRemaining(remainingSeconds);
      } catch (loadError) {
        if (cancelled) {
          return;
        }

        setError(
          loadError instanceof Error
            ? loadError.message
            : "Unable to load interview session.",
        );
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    loadSession();

    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  useEffect(() => {
    if (session) {
      sessionStatusRef.current = session.status;
    }
  }, [session]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({
      behavior: "smooth",
    });
  }, [messages]);

  // Sends the typed or transcribed answer. Spoken answers include word
  // timing (#23/#85). Returns true when the answer was saved.
  const sendAnswer = async (
    words?: TranscriptWord[],
    visualMetrics?: VisualMetrics,
    overrideContent?: string,
  ): Promise<boolean> => {
    const content = (overrideContent ?? input).trim();

    if (!content || !sessionId || sending || ending || requestInFlight.current || sessionStatusRef.current !== "ACTIVE") {
      return false;
    }

    requestInFlight.current = true;
    setSending(true);
    setError(null);

    try {
      const response = await fetch("/api/interview/session/message", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          sessionId,
          content,
          ...(words && words.length > 0 && { words }),
          ...(visualMetrics && !openCodingQuestion && { visualMetrics }),
        }),
      });

      const body = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error("Unable to submit your response. Please try again.");
      }

      const newMessages = (body?.messages || []).map(
        (message: InterviewMessage) => ({
          ...message,
          timestamp: new Date(message.timestamp),
        }),
      );

      setMessages((current) => [...current, ...newMessages]);

      if (body?.completed === true) {
        sessionStatusRef.current = "COMPLETED";

        setSession((current) =>
          current
            ? {
                ...current,
                status: "COMPLETED",
                completionReason:
                  body?.completionReason === "TIME_LIMIT"
                    ? "TIME_LIMIT"
                    : body?.completionReason === "USER_ENDED" ? "USER_ENDED" : current.completionReason,
              }
            : current,
        );

        setTimeRemaining(0);
        if (body?.completionReason === "USER_ENDED") setConversationalExit(true);
      }

      if (overrideContent === undefined) setInput("");
      return true;
    } catch (sendError) {
      setError(
        sendError instanceof Error
          ? sendError.message
          : "Unable to submit interview response.",
      );
      return false;
    } finally {
      requestInFlight.current = false;
      setSending(false);
    }
  };

  const handleSend = () => {
    void sendAnswer();
  };

  const completeInterview = useCallback(
    async (reason: "USER_ENDED" | "TIME_LIMIT") => {
      if (!sessionId || !session || session.status !== "ACTIVE" || ending || sending || requestInFlight.current || sessionStatusRef.current !== "ACTIVE") {
        return;
      }

      requestInFlight.current = true;
      setEnding(true);
      setError(null);

      try {
        const response = await fetch("/api/interview/session/complete", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            sessionId,
            reason,
          }),
        });

        const body = await response.json().catch(() => null);

        if (!response.ok) {
          if (response.status === 409) {
            setSession((current) =>
              current
                ? {
                    ...current,
                    status: "COMPLETED",
                  }
                : current,
            );
            return;
          }

          throw new Error(body?.error || "Unable to end interview.");
        }

        const closingMessages = (body?.messages || []).map(
          (message: InterviewMessage) => ({
            ...message,
            timestamp: new Date(message.timestamp),
          }),
        );

        if (closingMessages.length > 0) {
          setMessages((current) => [...current, ...closingMessages]);
        }

        sessionStatusRef.current = "COMPLETED";

        setSession((current) =>
          current
            ? {
                ...current,
                status: "COMPLETED",
                completionReason: reason,
              }
            : current,
        );

        setTimeRemaining(0);
        setInput("");
      } catch (completeError) {
        setError(
          completeError instanceof Error
            ? completeError.message
            : "Unable to end interview.",
        );
      } finally {
        requestInFlight.current = false;
        setEnding(false);
      }
    },
    [sessionId, session, ending, sending],
  );

  const updatePauseState = async (action: "pause" | "resume") => {
    if (!sessionId || !session || pausePending || sending || ending || requestInFlight.current) return;

    requestInFlight.current = true;
    setPausePending(true);
    setError(null);

    try {
      const response = await fetch("/api/interview/session/pause", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, action }),
        cache: "no-store",
      });

      const body = (await response.json().catch(() => null)) as {
        session?: ActiveInterviewSession;
        error?: string;
      } | null;

      if (!response.ok || !body?.session) {
        throw new Error(
          body?.error || "Unable to update the interview pause state.",
        );
      }

      const updated = body.session;

      setSession((current) =>
        current
          ? {
              ...current,
              status: updated.status,
              endsAt: updated.endsAt,
              pausedAt: updated.pausedAt,
              remainingSeconds: updated.remainingSeconds,
            }
          : current,
      );

      sessionStatusRef.current = updated.status;

      setTimeRemaining(
        updated.status === "PAUSED"
          ? (updated.remainingSeconds ?? 0)
          : Math.max(
              0,
              Math.ceil(
                (new Date(updated.endsAt).getTime() - Date.now()) / 1000,
              ),
            ),
      );
    } catch {
      setError(
        action === "pause"
          ? "We couldn't pause the interview. Please try again."
          : "We couldn't resume the interview. Please try again.",
      );
    } finally {
      requestInFlight.current = false;
      setPausePending(false);
    }
  };

  useEffect(() => {
    if (!session || session.status !== "ACTIVE") {
      return;
    }

    const updateTimer = () => {
      const remaining = Math.max(
        0,
        Math.ceil((new Date(session.endsAt).getTime() - Date.now()) / 1000),
      );

      setTimeRemaining(remaining);

      if (remaining === 0) {
        void completeInterview("TIME_LIMIT");
      }
    };

    updateTimer();

    const timer = window.setInterval(updateTimer, 1000);

    return () => {
      window.clearInterval(timer);
    };
  }, [session, completeInterview, pausePending]);

  const interviewPaused = session?.status === "PAUSED";
  const interviewEnded =
    session?.status === "COMPLETED" || session?.status === "ABANDONED";

  const minutes = Math.floor(timeRemaining / 60);

  const seconds = timeRemaining % 60;

  const formattedTime = `${minutes}:${seconds.toString().padStart(2, "0")}`;

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-app text-secondary">
        Loading interview...
      </div>
    );
  }

  if (!session) {
    return (
      <div className="flex h-screen items-center justify-center bg-app px-6 text-center">
        <div>
          <h1 className="text-lg font-semibold text-primary">
            Unable to load interview
          </h1>

          <p className="mt-2 text-sm text-tertiary">
            {error || "The interview session could not be found."}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col bg-app">
      <div className="flex items-center justify-between gap-4 border-b border-line-subtle bg-card px-4 py-4 md:px-10">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-tinted text-secondary">
            <MessageSquare className="size-5" />
          </div>

          <div className="min-w-0">
            <h1 className="truncate text-sm font-semibold text-primary">
              {session.title}
            </h1>

            <p className="font-mono text-xs text-tertiary">AI Interviewer</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div
            className={cn(
              "rounded-lg border px-3 py-2 font-mono text-sm font-medium tabular-nums",
              timeRemaining <= 300 && !interviewEnded
                ? "border-error bg-error-bg text-error-text"
                : "border-line bg-card text-secondary",
            )}
          >
            {interviewEnded
              ? "Interview complete"
              : interviewPaused
                ? `Paused · ${formattedTime}`
                : formattedTime}
          </div>

          {interviewEnded && (
            <Link
              href={`/interviews/${encodeURIComponent(session.id)}`}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-cta px-5 text-sm font-semibold text-white transition-colors hover:bg-cta-hover"
            >
              <BarChart3 className="size-4" />
              View feedback report
            </Link>
          )}

          {!interviewEnded && mode !== "avatar" && (
            <>
              <button
                type="button"
                onClick={() =>
                  void updatePauseState(interviewPaused ? "resume" : "pause")
                }
                disabled={ending || pausePending || sending}
                className="inline-flex h-10 items-center rounded-full border border-line bg-card px-5 text-sm font-semibold text-secondary disabled:cursor-not-allowed disabled:opacity-50"
              >
                {pausePending
                  ? interviewPaused
                    ? "Resuming..."
                    : "Pausing..."
                  : interviewPaused
                    ? "Resume Interview"
                    : "Pause Interview"}
              </button>

              {!interviewPaused && (
                <button
                  type="button"
                  onClick={() => void completeInterview("USER_ENDED")}
                  disabled={ending || pausePending || sending}
                  className="inline-flex h-10 items-center gap-2 rounded-full bg-red-700 px-5 text-sm font-semibold text-white transition-colors hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <PhoneOff className="size-4" />
                  {ending ? "Ending..." : "End Session"}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mx-4 mt-4 md:mx-10 rounded-lg border border-error bg-error-bg px-4 py-3 text-sm text-error-text"
        >
          {error}
        </div>
      )}

      <div className="flex-1 overflow-hidden">
        {mode === "text" && (
          <TextMode
            messages={messages}
            input={input}
            setInput={setInput}
            onSend={handleSend}
            sending={sending}
            disabled={interviewEnded || interviewPaused || ending}
            ended={interviewEnded}
            paused={interviewPaused}
            timeRemaining={timeRemaining}
            messagesEndRef={messagesEndRef}
            codingWorkspace={openCodingQuestion && !interviewEnded ? <CodingWorkspace key={openCodingQuestion.id} question={openCodingQuestion} disabled={interviewPaused || sending || ending} onSubmit={(content) => sendAnswer(undefined, undefined, content)} /> : null}
          />
        )}

        {(mode === "voice" || mode === "avatar") && (
          <VoiceMode
            input={input}
            setInput={setInput}
            onSend={sendAnswer}
            sending={sending}
            disabled={interviewEnded || interviewPaused || ending}
            paused={interviewPaused}
            ended={interviewEnded}
            messages={messages}
            sessionId={sessionId ?? ""}
            questionMessageId={currentQuestionId}
            codingQuestion={!interviewEnded ? openCodingQuestion : null}
            onSubmitCode={(content) => sendAnswer(undefined, undefined, content)}
            conversationalExit={conversationalExit}
            onFeedback={openFeedback}
            visualEnabled={mode === "avatar"}
            videoControls={
              !interviewEnded && (
                <>
                  <button
                    type="button"
                    aria-label={
                      interviewPaused ? "Resume Interview" : "Pause Interview"
                    }
                    title={
                      interviewPaused ? "Resume Interview" : "Pause Interview"
                    }
                    disabled={ending || pausePending || sending}
                    onClick={() =>
                      void updatePauseState(
                        interviewPaused ? "resume" : "pause",
                      )
                    }
                    className="flex size-11 items-center justify-center rounded-full bg-slate-700 text-white hover:bg-slate-600 disabled:opacity-50"
                  >
                    {interviewPaused ? (
                      <Play className="size-5" />
                    ) : (
                      <Pause className="size-5" />
                    )}
                  </button>
                  {!interviewPaused && (
                    <button
                      type="button"
                      onClick={() => void completeInterview("USER_ENDED")}
                      disabled={ending || pausePending || sending}
                      className="inline-flex h-11 items-center gap-2 rounded-full bg-red-700 px-4 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-50"
                    >
                      <PhoneOff className="size-4" />
                      {ending ? "Ending…" : "End Session"}
                    </button>
                  )}
                </>
              )
            }
          />
        )}
      </div>
    </div>
  );
}

function formatMessageTime(value: Date) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  return date.toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
}

function TextMode({
  messages,
  input,
  setInput,
  onSend,
  sending,
  disabled,
  paused,
  ended,
  timeRemaining,
  messagesEndRef,
  codingWorkspace,
}: {
  messages: InterviewMessage[];
  input: string;
  setInput: (value: string) => void;
  onSend: () => void | Promise<void>;
  sending: boolean;
  disabled: boolean;
  ended: boolean;
  paused: boolean;
  timeRemaining: number;
  messagesEndRef: React.RefObject<HTMLDivElement | null>;
  codingWorkspace?: React.ReactNode;
}) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex-1 space-y-8 overflow-y-auto px-4 py-8 md:px-10">
        {messages.map((message) => {
          const isCandidate = message.role === "candidate";

          return (
            <div
              key={message.id}
              className={cn(
                "flex items-start gap-3",
                isCandidate ? "justify-end" : "justify-start",
              )}
            >
              {!isCandidate && (
                <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-cta text-white">
                  <Bot className="size-5" />
                </div>
              )}

              <div
                className={cn(
                  "flex max-w-[75%] flex-col gap-1",
                  isCandidate ? "items-end" : "items-start",
                )}
              >
                <div
                  className={cn(
                    "flex items-baseline gap-2",
                    isCandidate && "flex-row-reverse",
                  )}
                >
                  <span className="text-xs font-semibold text-primary">
                    {isCandidate ? "You" : "Interview Bot"}
                  </span>

                  <span className="font-mono text-[11px] text-tertiary">
                    {formatMessageTime(message.timestamp)}
                  </span>
                </div>

                <div
                  className={cn(
                    "whitespace-pre-wrap px-5 py-4 text-sm leading-relaxed",
                    isCandidate
                      ? "rounded-2xl rounded-br-md bg-cta text-white"
                      : "rounded-2xl rounded-tl-md border border-line-subtle bg-card text-primary shadow-sm",
                  )}
                >
                  {message.role === "interviewer" ? interviewDialogue(message.content) : message.content}
                </div>
              </div>
            </div>
          );
        })}

        <div ref={messagesEndRef} />
      </div>

      {codingWorkspace && <div className="mx-4 mb-2 flex max-h-[55%] min-h-[220px] overflow-auto md:mx-10">{codingWorkspace}</div>}
      <div className="px-4 pb-6 pt-2 md:px-10">
        <div className="flex items-center gap-2 rounded-2xl border border-line bg-card px-4 py-2.5 transition-colors focus-within:border-input-focus">
          <input
            type="text"
            value={input}
            disabled={sending || disabled}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                onSend();
              }
            }}
            placeholder={
              ended
                ? "This interview has ended."
                : paused
                  ? "Interview paused. Resume to continue."
                  : "Type your response..."
            }
            className="flex-1 bg-transparent text-sm text-primary placeholder:text-placeholder focus:outline-none disabled:cursor-not-allowed"
          />

          <button
            type="button"
            onClick={onSend}
            disabled={sending || disabled}
            aria-label="Send message"
            className="flex size-9 items-center justify-center rounded-lg bg-cta text-white transition-colors hover:bg-cta-hover active:bg-cta-pressed disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Send className="size-4" />
          </button>
        </div>

        <div className="mt-2 flex items-center justify-between px-1 font-mono text-[11px] text-tertiary">
          <span>Press Enter to send</span>

          <span>
            {ended
              ? "Interview complete"
              : paused
                ? "Interview paused"
                : `Est. ${Math.max(1, Math.ceil(timeRemaining / 60))} mins remaining`}
          </span>
        </div>
      </div>
    </div>
  );
}

function VoiceMode({
  visualEnabled,
  videoControls,
  codingQuestion,
  onSubmitCode,
  conversationalExit,
  onFeedback,
  input,
  sessionId,
  questionMessageId,
  setInput,
  onSend,
  sending,
  disabled,
  paused,
  ended,
  messages,
}: {
  input: string;
  setInput: (value: string) => void;
  // Sends the answer box text, with word timing when it was spoken.
  // Resolves true when the answer was saved.
  onSend: (
    words?: TranscriptWord[],
    visualMetrics?: VisualMetrics,
  ) => Promise<boolean>;
  sending: boolean;
  disabled: boolean;
  paused: boolean;
  ended: boolean;
  messages: InterviewMessage[];
  sessionId: string;
  questionMessageId: string;
  visualEnabled?: boolean;
  videoControls?: React.ReactNode;
  codingQuestion: InterviewMessage | null;
  onSubmitCode: (content: string) => Promise<boolean>;
  conversationalExit: boolean;
  onFeedback: () => void;
}) {
  const cameraRef = useRef<CameraController | null>(null);
  const visualMetricsRef = useRef<VisualMetrics | null>(null);

  const onCameraController = useCallback(
    (controller: CameraController | null) => {
      cameraRef.current = controller;
    },
    [],
  );

  const [recording, setRecording] = useState(false);
  const [recordingError, setRecordingError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const recorderRef = useRef<{ recorder: MediaRecorder; keep: boolean } | null>(
    null,
  );
  const [devicesStarted, setDevicesStarted] = useState(false);
  const [micCheck, setMicCheck] = useState<
    "idle" | "checking" | "ready" | "failed"
  >("idle");
  const [cameraStatus, setCameraStatus] = useState("idle");
  const preflight = !devicesStarted && !ended && !paused;

  async function checkMicrophone() {
    setMicCheck("checking");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
      setMicCheck("ready");
    } catch {
      setMicCheck("failed");
    }
  }

  // Speech-to-text (Issue #25 follow-up). Word timing for the transcript in
  // the answer box; null when the answer is typed.
  const spokenWordsRef = useRef<TranscriptWord[] | null>(null);
  const [typing, setTyping] = useState(false);
  const [autoSendFailed, setAutoSendFailed] = useState(false);
  const autoSendAttempted = useRef(false);

  const uploadRecording = async (blob: Blob) => {
    if (!sessionId || !questionMessageId) {
      setRecordingError(
        "The interview question could not be identified. Please refresh and try again.",
      );
      return;
    }

    setUploading(true);
    setRecordingError(null);

    try {
      const query = new URLSearchParams({
        sessionId,
        questionMessageId,
      });

      const response = await fetch(
        `/api/interview/session/recording?${query}`,
        {
          method: "POST",
          headers: {
            "Content-Type": blob.type || "audio/webm",
          },
          body: blob,
        },
      );

      const result = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          result?.error ||
            "We couldn't upload your recording. Try recording again.",
        );
      }
    } catch (uploadError) {
      setRecordingError(
        uploadError instanceof Error
          ? uploadError.message
          : "We couldn't upload your recording. Try recording again.",
      );
    } finally {
      setUploading(false);
    }
  };

  // Recording upload (#86). Records the same microphone stream speech-to-text
  // uses. Each take keeps its own "keep" flag, so a cancelled take is never
  // uploaded, even if its stop event arrives after a new take started.
  const startRecorder = (stream: MediaStream) => {
    if (typeof MediaRecorder === "undefined") return;

    let recorder: MediaRecorder;

    try {
      recorder = new MediaRecorder(stream);
    } catch {
      return;
    }

    const take = { recorder, keep: true };
    const chunks: Blob[] = [];

    recorder.addEventListener("dataavailable", (event) => {
      if (event.data.size > 0) {
        chunks.push(event.data);
      }
    });

    recorder.addEventListener("stop", () => {
      setRecording(recorderRef.current !== null);

      if (!take.keep) return;

      const audioBlob = new Blob(chunks, {
        type: recorder.mimeType || "audio/webm",
      });

      if (audioBlob.size > 0) {
        void uploadRecording(audioBlob);
      } else {
        setRecordingError("No audio was captured. Please try recording again.");
      }
    });

    try {
      recorder.start();
      recorderRef.current = take;
      setRecording(true);
      setRecordingError(null);
    } catch {
      // The answer is still transcribed; only the recording is skipped.
    }
  };

  const stopRecorder = (keep: boolean) => {
    const take = recorderRef.current;

    if (!take) return;

    take.keep = keep;
    recorderRef.current = null;

    if (take.recorder.state !== "inactive") {
      take.recorder.stop();
    }
  };

  const answer = useSpokenAnswer({
    sessionId,
    paused,
    ended,
    onMicrophoneOpen: (stream) => {
      autoSendAttempted.current = false;
      setAutoSendFailed(false);
      visualMetricsRef.current = null;

      if (visualEnabled && !codingQuestion) {
        cameraRef.current?.startAnswer();
      }

      startRecorder(stream);
    },
    onMicrophoneClose: (keep) => {
      if (visualEnabled && !codingQuestion && cameraRef.current) {
        const metrics = cameraRef.current.finishAnswer();

        visualMetricsRef.current = keep && metrics.samples > 0 ? metrics : null;

        if (
          process.env.NODE_ENV === "development" &&
          visualMetricsRef.current
        ) {
          console.info(
            "[Visual analysis] Answer metrics:",
            visualMetricsRef.current,
          );
        }
      }

      stopRecorder(keep);
    },
    onReview: (transcript, words) => {
      setInput(transcript);
      spokenWordsRef.current = words.length > 0 ? words : null;
      setTyping(false);
    },
  });

  const speech = useInterviewerSpeech({
    sessionId,
    messages,
    paused,
    ended,
    // Never speak over the microphone, an upload or the recording preview.
    audioBusy: preflight || answer.active || recording || uploading,
    processing: sending,
  });

  // The speech controller speaks the newly persisted closing message. Let
  // playback settle before opening the report, even if audio fails.
  useEffect(() => {
    if (!conversationalExit || !ended || !["idle", "unsupported", "blocked", "error"].includes(speech.status)) return;
    const timer = window.setTimeout(onFeedback, 2200);
    return () => window.clearTimeout(timer);
  }, [conversationalExit, ended, speech.status, onFeedback]);

  const showAnswerBox =
    !answer.active &&
    (answer.status === "review" ||
      answer.status === "unsupported" ||
      typing ||
      input.trim().length > 0);

  // Uploading must finish first: the upload is checked against the current
  // question, which changes once the answer is saved.
  const canSend =
    showAnswerBox &&
    input.trim().length > 0 &&
    !sending &&
    !disabled &&
    !recording &&
    !uploading;

  const micDisabled = answer.listening
    ? false
    : preflight ||
      disabled ||
      sending ||
      uploading ||
      recording ||
      speech.speaking ||
      answer.active ||
      !answer.supported;

  const micHint = !answer.supported
    ? "Voice answers aren't available in this browser."
    : answer.status === "starting"
      ? "Starting the microphone…"
      : answer.listening
        ? "Listening… select Stop & send when you're done."
        : answer.status === "finishing"
          ? "Finishing your answer…"
          : speech.speaking
            ? "You can answer when the interviewer finishes. Select Skip to answer now."
            : uploading
              ? "Uploading recording…"
              : answer.status === "review"
                ? "Tap the microphone to record again."
                : "Select Record answer and speak naturally.";

  const sendSpokenAnswer = async () => {
    if (!canSend) return false;

    const saved = await onSend(
      spokenWordsRef.current ?? undefined,
      visualEnabled ? (visualMetricsRef.current ?? undefined) : undefined,
    );

    if (saved) {
      visualMetricsRef.current = null;
      spokenWordsRef.current = null;
      setTyping(false);
      answer.reset();
    }
    return saved;
  };

  // Successful speech goes straight to the interviewer. Retain manual
  // recovery for partial transcripts, pauses and failed message requests.
  const autoSubmitEligible =
    answer.status === "review" &&
    !answer.problem &&
    answer.stopReason !== "paused" &&
    answer.stopReason !== "no-speech" &&
    answer.transcript.trim().length > 0 &&
    !typing &&
    !autoSendFailed;

  const submitRecognizedAnswer = useEffectEvent(async () => {
    if (autoSendAttempted.current) return;
    autoSendAttempted.current = true;
    const saved = await sendSpokenAnswer();
    if (!saved) setAutoSendFailed(true);
  });

  useEffect(() => {
    if (!autoSubmitEligible || !canSend) return;

    const timer = window.setTimeout(() => {
      void submitRecognizedAnswer();
    }, 0);

    return () => window.clearTimeout(timer);
  }, [autoSubmitEligible, canSend]);

  const typeInstead = () => {
    visualMetricsRef.current = null;
    spokenWordsRef.current = null;
    setTyping(true);
    answer.reset();
  };

  const transcriptScrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const panel = transcriptScrollRef.current;
    if (panel) panel.scrollTop = panel.scrollHeight;
  }, [messages, preflight]);

  const deviceCheckUI = (
    <section className="space-y-3 rounded-xl border border-line-subtle bg-card p-4 text-sm">
      <h2 className="font-semibold text-primary">Before you begin</h2>
      <p className="text-secondary">
        Enable your microphone{visualEnabled ? " and camera" : ""}, then start
        to hear the interviewer.
      </p>
      <button
        type="button"
        onClick={() => void checkMicrophone()}
        disabled={micCheck === "checking"}
        className="rounded-lg bg-tinted px-4 py-2 font-semibold text-primary"
      >
        {micCheck === "ready"
          ? "Microphone ready ✓"
          : micCheck === "checking"
            ? "Checking…"
            : "Enable microphone"}
      </button>
      {micCheck === "failed" && (
        <p role="alert">
          Microphone unavailable. Check browser permissions or continue with
          typed answers.
        </p>
      )}
      {visualEnabled && (
        <p className="text-secondary">
          {cameraStatus === "ready" || cameraStatus === "calibrating"
            ? "Camera ready ✓"
            : cameraStatus === "loading"
              ? "Camera loading…"
              : "Use the camera button below the preview to enable video."}
        </p>
      )}
      <button
        type="button"
        disabled={
          micCheck === "idle" ||
          micCheck === "checking" ||
          cameraStatus === "loading"
        }
        onClick={() => {
          speech.unlock?.();
          setDevicesStarted(true);
          if (micCheck !== "ready") setTyping(true);
        }}
        className="block rounded-lg bg-cta px-4 py-3 font-semibold text-white disabled:opacity-50"
      >
        {micCheck === "ready" &&
        (!visualEnabled ||
          cameraStatus === "ready" ||
          cameraStatus === "calibrating")
          ? "Start interview"
          : "Continue with available devices"}
      </button>
    </section>
  );

  const answerUI = (
    <>
      <SpokenAnswerPanel
        answer={answer}
        input={input}
        setInput={setInput}
        showAnswerBox={showAnswerBox && !autoSubmitEligible}
        canSend={canSend}
        sending={sending}
        onSend={() => {
          void sendSpokenAnswer();
        }}
        onTypeInstead={typeInstead}
        hideIdleFallback
        onRecordAgain={answer.start}
        recordAgainDisabled={micDisabled}
      />

      {autoSubmitEligible && (
        <p role="status" className="text-sm text-secondary">
          {sending ? "Sending your answer…" : "Preparing your answer…"}
        </p>
      )}
      {autoSendFailed && (
        <p role="alert" className="text-sm text-red-600">
          Your answer could not be submitted automatically. Please retry below.
        </p>
      )}
      {recordingError && (
        <div
          role="alert"
          className="w-full max-w-xl space-y-2 rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-800"
        >
          <p className="font-semibold">Your recording wasn&apos;t saved.</p>
          <p>{recordingError}</p>
        </div>
      )}
    </>
  );

  return (
    <div className="h-full overflow-y-auto p-3 md:p-4">
      <div className={cn("grid min-h-full gap-4 xl:h-full xl:min-h-0", codingQuestion ? "xl:grid-cols-[minmax(200px,0.7fr)_minmax(0,2fr)_minmax(250px,0.9fr)]" : "xl:grid-cols-[minmax(0,2fr)_minmax(300px,1fr)]")}>
        <div className={cn("flex min-w-0 flex-col", codingQuestion ? "self-start" : "min-h-[420px]")}>
          {visualEnabled ? (
            <VisualAnalysisPanel
              key={sessionId}
              compact={Boolean(codingQuestion)}
              onController={onCameraController}
              disabled={paused || ended || disabled}
              onStatusChange={setCameraStatus}
              controls={
                <>
                  <button
                    type="button"
                    onClick={answer.listening ? answer.stop : answer.start}
                    disabled={micDisabled}
                    aria-label={
                      answer.listening
                        ? "Stop and send answer"
                        : "Record answer"
                    }
                    className={cn(
                      "inline-flex h-11 items-center justify-center gap-2 rounded-full px-4 text-sm font-semibold text-white disabled:opacity-50",
                      answer.listening
                        ? "bg-red-700"
                        : "bg-slate-700 hover:bg-slate-600",
                    )}
                  >
                    {answer.listening ? (
                      <Square className="size-5" />
                    ) : (
                      <Mic className="size-5" />
                    )}
                    {answer.status === "starting"
                      ? "Get ready…"
                      : answer.listening
                        ? "Stop & send"
                        : "Record answer"}
                  </button>
                  {videoControls}
                </>
              }
            />
          ) : (
            <section className="flex min-h-[360px] flex-1 flex-col items-center justify-center gap-6 rounded-xl border border-line-subtle bg-card p-6 text-center">
              <div
                className="flex size-48 items-center justify-center gap-1.5 rounded-full border border-cta/30 bg-tinted shadow-sm"
                aria-hidden="true"
              >
                {[24, 40, 65, 45, 90, 60, 100, 72, 46, 80, 54, 32, 18].map(
                  (height, index) => (
                    <span
                      key={index}
                      className={cn(
                        "w-1.5 rounded-full bg-cta transition-opacity",
                        speech.speaking || answer.listening
                          ? "motion-safe:animate-pulse"
                          : "opacity-40",
                      )}
                      style={{
                        height: `${height}px`,
                        animationDelay: `${index * 90}ms`,
                      }}
                    />
                  ),
                )}
              </div>
              <div>
                <h2 className="text-2xl font-semibold text-primary">Amy</h2>
                <p className="text-sm text-secondary">AI Interviewer</p>
              </div>
              <p role="status" className="text-sm text-secondary">
                {preflight
                  ? "Set up your microphone to begin"
                  : ended
                    ? "Interview complete"
                    : paused
                      ? "Interview paused"
                      : speech.speaking
                        ? "Amy is speaking…"
                        : answer.listening
                          ? "Listening to your answer…"
                          : sending || answer.active || uploading
                            ? "Processing…"
                            : "Ready for your answer"}
              </p>
              {!preflight && !ended && (
                <button
                  type="button"
                  onClick={answer.listening ? answer.stop : answer.start}
                  disabled={micDisabled}
                  aria-label={
                    answer.listening ? "Stop and send answer" : "Record answer"
                  }
                  className={cn(
                    "inline-flex h-14 items-center justify-center gap-2 rounded-full px-6 font-semibold text-white disabled:opacity-50",
                    answer.listening
                      ? "bg-red-700"
                      : "bg-cta hover:bg-cta-hover",
                  )}
                >
                  {answer.listening ? (
                    <Square className="size-5" />
                  ) : (
                    <Mic className="size-5" />
                  )}
                  {answer.status === "starting"
                    ? "Get ready…"
                    : answer.listening
                      ? "Stop & send"
                      : "Record answer"}
                </button>
              )}
            </section>
          )}
          <p
            role="status"
            className="px-2 py-2 text-center text-xs text-secondary"
          >
            {ended
              ? "Interview complete"
              : paused
                ? "Interview paused"
                : micHint}
          </p>
        </div>
        {codingQuestion && <CodingWorkspace key={codingQuestion.id} question={codingQuestion} disabled={disabled || sending || preflight || answer.active || recording || uploading || speech.speaking || input.trim().length > 0} onSubmit={onSubmitCode} />}
        <aside className="flex min-h-[400px] min-w-0 flex-col overflow-hidden rounded-xl border border-line-subtle bg-card xl:min-h-0">
          <h2 className="shrink-0 border-b-2 border-cta px-4 py-3 text-center text-sm font-semibold text-primary">
            Transcript
          </h2>
          <div
            ref={transcriptScrollRef}
            className="min-h-32 flex-1 space-y-4 overflow-y-auto p-4 xl:min-h-0"
          >
            {!preflight &&
              messages.map((message) => {
                const mine = message.role === "candidate";
                return (
                  <div
                    key={message.id}
                    className={cn(
                      "flex flex-col gap-1",
                      mine ? "items-end" : "items-start",
                    )}
                  >
                    <span className="text-xs font-semibold text-secondary">
                      {mine ? "You" : "Interview Bot"}
                    </span>
                    <p
                      className={cn(
                        "max-w-[95%] whitespace-pre-wrap break-words rounded-lg px-3 py-2 text-sm leading-relaxed",
                        mine
                          ? "bg-tinted text-primary"
                          : "border border-line-subtle bg-app text-primary",
                      )}
                    >
                      {message.role === "interviewer" ? interviewDialogue(message.content) : message.content}
                    </p>
                  </div>
                );
              })}
          </div>
          <div className="max-h-[55%] shrink-0 space-y-3 overflow-y-auto border-t border-line-subtle p-3">
            {preflight ? (
              deviceCheckUI
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2 text-xs text-secondary">
                  <span>
                    {speech.speaking
                      ? "Interviewer speaking…"
                      : speech.status === "blocked"
                        ? "Audio blocked. Select Replay."
                        : speech.status === "waiting" ||
                            speech.status === "processing"
                          ? "Preparing next question…"
                          : "Interviewer"}
                  </span>
                  <button
                    type="button"
                    disabled={!speech.canReplay}
                    onClick={() => {
                      speech.unlock?.();
                      speech.replay();
                    }}
                    className="rounded-md bg-tinted px-3 py-2 disabled:opacity-50"
                  >
                    Replay
                  </button>
                  {speech.canSkip && (
                    <button
                      type="button"
                      onClick={speech.skip}
                      className="rounded-md bg-tinted px-3 py-2"
                    >
                      Skip
                    </button>
                  )}
                </div>
                {answerUI}
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

export function AvatarMode({
  input,
  setInput,
  onSend,
}: {
  input: string;
  setInput: (value: string) => void;
  onSend: () => void;
}) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-1 items-center justify-center">
        <div className="flex h-[300px] w-[500px] items-center justify-center rounded-xl border border-gray-200 bg-gray-100">
          <User className="h-20 w-20 text-gray-400" />
        </div>
      </div>

      <div className="border-t border-gray-200 px-4 py-4 md:px-10">
        <div className="flex items-center gap-2 rounded-xl bg-gray-100 px-4 py-3">
          <input
            type="text"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                onSend();
              }
            }}
            placeholder="Write a message..."
            className="flex-1 bg-transparent text-sm focus:outline-none"
          />

          <button
            type="button"
            onClick={onSend}
            className="rounded-lg p-2 transition-colors hover:bg-gray-200"
          >
            <Send className="h-4 w-4 text-gray-600" />
          </button>
        </div>
      </div>
    </div>
  );
}
