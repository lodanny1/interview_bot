"use client";

// Prep checklist for the next interview (Issue #43). Ticking, adding and
// removing items saves straight away through onChange.

import { useId, useState } from "react";
import { ListChecks, Plus, X } from "lucide-react";

import { cn } from "@/lib/utils";
import {
  LIMITS,
  type ChecklistItem,
  type ScheduledInterview,
} from "@/lib/calendar/scheduled-interview";

interface Props {
  interview: ScheduledInterview;
  saving: boolean;
  onChange: (checklist: ChecklistItem[]) => void;
}

function newId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `item-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function PrepChecklist({ interview, saving, onChange }: Props) {
  const inputId = useId();
  const [draft, setDraft] = useState("");
  const items = interview.checklist;
  const doneCount = items.filter((item) => item.done).length;
  const full = items.length >= LIMITS.checklistItems;

  function toggle(id: string) {
    onChange(items.map((item) => (item.id === id ? { ...item, done: !item.done } : item)));
  }

  function remove(id: string) {
    onChange(items.filter((item) => item.id !== id));
  }

  function add(event: React.FormEvent) {
    event.preventDefault();
    const label = draft.trim().slice(0, LIMITS.checklistLabel);
    if (!label || full) return;
    onChange([...items, { id: newId(), label, done: false }]);
    setDraft("");
  }

  return (
    <section
      aria-labelledby="prep-checklist-title"
      aria-busy={saving}
      className="relative rounded-2xl border border-line-subtle bg-card p-6"
    >
      <span className="absolute right-3 top-3 rounded bg-app px-2 py-0.5 font-mono text-[10px] font-semibold tracking-wider text-tertiary">
        SESSION CONTEXT
      </span>

      <div className="mt-3 flex items-start gap-3">
        <ListChecks className="mt-0.5 size-5 shrink-0 text-link" aria-hidden />
        <div>
          <h2 id="prep-checklist-title" className="text-lg font-semibold leading-snug text-primary">
            Checklist: {interview.jobTitle}
          </h2>
          {items.length > 0 && (
            <p className="text-xs text-tertiary">
              {doneCount} of {items.length} done
            </p>
          )}
        </div>
      </div>

      {items.length === 0 ? (
        <p className="mt-4 text-sm text-secondary">No checklist items yet. Add one below.</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {items.map((item) => (
            <li key={item.id} className="group flex items-start gap-3">
              <input
                id={`${inputId}-${item.id}`}
                type="checkbox"
                checked={item.done}
                onChange={() => toggle(item.id)}
                className="mt-0.5 size-5 shrink-0 cursor-pointer accent-[var(--bg-cta)]"
              />
              <label
                htmlFor={`${inputId}-${item.id}`}
                className={cn(
                  "flex-1 cursor-pointer text-sm leading-snug",
                  item.done ? "text-tertiary line-through" : "text-primary"
                )}
              >
                {item.label}
              </label>
              <button
                type="button"
                onClick={() => remove(item.id)}
                aria-label={`Remove "${item.label}"`}
                className="rounded p-0.5 text-tertiary opacity-60 hover:bg-hover hover:text-primary group-hover:opacity-100 focus-visible:opacity-100"
              >
                <X className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={add} className="mt-4 flex gap-2">
        <label htmlFor={`${inputId}-new`} className="sr-only">
          New checklist item
        </label>
        <input
          id={`${inputId}-new`}
          value={draft}
          maxLength={LIMITS.checklistLabel}
          disabled={full}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={full ? "Checklist is full" : "Add a prep item"}
          className="h-9 min-w-0 flex-1 rounded-lg border border-input-default bg-card px-3 text-sm text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
        />
        <button
          type="submit"
          disabled={!draft.trim() || full}
          aria-label="Add checklist item"
          className="flex size-9 items-center justify-center rounded-lg bg-tinted text-secondary hover:bg-pressed disabled:opacity-50"
        >
          <Plus className="size-4" />
        </button>
      </form>
    </section>
  );
}
