import {
  ArrowRight,
  Building2,
  CalendarDays,
  ChevronRight,
  Code2,
  BrainCircuit,
  Mic,
  Info,
  Play,
  Gauge,
  Timer,
  MessageSquare,
  type LucideIcon,
} from "lucide-react";

import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import Link from "next/link";
import { cookies } from "next/headers";

/* ------------------------------------------------------------------ */
/* Types (match the Express routes)                                    */
/* ------------------------------------------------------------------ */

interface ApplicationUser {
  id: string;
  email: string;
  display_name: string | null;
  role: string;
  account_status: string;
  access_tier: string;
  cognito_sub: string;
  created_at: string;
}

interface UserProfile {
  user_id: string;
  target_role: string | null;
  target_company: string | null;
  experience_level: string | null;
  focus_areas: string | null;
  bio: string | null;
  updated_at: string;
}

interface MeResponse {
  user: ApplicationUser;
  profile: UserProfile | null;
}

// GET /me/scheduled-interviews
interface ScheduledInterview {
  id: string;
  jobTitle: string;
  company: string | null;
  interviewType: string;
  difficulty: string | null;
  scheduledAt: string | null;
  durationMinutes: number;
}

// GET /interviews
interface InterviewSessionSummary {
  id: string;
  title: string;
  mode: string; // "text" | "voice" | "avatar"
  industry: string | null;
  role: string | null;
  status: string; // ACTIVE | PAUSED | COMPLETED ...
  durationMinutes: number;
  startedAt: string;
  completedAt: string | null;
  completionReason: string | null;
}

// GET /interviews/:id/feedback
interface FeedbackResponse {
  feedback: {
    sessionId: string;
    status: string; // ready | generating | failed | ...
    report: Record<string, unknown> | null;
  };
}

type SessionWithScore = InterviewSessionSummary & {
  score: number | null;
};

// GET /me/readiness
interface ReadinessItem {
  targetJob: {
    id: string;
    jobTitle: string;
    company: string | null;
    interviewDate: string | null;
  };
  // Shape comes from readiness-calculator.js; only `status` is confirmed.
  summary: Record<string, unknown> & { status?: string };
}

/* ------------------------------------------------------------------ */
/* Data fetching                                                       */
/* ------------------------------------------------------------------ */

async function getIdToken(): Promise<string | null> {
  const cookieStore = await cookies();
  return cookieStore.get("ib_session")?.value ?? null;
}

async function backendGet<T>(
  path: string,
  idToken: string | null,
): Promise<T | null> {
  try {
    if (!idToken) return null;

    const backendUrl = process.env.BACKEND_URL;
    if (!backendUrl) {
      console.error("BACKEND_URL is not configured.");
      return null;
    }

    const response = await fetch(`${backendUrl}${path}`, {
      method: "GET",
      headers: { Authorization: `Bearer ${idToken}` },
      cache: "no-store",
    });

    if (!response.ok) {
      console.error(`GET ${path} failed: ${response.status}`);
      return null;
    }

    return (await response.json()) as T;
  } catch (error) {
    console.error(`GET ${path} threw:`, error);
    return null;
  }
}

// The overall score lives inside the AI-generated report. Field name is a
// best guess; confirm against feedback-report-service.js.
function extractScore(report: Record<string, unknown> | null): number | null {
  if (!report) return null;

  const candidates = [
    report.overallScore,
    report.overall_score,
    report.score,
    (report.overall as Record<string, unknown> | undefined)?.score,
  ];

  for (const value of candidates) {
    if (typeof value === "number" && Number.isFinite(value)) {
      return Math.round(value);
    }
  }

  return null;
}

async function loadRecentSessions(
  sessions: InterviewSessionSummary[],
  idToken: string | null,
): Promise<SessionWithScore[]> {
  const recent = [...sessions]
    .sort(
      (a, b) =>
        new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime(),
    )
    .slice(0, 2);

  return Promise.all(
    recent.map(async (session) => {
      // GET never triggers generation, it only reads the saved report.
      const result = await backendGet<FeedbackResponse>(
        `/interviews/${session.id}/feedback`,
        idToken,
      );

      const report =
        result?.feedback.status === "ready" ? result.feedback.report : null;

      return { ...session, score: extractScore(report) };
    }),
  );
}

