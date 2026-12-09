"use client";

import { canUse, useSubscriptionAccess } from "@/components/settings/SubscriptionAccess";
import { useState } from "react";
import { Lock } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type {
  TargetProgress,
  TargetProgressSession,
} from "@/lib/progress/target-progress";
import styles from "./progress.module.css";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";

const metrics = [
  { key: "score", label: "Overall score", unit: "/100" },
  { key: "fillers", label: "Filler words", unit: "%" },
  { key: "pace", label: "Speaking pace", unit: " WPM" },
  { key: "gaze", label: "Camera-facing gaze", unit: "%" },
] as const;
const groupKey = (group: TargetProgress) => group.target.id ?? "general";
const date = (value: string) =>
  new Date(value).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
const targetLabel = (group: TargetProgress) =>
  [group.target.company, group.target.jobTitle].filter(Boolean).join(" — ");

function Trend({
  sessions,
  metric,
}: {
  sessions: TargetProgressSession[];
  metric: (typeof metrics)[number];
}) {
  const points = sessions.map((session, index) => ({
    session,
    index,
    value: session[metric.key],
  }));

  if (!points.some((p) => p.value !== null)) {
    return (
      <p className={styles.muted}>
        No {metric.label.toLowerCase()} measurements available yet.
      </p>
    );
  }

  const max =
    metric.key === "pace"
      ? Math.max(160, ...points.map((p) => p.value ?? 0))
      : 100;

  const width = Math.max(640, points.length * 100 + 100);
  const height = 280;
  const left = 55;
  const right = 45;
  const top = 30;
  const bottom = 60;

  const x = (i: number) =>
    points.length === 1
      ? width / 2
      : left + (i * (width - left - right)) / (points.length - 1);

  const y = (value: number) =>
    height - bottom - (value / max) * (height - top - bottom);

  const path = points
    .map((p, i) => {
      if (p.value === null) return "";
      const command = i === 0 || points[i - 1].value === null ? "M" : "L";
      return `${command} ${x(i)} ${y(p.value)}`;
    })
    .join(" ");

  return (
    <div style={{ overflowX: "auto", paddingTop: 16 }}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{
          width: "100%",
          minWidth: Math.max(320, points.length * 90),
          display: "block",
        }}
        role="img"
        aria-label={`${metric.label} over time`}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((tick) => (
          <g key={tick}>
            <line
              x1={left}
              x2={width - right}
              y1={y(max * tick)}
              y2={y(max * tick)}
              stroke="currentColor"
              strokeOpacity={0.12}
              strokeDasharray="4 4"
            />
            <text
              x={left - 12}
              y={y(max * tick) + 4}
              textAnchor="end"
              fontSize={12}
              fill="currentColor"
              opacity={0.7}
            >
              {Math.round(max * tick)}
            </text>
          </g>
        ))}

        <path
          d={path}
          fill="none"
          stroke="#0078d4"
          strokeWidth={3}
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {points.map(({ session, value, index }) => (
          <g key={session.id}>
            <title>
              {date(session.completedAt)}:{" "}
              {value === null ? "Unavailable" : `${value}${metric.unit}`}
            </title>

            {value !== null ? (
              <>
                <circle
                  cx={x(index)}
                  cy={y(value)}
                  r={5}
                  fill="#0078d4"
                  stroke="white"
                  strokeWidth={2}
                />
                <text
                  x={x(index)}
                  y={y(value) - 12}
                  textAnchor="middle"
                  fontSize={12}
                  fontWeight={600}
                  fill="currentColor"
                >
                  {`${value}${metric.unit}`}
                </text>
              </>
            ) : (
              <text
                x={x(index)}
                y={height - bottom - 12}
                textAnchor="middle"
                fontSize={12}
                fill="currentColor"
                opacity={0.5}
              >
                N/A
              </text>
            )}

            <text
              x={x(index)}
              y={height - bottom + 22}
              textAnchor="middle"
              fontSize={12}
              fill="currentColor"
            >
              Mock {index + 1}
            </text>
            <text
              x={x(index)}
              y={height - bottom + 39}
              textAnchor="middle"
              fontSize={10}
              fill="currentColor"
              opacity={0.65}
            >
              {date(session.completedAt)}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

export default function ProgressDashboard({
  groups,
}: {
  groups: TargetProgress[];
}) {
  const { tier, upgrade } = useSubscriptionAccess();
  const pro = canUse(tier, "PRO");
  const params = useSearchParams();
  const [metricKey, setMetricKey] =
    useState<(typeof metrics)[number]["key"]>("score");
  const group =
    groups.find((g) => groupKey(g) === params.get("target")) ??
    groups.find((g) => g.target.id !== null && g.sessions.length > 0) ??
    groups[0];
  const metric = (pro ? metrics.find((m) => m.key === metricKey) : null) ?? metrics[0];
  const sessions = [...(group?.sessions ?? [])].sort(
    (a, b) => Date.parse(a.completedAt) - Date.parse(b.completedAt),
  );
  const scored = sessions.filter((s) => s.score !== null);
  const latest = scored[scored.length - 1];
  const improvement =
    scored.length > 1 ? latest.score! - scored[0].score! : null;
  const readiness = group?.summary.readinessScore ?? null;
  function select(value: string) {
    const url = new URL(window.location.href);
    url.searchParams.set("target", value);
    url.searchParams.delete("report");
    window.history.replaceState(null, "", url);
  }
  return (
    <PageContainer>
      <PageHeader
        title="Interview Progress"
        subtitle="Track your preparation for each target interview."
      />
      {group && (
        <div className={styles.content}>
          <label className={styles.picker}>
            <span>Target interview</span>
            <select
              value={groupKey(group)}
              onChange={(e) => select(e.target.value)}
            >
              {groups.map((g) => (
                <option key={groupKey(g)} value={groupKey(g)}>
                  {targetLabel(g)}
                  {g.target.interviewDate ? ` · ${g.target.interviewDate}` : ""}
                </option>
              ))}
            </select>
          </label>
          <section className={styles.card}>
            <h2>{targetLabel(group)}</h2>
            <p className={styles.muted}>
              {group.target.interviewDate
                ? `Interview date: ${group.target.interviewDate}`
                : "No scheduled interview date"}
            </p>
          </section>
          <div className={styles.top}>
            <section className={styles.card}>
              <h2>Readiness</h2>
              <p className={styles.big}>{readiness ?? "—"}</p>
              <p className={styles.muted}>
                {group.summary.sessionsCounted} recent scored sessions
                {group.summary.confidence === "early"
                  ? " · Early estimate"
                  : ""}
              </p>
            </section>
            <section className={styles.card}>
              <h2>Practice sessions</h2>
              <p className={styles.big}>{sessions.length}</p>
              <p className={styles.muted}>{scored.length} scored</p>
            </section>
            <section className={styles.card}>
              <h2>Score change</h2>
              <p className={styles.big}>
                {improvement === null
                  ? "—"
                  : `${improvement > 0 ? "+" : ""}${improvement}`}
              </p>
              <p className={styles.muted}>First to latest scored session</p>
            </section>
          </div>
          {sessions.length === 0 ? (
            <section className={styles.card}>
              <h2>No practice sessions yet</h2>
              <p>
                Complete a mock interview for this target to start tracking your
                progress.
              </p>
              <Link href="/interviews">Browse interviews</Link>
            </section>
          ) : (
            <>
              <section className={styles.card}>
                <h2>Performance trends</h2>
                <label className={styles.picker}>
                  <span>Metric</span>
                  <select
                    value={metric.key}
                    onChange={(e) => {
                      if (!pro && e.target.value !== "score") upgrade({ tier: "PRO", feature: "Advanced progress analytics" });
                      else setMetricKey(e.target.value as typeof metricKey);
                    }}
                  >
                    {metrics.map((m) => (
                      <option key={m.key} value={m.key}>
                        {m.label}{!pro && m.key !== "score" ? " · Pro" : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <Trend sessions={sessions} metric={metric} />
                {!pro && <button type="button" onClick={() => upgrade({ tier: "PRO", feature: "Advanced progress analytics" })} className="mt-4 flex w-full items-center gap-3 rounded-lg border border-gray-200 bg-gray-50 p-3 text-left text-gray-600 transition-colors hover:bg-gray-100"><Lock className="size-4 shrink-0" aria-hidden="true" /><span className="flex-1 text-sm font-medium">Advanced progress analytics</span><span className="rounded-full border border-gray-200 bg-white px-2 py-1 text-xs">Pro</span></button>}
              </section>
              <section className={styles.card}>
                <h2>Recommended focus</h2>
                {group.summary.focus ? (
                  <p>
                    {group.summary.focus.label} ({group.summary.focus.average}
                    /100)
                  </p>
                ) : (
                  <p className={styles.muted}>
                    Complete a scored interview to identify your focus area.
                  </p>
                )}
                <div className={styles.skills}>
                  {group.summary.categories.map((c) => (
                    <div key={c.key}>
                      <p>
                        <strong>{c.label}</strong>
                        <span>{c.average}/100</span>
                      </p>
                      <progress
                        max={100}
                        value={c.average}
                        aria-label={c.label}
                      />
                    </div>
                  ))}
                </div>
              </section>
              {latest && (
                <div className={styles.bottom}>
                  {[
                    { title: "Latest strengths", items: latest.strengths },
                    {
                      title: "Latest improvement areas",
                      items: latest.improvements,
                    },
                  ].map((block) => (
                    <section className={styles.card} key={block.title}>
                      <h2>{block.title}</h2>
                      {block.items.length ? (
                        <ul className={styles.list}>
                          {block.items.map((item, i) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      ) : (
                        <p className={styles.muted}>Unavailable</p>
                      )}
                    </section>
                  ))}
                </div>
              )}
              <section className={styles.card}>
                <h2>Related interview reports</h2>
                <ul className={styles.list}>
                  {[...sessions].reverse().map((s) => (
                    <li key={s.id}>
                      <Link href={`/interviews/${encodeURIComponent(s.id)}`}>
                        <strong>{s.title}</strong>
                        <span>
                          {" "}
                          · {s.score === null ? "Not scored" : `${s.score}/100`}
                        </span>
                      </Link>
                      <span className={styles.muted}>
                        {date(s.completedAt)} ·{" "}
                        {s.mode === "avatar" ? "Video" : s.mode} ·{" "}
                        {s.status === "ABANDONED" ? "Abandoned" : "Completed"}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            </>
          )}
        </div>
      )}
    </PageContainer>
  );
}
