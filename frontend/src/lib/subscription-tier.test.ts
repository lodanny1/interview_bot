import { describe, expect, it } from "vitest";
import { normalizeTier, tierLabel } from "./subscription-tier";

describe("subscription labels", () => {
  it("preserves legacy premium accounts as Pro", () => {
    expect(normalizeTier("PREMIUM")).toBe("PRO");
    expect(tierLabel("PRO")).toBe("Pro");
  });
  it("distinguishes Basic and Standard", () => {
    expect(tierLabel("BASIC")).toBe("Basic");
    expect(tierLabel("STANDARD")).toBe("Standard");
    expect(normalizeTier("unknown")).toBe("BASIC");
  });
});
