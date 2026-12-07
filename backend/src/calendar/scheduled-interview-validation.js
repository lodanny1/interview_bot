// Validation for Manage Interview Calendar (Issue #43).
// validateScheduledInterview(body) -> { ok: true, value } | { ok: false, fieldErrors }
// The frontend mirrors these rules in frontend/src/lib/calendar/scheduled-interview.ts.

const crypto = require("node:crypto");

const INTERVIEW_TYPES = ["technical", "behavioral", "mixed", "other"];
const DIFFICULTIES = ["easy", "medium", "hard"];

const LIMITS = {
  jobTitle: 100,
  company: 100,
  notes: 10000,
  checklistItems: 20,
  checklistLabel: 200,
  minDuration: 5,
  maxDuration: 480,
};

const DEFAULT_CHECKLIST_LABELS = [
  "Review STAR method examples",
  "Test microphone and camera",
  "Update resume details in profile",
  "Research the company",
];

function defaultChecklist() {
  return DEFAULT_CHECKLIST_LABELS.map((label) => ({
    id: crypto.randomUUID(),
    label,
    done: false,
  }));
}

function trimmed(value) {
  return typeof value === "string" ? value.trim() : "";
}

function validateChecklist(raw, fieldErrors) {
  if (raw === undefined || raw === null) return defaultChecklist();

  if (!Array.isArray(raw)) {
    fieldErrors.checklist = "Checklist must be a list.";
    return [];
  }

  if (raw.length > LIMITS.checklistItems) {
    fieldErrors.checklist = `Checklist can have at most ${LIMITS.checklistItems} items.`;
    return [];
  }

  const items = [];
  const seen = new Set();

  for (const entry of raw) {
    const label = trimmed(entry?.label);

    if (!label) {
      fieldErrors.checklist = "Checklist items need text.";
      return [];
    }

    if (label.length > LIMITS.checklistLabel) {
      fieldErrors.checklist = `Checklist items must be ${LIMITS.checklistLabel} characters or fewer.`;
      return [];
    }

    let id = typeof entry?.id === "string" && entry.id.length <= 64 ? entry.id : "";
    if (!id || seen.has(id)) id = crypto.randomUUID();
    seen.add(id);

    items.push({ id, label, done: entry?.done === true });
  }

  return items;
}

function validateScheduledInterview(body) {
  const input = body && typeof body === "object" ? body : {};
  const fieldErrors = {};

  const jobTitle = trimmed(input.jobTitle);
  if (!jobTitle) {
    fieldErrors.jobTitle = "Job title is required.";
  } else if (jobTitle.length > LIMITS.jobTitle) {
    fieldErrors.jobTitle = `Job title must be ${LIMITS.jobTitle} characters or fewer.`;
  }

  const company = trimmed(input.company);
  if (company.length > LIMITS.company) {
    fieldErrors.company = `Company must be ${LIMITS.company} characters or fewer.`;
  }

  const interviewType = trimmed(input.interviewType) || "technical";
  if (!INTERVIEW_TYPES.includes(interviewType)) {
    fieldErrors.interviewType = "Choose an interview type.";
  }

  const difficultyRaw = trimmed(input.difficulty);
  const difficulty = difficultyRaw || null;
  if (difficulty && !DIFFICULTIES.includes(difficulty)) {
    fieldErrors.difficulty = "Choose easy, medium, or hard.";
  }

  let scheduledAt = null;
  const scheduledRaw = trimmed(input.scheduledAt);
  const parsed = scheduledRaw ? new Date(scheduledRaw) : null;
  if (!parsed || Number.isNaN(parsed.getTime())) {
    fieldErrors.scheduledAt = "Choose a valid date and time.";
  } else {
    scheduledAt = parsed.toISOString();
  }

  const durationRaw = input.durationMinutes ?? 45;
  const durationMinutes = Number(durationRaw);
  if (
    !Number.isInteger(durationMinutes) ||
    durationMinutes < LIMITS.minDuration ||
    durationMinutes > LIMITS.maxDuration
  ) {
    fieldErrors.durationMinutes = `Length must be between ${LIMITS.minDuration} and ${LIMITS.maxDuration} minutes.`;
  }

  const notes = trimmed(input.notes);
  if (notes.length > LIMITS.notes) {
    fieldErrors.notes = `Job description must be ${LIMITS.notes} characters or fewer.`;
  }

  const checklist = validateChecklist(input.checklist, fieldErrors);

  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, fieldErrors };
  }

  return {
    ok: true,
    value: {
      jobTitle,
      company: company || null,
      interviewType,
      difficulty,
      scheduledAt,
      durationMinutes,
      notes: notes || null,
      checklist,
    },
  };
}

module.exports = {
  INTERVIEW_TYPES,
  DIFFICULTIES,
  LIMITS,
  DEFAULT_CHECKLIST_LABELS,
  validateScheduledInterview,
};
