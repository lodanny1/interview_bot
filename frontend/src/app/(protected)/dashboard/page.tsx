import {
  ArrowRight,
  ChevronRight,
  Code2,
  BrainCircuit,
  Mic,
  MessageSquare,
  type LucideIcon,
} from "lucide-react";

import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import Link from "next/link";
import { cookies } from "next/headers";
import UpcomingInterviewCards, { type ScheduledInterview, type ReadinessItem } from "@/components/dashboard/UpcomingInterviewCards";
import { daysUntilPacific as daysUntil, formatPacificDate as formatDate, isPacificToday as isToday } from "@/lib/target-job/interview-schedule";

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
      <UpcomingInterviewCards upcomingList={upcomingList} readinessItems={readinessData?.readiness ?? []} fallbackReadiness={readiness} />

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
