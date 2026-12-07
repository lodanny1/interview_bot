"use client";

// Add or edit a scheduled interview (Issue #43).

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Loader2, Trash2, X } from "lucide-react";

import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import { dateKey, timeKey } from "@/lib/calendar/calendar-dates";
import {
  DIFFICULTIES,
  DIFFICULTY_LABELS,
  DURATION_OPTIONS,
  INTERVIEW_TYPES,
  INTERVIEW_TYPE_LABELS,
  LIMITS,
  validateInterviewForm,
  type InterviewFormValues,
  type ScheduledInterview,
  type ScheduledInterviewFieldErrors,
  type ScheduledInterviewInput,
} from "@/lib/calendar/scheduled-interview";

export type FormSubmitResult =
  | { ok: true }
  | { ok: false; message: string; fieldErrors?: ScheduledInterviewFieldErrors };

interface Props {
  interview: ScheduledInterview | null; // null = adding a new one
  initialDate: Date;
  onSubmit: (input: ScheduledInterviewInput) => Promise<FormSubmitResult>;
  onDelete?: () => Promise<FormSubmitResult>;
  onClose: () => void;
}

function initialValues(interview: ScheduledInterview | null, date: Date): InterviewFormValues {
  if (interview) {
    const start = new Date(interview.scheduledAt);
    return {
      jobTitle: interview.jobTitle,
      company: interview.company ?? "",
      interviewType: interview.interviewType,
      difficulty: interview.difficulty ?? "",
      date: dateKey(start),
      time: timeKey(start),
      durationMinutes: interview.durationMinutes,
      notes: interview.notes ?? "",
    };
  }
  return {
    jobTitle: "",
    company: "",
    interviewType: "technical",
    difficulty: "",
    date: dateKey(date),
    time: "10:00",
    durationMinutes: 45,
    notes: "",
  };
}

const INPUT =
  "h-10 w-full rounded-lg border bg-card px-3 text-sm text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring";

function Field({
  label,
  error,
  required,
  children,
  htmlFor,
  className,
}: {
  label: string;
  error?: string;
  required?: boolean;
  children: ReactNode;
  htmlFor: string;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={htmlFor} className="text-[13px] font-medium text-secondary">
        {label}
        {required && <span className="text-error"> *</span>}
      </label>
      {children}
      {error && (
        <p id={`${htmlFor}-error`} className="text-xs text-error-text">
          {error}
        </p>
      )}
    </div>
  );
}

