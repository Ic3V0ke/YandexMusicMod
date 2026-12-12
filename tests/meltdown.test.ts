import { describe, expect, test } from "bun:test";
import { DEFAULT_MELTDOWN, meltdownIsActive, meltdownParameters, meltdownPreview, meltdownTier, saturate, shapeMeltdown } from "../src/mod/features/audio-lab/meltdown";
import { DEFAULT_PROFILE, readMeltdown, readProfile } from "../src/mod/features/audio-lab/profile";

describe("BASS MELTDOWN", () => {
  test("opens disabled for existing profiles and keeps the selected preset and Orbit", () => {
    const { meltdown: _previous, ...oldProfile } = DEFAULT_PROFILE;
    const orbit = { ...oldProfile.orbit, enabled: true, depth: 63 };
    const legacy = { ...oldProfile, selected: "bass-boost", bassIntensity: 100, orbit };
    expect(readProfile(legacy).meltdown).toEqual(DEFAULT_MELTDOWN);
    expect(readProfile({ ...legacy, version: 1 }).meltdown).toEqual(DEFAULT_MELTDOWN);
    const updated = readProfile({ ...legacy, meltdown: { enabled: true, intensity: 87, mode: "total", mix: 72 } });
    expect(updated.meltdown).toEqual({ enabled: true, intensity: 87, mode: "total", mix: 72 });
    expect(updated.orbit).toEqual(orbit);
    expect(updated.selected).toBe("bass-boost");
    expect(updated.bassIntensity).toBe(100);
    expect(readProfile(JSON.parse(JSON.stringify(updated)))).toEqual(updated);
    expect(readMeltdown({ enabled: true, intensity: 104.2 }).intensity).toBe(100);
    expect(readMeltdown({ enabled: true, intensity: Number.NaN }).intensity).toBe(22);
    expect(readMeltdown({ enabled: true, mode: "unknown", mix: -15 }).mode).toBe("brutal");
    expect(readMeltdown({ enabled: true, mode: "unknown", mix: -15 }).mix).toBe(0);
    expect(meltdownIsActive({ ...DEFAULT_MELTDOWN, enabled: true, intensity: 0 })).toBe(false);
    expect(meltdownIsActive({ ...DEFAULT_MELTDOWN, enabled: true, mix: 0 })).toBe(false);
  });

  test("level names change at the requested boundaries while the signal changes continuously", () => {
    expect([0, 1, 24, 25, 49, 50, 74, 75, 94, 95, 100].map(meltdownTier)).toEqual([
      "Чистый сигнал", "SOFT CLIP", "SOFT CLIP", "DIRTY BASS", "DIRTY BASS", "OVERLOAD",
      "OVERLOAD", "MELTDOWN", "MELTDOWN", "TOTAL DESTRUCTION", "TOTAL DESTRUCTION",
    ]);
    for (const mode of ["brutal", "total"] as const) {
      for (const boundary of [10, 25, 50, 75, 95]) {
        const before = meltdownParameters(boundary - .001, mode, 100);
        const after = meltdownParameters(boundary + .001, mode, 100);
        expect(Math.abs(after.textureDrive - before.textureDrive)).toBeLessThan(.002);
        expect(Math.abs(after.wet - before.wet)).toBeLessThan(.001);
        expect(Math.abs(after.texture - before.texture)).toBeLessThan(.001);
      }
    }
    const preview = meltdownParameters(10, "brutal", 100);
    expect(preview).toMatchObject({ drive: 25, wet: 1.82, texture: 0 });
  });

  test("the cubic knee clips hard and each algorithm shapes the input differently", () => {
    expect(saturate(0)).toBe(0);
    expect(saturate(.6)).toBeLessThan(.6);
    expect(saturate(1.6)).toBe(1);
    expect(saturate(-1.6)).toBe(-1);
    for (const sample of [-.9, -.31, 0, .23, .95]) {
      expect(saturate(-sample)).toBeCloseTo(-saturate(sample), 12);
    }
    expect(shapeMeltdown("dirty", 2)).toBeLessThan(1);
    expect(shapeMeltdown("brutal", 2)).toBe(1);
    expect(shapeMeltdown("brutal", -2)).toBe(-.7);
    let previous = -1;
    for (let sample = -48; sample <= 48; sample += .015625) {
      const current = shapeMeltdown("total", sample);
      expect(current).toBeGreaterThanOrEqual(previous);
      expect(Math.abs(current)).toBeLessThanOrEqual(1);
      if (sample !== 0) expect(Math.sign(current)).toBe(Math.sign(sample));
      previous = current;
    }
  });

  test("the reference retains the same dry signal and scales the processed difference by the mix", () => {
    const dry = meltdownPreview(0, "dirty", 100);
    expect(meltdownPreview(100, "total", 0)).toEqual(dry);
    const full = meltdownPreview(100, "total", 100);
    const half = meltdownPreview(100, "total", 50);
    const error = full.reduce((max, value, i) => Math.max(max, Math.abs((value + dry[i]!) / 2 - half[i]!)), 0);
    expect(error).toBeLessThan(1e-12);
    const residual = (data: Float64Array) => data.reduce((sum, sample, index) => sum + (sample - dry[index]!) ** 2, 0);
    expect(residual(full)).toBeGreaterThan(residual(meltdownPreview(100, "dirty", 100)) * 8);
    expect(residual(meltdownPreview(100, "brutal", 100))).toBeGreaterThan(residual(meltdownPreview(25, "brutal", 100)));
  });
});
