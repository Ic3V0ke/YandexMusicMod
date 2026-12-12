import { describe, expect, test } from "bun:test";
import { DEFAULT_MOTION, motionMode, parseMotionPreferences } from "../src/mod/features/app-animations/preferences";
import { SPRINGS, stepGlassSpring } from "../src/mod/features/ui/glass/spring";

describe("Motion Engine preferences", () => {
  test("preserves the original disabled and soft settings", () => {
    expect(motionMode(parseMotionPreferences({ enabled: false, level: "soft" }), false)).toBe("off");
    expect(motionMode(parseMotionPreferences({ enabled: true, level: "off" }), false)).toBe("off");
    expect(parseMotionPreferences({ level: "soft" }).level).toBe("soft");
  });

  test("applies either reduced-motion preference and bounds stored speeds", () => {
    expect(motionMode(DEFAULT_MOTION, true)).toBe("reduced");
    expect(motionMode({ ...DEFAULT_MOTION, reduced: true }, false)).toBe("reduced");
    expect(motionMode(DEFAULT_MOTION, false)).toBe("full");
    expect(parseMotionPreferences({ speed: 99 }).speed).toBe(1.5);
    expect(parseMotionPreferences({ speed: 0 }).speed).toBe(.75);
    expect(parseMotionPreferences({ speed: Number.NaN })).toEqual(DEFAULT_MOTION);
  });

  test("the press and panel springs keep momentum across a target reversal at 144 Hz", () => {
    for (const preset of [SPRINGS.press, SPRINGS.panel]) {
      const down = stepGlassSpring({ value: 1, velocity: 0 }, .92, .043, preset);
      const turn = stepGlassSpring(down, 1, .00001, preset);
      expect(turn.value).toBeLessThan(down.value);
      let step = turn;
      for (let frame = 0; frame < 60; frame++) step = stepGlassSpring(step, 1, 1 / 144, preset);
      expect(step.value).toBeCloseTo(1, 4);
    }
  });
});
