import { describe, expect, it } from "vitest";
import { createBehaviorAnalyzer } from "./behavior-analysis";

function frame(timestamp: number, frown = 0.1) {
  return {
    timestamp,
    face: [{ x: 0.5, y: 0.5 }],
    blendshapes: {
      browDownLeft: frown,
      browDownRight: frown,
      browInnerUp: 0.1,
      browOuterUpLeft: 0.1,
      browOuterUpRight: 0.1,
      mouthFrownLeft: frown,
      mouthFrownRight: frown,
      mouthPressLeft: 0.1,
      mouthPressRight: 0.1,
      mouthSmileLeft: 0.1,
      mouthSmileRight: 0.1,
      eyeSquintLeft: 0.1,
      eyeSquintRight: 0.1,
      jawOpen: 0.1,
    },
  };
}

describe("dynamic behavior analysis", () => {
  it("does not fabricate missing observations", () => {
    const analyzer = createBehaviorAnalyzer();

    analyzer.addFrame({ timestamp: 0 });

    const result = analyzer.getMetrics();

    expect(result.evidenceQuality).toBeNull();
    expect(result.events).toEqual([]);
    expect(result.averageSignals).toEqual({});
  });

  it("detects sustained changes in facial behavior", () => {
    const analyzer = createBehaviorAnalyzer();

    for (let i = 0; i < 15; i++) {
      analyzer.calibrate(frame(i * 200));
    }

    for (let i = 0; i < 50; i++) {
      analyzer.addFrame(
        frame(4000 + i * 200, i < 25 ? 0.1 : 0.8)
      );
    }

    const result = analyzer.getMetrics();

    expect(result.baselineCalibrated).toBe(true);
    expect(result.windows).toHaveLength(2);

    const event = result.events.find(
      item => item.behavior === "frowning"
    );

    expect(event?.startSeconds).toBe(5);
    expect(event?.endSeconds).toBe(10);
  });

  it("accounts for the candidate's natural baseline", () => {
    const analyzer = createBehaviorAnalyzer();

    for (let i = 0; i < 15; i++) {
      analyzer.calibrate(frame(i * 200, 0.6));
    }

    for (let i = 0; i < 25; i++) {
      analyzer.addFrame(frame(4000 + i * 200, 0.6));
    }

    expect(
      analyzer.getMetrics().events.find(
        item => item.behavior === "frowning"
      )
    ).toBeUndefined();
  });

  it("retains calibration but isolates answers", () => {
    const analyzer = createBehaviorAnalyzer();

    for (let i = 0; i < 15; i++) {
      analyzer.calibrate(frame(i * 200));
    }

    analyzer.addFrame(frame(4000, 0.8));
    analyzer.resetAnswer();

    expect(analyzer.getMetrics().windows).toEqual([]);
    expect(analyzer.isCalibrated()).toBe(true);
  });

  it("suppresses observations with poor evidence", () => {
    const analyzer = createBehaviorAnalyzer();

    for (let i = 0; i < 25; i++) {
      analyzer.addFrame(
        i < 3
          ? frame(i * 200, 0.9)
          : { timestamp: i * 200 }
      );
    }

    expect(analyzer.getMetrics().events).toEqual([]);
  });
});
