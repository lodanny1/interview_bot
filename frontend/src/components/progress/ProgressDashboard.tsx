"use client";

import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { TargetProgress, TargetProgressSession } from "@/lib/progress/target-progress";
import styles from "./progress.module.css";

const metrics = [
  { key: "score", label: "Overall score", unit: "/100" },
  { key: "fillers", label: "Filler words", unit: "%" },
  { key: "pace", label: "Speaking pace", unit: " WPM" },
  { key: "gaze", label: "Camera-facing gaze", unit: "%" },
] as const;
const groupKey = (group: TargetProgress) => group.target.id ?? "general";
const date = (value: string) => new Date(value).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const targetLabel = (group: TargetProgress) => [group.target.company, group.target.jobTitle].filter(Boolean).join(" — ");

function Trend({ sessions, metric }: { sessions: TargetProgressSession[]; metric: typeof metrics[number] }) {
  const points = sessions.map(session => ({ session, value: session[metric.key] }));
  if (!points.some(p => p.value !== null)) return <p className={styles.muted}>No {metric.label.toLowerCase()} measurements available yet.</p>;
  const max = metric.key === "pace" ? Math.max(160, ...points.map(p => p.value ?? 0)) : 100;
  return <div className={styles.chart} aria-label={`${metric.label} over time`}>
    {points.map(({ session, value }) => <div key={session.id} role="img" aria-label={`${date(session.completedAt)}: ${value === null ? "Unavailable" : `${value}${metric.unit}`}`}>
      <small>{value === null ? "N/A" : `${value}${metric.unit}`}</small>
      <span className={styles.track}>{value !== null && <span className={styles.technical} style={{ height: `${value / max * 100}%` }} />}</span>
      <small>{date(session.completedAt)}</small>
    </div>)}
  </div>;
}

export default function ProgressDashboard({ groups }: { groups: TargetProgress[] }) {
  const params = useSearchParams();
  const [metricKey, setMetricKey] = useState<typeof metrics[number]["key"]>("score");
  const group = groups.find(g => groupKey(g) === params.get("target")) ?? groups.find(g => g.target.id !== null && g.sessions.length > 0) ?? groups[0];
  const metric = metrics.find(m => m.key === metricKey) ?? metrics[0];
  const sessions = [...(group?.sessions ?? [])].sort((a,b) => Date.parse(a.completedAt) - Date.parse(b.completedAt));
  const scored = sessions.filter(s => s.score !== null);
  const latest = scored[scored.length - 1];
  const improvement = scored.length > 1 ? latest.score! - scored[0].score! : null;
  const readiness = group?.summary.readinessScore ?? null;
  function select(value: string) {
    const url = new URL(window.location.href);
    url.searchParams.set("target", value);
    url.searchParams.delete("report");
    window.history.replaceState(null, "", url);
  }
  return <main className={styles.page}>
    <header><h1>Interview Progress</h1><p className={styles.muted}>Track your preparation for each target interview.</p></header>
    {group && <>
      <label className={styles.picker}><span>Target interview</span><select value={groupKey(group)} onChange={e => select(e.target.value)}>
        {groups.map(g => <option key={groupKey(g)} value={groupKey(g)}>{targetLabel(g)}{g.target.interviewDate ? ` · ${g.target.interviewDate}` : ""}</option>)}
      </select></label>
      <section className={styles.card}><h2>{targetLabel(group)}</h2><p className={styles.muted}>{group.target.interviewDate ? `Interview date: ${group.target.interviewDate}` : "No scheduled interview date"}</p></section>
      <div className={styles.top}>
        <section className={styles.card}><h2>Readiness</h2><p className={styles.big}>{readiness ?? "—"}</p><p className={styles.muted}>{group.summary.sessionsCounted} recent scored sessions{group.summary.confidence === "early" ? " · Early estimate" : ""}</p></section>
        <section className={styles.card}><h2>Practice sessions</h2><p className={styles.big}>{sessions.length}</p><p className={styles.muted}>{scored.length} scored</p></section>
        <section className={styles.card}><h2>Score change</h2><p className={styles.big}>{improvement === null ? "—" : `${improvement > 0 ? "+" : ""}${improvement}`}</p><p className={styles.muted}>First to latest scored session</p></section>
      </div>
      {sessions.length === 0 ? <section className={styles.card}><h2>No practice sessions yet</h2><p>Complete a mock interview for this target to start tracking your progress.</p><Link href="/interviews">Browse interviews</Link></section> : <>
        <section className={styles.card}><h2>Performance trends</h2><label className={styles.picker}><span>Metric</span><select value={metricKey} onChange={e => setMetricKey(e.target.value as typeof metricKey)}>{metrics.map(m => <option key={m.key} value={m.key}>{m.label}</option>)}</select></label><Trend sessions={sessions} metric={metric} /></section>
        <section className={styles.card}><h2>Recommended focus</h2>{group.summary.focus ? <p>{group.summary.focus.label} ({group.summary.focus.average}/100)</p> : <p className={styles.muted}>Complete a scored interview to identify your focus area.</p>}
          <div className={styles.skills}>{group.summary.categories.map(c => <div key={c.key}><p><strong>{c.label}</strong><span>{c.average}/100</span></p><progress max={100} value={c.average} aria-label={c.label}/></div>)}</div>
        </section>
        {latest && <div className={styles.bottom}>{[{ title: "Latest strengths", items: latest.strengths }, { title: "Latest improvement areas", items: latest.improvements }].map(block => <section className={styles.card} key={block.title}><h2>{block.title}</h2>{block.items.length ? <ul className={styles.list}>{block.items.map((item,i) => <li key={i}>{item}</li>)}</ul> : <p className={styles.muted}>Unavailable</p>}</section>)}</div>}
        <section className={styles.card}><h2>Related interview reports</h2><ul className={styles.list}>{[...sessions].reverse().map(s => <li key={s.id}><Link href={`/interviews/${encodeURIComponent(s.id)}`}><strong>{s.title}</strong><span> · {s.score === null ? "Not scored" : `${s.score}/100`}</span></Link><span className={styles.muted}>{date(s.completedAt)} · {s.mode === "avatar" ? "Video" : s.mode} · {s.status === "ABANDONED" ? "Abandoned" : "Completed"}</span></li>)}</ul></section>
      </>}
    </>}
  </main>;
}
