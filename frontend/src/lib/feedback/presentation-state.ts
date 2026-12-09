import {
  parseFillerMetrics,
  type FillerMetrics,
} from "./feedback-state";

import {
  parseVisualFeedback,
  type VisualFeedback,
} from "./visual-feedback";

export interface PresentationAnalysis {
  mode: string;
  visualFeedback: VisualFeedback | null;
  fillerMetrics: FillerMetrics | null;
  needsAI: boolean;
}

export function parsePresentation(
  value: unknown
): PresentationAnalysis | null {
  if (!value || typeof value !== "object") return null;

  const root = value as Record<string, unknown>;
  const body = root.presentation;

  if (!body || typeof body !== "object") return null;

  const data = body as Record<string, unknown>;

  return {
    mode: typeof data.mode === "string"
      ? data.mode
      : "",
    visualFeedback: data.visualFeedback
      ? parseVisualFeedback(data.visualFeedback)
      : null,
    fillerMetrics: data.fillerMetrics
      ? parseFillerMetrics(data.fillerMetrics)
      : null,
    needsAI: data.needsAI === true,
  };
}
