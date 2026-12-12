import { describe, expect, test } from "bun:test";
import { stepGlassSpring, type SpringPoint } from "../src/mod/features/ui/glass/spring";

describe("Liquid Glass indicator spring", () => {
  test("converges without depending on display refresh rate", () => {
    const at60Hz = Array.from({ length: 18 }).reduce<SpringPoint>(
      (point) => stepGlassSpring(point, 96, 1 / 60), { value: 0, velocity: 0 },
    );
    const at120Hz = Array.from({ length: 36 }).reduce<SpringPoint>(
      (point) => stepGlassSpring(point, 96, 1 / 120), { value: 0, velocity: 0 },
    );
    expect(at60Hz.value).toBeCloseTo(at120Hz.value, 8);
    expect(at60Hz.velocity).toBeCloseTo(at120Hz.velocity, 8);
    expect(Math.abs(at60Hz.value - 96)).toBeLessThan(0.25);
  });

  test("retargets a moving lens without resetting its position or velocity", () => {
    const moving = stepGlassSpring({ value: 10, velocity: 0 }, 170, 0.045);
    const retargeted = stepGlassSpring(moving, 24, 0.001);
    expect(moving.velocity).toBeGreaterThan(0);
    expect(retargeted.value).toBeGreaterThan(moving.value);
    expect(retargeted.velocity).toBeGreaterThan(0);
    const settled = stepGlassSpring(retargeted, 24, 0.4);
    expect(Math.abs(settled.value - 24)).toBeLessThan(0.15);
  });
});