// Readiness percentage from the calculator's summary. Field name is a best
// guess; confirm against readiness-calculator.js.
function extractReadinessScore(
  summary: ReadinessItem["summary"],
): number | null {
  const candidates = [
    summary.score,
    summary.readinessScore,
    summary.overallScore,
    summary.percent,
    summary.overall,
  ];

  for (const value of candidates) {
    if (typeof value === "number" && Number.isFinite(value)) {
      return Math.round(value);
    }
  }

  return null;
}

// interview_date may be a date-only string; parse it as local midnight.
function parseInterviewDate(value: string): Date {
  return new Date(value.length === 10 ? `${value}T00:00:00` : value);
}

function daysUntil(value: string): number {
  const target = parseInterviewDate(value);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  target.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / 86_400_000);
}

// The soonest upcoming interview date, else the first item the API returned.
function pickReadiness(items: ReadinessItem[]): ReadinessItem | null {
  if (items.length === 0) return null;

  return (
    items.find(
      (item) =>
        item.targetJob.interviewDate &&
        daysUntil(item.targetJob.interviewDate) >= 0,
    ) ?? items[0]
  );
}

/* ------------------------------------------------------------------ */
/* Formatting helpers                                                  */
/* ------------------------------------------------------------------ */

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function isToday(iso: string): boolean {
  const d = new Date(iso);
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default async function DashboardPage() {
  const idToken = await getIdToken();

  const from = encodeURIComponent(new Date().toISOString());

  const [me, scheduled, sessionList, readinessData] = await Promise.all([
    backendGet<MeResponse>("/me", idToken),
    backendGet<{ scheduledInterviews: ScheduledInterview[] }>(
      `/me/scheduled-interviews?from=${from}`,
      idToken,
    ),
    backendGet<{ sessions: InterviewSessionSummary[] }>("/interviews", idToken),
    backendGet<{ readiness: ReadinessItem[] }>("/me/readiness", idToken),
  ]);

  const readiness = pickReadiness(readinessData?.readiness ?? []);

  const allSessions = sessionList?.sessions ?? [];
  const recentSessions = await loadRecentSessions(allSessions, idToken);

  const upcomingList = (scheduled?.scheduledInterviews ?? [])
    .filter((i): i is ScheduledInterview & { scheduledAt: string } =>
      Boolean(i.scheduledAt),
    )
    .sort(
      (a, b) =>
        new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime(),
    );

  const nextInterview = upcomingList[0] ?? null;
  const todayCount = upcomingList.filter((i) => isToday(i.scheduledAt)).length;

  const firstName =
    me?.user.display_name?.trim().split(/\s+/)[0] ??
    me?.user.email?.split("@")[0] ??
    "there";

  let subtitle = "No interviews scheduled today.";
  if (todayCount > 0) {
    subtitle = `You have ${todayCount} upcoming interview${
      todayCount === 1 ? "" : "s"
    } today.`;
  } else if (nextInterview) {
    subtitle = `Your next interview is on ${formatDate(
      nextInterview.scheduledAt,
    )}.`;
  }

  return (
    <PageContainer>
      {/* Header */}
      <div className="flex items-start justify-between gap-6">
        <div>
          <h1 className="text-4xl font-bold tracking-tight text-primary mb-2">
            Welcome back, {firstName}.
          </h1>

          <p className="text-lg text-tertiary">{subtitle}</p>

          {me?.profile?.target_role && (
            <p className="text-sm text-tertiary mt-2">
              Preparing for:{" "}
              <span className="font-medium text-primary">
                {me.profile.target_role}
              </span>
            </p>
          )}
        </div>

        {me?.user.role === "ADMIN" && (
          <div className="flex flex-col items-end gap-1">
            <span className="px-3 py-1 rounded-full bg-tinted text-cta font-mono text-xs uppercase tracking-wider">
              Admin
            </span>

            <span className="font-mono text-[11px] uppercase tracking-wider text-tertiary">
              {me.user.access_tier}
            </span>
          </div>
        )}
      </div>

      {/* Top Row */}
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-6">
        <ReadinessCard readiness={readiness} />

        <UpcomingCard upcoming={nextInterview} />
      </div>

      {/* Recent Practice Analysis */}
      <section className="p-6 bg-card rounded-2xl border border-line-subtle shadow-sm">
        <div className="flex items-center justify-between pb-4 mb-2 border-b border-line-subtle">
          <h2 className="text-2xl font-medium text-primary">
            Recent Practice Analysis
          </h2>

          <Link
            href="/interviews"
            className="flex items-center gap-1 text-sm font-semibold text-link hover:text-link-hover"
          >
            View All
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        {recentSessions.length === 0 ? (
          <p className="py-8 text-center text-tertiary">
            No practice sessions yet. Finish one and your analysis will show up
            here.
          </p>
        ) : (
          <div className="divide-y divide-line-subtle">
            {recentSessions.map((session) => (
              <SessionRow key={session.id} session={session} />
            ))}
          </div>
        )}
      </section>
    </PageContainer>
  );
}

/* ------------------------------------------------------------------ */
/* Components                                                          */
/* ------------------------------------------------------------------ */

function ReadinessCard({ readiness }: { readiness: ReadinessItem | null }) {
  const score = readiness ? extractReadinessScore(readiness.summary) : null;
  const isReady = readiness?.summary.status === "ready" && score !== null;
  const pct = Math.min(100, Math.max(0, score ?? 0));

  const interviewDate = readiness?.targetJob.interviewDate ?? null;
  const days = interviewDate ? daysUntil(interviewDate) : null;

  let countdown = "No interview date set";
  if (days !== null) {
    if (days < 0) countdown = "Interview date has passed";
    else if (days === 0) countdown = "Interview is today";
    else if (days === 1) countdown = "Interview is tomorrow";
    else countdown = `Interview in ${days} days`;
  }

  return (
    <div className="p-6 bg-card rounded-2xl border border-line-subtle shadow-sm flex flex-col">
      <div className="flex items-start justify-between mb-4">
        <div className="min-w-0">
          <h3 className="text-xl font-medium text-primary">Readiness</h3>

          <p className="text-sm text-tertiary truncate">
            {readiness
              ? [readiness.targetJob.jobTitle, readiness.targetJob.company]
                  .filter(Boolean)
                  .join(" · ")
              : "Interview readiness"}
          </p>
        </div>

        <div className="w-9 h-9 shrink-0 rounded-full bg-tinted flex items-center justify-center">
          <Gauge className="w-5 h-5 text-cta" />
        </div>
      </div>

      {readiness ? (
        <>
          <div className="flex-1 flex items-center justify-center py-2">
            <div className="relative w-28 h-28">
              <svg className="w-28 h-28 -rotate-90" viewBox="0 0 36 36">
                <circle
                  cx="18"
                  cy="18"
                  r="15.9155"
                  fill="none"
                  stroke="var(--border-subtle)"
                  strokeWidth="3"
                />

                <circle
                  cx="18"
                  cy="18"
                  r="15.9155"
                  fill="none"
                  stroke="var(--bg-cta)"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeDasharray={`${isReady ? pct : 0}, 100`}
                />
              </svg>

              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-3xl font-medium text-primary leading-none">
                  {isReady ? `${pct}%` : "—"}
                </span>

                <span className="font-mono text-[11px] text-tertiary mt-1">
                  {isReady ? "ready" : "no score yet"}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-4 px-3 py-2 rounded-full bg-success-bg text-center">
            <span className="font-mono text-xs text-success-text">
              {countdown}
            </span>
          </div>
        </>
      ) : (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 py-6 text-center">
          <p className="text-tertiary">
            Add an interview date to a target job and practice to see how ready
            you are.
          </p>

          <Link
            href="/progress"
            className="text-sm font-semibold text-link hover:text-link-hover"
          >
            Go to Progress
          </Link>
        </div>
      )}
    </div>
  );
}

function UpcomingCard({
  upcoming,
}: {
  upcoming: (ScheduledInterview & { scheduledAt: string }) | null;
}) {
  if (!upcoming) {
    return (
      <div className="p-6 rounded-2xl bg-nav-section text-white shadow-sm flex flex-col justify-between min-h-[250px]">
        <span className="inline-flex w-fit items-center gap-2 px-3 py-1 rounded-full bg-white/15 font-mono text-xs uppercase tracking-wider">
          <CalendarDays className="w-3.5 h-3.5" />
          Upcoming
        </span>

        <div>
          <h3 className="text-3xl font-bold tracking-tight mb-3">
            Nothing scheduled
          </h3>

          <p className="text-white/85 mb-6">
            Add an interview to your calendar to start a prep session.
          </p>

          <Link
            href="/calendar"
            className="inline-flex items-center gap-2 px-5 py-3 bg-white text-nav-section text-sm font-semibold rounded-lg hover:bg-white/90 transition-colors"
          >
            <CalendarDays className="w-4 h-4" />
            Open Calendar
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 rounded-2xl bg-nav-section text-white shadow-sm flex flex-col justify-between min-h-[250px]">
      <div className="flex items-start justify-between">
        <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 font-mono text-xs uppercase tracking-wider">
          <CalendarDays className="w-3.5 h-3.5" />
          {isToday(upcoming.scheduledAt)
            ? "Upcoming Today"
            : `Upcoming · ${formatDate(upcoming.scheduledAt)}`}
        </span>

        <span className="text-2xl font-medium">
          {formatTime(upcoming.scheduledAt)}
        </span>
      </div>

      <div>
        <h3 className="text-4xl font-bold tracking-tight mb-3">
          {upcoming.jobTitle}
        </h3>

        <div className="flex items-center gap-6 text-white/85 mb-6">
          {upcoming.company && (
            <span className="flex items-center gap-2">
              <Building2 className="w-5 h-5" />
              {upcoming.company}
            </span>
          )}

          <span className="flex items-center gap-2">
            <Timer className="w-5 h-5" />
            {upcoming.durationMinutes} Min • {upcoming.interviewType}
          </span>
        </div>

        <div className="flex items-center gap-3">
          <Link
            href="/calendar"
            className="inline-flex items-center gap-2 px-5 py-3 bg-white text-nav-section text-sm font-semibold rounded-lg hover:bg-white/90 transition-colors"
          >
            <Play className="w-4 h-4" />
            Start Prep Session
          </Link>

          <Link
            href="/calendar"
            className="inline-flex items-center gap-2 px-5 py-3 border border-white/40 text-white text-sm font-semibold rounded-lg hover:bg-white/10 transition-colors"
          >
            <Info className="w-4 h-4" />
            View Details
          </Link>
        </div>
      </div>
    </div>
  );
}

const modeIcons: Record<string, LucideIcon> = {
  text: Code2,
  voice: Mic,
  avatar: BrainCircuit,
};

function SessionRow({ session }: { session: SessionWithScore }) {
  const Icon = modeIcons[session.mode] ?? MessageSquare;

  return (
    <Link
      href="/interviews"
      className="flex items-center gap-4 py-5 hover:bg-hover/40 transition-colors -mx-2 px-2 rounded-lg"
    >
      <div className="w-12 h-12 shrink-0 rounded-xl bg-card border border-line flex items-center justify-center">
        <Icon className="w-5 h-5 text-secondary" />
      </div>

      <div className="min-w-0 flex-1">
        <p className="text-lg font-medium text-primary truncate">
          {session.title}
        </p>

        <p className="text-tertiary">
          {formatDate(session.startedAt)} • {session.durationMinutes} mins
        </p>
      </div>

      <div className="text-right shrink-0">
        <p className="text-2xl font-medium text-primary leading-tight">
          {session.score !== null ? `${session.score}/100` : "—"}
        </p>

        <p className="font-mono text-[11px] uppercase tracking-wider text-tertiary">
          Overall Score
        </p>
      </div>

      <ChevronRight className="w-5 h-5 text-tertiary shrink-0" />
    </Link>
  );
}
