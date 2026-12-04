// Browser-side calls to /api/scheduled-interviews (Issue #43).

import {
  parseScheduledInterview,
  parseScheduledInterviewList,
  type ScheduledInterview,
  type ScheduledInterviewFieldErrors,
  type ScheduledInterviewInput,
} from "./scheduled-interview";

export const CALENDAR_MESSAGES = {
  loadFailed: "We couldn't load your interviews. Check your connection and try again.",
  saveFailed: "We couldn't save that interview. Please try again.",
  deleteFailed: "We couldn't delete that interview. Please try again.",
  checklistFailed: "We couldn't save your checklist. Your last change was undone.",
  signedOut: "Your session has ended. Please sign in again.",
  notFound: "That interview no longer exists. The calendar has been refreshed.",
} as const;

export type SaveResult =
  | { ok: true; interview: ScheduledInterview }
  | { ok: false; message: string; fieldErrors?: ScheduledInterviewFieldErrors; notFound?: boolean };

async function readJson(response: Response): Promise<unknown> {
  return response.json().catch(() => null);
}

function failureMessage(status: number, fallback: string): string {
  if (status === 401 || status === 403) return CALENDAR_MESSAGES.signedOut;
  if (status === 404) return CALENDAR_MESSAGES.notFound;
  return fallback;
}

export async function fetchScheduledInterviews(): Promise<ScheduledInterview[] | null> {
  try {
    const response = await fetch("/api/scheduled-interviews", { cache: "no-store" });
    if (!response.ok) return null;
    return parseScheduledInterviewList(await readJson(response));
  } catch {
    return null;
  }
}

export async function saveScheduledInterview(
  input: ScheduledInterviewInput,
  id?: string,
  fallback: string = CALENDAR_MESSAGES.saveFailed
): Promise<SaveResult> {
  try {
    const response = await fetch(
      id ? `/api/scheduled-interviews/${encodeURIComponent(id)}` : "/api/scheduled-interviews",
      {
        method: id ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      }
    );
    const body = (await readJson(response)) as Record<string, unknown> | null;

    if (!response.ok) {
      const fieldErrors =
        response.status === 400 && body?.fieldErrors && typeof body.fieldErrors === "object"
          ? (body.fieldErrors as ScheduledInterviewFieldErrors)
          : undefined;
      return {
        ok: false,
        message: fieldErrors
          ? "Please fix the highlighted fields."
          : failureMessage(response.status, fallback),
        fieldErrors,
        notFound: response.status === 404,
      };
    }

    const interview = parseScheduledInterview(body?.scheduledInterview);
    if (!interview) return { ok: false, message: fallback };
    return { ok: true, interview };
  } catch {
    return { ok: false, message: fallback };
  }
}

export async function deleteScheduledInterview(
  id: string
): Promise<{ ok: true } | { ok: false; message: string; notFound?: boolean }> {
  try {
    const response = await fetch(`/api/scheduled-interviews/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (response.ok) return { ok: true };
    return {
      ok: false,
      message: failureMessage(response.status, CALENDAR_MESSAGES.deleteFailed),
      notFound: response.status === 404,
    };
  } catch {
    return { ok: false, message: CALENDAR_MESSAGES.deleteFailed };
  }
}
