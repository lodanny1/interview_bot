// Server-side call to the backend for Performance Progress Tracking (Issue #36).
//   GET /progress -> the signed-in user's progress across completed interviews
import "server-only";

import { parseProgressResponse, type PerformanceProgress } from "./progress-state";

export type ProgressResult =
  | { ok: true; progress: PerformanceProgress }
  | { ok: false; reason: "unauthenticated" | "unavailable" };

export async function loadPerformanceProgress(idToken: string): Promise<ProgressResult> {
  const base = process.env.BACKEND_URL || null;
  if (!base) {
    console.error("BACKEND_URL is not configured.");
    return { ok: false, reason: "unavailable" };
  }

  try {
    const response = await fetch(`${base}/progress`, {
      headers: { Authorization: `Bearer ${idToken}` },
      cache: "no-store",
    });

    if (response.status === 401 || response.status === 403) {
      return { ok: false, reason: "unauthenticated" };
    }

    if (response.status !== 200) {
      console.error(`Progress request failed with status ${response.status}`);
      return { ok: false, reason: "unavailable" };
    }

    const progress = parseProgressResponse(await response.json().catch(() => null));
    if (!progress) {
      console.error("Progress request returned an unexpected response body.");
      return { ok: false, reason: "unavailable" };
    }

    return { ok: true, progress };
  } catch (error) {
    console.error("Progress request failed:", error);
    return { ok: false, reason: "unavailable" };
  }
}
