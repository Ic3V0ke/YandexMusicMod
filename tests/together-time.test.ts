import { expect, test } from "bun:test";
import { remotePosition, hasUnexpectedSeek, sessionRate } from "../src/mod/features/listen-together/sync";
import { DEFAULT_TIME_PROFILE, timeRate, TIME_PRESETS } from "../src/mod/features/time-lab/profile";

test("host rate drives position, including clock offset, bounds and pause", () => {
  const base = { position: 11, sentAt: 1500, remoteClockOffset: 500, now: 3000, playing: true };
  for (const rate of [.5, .85, 1, 1.4, 2]) {
    expect(remotePosition({ ...base, rate })).toBeCloseTo(11 + 2 * rate);
    expect(remotePosition({ ...base, rate, playing: false })).toBe(11);
    expect(remotePosition({ ...base, rate, duration: 11.5 })).toBe(11.5);
    expect(hasUnexpectedSeek({ previousPosition: 0, currentPosition: 6 * rate, elapsedMs: 6000, playing: true, rate })).toBe(false);
  }
  for (const bad of [undefined, NaN, Infinity, -1, 0, 2.01]) expect(sessionRate(bad)).toBe(1);
});

test("room tempo overrides local preset without persisting over it", () => {
  const profile = { ...DEFAULT_TIME_PROFILE, enabled: true, sound: TIME_PRESETS[2]!.sound };
  expect(timeRate(profile, .85)).toBe(.85);
  expect(timeRate(DEFAULT_TIME_PROFILE, 1.4)).toBe(1.4);
  expect(timeRate(profile, 1)).toBe(1);
  expect(timeRate(profile)).toBe(1.4);
});
