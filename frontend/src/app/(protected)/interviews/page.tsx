"use client";

import { PageContainer, PageHeader } from "@/components/layout/PageContainer";

import { useEffect, useMemo, useState } from "react";

import Link from "next/link";

import {
  ArrowUpDown,
  LayoutGrid,
  List,
  MessageSquare,
  Mic,
  Search,
  User,
} from "lucide-react";

import { cn } from "@/lib/utils";

import type { InterviewHistoryItem } from "@/lib/interview/interview-api";

import type { InterviewMode } from "@/types/interview";

type SortKey =
  | "mode"
  | "title"
  | "industry"
  | "role"
  | "duration"
  | "date"
  | "status";
type SortDirection = "asc" | "desc";

type SortConfig = {
  key: SortKey;
  direction: SortDirection;
};

export default function InterviewsPage() {
  const [view, setView] = useState<"list" | "grid">("list");

  const [sessions, setSessions] = useState<InterviewHistoryItem[]>([]);

  const [search, setSearch] = useState("");

  const [sortConfig, setSortConfig] = useState<SortConfig>({
    key: "date",
    direction: "desc",
  });

  const [loading, setLoading] = useState(true);

  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadHistory() {
      try {
        setLoading(true);
        setError(null);

        const response = await fetch("/api/interview/history", {
          method: "GET",
          cache: "no-store",
        });

        const body = await response.json().catch(() => null);

        if (!response.ok) {
          throw new Error(body?.error || "Unable to load interview history.");
        }

        if (!cancelled) {
          setSessions(Array.isArray(body?.sessions) ? body.sessions : []);
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Unable to load interview history.",
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadHistory();

    return () => {
      cancelled = true;
    };
  }, []);

  const filteredSessions = useMemo(() => {
    const query = search.trim().toLowerCase();

    if (!query) {
      return sessions;
    }

    return sessions.filter(
      (session) =>
        session.title.toLowerCase().includes(query) ||
        (session.industry || "").toLowerCase().includes(query) ||
        (session.role || "").toLowerCase().includes(query),
    );
  }, [sessions, search]);

  const handleSort = (key: SortKey) => {
    setSortConfig((current) => ({
      key,
      direction:
        current.key === key && current.direction === "asc" ? "desc" : "asc",
    }));
  };

  const sortedSessions = useMemo(() => {
    const sorted = [...filteredSessions];

    sorted.sort((a, b) => {
      let comparison = 0;

      switch (sortConfig.key) {
        case "mode":
          comparison = a.mode.localeCompare(b.mode);
          break;
        case "title":
          comparison = a.title.localeCompare(b.title);
          break;
        case "industry":
          comparison = (a.industry ?? "").localeCompare(b.industry ?? "");
          break;
        case "role":
          comparison = (a.role ?? "").localeCompare(b.role ?? "");
          break;
        case "duration":
          comparison = a.durationMinutes - b.durationMinutes;
          break;
        case "date":
          comparison =
            new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime();
          break;
        case "status":
          comparison = a.status.localeCompare(b.status);
          break;
      }

      return sortConfig.direction === "asc" ? comparison : -comparison;
    });

    return sorted;
  }, [filteredSessions, sortConfig]);

  return (
    <PageContainer>
      <PageHeader
        title="Interviews"
        subtitle="View practice interview sessions"
        aside={
          <div className="flex items-center gap-1 rounded-lg border border-line p-1">
            <button
              type="button"
              onClick={() => setView("list")}
              aria-label="List view"
              aria-pressed={view === "list"}
              className={cn(
                "rounded p-2",
                view === "list"
                  ? "bg-tinted text-primary"
                  : "text-secondary hover:bg-hover",
              )}
            >
              <List className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setView("grid")}
              aria-label="Grid view"
              aria-pressed={view === "grid"}
              className={cn(
                "rounded p-2",
                view === "grid"
                  ? "bg-tinted text-primary"
                  : "text-secondary hover:bg-hover",
              )}
            >
              <LayoutGrid className="h-4 w-4" />
            </button>
          </div>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-sm">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-tertiary" />

          <input
            type="text"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search"
            className="w-full max-w-sm rounded-lg border border-input-default bg-card py-2 pl-10 pr-4 text-sm text-primary placeholder:text-placeholder hover:border-input-hover focus:border-input-focus focus:outline-none focus:ring-2 focus:ring-focus-ring/30"
          />
        </div>

        {!loading && !error && sessions.length > 0 && (
          <p className="font-mono text-xs text-tertiary">
            {filteredSessions.length === sessions.length
              ? `${sessions.length} ${sessions.length === 1 ? "interview" : "interviews"}`
              : `${filteredSessions.length} of ${sessions.length}`}
          </p>
        )}
      </div>

      {loading && (
        <div className="py-12 text-center text-sm text-secondary">
          Loading interview history...
        </div>
      )}

      {error && (
        <div className="py-12 text-center text-sm text-error-text">{error}</div>
      )}

      {!loading && !error && filteredSessions.length === 0 && (
        <div className="rounded-xl border border-dashed border-line p-12 text-center">
          <p className="font-medium text-primary">
            {search.trim() ? "No matching interviews" : "No interviews yet"}
          </p>

          <p className="mt-1 text-sm text-secondary">
            {search.trim()
              ? "Try a different title, industry or role."
              : "Completed practice interviews will appear here."}
          </p>

          {!search.trim() && (
            <Link
              href="/interview/setup"
              className="mt-4 inline-flex items-center rounded-lg bg-cta px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-cta-hover active:bg-cta-pressed"
            >
              Start a practice interview
            </Link>
          )}
        </div>
      )}

      {!loading &&
        !error &&
        filteredSessions.length > 0 &&
        (view === "list" ? (
          <ListView
            sessions={sortedSessions}
            onSort={handleSort}
            sortConfig={sortConfig}
          />
        ) : (
          <GridView sessions={sortedSessions} />
        ))}
    </PageContainer>
  );
}

const MODE_LABELS: Record<InterviewMode, string> = {
  text: "Text",
  voice: "Voice",
  avatar: "Video",
};

const LIST_COLUMNS =
  "grid grid-cols-[6.5rem_minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_5.5rem_6.5rem_7rem] items-center gap-4";
function ListView({
  sessions,
  onSort,
  sortConfig,
}: {
  sessions: InterviewHistoryItem[];
  onSort: (key: SortKey) => void;
  sortConfig: SortConfig;
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-line-subtle bg-card">
      <div className="overflow-x-auto">
        <div className="min-w-[960px]">
          {" "}
          <div
            className={cn(
              LIST_COLUMNS,
              "border-b border-line-subtle bg-app px-4 py-3 font-mono text-[11px] font-medium uppercase tracking-wider text-secondary",
            )}
          >
            <SortButton
              label="Mode"
              sortKey="mode"
              onSort={onSort}
              sortConfig={sortConfig}
            />
            <SortButton
              label="Title"
              sortKey="title"
              onSort={onSort}
              sortConfig={sortConfig}
            />
            <SortButton
              label="Industry"
              sortKey="industry"
              onSort={onSort}
              sortConfig={sortConfig}
            />
            <SortButton
              label="Role"
              sortKey="role"
              onSort={onSort}
              sortConfig={sortConfig}
            />
            <SortButton
              label="Duration"
              sortKey="duration"
              onSort={onSort}
              sortConfig={sortConfig}
            />
            <SortButton
              label="Date"
              sortKey="date"
              onSort={onSort}
              sortConfig={sortConfig}
            />
            <div className="flex justify-end">
              <SortButton
                label="Status"
                sortKey="status"
                onSort={onSort}
                sortConfig={sortConfig}
              />
            </div>
          </div>
          {sessions.map((session) => (
            <Link
              key={session.id}
              href={`/interviews/${session.id}`}
              className={cn(
                LIST_COLUMNS,
                "border-b border-line-subtle px-4 py-4 transition-colors last:border-b-0 hover:bg-hover/40",
              )}
            >
              <span className="flex items-center gap-2 text-sm text-secondary">
                <ModeIconSmall mode={session.mode} />
                {MODE_LABELS[session.mode]}
              </span>

              <span className="truncate text-sm font-medium text-primary">
                {session.title}
              </span>

              <span className="truncate text-sm text-secondary">
                {session.industry || "—"}
              </span>

              <span className="truncate text-sm text-secondary">
                {session.role || "—"}
              </span>

              <span className="font-mono text-[13px] text-secondary">
                {session.durationMinutes} min
              </span>

              <span className="font-mono text-[13px] text-secondary">
                {formatDate(session.startedAt)}
              </span>

              <div className="flex justify-end">
                <StatusBadge status={session.status} />
              </div>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}

function SortButton({
  label,
  sortKey,
  onSort,
  sortConfig,
}: {
  label: string;
  sortKey: SortKey;
  onSort: (key: SortKey) => void;
  sortConfig: SortConfig;
}) {
  const selected = sortConfig.key === sortKey;

  return (
    <button
      type="button"
      onClick={() => onSort(sortKey)}
      aria-label={`Sort by ${label}`}
      className="flex items-center gap-1 hover:text-primary"
    >
      {label}
      {selected ? (
        sortConfig.direction === "asc" ? (
          "↑"
        ) : (
          "↓"
        )
      ) : (
        <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
      )}
    </button>
  );
}

function GridView({ sessions }: { sessions: InterviewHistoryItem[] }) {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
      {sessions.map((session) => (
        <Link
          key={session.id}
          href={`/interviews/${session.id}`}
          className="rounded-xl border border-line-subtle bg-card p-4 transition-colors hover:bg-hover/40"
        >
          <div className="mb-3 flex items-center justify-between">
            <span className="flex items-center gap-2 text-sm text-secondary">
              <ModeIconSmall mode={session.mode} />
              {MODE_LABELS[session.mode]}
            </span>

            <StatusBadge status={session.status} />
          </div>

          <h3 className="mb-1 font-semibold text-primary">{session.title}</h3>

          <p className="text-sm text-secondary">
            {session.industry || "No industry"} • {session.role || "No role"} •{" "}
            {session.durationMinutes} min
          </p>

          <p className="mt-2 font-mono text-xs text-tertiary">
            {formatDate(session.startedAt)}
          </p>
        </Link>
      ))}
    </div>
  );
}

function ModeIconSmall({ mode }: { mode: InterviewMode }) {
  const iconMap = {
    text: MessageSquare,
    voice: Mic,
    avatar: User,
  };

  const Icon = iconMap[mode];

  return <Icon className="h-5 w-5 text-secondary" />;
}

function StatusBadge({ status }: { status: InterviewHistoryItem["status"] }) {
  return (
    <span
      className={cn(
        "rounded-full px-2.5 py-1 text-xs font-medium",
        status === "COMPLETED"
          ? "bg-success-bg text-success-text"
          : status === "ABANDONED"
            ? "bg-error-bg text-error-text"
            : status === "PAUSED"
              ? "bg-info-bg text-info-text"
              : "bg-warning-bg text-warning-text",
      )}
    >
      {status === "COMPLETED"
        ? "Completed"
        : status === "ABANDONED"
          ? "Abandoned"
          : status === "PAUSED"
            ? "Paused"
            : "Active"}
    </span>
  );
}

function formatDate(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "—";
  }

  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
