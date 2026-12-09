"use client";

import { PageContainer, PageHeader } from "@/components/layout/PageContainer";

import { canUse, useSubscriptionAccess } from "@/components/settings/SubscriptionAccess";
import { useActionState, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  ChevronDown,
  FileText,
  MessageSquareText,
  Mic,
  Lock,
  Paperclip,
  SlidersHorizontal,
  Video,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { InterviewMode, PracticeGoal } from "@/types/interview";
import { startInterviewAction } from "@/app/(protected)/interview/setup/actions";
import {
  INITIAL_INTERVIEW_SETUP_STATE,
  type InterviewSetupFormState,
} from "@/lib/interview/interview-form-state";
import {
  EXPERIENCE_LEVELS,
  FOCUS_AREAS,
  INDUSTRIES,
  ROLE_LEVELS,
  type Option,
} from "@/lib/interview/interview-options";
import { formatInterviewDate, isInterviewDate } from "@/lib/readiness/readiness-state";

const MODES: {
  value: InterviewMode;
  icon: typeof MessageSquareText;
  label: string;
  description: string;
}[] = [
  {
    value: "text",
    icon: MessageSquareText,
    label: "Text Chat",
    description: "Typing-based interview. Good for drafting structured responses.",
  },
  {
    value: "voice",
    icon: Mic,
    label: "Voice Only",
    description: "Conversational audio. Simulates phone screening environments.",
  },
  {
    value: "avatar",
    icon: Video,
    label: "Video Mockup",
    description: "Full camera and voice simulation. Highest pressure setting.",
  },
];

/* ---------------------------- Reusable pieces ---------------------------- */

const fieldBase =
  "w-full rounded-lg border bg-card px-4 py-3 text-sm text-primary " +
  "transition-colors focus:outline-none focus:ring-2 focus:ring-focus-ring/30";

function fieldBorder(hasError: boolean) {
  return hasError
    ? "border-input-error"
    : "border-input-default hover:border-input-hover focus:border-input-focus";
}

function SectionCard({
  icon: Icon,
  title,
  children,
}: {
  icon: typeof FileText;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-line-subtle bg-card p-6 shadow-sm">
      <div className="mb-5 flex items-center gap-2 border-b border-line-subtle pb-3">
        <Icon className="h-5 w-5 text-cta" aria-hidden />
        <h2 className="text-xl font-medium text-primary">{title}</h2>
      </div>
      {children}
    </section>
  );
}

function FieldLabel({ htmlFor, children }: { htmlFor?: string; children: React.ReactNode }) {
  return (
    <label
      htmlFor={htmlFor}
      className="mb-2 block font-mono text-xs uppercase tracking-wide text-secondary"
    >
      {children}
    </label>
  );
}

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="mt-1.5 text-xs text-error-text">
      {message}
    </p>
  );
}

function SelectField({
  name,
  label,
  value,
  onChange,
  placeholder,
  options,
  error,
}: {
  name: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  options: Option[];
  error?: string;
}) {
  const errorId = `${name}-error`;
  return (
    <div>
      <FieldLabel htmlFor={name}>{label}</FieldLabel>
      <div className="relative">
        <select
          id={name}
          name={name}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className={cn(fieldBase, fieldBorder(!!error), "appearance-none pr-10", !value && "text-secondary")}
        >
          <option value="">{placeholder}</option>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <ChevronDown
          className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-tertiary"
          aria-hidden
        />
      </div>
      <FieldError id={errorId} message={error} />
    </div>
  );
}

function RadioDot({ selected }: { selected: boolean }) {
  return (
    <span
      className={cn(
        "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2",
        selected ? "border-cta" : "border-line-strong"
      )}
      aria-hidden
    >
      {selected && <span className="h-2.5 w-2.5 rounded-full bg-cta" />}
    </span>
  );
}

