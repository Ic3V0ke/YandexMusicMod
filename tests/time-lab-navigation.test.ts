import { describe, expect, test } from "bun:test";
import { MediaRateController } from "../src/mod/features/time-lab/rate";

// Native-like prototype accessors, not the plain data fields used by older
// profile tests. The companion Electron spec covers a real HTMLAudioElement.
class Deck extends EventTarget {
  r = .9;
  d = .9;
  paused = false;
  ended = false;
  currentSrc = "fixture:first";
  get src() { return this.currentSrc; }
  preservesPitch = true;
  get playbackRate() { return this.r; }
  set playbackRate(value: number) {
    if (!Number.isFinite(value) || value <= 0) throw new RangeError("unsupported");
    this.r = value;
  }
  get defaultPlaybackRate() { return this.d; }
  set defaultPlaybackRate(value: number) {
    if (!Number.isFinite(value) || value <= 0) throw new RangeError("unsupported");
    this.d = value;
  }
  media() { return this as unknown as HTMLMediaElement; }
  native(n: number) { this.defaultPlaybackRate = n; this.playbackRate = n; }
}
const slow = { rate: .85, preservePitch: false };
function start() {
  const deck = new Deck(), media = deck.media(), ctl = new MediaRateController();
  ctl.update([media], slow);
  return { deck, media, ctl };
}

describe("Time Lab deck ownership during view navigation", () => {
  test("only coalesces one stock pair on an already playing, unchanged item", () => {
    const { deck, media, ctl } = start(), other = new Deck();
    const proto = Object.getOwnPropertyDescriptor(Deck.prototype, "playbackRate");
    ctl.beginNavigation();
    deck.native(1);
    expect([deck.r, deck.d, deck.preservesPitch]).toEqual([.85, .85, false]);
    other.native(1);
    expect([other.r, other.d]).toEqual([1, 1]);
    expect(Object.getOwnPropertyDescriptor(Deck.prototype, "playbackRate")).toEqual(proto);
    // Repeated stock request is intent, not a second layout default.
    deck.native(1);
    deck.dispatchEvent(new Event("ratechange"));
    ctl.update([media], slow);
    expect([deck.r, deck.d, deck.preservesPitch]).toEqual([1, 1, true]);
    expect(Object.hasOwn(deck, "playbackRate")).toBe(false);
    // No persistent native opt-out once the track changes.
    deck.currentSrc = "fixture:next";
    ctl.update([media], slow);
    expect(deck.r).toBe(.85);
    ctl.update([], undefined);
  });

  test("normal native 1x and a new item win even if the Time Lab UI was open", () => {
    for (const mode of ["no handoff", "new item", "new deck"] as const) {
      const { deck, media, ctl } = start();
      let target = deck;
      if (mode !== "no handoff") ctl.beginNavigation();
      if (mode === "new item") deck.currentSrc = "fixture:other";
      if (mode === "new deck") {
        target = new Deck(); ctl.update([media, target.media()], slow);
      }
      target.native(1); target.dispatchEvent(new Event("ratechange"));
      ctl.update([media, target.media()], slow);
      expect(target.r).toBe(1);
      expect(target.preservesPitch).toBe(true);
      ctl.update([], undefined);
    }
  });

  test("Original restores saved values; a Together room at 1x is not slowed", () => {
    const { deck, media, ctl } = start();
    ctl.beginNavigation(); deck.native(1);
    ctl.update([media], { rate: 1, preservePitch: true });
    expect([deck.r, deck.d, deck.preservesPitch]).toEqual([1, 1, true]);
    ctl.update([media], undefined);
    expect([deck.r, deck.d, deck.preservesPitch]).toEqual([.9, .9, true]);
    expect(Object.hasOwn(deck, "playbackRate")).toBe(false);
  });

  test("retires a missing deck on pause and cancels retirement on reacquisition", () => {
    const { deck, media, ctl } = start();
    ctl.beginNavigation();
    ctl.update([], slow);
    expect(deck.r).toBe(.85);
    ctl.update([media], slow);
    deck.paused = true; deck.dispatchEvent(new Event("pause"));
    expect(deck.r).toBe(.85);
    ctl.update([], slow);
    expect([deck.r, deck.d, deck.preservesPitch]).toEqual([.9, .9, true]);
    expect(Object.hasOwn(deck, "playbackRate")).toBe(false);
    const second = start();
    second.ctl.update([], slow); second.deck.paused = true;
    second.deck.dispatchEvent(new Event("pause"));
    expect(second.deck.r).toBe(.9);
    expect(Object.hasOwn(second.deck, "defaultPlaybackRate")).toBe(false);
  });

  test("restore neither replaces a third party's newer accessor nor swallows native exceptions", () => {
    const ctl = new MediaRateController(), deck = new Deck(), media=deck.media();
    const original = Object.getOwnPropertyDescriptor(Deck.prototype, "playbackRate")!;
    Object.defineProperty(deck, "playbackRate", { ...original, enumerable:true });
    const initial = Object.getOwnPropertyDescriptor(deck, "playbackRate");
    ctl.update([media], slow); ctl.beginNavigation();
    expect(() => { deck.playbackRate = NaN; }).toThrow(RangeError);
    ctl.update([media], undefined);
    expect(Object.getOwnPropertyDescriptor(deck, "playbackRate")).toEqual(initial);
    ctl.update([media], slow);
    const later = { configurable:true, get(){return deck.r;}, set(value:number){deck.r=value;} };
    Object.defineProperty(deck, "playbackRate", later);
    ctl.update([], undefined);
    expect(Object.getOwnPropertyDescriptor(deck, "playbackRate")?.set).toBe(later.set);
  });
});
