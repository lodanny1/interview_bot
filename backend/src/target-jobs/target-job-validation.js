// Add Target Job Description (Issue #09). Validation for the target job form.
// The frontend has the same rules in
// frontend/src/lib/target-job/target-job-validation.ts; keep the two in sync.

const LIMITS = {
  jobTitle: 120,
  company: 120,
  descriptionMinChars: 50,
  descriptionMinWords: 15,
  descriptionMaxChars: 10000,
  // Interview Readiness Summary (Issue #34): how far back or ahead the
  // optional interview date can be.
  interviewDatePastDays: 366,
  interviewDateFutureDays: 731,
};

const MESSAGES = {
  jobTitleRequired: "Job title is required.",
  jobTitleTooLong: `Job title must be ${LIMITS.jobTitle} characters or fewer.`,
  companyTooLong: `Company must be ${LIMITS.company} characters or fewer.`,
  descriptionRequired: "Paste the job description.",
  descriptionIsLink:
    "That looks like a link. Paste the job description text instead.",
  descriptionTooShort:
    "That's too short to be a full job description. Paste the whole posting, including responsibilities and qualifications.",
  descriptionTooLong: `The job description must be ${LIMITS.descriptionMaxChars.toLocaleString("en-US")} characters or fewer. Remove extra sections like company benefits.`,
  descriptionUnreadable:
    "We couldn't read that as a job description. Paste the text from the job posting.",
  interviewDateInvalid: "Enter the interview date as a real date (YYYY-MM-DD).",
  interviewDateOutOfRange:
    "The interview date must be within the past year or the next two years.",
};

function asTrimmedString(value) {
  return typeof value === "string" ? value.trim() : "";
}

// Windows line endings to \n, and no more than one blank line in a row.
function normalizeDescription(value) {
  return asTrimmedString(value)
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n");
}

function isOnlyLink(text) {
  return /^(https?:\/\/|www\.)\S+$/i.test(text);
}

function countWords(text) {
  return text.split(/\s+/).filter(Boolean).length;
}

// Mostly symbols or numbers (e.g. pasted binary or garbled text).
function looksUnreadable(text) {
  const visible = text.replace(/\s/g, "");
  const letters = (visible.match(/\p{L}/gu) || []).length;
  return visible.length > 0 && letters / visible.length < 0.5;
}

const DAY_MS = 24 * 60 * 60 * 1000;

// Days since 1970-01-01 for a YYYY-MM-DD date, or null when it isn't a real
// calendar date (for example 2026-02-30).
function dayNumber(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;

  const [year, month, day] = match.slice(1).map(Number);
  const time = Date.UTC(year, month - 1, day);
  const date = new Date(time);

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  return Math.round(time / DAY_MS);
}

// The optional interview date (Issue #34).
//   { present: false }                      not sent: an update keeps the saved date
//   { present: true, value: null }          sent empty: clears the date
//   { present: true, value: "YYYY-MM-DD" }
//   { error }                               message for fieldErrors.interviewDate
function validateInterviewDate(input, today) {
  if (!Object.prototype.hasOwnProperty.call(input, "interviewDate")) {
    return { present: false };
  }

  const raw = input.interviewDate;

  if (raw === null || (typeof raw === "string" && !raw.trim())) {
    return { present: true, value: null };
  }

  const value = typeof raw === "string" ? raw.trim() : "";
  const day = dayNumber(value);

  if (day === null) {
    return { error: MESSAGES.interviewDateInvalid };
  }

  // A day of slack on each side, because "today" depends on the user's time zone.
  const todayDay = Math.floor(today.getTime() / DAY_MS);

  if (
    day < todayDay - LIMITS.interviewDatePastDays - 1 ||
    day > todayDay + LIMITS.interviewDateFutureDays + 1
  ) {
    return { error: MESSAGES.interviewDateOutOfRange };
  }

  return { present: true, value };
}

// Returns { ok: true, data } or { ok: false, fieldErrors }.
// data.interviewDate is only set when the request sent the field.
// options.today is for tests.
function validateTargetJob(body, { today = new Date() } = {}) {
  const input = body && typeof body === "object" ? body : {};

  const jobTitle = asTrimmedString(input.jobTitle);
  const company = asTrimmedString(input.company);
  const description = normalizeDescription(input.description);

  const fieldErrors = {};

  if (!jobTitle) {
    fieldErrors.jobTitle = MESSAGES.jobTitleRequired;
  } else if (jobTitle.length > LIMITS.jobTitle) {
    fieldErrors.jobTitle = MESSAGES.jobTitleTooLong;
  }

  if (company.length > LIMITS.company) {
    fieldErrors.company = MESSAGES.companyTooLong;
  }

  if (!description) {
    fieldErrors.description = MESSAGES.descriptionRequired;
  } else if (isOnlyLink(description)) {
    fieldErrors.description = MESSAGES.descriptionIsLink;
  } else if (description.length > LIMITS.descriptionMaxChars) {
    fieldErrors.description = MESSAGES.descriptionTooLong;
  } else if (looksUnreadable(description)) {
    fieldErrors.description = MESSAGES.descriptionUnreadable;
  } else if (
    description.length < LIMITS.descriptionMinChars ||
    countWords(description) < LIMITS.descriptionMinWords
  ) {
    fieldErrors.description = MESSAGES.descriptionTooShort;
  }

  const details = {};
  const allowedDetails = {
    industry: ["tech", "finance", "healthcare", "consulting"],
    roleLevel: ["intern", "entry", "mid", "senior", "lead"],
    experienceLevel: ["0-1", "1-3", "3-5", "5-10", "10+"],
  };
  for (const [key, allowed] of Object.entries(allowedDetails)) {
    if (!Object.prototype.hasOwnProperty.call(input, key)) continue;
    const value = input[key];
    if (value === null || value === "") details[key] = null;
    else if (allowed.includes(value)) details[key] = value;
    else fieldErrors[key] = "Select a valid option.";
  }

  const interviewDate = validateInterviewDate(input, today);

  if (interviewDate.error) {
    fieldErrors.interviewDate = interviewDate.error;
  }

  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, fieldErrors };
  }

  return {
    ok: true,
    data: {
      jobTitle,
      company: company || null,
      description,
      ...details,
      ...(interviewDate.present && { interviewDate: interviewDate.value }),
    },
  };
}

module.exports = {
  LIMITS,
  MESSAGES,
  validateTargetJob,
};
