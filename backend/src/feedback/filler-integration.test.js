const { test } = require("node:test");
const assert = require("node:assert/strict");

const {
  createFeedbackReportService,
  CATEGORIES,
} = require("./feedback-report-service");

const answer =
  "Um I worked with AWS and I was like responsible for deploying our application across multiple availability zones to improve reliability";

const messages = [
  {
    role: "interviewer",
    content: "Tell me about your AWS experience.",
  },
  {
    role: "candidate",
    content: answer,
    words: answer.split(" ").map((text, i) => ({
      text,
      start: i,
      end: i + 0.5,
    })),
  },
];

function mockReport(overrides = {}) {
  return {
    sufficientEvidence: true,
    overallScore: 80,
    summary: "Good technical experience.",
    categories: CATEGORIES.map(({ key }) => ({
      key,
      score: 80,
      comment: "Good answer.",
    })),
    strengths: [
      {
        point: "Relevant AWS experience.",
        questionNumbers: [1],
      },
    ],
    improvements: [
      {
        point: "Improve delivery.",
        suggestion: "Reduce filler words.",
        questionNumbers: [1],
      },
    ],
    questions: [
      {
        questionNumber: 1,
        sufficientEvidence: true,
        score: 80,
        feedback: "Good technical explanation.",
        strength: "Relevant experience.",
        improvement: "Improve clarity.",
      },
    ],
    fillerOccurrences: [
      { answerNumber: 1, start: 0, end: 0 },
      { answerNumber: 1, start: 8, end: 8 },
    ],
    ...overrides,
  };
}

function serviceWithReport(report) {
  return createFeedbackReportService({
    converse: async () => ({
      text: JSON.stringify(report),
    }),
  });
}

test("sends spoken evidence and calculates filler metrics", async () => {
  const service = createFeedbackReportService({
    converse: async (request) => {
      assert.match(
        request.messages[0].content,
        /fillerOccurrences/
      );

      return {
        text: JSON.stringify(mockReport()),
      };
    },
  });

  const result = await service.generateFeedbackReport({
    session: {},
    messages,
  });

  assert.equal(result.status, "ready");
  assert.equal(result.report.version, 3);
  assert.equal(result.report.fillerMetrics.status, "ready");
  assert.equal(
    result.report.fillerMetrics.data.totalFillers,
    2
  );

  assert.deepEqual(
    result.report.fillerMetrics.data.breakdown,
    [
      { word: "like", count: 1 },
      { word: "um", count: 1 },
    ]
  );
});

test("text interviews have unavailable filler metrics", async () => {
  const service = serviceWithReport(mockReport());

  const result = await service.generateFeedbackReport({
    session: {},
    messages: messages.map(({ role, content }) => ({
      role,
      content,
    })),
  });

  assert.equal(result.status, "ready");
  assert.equal(
    result.report.fillerMetrics.status,
    "unavailable"
  );
});

test("invalid filler output preserves existing feedback", async () => {
  const service = serviceWithReport(
    mockReport({
      fillerOccurrences: [
        { answerNumber: 1, start: 999, end: 999 },
      ],
    })
  );

  const result = await service.generateFeedbackReport({
    session: {},
    messages,
  });

  assert.equal(result.status, "ready");
  assert.equal(result.report.overallScore, 80);
  assert.equal(result.report.fillerMetrics.status, "failed");
});

test("missing AI filler output is not treated as zero", async () => {
  const service = serviceWithReport(
    mockReport({ fillerOccurrences: undefined })
  );

  const result = await service.generateFeedbackReport({
    session: {},
    messages,
  });

  assert.equal(result.status, "ready");
  assert.equal(result.report.fillerMetrics.status, "failed");
});

test("valid empty filler output produces zero fillers", async () => {
  const service = serviceWithReport(
    mockReport({ fillerOccurrences: [] })
  );

  const result = await service.generateFeedbackReport({
    session: {},
    messages,
  });

  assert.equal(result.status, "ready");
  assert.equal(result.report.fillerMetrics.status, "ready");
  assert.equal(
    result.report.fillerMetrics.data.totalFillers,
    0
  );
});
