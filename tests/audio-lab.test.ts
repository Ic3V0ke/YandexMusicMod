import { describe, expect, test } from "bun:test";
import { peakGuardCurve, toNativePreset, toSound } from "../src/mod/features/audio-lab/engine";
import { DEFAULT_ORBIT, crossover, orbitRate } from "../src/mod/features/audio-lab/orbit";
import { editBand, editPreamp, readOrbit, readProfile } from "../src/mod/features/audio-lab/profile";
import { BAND_HZ, FACTORY, FLAT, bandCenter, factorySound, isFlat } from "../src/mod/features/audio-lab/presets";
import { effectivePreamp, filterPeak, referenceLevel, responseSampler } from "../src/mod/features/audio-lab/response";

describe("Audio Lab", () => {
  test("every factory preset uses the native bands and has its own response", () => {
    const sample = responseSampler([30, 60, 170, 600, 1000, 3000, 6000, 16000, 19000], 48000);
    const curves = FACTORY.map(({ sound }) => sample(sound.bands, sound.shape));
    expect(FACTORY.map(({ name }) => name)).toEqual([
      "PURE", "BASS BOOST", "SUBZERO", "SIGNATURE", "CRYSTAL HD", "VOCAL HD",
    ]);
    expect(new Set(curves.map((curve) => curve.join(","))).size).toBe(6);
    expect(curves[0]).toEqual(Array(9).fill(0));
    for (const { sound } of FACTORY) expect(sound.bands).toHaveLength(BAND_HZ.length);
    expect(curves[1]![0]).toBeGreaterThan(curves[1]![3]! + 4.5);
    expect(curves[4]![7]).toBeGreaterThan(curves[4]![0]! + 1);
    expect(curves[5]![5]).toBeGreaterThan(curves[5]![0]! + 1);
    expect(Math.abs(curves[1]![4]!)).toBeLessThan(.02);
    expect(Math.abs(curves[2]![4]!)).toBeLessThan(.02);
  });

  test("headroom follows the summed filter response and preserves unity bypass", () => {
    for (const rate of [44100, 48000, 96000]) {
      for (const { sound: defaults } of FACTORY) {
        const sound = { ...defaults, preamp: 1.5 };
        const spatial = { ...DEFAULT_ORBIT, enabled: true, depth: 100 };
        expect(effectivePreamp(sound, false, rate)).toBe(1.5);
        expect(effectivePreamp(sound, true, rate, spatial) + filterPeak(sound.bands, rate, sound.shape, spatial))
          .toBeLessThanOrEqual(3.500001);
      }
      expect(effectivePreamp(FLAT, true, rate)).toBe(0);
    }
    expect(isFlat(FLAT)).toBe(true);
    expect(isFlat({ ...FLAT, preamp: -1 })).toBe(false);
  });

  test("bass control changes one shelf with an optically correct center and preserves the mids", () => {
    const quiet = factorySound("bass-boost", 0)!;
    const medium = factorySound("bass-boost", 70)!;
    const strong = factorySound("bass-boost", 100)!;
    expect(isFlat(quiet)).toBe(true);
    expect(medium.bands[0]).toBe(5);
    expect(strong.bands[0]).toBe(7);
    expect(bandCenter(0, medium.shape)).toBe(85);
    expect(effectivePreamp(medium, true, 48000)).toBeGreaterThan(-2);
    expect(referenceLevel(medium, 48000)).toBeLessThan(1.2);
  });

  test("manual edits are immutable, half-decibel and bounded", () => {
    const edited = editPreamp(editBand(FLAT, 3, 5.2), -8.7);
    expect(edited.bands[3]).toBe(5);
    expect(edited.preamp).toBe(-8.5);
    expect(FLAT.bands[3]).toBe(0);
    expect(editBand(edited, 3, 240).bands[3]).toBe(12);
    expect(editPreamp(edited, -240).preamp).toBe(-12);
    expect(editBand(edited, 30, 4)).toBe(edited);
    expect(editPreamp(edited, Number.NaN)).toBe(edited);
    const stock = toNativePreset("custom", edited);
    expect(stock.frequencies.map(({ key }) => key)).toEqual([...BAND_HZ]);
    expect(toSound(stock).preamp).toBeCloseTo(edited.preamp, 8);
    expect(toSound(stock).bands).toEqual(edited.bands);
  });

  test("settings round-trip and normalize damaged entries without deleting valid presets", () => {
    const profile = readProfile({
      version: 1, enabled: true, autoHeadroom: false, owned: true, selected: "user:one",
      sound: { bands: [50, "bad", -7.5], preamp: -120 },
      saved: [
        { id: "user:one", name: "  Тест  ", sound: { bands: [1, 2, 3], preamp: -2 } },
        { id: "user:one", name: "Повтор" }, { id: "wrong", name: "Другое" },
      ],
    });
    expect(profile.sound).toEqual({ bands: [12, 0, -7.5, 0, 0, 0, 0, 0, 0, 0], preamp: -12 });
    expect(profile.saved.map(({ name }) => name)).toEqual(["Тест"]);
    expect(readProfile(JSON.parse(JSON.stringify(profile)))).toEqual(profile);
    expect(profile.autoHeadroom).toBe(false);
    expect(readProfile(null).selected).toBe("pure");
  });

  test("legacy factory selections become Custom with their original data and saved presets retain their shape", () => {
    const result = readProfile({
      version: 1, selected: "abyss", enabled: true, owned: true, autoHeadroom: false,
      sound: { bands: [7, 1.5, -1.5, -1, 0, 0, .5, 0, 0, 0], preamp: -1 },
      saved: [{ id: "user:one", name: "Из старой версии", sound: FLAT }],
    });
    expect(result.selected).toBe("custom");
    expect(result.enabled).toBe(true);
    expect(result.sound.bands[0]).toBe(7);
    expect(result.saved[0]?.name).toBe("Из старой версии");
    expect(result.orbit).toEqual(DEFAULT_ORBIT);
    const shaped = readProfile({ ...result, saved: [{ id: "user:two", name: "Новый", sound: factorySound("signature", 70) }] });
    expect(bandCenter(9, shaped.saved[0]?.sound.shape)).toBe(6000);
  });

  test("Orbit settings round trip and the two crossover branches are exactly complementary", () => {
    const stored = readOrbit({ enabled: true, depth: 108, bassLock: false, speed: "hyper", direction: "counterclockwise" });
    expect(stored.depth).toBe(100);
    expect(orbitRate(stored)).toBeCloseTo(-1 / 6, 8);
    expect(readOrbit(stored)).toEqual(stored);
    for (const rate of [44100, 48000, 96000]) {
      const { low, high, feedback } = crossover(rate);
      expect(low[0]! + high[0]!).toBeCloseTo(feedback[0]!, 12);
      expect(low[1]! + high[1]!).toBeCloseTo(feedback[1]!, 12);
    }
  });

  test("peak protection is monotone, symmetric and leaves ordinary samples unchanged", () => {
    const curve = peakGuardCurve();
    expect(curve[4096]).toBe(0);
    expect(curve[3072]).toBe(-.5);
    expect(curve[5120]).toBe(.5);
    expect(curve[8192]).toBeLessThan(.999);
    for (let index = 1; index < curve.length; index += 1) {
      expect(curve[index]).toBeGreaterThanOrEqual(curve[index - 1]!);
    }
    expect(curve[0]).toBe(-curve[8192]!);
  });
});
