import type {
  VisualFeedback,
} from "@/lib/feedback/visual-feedback";

const LABELS: Record<string, string> = {
  browLowering: "Brow lowering",
  browRaising: "Brow raising",
  frowning: "Frowning",
  lipPressing: "Lip pressing",
  smiling: "Smiling",
  eyeSquinting: "Eye squinting",
  jawOpening: "Jaw opening",
};

function percentage(value: number | null) {
  return value === null ? "Unavailable" : `${value.toFixed(1)}%`;
}

function clock(seconds: number) {
  const total = Math.floor(seconds);

  return [
    Math.floor(total / 60),
    total % 60,
  ].map(value => String(value).padStart(2, "0")).join(":");
}

function Metric({
  label,
  value,
  percentageValue = false,
}: {
  label: string;
  value: number | null;
  percentageValue?: boolean;
}) {
  return (
    <div className="rounded-lg border border-gray-200 p-3">
      <p className="text-xs text-gray-500">{label}</p>

      <p className="mt-1 text-lg font-semibold text-gray-900">
        {value === null
          ? "Unavailable"
          : percentageValue
            ? percentage(value)
            : value}
      </p>

      {percentageValue && value !== null && (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-gray-100">
          <div
            className="h-full rounded-full bg-gray-600"
            style={{ width: `${value}%` }}
          />
        </div>
      )}
    </div>
  );
}

function mergeEvents(events: VisualFeedback["events"]) {
  const merged: VisualFeedback["events"] = [];

  const sorted = [...events].sort(
    (a, b) =>
      a.questionNumber - b.questionNumber ||
      a.behavior.localeCompare(b.behavior) ||
      a.startSeconds - b.startSeconds
  );

  for (const event of sorted) {
    const previous = merged[merged.length - 1];

    if (
      previous &&
      previous.messageId === event.messageId &&
      previous.behavior === event.behavior &&
      event.startSeconds <= previous.endSeconds + 0.05
    ) {
      previous.endSeconds = Math.max(
        previous.endSeconds,
        event.endSeconds
      );

      previous.evidenceQuality = Math.min(
        previous.evidenceQuality,
        event.evidenceQuality
      );
    } else {
      merged.push({ ...event });
    }
  }

  return merged.sort(
    (a, b) =>
      a.questionNumber - b.questionNumber ||
      a.startSeconds - b.startSeconds
  );
}

