import type {
  FillerMetrics,
} from "@/lib/feedback/feedback-state";

interface FillerMetricProps {
  result: FillerMetrics | null;
}

export default function FillerMetric({
  result,
}: FillerMetricProps) {
  return (
    <section aria-label="Filler-word analysis">
      <h3 className="mb-2 text-sm font-semibold text-primary">
        Filler Words
      </h3>

      {!result ? (
        <p className="text-sm text-secondary">
          Filler analysis will appear when feedback is available.
        </p>
      ) : result.status === "failed" ? (
        <p role="alert" className="text-sm text-secondary">
          Filler-word analysis could not be completed.
        </p>
      ) : result.status === "unavailable" ? (
        <p className="text-sm text-secondary">
          Filler-word analysis is unavailable for this interview.
        </p>
      ) : (
        <>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-primary">
              {result.data.totalFillers}
            </span>

            <span className="text-sm text-secondary">
              occurrences
            </span>
          </div>

          <p className="mt-1 text-sm text-secondary">
            {result.data.fillerPercentage}% of analyzed spoken words
          </p>

          {result.data.breakdown.length > 0 ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {result.data.breakdown.map(({ word, count }) => (
                <span
                  key={word}
                  className="rounded-full border border-line-subtle bg-card px-3 py-1 text-sm text-primary"
                >
                  {word} · {count}
                </span>
              ))}
            </div>
          ) : (
            <p className="mt-2 text-sm text-secondary">
              No filler words identified.
            </p>
          )}

          <p className="mt-3 text-xs text-secondary">
            AI-assisted analysis of {result.data.wordCount} spoken words.
          </p>
        </>
      )}
    </section>
  );
}
