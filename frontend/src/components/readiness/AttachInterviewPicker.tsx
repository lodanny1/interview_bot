"use client";

// Interview Readiness Summary (Issue #34). Links a finished practice session
// to a target job (the real interview it was practice for), or unlinks it.
// Target jobs come from /api/target-jobs; the link is saved through
// PUT /api/interview/readiness.

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";

import {
  READINESS_API_URL,
  READINESS_MESSAGES,
  formatInterviewDate,
  isInterviewDate,
} from "@/lib/readiness/readiness-state";

interface PickerJob {
  id: string;
  jobTitle: string;
  company: string | null;
  interviewDate: string | null;
}

interface AttachInterviewPickerProps {
  sessionId: string;
  currentTargetJobId: string | null;
  onSaved: () => void;
  onCancel?: () => void;
}

export const PICKER_COPY = {
  label: "Which interview was this practice for?",
  placeholder: "Choose a target job",
  link: "Link practice",
  unlink: "Unlink",
  cancel: "Cancel",
  loading: "Loading target jobs…",
  noDateNote:
    "This target job has no interview date yet. Add one on the Target Jobs page to see a countdown.",
} as const;

function toPickerJob(raw: unknown): PickerJob | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  if (typeof row.id !== "string" || typeof row.job_title !== "string") return null;

  return {
    id: row.id,
    jobTitle: row.job_title,
    company: typeof row.company === "string" && row.company ? row.company : null,
    interviewDate: isInterviewDate(row.interview_date) ? row.interview_date : null,
  };
}

function optionLabel(job: PickerJob) {
  const name = job.company ? `${job.jobTitle} — ${job.company}` : job.jobTitle;
  return job.interviewDate ? `${name} · ${formatInterviewDate(job.interviewDate)}` : `${name} · no date`;
}

export function AttachInterviewPicker({
  sessionId,
  currentTargetJobId,
  onSaved,
  onCancel,
}: AttachInterviewPickerProps) {
  const selectId = useId();
  const [jobs, setJobs] = useState<PickerJob[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [selected, setSelected] = useState(currentTargetJobId ?? "");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      try {
        const response = await fetch("/api/target-jobs", {
          cache: "no-store",
          signal: controller.signal,
        });
        const body = await response.json().catch(() => null);

        if (!response.ok || !Array.isArray(body?.targetJobs)) {
          throw new Error("Unable to load target jobs");
        }

        if (!controller.signal.aborted) {
          setJobs(
            (body.targetJobs as unknown[])
              .map(toPickerJob)
              .filter((job): job is PickerJob => job !== null)
          );
        }
      } catch {
        if (!controller.signal.aborted) setLoadFailed(true);
      }
    }

    void load();
    return () => controller.abort();
  }, []);

  async function save(targetJobId: string | null) {
    setSaving(true);
    setSaveError(null);

    try {
      const response = await fetch(READINESS_API_URL, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, targetJobId }),
      });

      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(
          typeof body?.error === "string" && response.status !== 503
            ? body.error
            : READINESS_MESSAGES.attachError
        );
      }

      onSaved();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : READINESS_MESSAGES.attachError);
    } finally {
      setSaving(false);
    }
  }

  if (loadFailed) {
    return (
      <p role="alert" className="mt-3 text-sm text-amber-800">
        {READINESS_MESSAGES.jobsError}{" "}
        <Link href="/target-job" className="font-medium underline">
          Open Target Jobs
        </Link>
      </p>
    );
  }

  if (!jobs) {
    return (
      <p role="status" className="mt-3 flex items-center gap-2 text-sm text-gray-500">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        {PICKER_COPY.loading}
      </p>
    );
  }

  if (jobs.length === 0) {
    return (
      <p className="mt-3 text-sm text-gray-600">
        {READINESS_MESSAGES.noJobs}{" "}
        <Link href="/target-job" className="font-medium text-gray-900 underline">
          Add one with its interview date
        </Link>
        .
      </p>
    );
  }

  const selectedJob = jobs.find((job) => job.id === selected) ?? null;

  return (
    <form
      className="mt-3 space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (selected) void save(selected);
      }}
    >
      <div>
        <label htmlFor={selectId} className="mb-1.5 block text-xs font-medium text-gray-700">
          {PICKER_COPY.label}
        </label>
        <select
          id={selectId}
          value={selected}
          disabled={saving}
          onChange={(event) => setSelected(event.target.value)}
          className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900"
        >
          <option value="">{PICKER_COPY.placeholder}</option>
          {jobs.map((job) => (
            <option key={job.id} value={job.id}>
              {optionLabel(job)}
            </option>
          ))}
        </select>
      </div>

      {selectedJob && !selectedJob.interviewDate && (
        <p className="text-xs text-gray-500">{PICKER_COPY.noDateNote}</p>
      )}

      {saveError && (
        <p role="alert" className="text-sm text-amber-800">
          {saveError}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={saving || !selected || selected === currentTargetJobId}
          className="inline-flex items-center gap-1.5 rounded-lg bg-gray-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-700 disabled:cursor-not-allowed disabled:bg-gray-300"
        >
          {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
          {PICKER_COPY.link}
        </button>

        {currentTargetJobId && (
          <button
            type="button"
            disabled={saving}
            onClick={() => void save(null)}
            className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            {PICKER_COPY.unlink}
          </button>
        )}

        {onCancel && (
          <button
            type="button"
            disabled={saving}
            onClick={onCancel}
            className="rounded-lg px-3 py-1.5 text-sm text-gray-600 hover:text-gray-900 disabled:opacity-50"
          >
            {PICKER_COPY.cancel}
          </button>
        )}
      </div>
    </form>
  );
}
