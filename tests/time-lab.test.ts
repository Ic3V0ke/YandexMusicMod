import { describe, expect, test } from "bun:test";
import {
  DEFAULT_TIME_PROFILE, ORIGINAL, TIME_PRESETS, readTimeProfile, readTimeSound, timeIsActive, timeRate,
} from "../src/mod/features/time-lab/profile";
import { MediaRateController } from "../src/mod/features/time-lab/rate";
import { readShaderScale } from "../src/mod/features/visualizer/native-scale";

class Deck extends EventTarget {
  playbackRate = 1;
  defaultPlaybackRate = 1;
  preservesPitch = true;
  currentTime = 27.1;
  eventCounts = 0;
  override addEventListener(...args: Parameters<EventTarget["addEventListener"]>) {
    super.addEventListener(...args);
    this.eventCounts++;
  }
  override removeEventListener(...args: Parameters<EventTarget["removeEventListener"]>) {
    super.removeEventListener(...args);
    this.eventCounts--;
  }
  asMedia() { return this as unknown as HTMLMediaElement; }
}

describe("Time Lab", () => {
  test("opens at original speed and the factory presets retain their tested settings", () => {
    expect(readTimeProfile(null)).toEqual(DEFAULT_TIME_PROFILE);
    expect(TIME_PRESETS.map(({ sound }) => sound.rate)).toEqual([1, 1.25, 1.4, .85, .8, .65]);
    expect(TIME_PRESETS.map(({ sound }) => sound.preservePitch)).toEqual([true, false, false, false, false, false]);
    expect(TIME_PRESETS[4]!.sound.reverb.level).toBeGreaterThan(0);
    expect(TIME_PRESETS[5]!.sound.reverb.decay).toBeGreaterThan(TIME_PRESETS[4]!.sound.reverb.decay);
    const profile = readTimeProfile({ selected: "nightcore", enabled: true, sound: ORIGINAL });
    expect(timeRate(profile)).toBe(1.4);
    expect(timeRate(profile, 1)).toBe(1);
    expect(timeIsActive(profile, 1)).toBe(false);
    expect(timeIsActive(readTimeProfile({ selected: "afterlife", enabled: true }), 1)).toBe(true);
  });

  test("validates custom speed and reverb and preserves a saved profile through serialization", () => {
    const sound = readTimeSound({ rate: .1, preservePitch: false, reverb: { level: 126, size: -2, decay: 2.187, mix: 43.2 } });
    expect(sound).toEqual({ rate: .5, preservePitch: false, reverb: { level: 100, size: 0, decay: 2.2, mix: 43 } });
    expect(readTimeSound({ rate: 1.328 }).rate).toBe(1.33);
    expect(readTimeSound({ rate: Infinity }).rate).toBe(1);
    const saved = [{ id: "user:one", name: " Личный ", sound }, { id: "user:one", name: "Дубликат", sound }];
    const profile = readTimeProfile({ enabled: true, selected: saved[0]!.id, saved });
    expect(profile.saved).toEqual([{ id: "user:one", name: "Личный", sound }]);
    expect(profile.sound).toEqual(sound);
    expect(readTimeProfile(JSON.parse(JSON.stringify(profile)))).toEqual(profile);
  });

  test("keeps both native decks aligned and restores the original media properties on release", () => {
    const first = new Deck();
    const second = new Deck();
    second.defaultPlaybackRate = .9;
    second.playbackRate = .9;
    const controller = new MediaRateController();
    const deck = [first.asMedia(), second.asMedia()];
    controller.update(deck, { rate: 1.4, preservePitch: false });
    expect(first.playbackRate).toBe(1.4);
    expect(second.defaultPlaybackRate).toBe(1.4);
    expect(first.preservesPitch).toBe(false);
    second.playbackRate = 1;
    second.dispatchEvent(new Event("loadstart"));
    expect(second.playbackRate).toBe(1.4);
    controller.update(deck, { rate: 1, preservePitch: true });
    expect(first.eventCounts).toBe(2);
    expect(first.currentTime).toBe(27.1);
    expect(second.playbackRate).toBe(1);
    controller.update([first.asMedia()], { rate: .65, preservePitch: true });
    expect(second.playbackRate).toBe(.9);
    expect(second.eventCounts).toBe(0);
    controller.update([], undefined);
    expect(first.playbackRate).toBe(1);
    expect(first.preservesPitch).toBe(true);
    expect(first.eventCounts).toBe(0);
  });
});

test("the native background scale is bounded and saved at five percent intervals", () => {
  expect([undefined, null, "250", NaN, 15, 52, 53, 147, 308].map(readShaderScale))
    .toEqual([100, 100, 100, 100, 50, 50, 55, 145, 300]);
});
