import { expect, test } from "bun:test";
import { AVAILABLE_MODES, DEFAULT_PROFILE, effectiveProfile, readProfile } from "../src/mod/features/transition-engine/profile";

test("the release temporarily maps saved DJ to CLASSIC without changing the saved selection or switch", () => {
  expect(AVAILABLE_MODES).toEqual(["classic"]);
  for (const enabled of [false, true]) {
    const saved = readProfile({ ...DEFAULT_PROFILE, mode: "dj", enabled, maxTempo: 8 });
    expect(effectiveProfile(saved)).toEqual({ ...saved, mode: "classic" });
    expect(saved.mode).toBe("dj");
    expect(effectiveProfile(saved, true)).toBe(saved);
  }
});
