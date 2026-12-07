const assert = require("node:assert/strict");
const test = require("node:test");

const {
  DEFAULT_CHECKLIST_LABELS,
  validateScheduledInterview,
} = require("./scheduled-interview-validation");

const valid = {
  jobTitle: "  Senior Frontend Engineer ",
  company: "Acme",
  interviewType: "behavioral",
  difficulty: "medium",
  scheduledAt: "2026-12-10T22:00:00.000Z",
  durationMinutes: 45,
  notes: "Panel with two engineers",
  checklist: [{ id: "a", label: "Review STAR", done: true }],
};

test("accepts a valid interview and trims text", () => {
  const result = validateScheduledInterview(valid);
  assert.equal(result.ok, true);
  assert.equal(result.value.jobTitle, "Senior Frontend Engineer");
  assert.equal(result.value.scheduledAt, "2026-12-10T22:00:00.000Z");
  assert.deepEqual(result.value.checklist, [{ id: "a", label: "Review STAR", done: true }]);
});

test("fills defaults: technical type, 45 minutes, no difficulty, starter checklist", () => {
  const result = validateScheduledInterview({
    jobTitle: "Engineer",
    scheduledAt: "2026-12-10T22:00:00Z",
  });
  assert.equal(result.ok, true);
  assert.equal(result.value.interviewType, "technical");
  assert.equal(result.value.durationMinutes, 45);
  assert.equal(result.value.difficulty, null);
  assert.equal(result.value.company, null);
  assert.deepEqual(
    result.value.checklist.map((item) => item.label),
    DEFAULT_CHECKLIST_LABELS
  );
  assert.ok(result.value.checklist.every((item) => item.done === false && item.id));
});

test("keeps an empty checklist when the user cleared it", () => {
  const result = validateScheduledInterview({ ...valid, checklist: [] });
  assert.equal(result.ok, true);
  assert.deepEqual(result.value.checklist, []);
});

test("reports every invalid field", () => {
  const result = validateScheduledInterview({
    jobTitle: "   ",
    company: "x".repeat(101),
    interviewType: "trivia",
    difficulty: "impossible",
    scheduledAt: "not a date",
    durationMinutes: 2,
    notes: "x".repeat(10001),
    checklist: "nope",
  });
  assert.equal(result.ok, false);
  assert.deepEqual(Object.keys(result.fieldErrors).sort(), [
    "checklist",
    "company",
    "difficulty",
    "durationMinutes",
    "interviewType",
    "jobTitle",
    "notes",
    "scheduledAt",
  ]);
});

test("rejects missing body and non-integer durations", () => {
  assert.equal(validateScheduledInterview(null).ok, false);
  const result = validateScheduledInterview({ ...valid, durationMinutes: 30.5 });
  assert.equal(result.ok, false);
  assert.ok(result.fieldErrors.durationMinutes);
});

test("rejects blank checklist items and too many items", () => {
  assert.ok(
    validateScheduledInterview({ ...valid, checklist: [{ label: " " }] }).fieldErrors.checklist
  );
  const many = Array.from({ length: 21 }, (_, i) => ({ label: `Item ${i}` }));
  assert.ok(validateScheduledInterview({ ...valid, checklist: many }).fieldErrors.checklist);
});

test("gives checklist items missing or duplicate ids a fresh id", () => {
  const result = validateScheduledInterview({
    ...valid,
    checklist: [
      { id: "same", label: "One" },
      { id: "same", label: "Two" },
      { label: "Three" },
    ],
  });
  const ids = result.value.checklist.map((item) => item.id);
  assert.equal(new Set(ids).size, 3);
  assert.equal(ids[0], "same");
});