function FormBanner({ state }: { state: InterviewSetupFormState }) {
  if (!state.formError) return null;
  return (
    <div
      role="alert"
      className="rounded-lg border border-input-error bg-error-bg px-4 py-3 text-sm text-error-text"
    >
      {state.formError}
      {state.signInAgain && (
        <>
          {" "}
          <Link href="/login" className="font-medium underline">
            Sign in again
          </Link>
        </>
      )}
    </div>
  );
}

/* --------------------------------- Form ---------------------------------- */

export default function InterviewSetupForm() {
  const { tier, upgrade } = useSubscriptionAccess();
  const router = useRouter();
  const [resumes, setResumes] = useState<
    { id: string; fileName: string }[]
  >([]);

  const [selectedResumeId, setSelectedResumeId] = useState("");
  const [resumesLoading, setResumesLoading] = useState(true);

  const [targetJobs, setTargetJobs] = useState<
    {
      id: string;
      jobTitle: string;
      company: string | null;
      description: string;
      industry: string;
      roleLevel: string;
      experienceLevel: string;
      // The real interview's date, "YYYY-MM-DD" (Issue #34).
      interviewDate: string | null;
      interviewType?: string;
    }[]
  >([]);
  const [selectedTargetJobId, setSelectedTargetJobId] = useState("");
  const [targetJobsLoading, setTargetJobsLoading] = useState(true);
  const [state, formAction, isPending] = useActionState(
    startInterviewAction,
    INITIAL_INTERVIEW_SETUP_STATE
  );
  const errors = state.fieldErrors ?? {};

  // "general" is the default because the "Choose interview" calendar picker doesn't exist yet.
  const [goal, setGoal] = useState<PracticeGoal>("general");
  const [title, setTitle] = useState("");
  const [industry, setIndustry] = useState("");
  const [roleLevel, setRoleLevel] = useState("");
  const [experience, setExperience] = useState("");
  const [focus, setFocus] = useState("");
  const [mode, setMode] = useState<InterviewMode>(canUse(tier, "STANDARD") ? "voice" : "text");
  const [jobDescription, setJobDescription] = useState("");
  useEffect(() => {
    if (state.requiredTier) upgrade({ tier: state.requiredTier, feature: state.requiredTier === "PRO" ? "Video interviews" : "More interviews or voice practice" });
    // Only open on a new server response.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  useEffect(() => {
    let cancelled = false;

    async function loadSavedResumes() {
      try {
        const response = await fetch("/api/resume", {
          method: "GET",
          cache: "no-store",
        });

        if (!response.ok) {
          return;
        }

        const body = await response.json();

        if (!cancelled && Array.isArray(body?.resumes)) {
          setResumes(
            body.resumes
              .filter(
                (resume: unknown): resume is {
                  id: string;
                  fileName: string;
                } =>
                  Boolean(
                    resume &&
                      typeof resume === "object" &&
                      typeof (resume as { id?: unknown }).id === "string" &&
                      typeof (resume as { fileName?: unknown }).fileName === "string"
                  )
              )
              .map(
                (resume: {
                  id: string;
                  fileName: string;
                }) => ({
                  id: resume.id,
                  fileName: resume.fileName,
                })
              )
          );
        }
      } finally {
        if (!cancelled) {
          setResumesLoading(false);
        }
      }
    }

    loadSavedResumes();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function loadTargetJobs() {
      try {
        const response = await fetch("/api/target-jobs", {
          cache: "no-store",
        });

        if (!response.ok) return;

        const body = await response.json();

        if (!cancelled && Array.isArray(body?.targetJobs)) {
          setTargetJobs(
            body.targetJobs.map(
              (job: {
                id: string;
                job_title: string;
                company: string | null;
                description: string;
                industry?: string | null;
                role_level?: string | null;
                experience_level?: string | null;
                interview_date?: unknown;
                interview_type?: string;
              }) => ({
                id: job.id,
                jobTitle: job.job_title,
                company: job.company,
                description: job.description,
                industry: INDUSTRIES.some((item) => item.value === job.industry) ? job.industry! : "",
                roleLevel: ROLE_LEVELS.some((item) => item.value === job.role_level) ? job.role_level! : "",
                experienceLevel: EXPERIENCE_LEVELS.some((item) => item.value === job.experience_level) ? job.experience_level! : "",
                interviewType: job.interview_type,
                interviewDate: isInterviewDate(job.interview_date)
                  ? job.interview_date
                  : null,
              })
            )
          );
        }
      } finally {
        if (!cancelled) {
          setTargetJobsLoading(false);
        }
      }
    }

    loadTargetJobs();

    return () => {
      cancelled = true;
    };
  }, []);


  return (
    <form action={formAction} noValidate className="w-full text-primary">
      {/* Values held in buttons rather than inputs */}
      <input type="hidden" name="goal" value={goal} />
      <input type="hidden" name="mode" value={mode} />
      <input
        type="hidden"
        name="resumeId"
        value={selectedResumeId}
      />
      <input
        type="hidden"
        name="targetJobId"
        value={goal === "specific" ? selectedTargetJobId : ""}
      />
      <input
        type="hidden"
        name="jobDescription"
        value={jobDescription}
      />

      {/* Top bar */}
      <header className="flex items-center justify-between border-b border-line-subtle bg-card px-4 py-4 md:px-10">
        <button
          type="button"
          onClick={() => router.back()}
          aria-label="Close"
          className="rounded-md p-1 text-primary transition-colors hover:bg-hover"
        >
          <X className="h-6 w-6" />
        </button>
        <button
          type="submit"
          disabled={isPending}
          className="inline-flex items-center gap-2 rounded-md bg-cta px-6 py-3 text-sm font-semibold text-inverse transition-colors hover:bg-cta-hover active:bg-cta-pressed disabled:cursor-not-allowed disabled:bg-cta-disabled"
        >
          {isPending ? "Starting..." : "Start Session"}
          {!isPending && <ArrowRight className="h-4 w-4" />}
        </button>
      </header>

      <PageContainer>
        <PageHeader title="New Practice Interview" />

        <FormBanner state={state} />

        {/* Practice Goals */}
        <section>
          <h2 className="text-2xl font-medium text-primary">Practice Goals</h2>
          <p className="mt-1 text-sm text-secondary">
            Choose whether you want a general practice session or want to prepare for a
            scheduled interview.
          </p>

          <div role="radiogroup" aria-label="Practice goal" className="mt-4 grid grid-cols-2 gap-6">
            {(
              [
                {
                  value: "general",
                  title: "General Practice",
                  body: "Practice freely without attaching this session to a real interview.",
                  cta: "Start from scratch",
                },
                {
                  value: "specific",
                  title: "Prepare for a Specific Interview",
                  body: "Use a scheduled calendar interview to prefill context and track progress.",
                  cta: "Choose interview",
                },
              ] as const
            ).map((g) => {
              const selected = goal === g.value;
              return (
                <button
                  key={g.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => {
                    setGoal(g.value);
                    if (g.value === "general") {
                      setSelectedTargetJobId("");
                      setJobDescription("");
                    }
                  }}
                  className={cn(
                    "rounded-xl border p-5 text-left transition-colors",
                    selected
                      ? "border-cta bg-info-bg"
                      : "border-line bg-card hover:border-line-strong"
                  )}
                >
                  <p className="text-sm font-semibold text-primary">{g.title}</p>
                  <p className="mt-2 text-xs text-secondary">{g.body}</p>
                  <p className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-link">
                    {g.cta}
                    {g.value === "specific" && <ArrowRight className="h-3 w-3" />}
                  </p>
                </button>
              );
            })}
          </div>
          <FieldError id="goal-error" message={errors.goal} />
        </section>

        {/* Interview Details */}
        <SectionCard icon={FileText} title="Interview Details">
          <div className="space-y-5">
          {goal === "specific" && (
          <div>
            <FieldLabel htmlFor="targetJobId">
              Target Interview
            </FieldLabel>

            <div className="relative">
              <select
                id="targetJobId"
                value={selectedTargetJobId}
                disabled={targetJobsLoading}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedTargetJobId(id);

                  // The backend loads the current description by targetJobId.
                  // Avoid sending a stale copy that could override later edits.
                  setJobDescription("");

                  const job = targetJobs.find((item) => item.id === id);
                  setIndustry(job?.industry ?? "");
                  setRoleLevel(job?.roleLevel ?? "");
                  setExperience(job?.experienceLevel ?? "");
                  if (job) {
                    setGoal("specific");
                    setTitle(`${job.jobTitle}${job.company ? ` — ${job.company}` : ""}`.slice(0, 100));
                    setFocus(FOCUS_AREAS.some((item) => item.value === job.interviewType)
                      ? job.interviewType! : "mixed");
                  }
                }}
                className={cn(
                  fieldBase,
                  fieldBorder(false),
                  "appearance-none pr-10"
                )}
              >
                <option value="">
                  {targetJobsLoading
                    ? "Loading target jobs..."
                    : "No target job selected"}
                </option>

                {targetJobs.map((job) => (
                  <option key={job.id} value={job.id}>
                    {job.company
                      ? `${job.jobTitle} — ${job.company}`
                      : job.jobTitle}
                    {job.interviewDate
                      ? ` · Interview ${formatInterviewDate(job.interviewDate)}`
                      : ""}
                  </option>
                ))}
              </select>

              <ChevronDown
                className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-tertiary"
                aria-hidden
              />
            </div>

            {!targetJobsLoading && targetJobs.length === 0 && (
              <p className="mt-2 text-sm text-secondary">
                No saved target jobs yet. Add one from the Target Jobs page.
              </p>
            )}

            {!targetJobsLoading && targetJobs.length > 0 && (
              <p className="mt-2 text-sm text-secondary">
                The selected role, company, and job description will tailor the interview.
                This practice also counts toward your readiness for that job&apos;s interview.
              </p>
            )}

            {selectedTargetJobId && (
              <details className="mt-3 rounded-lg border border-line-subtle p-3 text-sm">
                <summary className="cursor-pointer font-medium">Saved job description</summary>
                <p className="mt-2 whitespace-pre-wrap text-secondary">{targetJobs.find((job) => job.id === selectedTargetJobId)?.description || "No job description yet. Add it on the Target Jobs page for more specific questions."}</p>
              </details>
            )}
            <FieldError
              id="jobDescription-error"
              message={errors.jobDescription}
            />
          </div>
          )}
            <div>
              <FieldLabel htmlFor="title">Interview Name*</FieldLabel>
              <input
                id="title"
                name="title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Senior Frontend Engineer - TechCorp"
                aria-invalid={errors.title ? true : undefined}
                aria-describedby={errors.title ? "title-error" : undefined}
                className={cn(fieldBase, fieldBorder(!!errors.title), "placeholder:text-placeholder")}
              />
              <FieldError id="title-error" message={errors.title} />
            </div>

            <div className="grid grid-cols-2 gap-6">
              <SelectField
                name="industry"
                label="Industry"
                value={industry}
                onChange={setIndustry}
                placeholder="Select Industry"
                options={INDUSTRIES}
                error={errors.industry}
              />
              <SelectField
                name="roleLevel"
                label="Role Level"
                value={roleLevel}
                onChange={setRoleLevel}
                placeholder="Select Level"
                options={ROLE_LEVELS}
                error={errors.roleLevel}
              />
              <SelectField
                name="experienceLevel"
                label="Experience Level"
                value={experience}
                onChange={setExperience}
                placeholder="Select Experience"
                options={EXPERIENCE_LEVELS}
                error={errors.experienceLevel}
              />
              <SelectField
                name="focusArea"
                label="Focus Areas*"
                value={focus}
                onChange={setFocus}
                placeholder="Select Focus"
                options={FOCUS_AREAS}
                error={errors.focusArea}
              />
            </div>
          </div>
        </SectionCard>

        {/* Simulation Mode */}
        <SectionCard icon={SlidersHorizontal} title="Simulation Mode">
          <p className="mb-5 text-sm text-secondary">
            Choose how you want to interact with the AI interviewer.
          </p>
          <div role="radiogroup" aria-label="Simulation mode" className="grid grid-cols-3 gap-4">
            {MODES.map((m) => {
              const selected = mode === m.value;
              const required = m.value === "avatar" ? "PRO" : m.value === "voice" ? "STANDARD" : "BASIC";
              const locked = !canUse(tier, required);
              return (
                <button
                  key={m.value}
                  type="button"
                  role="radio"
                  aria-checked={selected && !locked}
                  aria-label={locked ? `${m.label}, requires ${required === "PRO" ? "Pro" : "Standard"}` : m.label}
                  onClick={() => { if (locked && required !== "BASIC") upgrade({ tier: required, feature: m.label }); else setMode(m.value); }}
                  className={cn(
                    "rounded-lg border-2 p-4 text-left transition-colors focus-visible:outline-2 focus-visible:outline-cta",
                    locked ? "border-gray-200 bg-gray-50 hover:border-gray-400 hover:bg-gray-100" : selected
                      ? "border-cta bg-tinted"
                      : "border-line bg-card hover:border-line-strong"
                  )}
                >
                  <div className="flex items-start justify-between">
                    <m.icon
                      className={cn("h-6 w-6", locked ? "text-gray-400" : selected ? "text-cta" : "text-secondary")}
                      aria-hidden
                    />
                    {locked ? <span className="rounded-full border border-gray-200 bg-white p-1.5 text-gray-500"><Lock className="size-3.5" aria-hidden="true" /></span> : <RadioDot selected={selected} />} 
                  </div>
                  <p className={cn("mt-3 text-base font-medium", locked ? "text-gray-600" : "text-primary")}>{m.label}</p>
                  <p className={cn("mt-1 text-sm", locked ? "text-gray-500" : "text-secondary")}>{m.description}</p>
                  {locked && <span className="mt-3 inline-flex rounded-full border border-gray-200 bg-white px-2.5 py-1 text-xs font-medium text-gray-600">{required === "PRO" ? "Pro" : "Standard"} plan</span>}
                </button>
              );
            })}
          </div>
          <FieldError id="mode-error" message={errors.mode} />
        </SectionCard>

        {/* Tailor Experience */}
        <SectionCard icon={Paperclip} title="Tailor Experience">
          <p className="mb-5 text-secondary">
            Upload your resume or job description to generate highly specific questions
            based on your profile.
          </p>

          <div>
            <FieldLabel htmlFor="resumeId">
              Saved Resume
            </FieldLabel>

            <div className="relative">
              <select
                id="resumeId"
                value={selectedResumeId}
                onChange={(e) =>
                  setSelectedResumeId(e.target.value)
                }
                disabled={resumesLoading}
                className={cn(
                  fieldBase,
                  fieldBorder(false),
                  "appearance-none pr-10"
                )}
              >
                <option value="">
                  {resumesLoading
                    ? "Loading resumes..."
                    : "No resume selected"}
                </option>

                {resumes.map((resume) => (
                  <option
                    key={resume.id}
                    value={resume.id}
                  >
                    {resume.fileName}
                  </option>
                ))}
              </select>

              <ChevronDown
                className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-tertiary"
                aria-hidden
              />
            </div>

            {!resumesLoading && resumes.length === 0 && (
              <p className="mt-2 text-sm text-secondary">
                No saved resumes yet. Upload one from your resume page first.
              </p>
            )}

            {!resumesLoading && resumes.length > 0 && (
              <p className="mt-2 text-sm text-secondary">
                Selecting a saved resume lets the interviewer generate questions grounded in your experience.
              </p>
            )}
          </div>


        </SectionCard>
      </PageContainer>
    </form>
  );
}
