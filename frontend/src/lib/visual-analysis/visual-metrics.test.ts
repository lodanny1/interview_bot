import { describe, expect, it } from "vitest";
import {
  createVisualAnalyzer,
  type Landmark,
} from "./visual-metrics";

describe("visual analysis", () => {
  it("does not fabricate missing measurements", () => {
    const analyzer = createVisualAnalyzer();

    analyzer.addFrame({ timestamp: 0 });

    const metrics = analyzer.getMetrics();

    expect(metrics.cameraFacingPercentage).toBeNull();
    expect(metrics.slouchingPercentage).toBeNull();
    expect(metrics.handMovementEvents).toBeNull();
    expect(metrics.smilePercentage).toBeNull();
    expect(metrics.faceCoverage).toBe(0);
  });

  it("measures observable smiling activity", () => {
    const analyzer = createVisualAnalyzer();

    analyzer.addFrame({
      timestamp: 0,
      blendshapes: {
        mouthSmileLeft: 0.8,
        mouthSmileRight: 0.8,
      },
    });

    analyzer.addFrame({
      timestamp: 200,
      blendshapes: {
        mouthSmileLeft: 0.1,
        mouthSmileRight: 0.1,
      },
    });

    expect(
      analyzer.getMetrics().smilePercentage
    ).toBe(50);
  });

  it("detects posture changes after calibration", () => {
    const analyzer = createVisualAnalyzer();

    function pose(noseY: number): Landmark[] {
      const points = Array.from(
        { length: 33 },
        () => ({ x: 0, y: 0, visibility: 0 })
      );

      points[0] = {
        x: 0.5, y: noseY, visibility: 1,
      };

      points[11] = {
        x: 0.3, y: 0.5, visibility: 1,
      };

      points[12] = {
        x: 0.7, y: 0.5, visibility: 1,
      };

      return points;
    }

    for (let i = 0; i < 15; i++) {
      analyzer.addFrame({
        timestamp: i * 200,
        pose: pose(0.2),
      });
    }

    expect(analyzer.isCalibrated()).toBe(true);

    analyzer.resetAnswer();

    analyzer.addFrame({
      timestamp: 4000,
      pose: pose(0.2),
    });

    analyzer.addFrame({
      timestamp: 4200,
      pose: pose(0.4),
    });

    expect(
      analyzer.getMetrics().slouchingPercentage
    ).toBe(50);
  });

  it("isolates metrics between answers", () => {
    const analyzer = createVisualAnalyzer();

    analyzer.addFrame({ timestamp: 0 });
    analyzer.addFrame({ timestamp: 200 });

    expect(analyzer.getMetrics().samples).toBe(2);

    analyzer.resetAnswer();

    expect(analyzer.getMetrics().samples).toBe(0);
    expect(
      analyzer.getMetrics().cameraFacingPercentage
    ).toBeNull();
  });
});