export function InterviewFormDialog({ interview, initialDate, onSubmit, onDelete, onClose }: Props) {
  const id = useId();
  const titleRef = useRef<HTMLInputElement>(null);
  const [values, setValues] = useState(() => initialValues(interview, initialDate));
  const [fieldErrors, setFieldErrors] = useState<ScheduledInterviewFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"saving" | "deleting" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    titleRef.current?.focus();
  }, []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  function set<K extends keyof InterviewFormValues>(key: K, value: InterviewFormValues[K]) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const { input, fieldErrors: errors } = validateInterviewForm(values);
    setFieldErrors(errors);
    if (!input) {
      setFormError("Please fix the highlighted fields.");
      return;
    }

    setBusy("saving");
    setFormError(null);
    const result = await onSubmit(
      interview ? { ...input, checklist: interview.checklist } : input
    );
    setBusy(null);

    if (!result.ok) {
      setFormError(result.message);
      if (result.fieldErrors) setFieldErrors(result.fieldErrors);
    }
  }

  async function handleDelete() {
    if (!onDelete) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setBusy("deleting");
    setFormError(null);
    const result = await onDelete();
    setBusy(null);
    if (!result.ok) {
      setFormError(result.message);
      setConfirmDelete(false);
    }
  }

  const fid = (name: string) => `${id}-${name}`;
  const describedBy = (name: keyof ScheduledInterviewFieldErrors) =>
    fieldErrors[name] ? `${fid(name)}-error` : undefined;
  const border = (name: keyof ScheduledInterviewFieldErrors) =>
    fieldErrors[name] ? "border-input-error" : "border-input-default";

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={fid("title")}
        className="max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-card p-6 shadow-xl sm:max-w-lg sm:rounded-2xl"
      >
        <div className="mb-5 flex items-start justify-between gap-4">
          <h2 id={fid("title")} className="text-xl font-semibold text-primary">
            {interview ? "Edit interview" : "Add upcoming interview"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={!!busy}
            aria-label="Close"
            className="rounded-lg p-1 text-tertiary hover:bg-hover hover:text-primary"
          >
            <X className="size-5" />
          </button>
        </div>

        <form noValidate onSubmit={handleSubmit} className="grid grid-cols-2 gap-4">
          <Field
            label="Job title"
            required
            htmlFor={fid("jobTitle")}
            error={fieldErrors.jobTitle}
            className="col-span-2"
          >
            <input
              ref={titleRef}
              id={fid("jobTitle")}
              value={values.jobTitle}
              maxLength={LIMITS.jobTitle}
              onChange={(e) => set("jobTitle", e.target.value)}
              placeholder="Senior Frontend Engineer"
              aria-invalid={!!fieldErrors.jobTitle}
              aria-describedby={describedBy("jobTitle")}
              className={cn(INPUT, border("jobTitle"))}
            />
          </Field>

          <Field
            label="Company"
            htmlFor={fid("company")}
            error={fieldErrors.company}
            className="col-span-2"
          >
            <input
              id={fid("company")}
              value={values.company}
              maxLength={LIMITS.company}
              onChange={(e) => set("company", e.target.value)}
              aria-invalid={!!fieldErrors.company}
              aria-describedby={describedBy("company")}
              className={cn(INPUT, border("company"))}
            />
          </Field>

          <Field label="Date" required htmlFor={fid("date")} error={fieldErrors.scheduledAt}>
            <input
              id={fid("date")}
              type="date"
              value={values.date}
              onChange={(e) => set("date", e.target.value)}
              aria-invalid={!!fieldErrors.scheduledAt}
              aria-describedby={describedBy("scheduledAt")}
              className={cn(INPUT, border("scheduledAt"))}
            />
          </Field>

          <Field label="Time" required htmlFor={fid("time")}>
            <input
              id={fid("time")}
              type="time"
              value={values.time}
              onChange={(e) => set("time", e.target.value)}
              aria-invalid={!!fieldErrors.scheduledAt}
              className={cn(INPUT, border("scheduledAt"))}
            />
          </Field>

          <Field label="Type" htmlFor={fid("type")} error={fieldErrors.interviewType}>
            <select
              id={fid("type")}
              value={values.interviewType}
              onChange={(e) =>
                set("interviewType", e.target.value as InterviewFormValues["interviewType"])
              }
              className={cn(INPUT, border("interviewType"))}
            >
              {INTERVIEW_TYPES.map((type) => (
                <option key={type} value={type}>
                  {INTERVIEW_TYPE_LABELS[type]}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Difficulty" htmlFor={fid("difficulty")} error={fieldErrors.difficulty}>
            <select
              id={fid("difficulty")}
              value={values.difficulty}
              onChange={(e) =>
                set("difficulty", e.target.value as InterviewFormValues["difficulty"])
              }
              className={cn(INPUT, border("difficulty"))}
            >
              <option value="">Not set</option>
              {DIFFICULTIES.map((level) => (
                <option key={level} value={level}>
                  {DIFFICULTY_LABELS[level]}
                </option>
              ))}
            </select>
          </Field>

          <Field
            label="Length"
            htmlFor={fid("duration")}
            error={fieldErrors.durationMinutes}
            className="col-span-2 sm:col-span-1"
          >
            <select
              id={fid("duration")}
              value={values.durationMinutes}
              onChange={(e) => set("durationMinutes", Number(e.target.value))}
              className={cn(INPUT, border("durationMinutes"))}
            >
              {(DURATION_OPTIONS as readonly number[]).includes(values.durationMinutes) ? null : (
                <option value={values.durationMinutes}>{values.durationMinutes} minutes</option>
              )}
              {DURATION_OPTIONS.map((minutes) => (
                <option key={minutes} value={minutes}>
                  {minutes} minutes
                </option>
              ))}
            </select>
          </Field>

          <Field
            label="Job Description"
            htmlFor={fid("notes")}
            error={fieldErrors.notes}
            className="col-span-2"
          >
            <textarea
              id={fid("notes")}
              value={values.notes}
              rows={6}
              maxLength={LIMITS.notes}
              onChange={(e) => set("notes", e.target.value)}
              placeholder="Paste the job description, responsibilities, and qualifications…"
              aria-invalid={!!fieldErrors.notes}
              aria-describedby={describedBy("notes")}
              className={cn(INPUT, "h-auto py-2", border("notes"))}
            />
          </Field>

          {formError && (
            <p role="alert" className="col-span-2 rounded-lg bg-error-bg px-3 py-2 text-sm text-error-text">
              {formError}
            </p>
          )}

          <div className="col-span-2 mt-1 flex flex-wrap items-center justify-between gap-3">
            {onDelete ? (
              <Button
                variant="danger"
                size="sm"
                onClick={handleDelete}
                disabled={!!busy}
              >
                {busy === "deleting" ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                ) : (
                  <Trash2 className="size-4" aria-hidden />
                )}
                {confirmDelete ? "Confirm delete" : "Delete"}
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button variant="soft" size="sm" onClick={onClose} disabled={!!busy}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={!!busy}>
                {busy === "saving" && <Loader2 className="size-4 animate-spin" aria-hidden />}
                {interview ? "Save changes" : "Add interview"}
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
