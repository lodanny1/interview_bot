"use client";

import { useEffect, useState } from "react";
import type { ProgressReport } from "../../types/progress";
import { delta, fillersPerMinute, previousValue, sortByDate } from "../../lib/progress/progress-metrics";
import styles from "./progress.module.css";

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });

const typeLabel = (t: ProgressReport["type"]) => (t === "technical" ? "Technical" : "Behavioral");

function Unavailable({ what }: { what: string }) {
  return <p className={styles.muted}>{what} unavailable for this interview.</p>;
}

function Change({ value, digits = 0, lowerIsBetter = false }: { value: number | null; digits?: number; lowerIsBetter?: boolean }) {
  if (value === null) return null;
  const rounded = Number(value.toFixed(digits));
  if (rounded === 0) return <p className={styles.muted}>No change from previous</p>;
  const good = lowerIsBetter ? rounded < 0 : rounded > 0;
  return (
    <p className={good ? styles.good : styles.bad}>
      {rounded > 0 ? "↑ +" : "↓ "}{rounded.toFixed(digits)} from previous
    </p>
  );
}

function List({ title, items }: { title: string; items: { title: string; detail: string }[] }) {
  return (
    <section className={styles.card}>
      <h2>{title}</h2>
      {items.length === 0 ? <Unavailable what={title} /> : (
        <ul className={styles.list}>
          {items.map((i) => <li key={i.title}><strong>{i.title}</strong><span>{i.detail}</span></li>)}
        </ul>
      )}
    </section>
  );
}

export default function ProgressDashboard({ reports }: { reports: ProgressReport[] }) {
  const ordered = sortByDate(reports);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);

  // Restore the selection from ?report= so it survives refresh and shared links.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("report");
    if (!id) return;
    if (reports.some((r) => r.id === id)) setSelectedId(id);
    else setInvalid(true);
  }, [reports]);

  const current = ordered.find((r) => r.id === selectedId) ?? ordered[ordered.length - 1];

  function select(id: string) {
    setSelectedId(id);
    setInvalid(false);
    const url = new URL(window.location.href);
    url.searchParams.set("report", id);
    window.history.replaceState(null, "", url);
  }

  const header = (
    <header>
      <h1>Progress</h1>
      <p className={styles.muted}>Track your mock interview performance over time.</p>
    </header>
  );

  if (!current) {
    return (
      <main className={styles.page}>
        {header}
        <section className={`${styles.card} ${styles.readiness}`}>Complete a mock interview to see your progress here.</section>
      </main>
    );
  }

  const rate = fillersPerMinute(current);
  const recent = ordered.slice(-8);
  // Keep the selected interview visible even when it is older than the last 8.
  const trend = recent.includes(current) ? recent : [current, ...recent.slice(1)];

  return (
    <main className={styles.page}>
      {header}

      <label className={styles.picker}>
        <span>Feedback report</span>
        <select value={current.id} onChange={(e) => select(e.target.value)}>
          {[...ordered].reverse().map((r) => (
            <option key={r.id} value={r.id}>
              {formatDate(r.completedAt)} · {r.role} · {r.company} · {typeLabel(r.type)} · {r.durationMinutes} min · {r.overallScore === null ? "Not scored" : `Score ${r.overallScore}`}
            </option>
          ))}
        </select>
      </label>
      {invalid && <p role="alert" className={styles.bad}>That report isn’t available. Showing your latest interview.</p>}

      <div className={styles.top}>
        <section className={`${styles.card} ${styles.readiness}`}>
          <h2>Overall Readiness</h2>
          <div className={styles.readinessBody}>
          <div className={styles.readinessBody}>
          {current.overallScore === null ? <Unavailable what="Score" /> : (
            <>
              <div className={styles.ring} style={{ "--score": current.overallScore } as React.CSSProperties}>
                <div><b>{current.overallScore}</b><small>SCORE</small></div>
              </div>
              <Change value={delta(current.overallScore, previousValue(reports, current, (r) => r.overallScore))} />
            </>
          )}
          </div>
          </div>
        </section>

        <section className={styles.card}>
          <h2>Score Trends</h2>
          <p className={styles.legend}><i className={styles.technical} /> Technical <i className={styles.behavioral} /> Behavioral</p>
          <div className={styles.chart}>
            {trend.map((r) => (
              <div
                key={r.id}
                role="img"
                data-selected={r.id === current.id}
                aria-label={`${formatDate(r.completedAt)}, ${typeLabel(r.type)}, ${r.overallScore ?? "not scored"}`}
              >
                <small>{r.overallScore ?? "N/A"}</small>
                <span className={styles.track}>
                  {r.overallScore !== null && <span className={styles[r.type]} style={{ height: `${r.overallScore}%` }} />}
                </span>
                <small>{formatDate(r.completedAt)}</small>
              </div>
            ))}
          </div>
        </section>

        <section className={styles.card}>
          <h2>Filler Words</h2>
          <p className={styles.muted}>Per minute of speaking.</p>
          {rate === null ? <Unavailable what="Filler analysis" /> : (
            <>
              <p className={styles.big}>{rate.toFixed(1)}</p>
              <Change value={delta(rate, previousValue(reports, current, fillersPerMinute))} digits={1} lowerIsBetter />
              <p className={styles.chips}>{current.fillerWords!.map((f) => <code key={f.word}>“{f.word}” ({f.count})</code>)}</p>
            </>
          )}
        </section>
      </div>

      <section className={styles.card}>
        <h2>Skill Performance Breakdown</h2>
        {current.skills.length === 0 ? <Unavailable what="Skill analysis" /> : (
          <div className={styles.skills}>
            {current.skills.map((s) => (
              <div key={s.name}>
                <p><strong>{s.name}</strong><span>{s.score === null ? "Not analyzed" : `${s.score}%`}</span></p>
                {s.score !== null && <progress max={100} value={s.score} aria-label={s.name} />}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className={styles.card}>
        <h2>Speaking Pace</h2>
        {current.wordsPerMinute === null ? <Unavailable what="Pace analysis" /> : (
          <p><span className={styles.big}>{current.wordsPerMinute}</span> wpm · target 130–150</p>
        )}
      </section>

      <div className={styles.bottom}>
        <List title="Strengths" items={current.strengths} />
        <List title="Focus Areas" items={current.focusAreas} />
      </div>
    </main>
  );
}
