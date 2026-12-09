const { test } = require("node:test");
const assert = require("node:assert/strict");

const {
  generateVisualCoaching,
  parseCoaching,
} = require("./visual-coaching");

const visual = {
  status: "ready",
  samples: 100,
  answersAnalyzed: 1,
  answersSubmitted: 1,
  cameraFacingPercentage: 80,
  evidenceQuality: 90,
  answers: [],
  events: [],
};

test("parses valid visual coaching", () => {
  const result = parseCoaching(JSON.stringify({
    summary: "Your camera-facing gaze was measured at 80%.",
    suggestions: ["Review camera placement."],
  }));

  assert.equal(result.status, "ready");
  assert.equal(result.suggestions.length, 1);
});

test("rejects malformed coaching", () => {
  assert.equal(parseCoaching("invalid JSON"), null);
});

test("skips AI without visual evidence", async () => {
  const result = await generateVisualCoaching({
    visual: null,
    converse: async () => {
      throw new Error("Should not call AI");
    },
  });

  assert.equal(result.status, "unavailable");
});

test("generates presentation coaching", async () => {
  const result = await generateVisualCoaching({
    visual,
    converse: async request => {
      assert.ok(request.systemPrompt.includes("not hiring evaluation"));
      assert.ok(request.systemPrompt.includes("Do not assign scores"));
      assert.ok(
        request.messages[0].content.includes(
          '"cameraFacingPercentage":80'
        )
      );

      return {
        text: JSON.stringify({
          summary: "Review camera positioning.",
          suggestions: [],
        }),
      };
    },
  });

  assert.equal(result.status, "ready");
});

test("AI failure does not throw", async () => {
  const result = await generateVisualCoaching({
    visual,
    logger: { warn() {} },
    converse: async () => {
      throw new Error("Unavailable");
    },
  });

  assert.equal(result.status, "failed");
});
