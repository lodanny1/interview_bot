const { describe, it } = require("node:test");
const assert = require("node:assert/strict");

const {
  MESSAGES,
  validateTargetJob,
} = require("./target-job-validation");

const DESCRIPTION =
  "We are hiring a junior software engineer to build and maintain web features. " +
  "You will work with React and Node.js, write tests, and review code with the team. " +
  "Qualifications: a CS degree or similar experience.";

const VALID = {
  jobTitle: "  Junior Software Engineer ",
  company: "",
  description: `  ${DESCRIPTION}\r\n\r\n\r\n\r\nBenefits: remote work. `,
};

describe("validateTargetJob", () => {
  it("accepts a full job description and normalizes it", () => {
    const result = validateTargetJob(VALID);

    assert.equal(result.ok, true);
    assert.deepEqual(result.data, {
      jobTitle: "Junior Software Engineer",
      company: null,
      description: `${DESCRIPTION}\n\nBenefits: remote work.`,
    });
  });

  it("requires a job title and description", () => {
    const result = validateTargetJob({});

    assert.equal(result.ok, false);
    assert.equal(result.fieldErrors.jobTitle, MESSAGES.jobTitleRequired);
    assert.equal(result.fieldErrors.description, MESSAGES.descriptionRequired);
  });

  it("rejects a pasted link instead of text", () => {
    const result = validateTargetJob({
      ...VALID,
      description: "https://careers.example.com/jobs/123",
    });

    assert.equal(result.fieldErrors.description, MESSAGES.descriptionIsLink);
  });

  it("rejects a description that is too short", () => {
    const result = validateTargetJob({
      ...VALID,
      description: "Software engineer, must know React.",
    });

    assert.equal(result.fieldErrors.description, MESSAGES.descriptionTooShort);
  });

  it("rejects text that is mostly symbols or numbers", () => {
    const result = validateTargetJob({
      ...VALID,
      description: "%PDF-1.7 0 0 0 1 2 3 4 5 6 7 8 9 ### $$$ @@@ !!! ".repeat(4),
    });

    assert.equal(result.fieldErrors.description, MESSAGES.descriptionUnreadable);
  });

  it("rejects text over the length limits", () => {
    const result = validateTargetJob({
      jobTitle: "x".repeat(121),
      company: "x".repeat(121),
      description: "word ".repeat(2001),
    });

    assert.equal(result.fieldErrors.jobTitle, MESSAGES.jobTitleTooLong);
    assert.equal(result.fieldErrors.company, MESSAGES.companyTooLong);
    assert.equal(result.fieldErrors.description, MESSAGES.descriptionTooLong);
  });

  it("handles a missing body", () => {
    assert.equal(validateTargetJob(undefined).ok, false);
  });
});

// Interview Readiness Summary (Issue #34): the optional interview date.
describe("validateTargetJob interview date", () => {
  const today = new Date("2026-12-02T18:00:00.000Z");

  function withDate(interviewDate) {
    return validateTargetJob({ ...VALID, interviewDate }, { today });
  }

  it("accepts a real date and leaves the field out when it wasn't sent", () => {
    assert.equal(withDate("2026-12-15").data.interviewDate, "2026-12-15");
    assert.equal(withDate(" 2026-12-15 ").data.interviewDate, "2026-12-15");
    assert.equal("interviewDate" in validateTargetJob(VALID, { today }).data, false);
  });

  it("treats an empty date as clearing it", () => {
    assert.equal(withDate("").data.interviewDate, null);
    assert.equal(withDate("   ").data.interviewDate, null);
    assert.equal(withDate(null).data.interviewDate, null);
  });

  it("rejects dates that aren't real calendar dates", () => {
    for (const value of ["2026-02-30", "2026-13-01", "12/15/2026", "2026-12-5", "tomorrow", 20261215, {}]) {
      const result = withDate(value);

      assert.equal(result.ok, false, String(value));
      assert.equal(result.fieldErrors.interviewDate, MESSAGES.interviewDateInvalid);
    }
  });

  it("allows past dates within a year and future dates within two years", () => {
    assert.equal(withDate("2025-12-02").ok, true);
    assert.equal(withDate("2028-12-01").ok, true);
    assert.equal(withDate("2024-11-30").fieldErrors.interviewDate, MESSAGES.interviewDateOutOfRange);
    assert.equal(withDate("2029-01-05").fieldErrors.interviewDate, MESSAGES.interviewDateOutOfRange);
  });
});

it("optional target metadata validates, clears, and rejects invalid options", () => {
  const { validateTargetJob } = require("./target-job-validation");
  const input = { jobTitle: "Engineer", description: "Build reliable software systems and collaborate with other engineers to design implement test and maintain useful applications for customers." };
  const valid = validateTargetJob({ ...input, industry: "tech", roleLevel: "entry", experienceLevel: "0-1" });
  assert.equal(valid.ok, true);
  assert.equal(valid.data.industry, "tech");
  assert.equal(valid.data.roleLevel, "entry");
  assert.equal(valid.data.experienceLevel, "0-1");
  assert.equal(validateTargetJob({ ...input, industry: "" }).data.industry, null);
  assert.equal(validateTargetJob({ ...input, industry: "invalid" }).ok, false);
});