export default function VisualFeedbackCard({
  visual,
}: {
  visual: VisualFeedback;
}) {
  return (
    <section
      aria-label="Visual presentation analysis"
      className="space-y-4 border-t border-gray-200 pt-4"
    >
      <div>
        <h3 className="font-semibold text-gray-900">
          Visual presentation analysis
        </h3>

        <p className="mt-1 text-xs text-gray-500">
          Analyzed {visual.answersAnalyzed} of{" "}
          {visual.answersSubmitted} submitted answers.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Metric
          label="Camera-facing gaze"
          value={visual.cameraFacingPercentage}
          percentageValue
        />

        <Metric
          label="Posture relative to baseline"
          value={
            visual.slouchingPercentage === null
              ? null
              : 100 - visual.slouchingPercentage
          }
          percentageValue
        />

        <Metric
          label="Hand movement events"
          value={visual.handMovementEvents}
        />

        <Metric
          label="Evidence quality"
          value={visual.evidenceQuality}
          percentageValue
        />

        <Metric
          label="Face coverage"
          value={visual.faceCoverage}
          percentageValue
        />

        <Metric
          label="Head movement events"
          value={visual.headMovementEvents}
        />
      </div>

      <div className="text-xs leading-relaxed text-gray-500">
        {visual.samples} analyzed samples.
        Evidence quality describes measurement conditions,
        not validated model accuracy.
        Gaze is an estimate of camera-facing direction.
      </div>

      {visual.coaching ? (
        <div className="space-y-2 rounded-lg bg-gray-50 p-3">
          <h4 className="text-sm font-semibold text-gray-900">
            AI presentation coaching
          </h4>

          <p className="text-sm leading-relaxed text-gray-700">
            {visual.coaching.summary}
          </p>

          <ul className="list-disc space-y-1 pl-4 text-sm text-gray-600">
            {visual.coaching.suggestions.map((suggestion, index) => (
              <li key={index}>{suggestion}</li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="text-xs text-gray-500">
          AI presentation coaching is unavailable.
          Your measured statistics are still available.
        </p>
      )}

      <div>
        <h4 className="mb-2 text-sm font-semibold text-gray-900">
          Per-answer breakdown
        </h4>

        <div className="space-y-2">
          {visual.answers.map(answer => (
            <details
              key={answer.messageId}
              className="rounded-lg border border-gray-200 p-3"
            >
              <summary className="cursor-pointer text-sm font-medium text-gray-800">
                Answer {answer.questionNumber}
              </summary>

              {visual.coaching?.answerCoaching
                ?.filter(item =>
                  item.answerNumber === answer.questionNumber
                )
                .map(item => (
                  <div
                    key={item.answerNumber}
                    className="mt-4 space-y-4"
                  >
                    <div>
                      <h5 className="text-sm font-semibold text-gray-900">
                        Delivery and presentation
                      </h5>
                      <p className="mt-1 text-sm leading-relaxed text-gray-600">
                        {item.observation}
                      </p>
                    </div>

                    <div>
                      <h5 className="text-sm font-semibold text-gray-900">
                        What to improve
                      </h5>
                      <p className="mt-1 text-sm leading-relaxed text-gray-600">
                        {item.improvement}
                      </p>
                    </div>

                    <div className="rounded-lg bg-gray-50 p-3">
                      <h5 className="text-sm font-semibold text-gray-900">
                        Practice exercise
                      </h5>
                      <p className="mt-1 text-sm leading-relaxed text-gray-600">
                        {item.exercise}
                      </p>
                    </div>
                  </div>
                ))}

              <h5 className="mt-4 text-xs font-semibold uppercase tracking-wide text-gray-500">
                Supporting measurements
              </h5>

              <dl className="mt-3 space-y-2 text-xs text-gray-600">
                <div className="flex justify-between gap-2">
                  <dt>Camera-facing gaze</dt>
                  <dd>{percentage(answer.cameraFacingPercentage)}</dd>
                </div>

                <div className="flex justify-between gap-2">
                  <dt>Posture relative to baseline</dt>
                  <dd>
                    {percentage(
                      answer.slouchingPercentage === null
                        ? null
                        : 100 - answer.slouchingPercentage
                    )}
                  </dd>
                </div>

                <div className="flex justify-between gap-2">
                  <dt>Evidence quality</dt>
                  <dd>{percentage(answer.evidenceQuality)}</dd>
                </div>

                <div className="flex justify-between gap-2">
                  <dt>Hand movements</dt>
                  <dd>{answer.handMovementEvents ?? "Unavailable"}</dd>
                </div>

                <div className="flex justify-between gap-2">
                  <dt>Samples</dt>
                  <dd>{answer.samples}</dd>
                </div>
              </dl>
            </details>
          ))}
        </div>
      </div>

      <div>
        <h4 className="mb-2 text-sm font-semibold text-gray-900">
          Observed facial movements
        </h4>

        {visual.events.length === 0 ? (
          <p className="text-xs text-gray-500">
            No sustained facial movements met the detection
            threshold in the analyzed samples.
          </p>
        ) : (
          <div className="max-h-72 space-y-2 overflow-y-auto">
            {mergeEvents(visual.events).map((event, index) => (
              <div
                key={`${event.messageId}-${index}`}
                className="rounded-lg border border-gray-200 p-3"
              >
                <p className="text-sm font-medium text-gray-800">
                  {LABELS[event.behavior] ?? event.behavior}
                </p>

                <p className="mt-1 text-xs text-gray-500">
                  Answer {event.questionNumber} ·{" "}
                  {clock(event.startSeconds)}–{clock(event.endSeconds)}
                </p>

                <p className="mt-1 text-xs text-gray-500">
                  Evidence quality:{" "}
                  {percentage(event.evidenceQuality)}
                </p>
              </div>
            ))}
          </div>
        )}

        <p className="mt-2 text-xs leading-relaxed text-gray-400">
          Timestamps are relative to each analyzed answer.
          Facial movements are observations, not indicators of
          emotions or interview competency.
        </p>
      </div>
    </section>
  );
}
