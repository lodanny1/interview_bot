// Interview date on target jobs (Issue #34).
const assert = require("node:assert/strict");
const test = require("node:test");

const postgres = require("../db/postgres");

const originalCreatePool = postgres.createPool;

test.afterEach(() => {
  postgres.createPool = originalCreatePool;
  delete require.cache[require.resolve("./target-job-repository")];
});

function stubPool() {
  const queries = [];

  postgres.createPool = async () => ({
    query: async (sql, params) => {
      queries.push({ sql, params });
      return { rows: [{ id: "job-1" }], rowCount: 1 };
    },
    end: async () => {},
  });

  return queries;
}

function load() {
  return require("./target-job-repository");
}

const JOB = {
  userId: "user-1",
  jobTitle: "Software Engineer",
  company: "Acme",
  description: "A long enough job description.",
};

test("selects the interview date as a plain YYYY-MM-DD string", async () => {
  const queries = stubPool();

  await load().listTargetJobs("user-1");

  assert.match(queries[0].sql, /to_char\(interview_date, 'YYYY-MM-DD'\) AS interview_date/);
});

test("createTargetJob saves the interview date, or null without one", async () => {
  const queries = stubPool();
  const repository = load();

  await repository.createTargetJob({ ...JOB, interviewDate: "2026-12-15" });
  await repository.createTargetJob(JOB);

  assert.equal(queries[0].params[4], "2026-12-15");
  assert.equal(queries[1].params[4], null);
});

test("updateTargetJobById keeps the saved date when no date is sent", async () => {
  const queries = stubPool();

  await load().updateTargetJobById({ ...JOB, targetJobId: "job-1" });

  assert.match(queries[0].sql, /CASE WHEN \$6::boolean THEN \$7::date ELSE interview_date END/);
  assert.deepEqual(queries[0].params.slice(5, 7), [false, null]);
});

test("updateTargetJobById sets or clears the date when it is sent", async () => {
  const queries = stubPool();
  const repository = load();

  await repository.updateTargetJobById({ ...JOB, targetJobId: "job-1", interviewDate: "2027-01-04" });
  await repository.updateTargetJobById({ ...JOB, targetJobId: "job-1", interviewDate: null });

  assert.deepEqual(queries[0].params.slice(5, 7), [true, "2027-01-04"]);
  assert.deepEqual(queries[1].params.slice(5, 7), [true, null]);
});

test("target metadata is saved and omitted fields are preserved", async () => {
  const queries = stubPool();
  const repo = load();
  await repo.createTargetJob({ ...JOB, industry: "tech", roleLevel: "entry", experienceLevel: "0-1" });
  await repo.updateTargetJobById({ ...JOB, targetJobId: "job-1", industry: "finance", roleLevel: null });
  assert.deepEqual(queries[0].params.slice(5), ["tech", "entry", "0-1"]);
  assert.deepEqual(queries[1].params.slice(7), [true, "finance", true, null, false, null]);
});
