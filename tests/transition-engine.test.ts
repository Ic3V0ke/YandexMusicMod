import { describe, expect, test } from "bun:test";
import { FeatureExtractor, estimateGrid, estimateKey, harmonicCompatibility, summarize, type Analysis, type Frame } from "../src/mod/features/transition-engine/analysis";
import { beginWhenReady, mixFrame, nextBeat, planTransition, type Pair, type Plan } from "../src/mod/features/transition-engine/plan";
import { DEFAULT_PROFILE, readProfile, type Mode } from "../src/mod/features/transition-engine/profile";

const frames = (bpm: number, tonic = 0): Frame[] => Array.from({ length: 790 }, (_, index) => {
  const at = index / 25, beat = at * bpm / 60, hit = Math.abs(beat - Math.round(beat)) < .055;
  const note = [0, 4, 7, 0, 5, 9, 7, 2][Math.floor(at) % 8]!;
  return { at, rms: hit ? .19 : .065, peak: hit ? .52 : .18, onset: hit ? Math.round(beat) % 4 === 0 ? 5 : 2 : 0,
    bass: hit ? .74 : .38, presence: .26,
    chroma: Array.from({ length: 12 }, (_, pitch) => pitch === (note + tonic) % 12 ? .12 : .001) };
});

function analysis(bpm: number, change: Partial<Analysis> = {}): Analysis {
  const base = summarize(frames(bpm), frames(bpm).slice(0, 400), 31.56);
  return { ...base, key: { tonic: 0, mode: "major", confidence: .9 }, ...change };
}

const a = analysis(124), b = analysis(128);
const pair: Pair = { outDuration: 64, inDuration: 78, clockRate: 1, out: a, in: b, timeLabRate: false, timeLabReverb: false };
const options = (mode: Mode) => ({ ...DEFAULT_PROFILE, enabled: true, mode });
const get = (mode: Mode, changes?: Partial<Pair>) => planTransition(options(mode), { ...pair, ...changes }) as Plan;

describe("Transition Engine analysis", () => {
  test("finds tempo and estimates phase on a timestamped 124 BPM pulse train", () => {
    const grid = estimateGrid(frames(124));
    expect(grid?.bpm).toBeCloseTo(124, 0);
    expect(grid?.confidence).toBeGreaterThan(.61);
    expect(nextBeat(7.7, grid!)).toBeCloseTo(60 / 124 * 16, 1);
    expect(grid?.barConfidence).toBeGreaterThan(.35);
  });

  test("uses a stable sub-frame bass phase without changing BPM confidence", () => {
    const rate = 124, period = 60 / rate, baseline = estimateGrid(frames(rate))!;
    const captured = frames(rate).map(frame => frame.onset > 0
      ? { ...frame, attackAt: Math.round(frame.at / period) * period - .12, attackStrength: .9 }
      : frame);
    const refined = estimateGrid(captured)!;
    expect(refined.phaseEvidence).toBe("bass-transient");
    expect(refined.bpm).toBe(baseline.bpm);
    expect(refined.confidence).toBe(baseline.confidence);
    expect(Math.abs(refined.beat - (period - .12))).toBeLessThan(.015);
  });

  test("keeps silence and short observations unknown", () => {
    const silent = frames(124).map((frame) => ({ ...frame, rms: 0, peak: 0, onset: 0, chroma: Array<number>(12).fill(0) }));
    expect(summarize(silent, silent.slice(0, 100), 30)).toMatchObject({ grid: null, key: null, drops: [] });
    expect(estimateGrid(frames(124).slice(0, 80))).toBeNull();
    expect(estimateKey(frames(124).slice(0, 80))).toBeNull();
    const pcm = new Float32Array(512), fft = new Float32Array(2048).fill(-Infinity);
    expect(new FeatureExtractor().read(.04, fft, pcm, 12)).toMatchObject({ rms: 0, peak: 0, onset: 0, bass: 0 });
  });

  test("carries key confidence and distinguishes same, relative and incompatible tonalities", () => {
    const key = estimateKey(frames(124));
    expect(key?.tonic).toBe(0);
    expect(harmonicCompatibility({ tonic: 0, mode: "major", confidence: .82 }, { tonic: 9, mode: "minor", confidence: .9 })).toBe("compatible");
    expect(harmonicCompatibility({ tonic: 0, mode: "major", confidence: .82 }, { tonic: 1, mode: "major", confidence: .9 })).toBe("conflict");
    expect(harmonicCompatibility(key, { tonic: 0, mode: "major", confidence: .23 })).toBe("unknown");
  });
});

describe("Transition Engine planning and automation", () => {
  test("interpolates equal-power gains and reserves peak headroom on both decks", () => {
    const plan = get("classic", { out: null, in: null });
    expect(mixFrame(plan, 0)).toMatchObject({ out: 1, in: 0 });
    const mid = mixFrame(plan, .5);
    expect(mid.out).toBeCloseTo(mid.in, 6);
    expect(mid.out + mid.in).toBeLessThan(1);
    expect(mixFrame(plan, 1)).toMatchObject({ out: 0, in: 1 });
    for (let i = 0; i <= 128; i++) {
      const { out, in: incoming } = mixFrame(plan, i / 128);
      expect(out + incoming).toBeLessThanOrEqual(1.00001);
    }
  });

  test("shortens SMART and limits overlapping loud foreground material", () => {
    const out = { ...a, outro: { ...a.recent!, vocalRisk: .8, rms: .21 } };
    const incoming = { ...b, intro: { ...b.intro!, vocalRisk: .85, rms: .22 } };
    const plan = get("smart", { out, in: incoming });
    expect(plan.avoidVocalOverlap).toBe(true);
    expect(plan.duration).toBeLessThan(get("classic").duration);
    expect(mixFrame(plan, .3).in).toBeLessThan(mixFrame(get("classic"), .3).in);
  });

  test("matches tempo, resolves half-time and preserves pitch by default", () => {
    const grid = (bpm: number) => ({ bpm, period: 60 / bpm, beat: 0, confidence: .88, downbeat: 0, barConfidence: .8 });
    const doubled = get("dj", { out: { ...a, grid: grid(70) }, in: { ...b, grid: grid(140) } });
    expect(doubled.mode).toBe("dj");
    expect(doubled.rate).toBeCloseTo(1, 5);
    const mixed = get("dj");
    expect(mixed.mode).toBe("dj");
    expect(mixed.rate).toBeCloseTo(124 / 128, 2);
    expect(mixed.pitch).toBe(true);
  });

  test("backs off for unknown or conflicting music and when Time Lab owns the clock", () => {
    expect(get("dj", { in: null })).toMatchObject({ mode: "classic", rate: 1, reason: "next-analyzing" });
    expect(get("dj", { timeLabRate: true })).toMatchObject({ mode: "classic", rate: 1, reason: "time-lab" });
    expect(get("dj", { in: { ...b, key: { tonic: 1, mode: "major", confidence: .9 } } }).reason).toBe("harmonic-conflict");
    expect(get("dj", { in: analysis(104) }).reason).toBe("tempo-difference");
    expect(get("reverb", { timeLabReverb: true }).reason).toBe("time-lab");
  });

  test("shares moderate tempo correction and uses phrase cues when rhythm cannot be matched", () => {
    const incomingAnalysis = analysis(113);
    const adaptive = get("dj", { in: incomingAnalysis });
    expect(adaptive.strategy).toBe("adaptive");
    expect(adaptive.outRate).toBeLessThan(1);
    expect(adaptive.rate).toBeGreaterThan(1);
    expect((adaptive.outRate ?? 1) * a.grid!.bpm).toBeCloseTo(adaptive.rate * incomingAnalysis.grid!.bpm, 6);
    const phrase = get("dj", { in: { ...b, grid: null, intro: { ...b.intro!, rms: .002 },
      entry: { ...b.intro!, start: 5, end: 6.2, rms: .1 } } });
    expect(phrase).toMatchObject({ strategy: "phrase", rate: 1, outRate: 1, reason: "uncertain-grid" });
    expect(phrase.inAt).toBeCloseTo(4.82);
    expect(mixFrame(phrase, .52).inBass).toBeLessThan(0);
    expect(get("dj", { in: null }).strategy).toBe("safe");
  });

  test("hands low frequencies over before releasing the incoming shelf", () => {
    const plan = get("bass");
    const mid = mixFrame(plan, .5);
    expect(mixFrame(plan, 0).outBass).toBe(0);
    expect(mid.outBass).toBeLessThan(-5);
    expect(mid.inBass).toBeLessThan(-5);
    expect(mixFrame(plan, 1).inBass).toBe(0);
    expect(planTransition({ ...options("bass"), allowBass: false }, pair)?.mode).toBe("smart");
  });

  test("distinguishes a timed DROP SWITCH from an explicit short switch without a detected cue", () => {
    expect(get("drop")).toMatchObject({ mode: "drop", reason: "no-drop", dropAligned: false, confidence: 0 });
    const plan = get("drop", { out: { ...a, drops: [{ at: 60, confidence: .9 }] }, in: { ...b, drops: [{ at: 1, confidence: .87 }] } });
    expect(plan.mode).toBe("drop");
    expect(plan.start).toBeCloseTo(59.84);
    expect(plan.inAt).toBeCloseTo(.84);
    expect(plan.duration).toBeLessThan(.6);
    const manual = get("drop", { manualAt: 36 });
    expect(manual).toMatchObject({ mode: "drop", start: 36, reason: "no-drop", dropAligned: false, confidence: 0 });
    expect(beginWhenReady(manual, 4, .64, .02, 36.64)?.mode).toBe("drop");
  });

  test("sends a bounded wet tail and AUTO respects allowed preferences", () => {
    const plan = get("reverb");
    expect(mixFrame(plan, 0).send).toBe(0);
    expect(mixFrame(plan, .5).send).toBeGreaterThan(.1);
    expect(mixFrame(plan, 1).send).toBeLessThan(.00001);
    expect(get("auto", { out: null, in: null }).mode).toBe("classic");
    expect(get("auto", { in: null }).mode).toBe("smart");
    expect(planTransition({ ...options("auto"), preferred: [] }, pair)?.mode).toBe("smart");
  });

  test("starts automatic DROP before a measured quiet tail, but keeps Next immediate", () => {
    const out = { ...pair.out!, grid: null, phraseEdges: [{ at: 54, before: .1, after: .002 }] };
    const plan = planTransition(options("drop"), { ...pair, out, outDuration: 60, position: 50 })!;
    expect(plan.mode).toBe("drop");
    expect(plan.start + plan.duration).toBeLessThan(54);
    expect(plan.start).toBeGreaterThan(50);
    const manual = planTransition(options("drop"), { ...pair, out, outDuration: 60, manualAt: 51 })!;
    expect(manual.start).toBe(51);
    expect(manual.dropAligned).toBe(false);
  });

  test("cancels a late or short transition and avoids false beat alignment", () => {
    expect(planTransition(options("classic"), { ...pair, outDuration: 3 })).toBeNull();
    expect(beginWhenReady(get("classic"), .18, .4)).toBeNull();
    const plan = get("dj");
    const fallback = beginWhenReady(plan, 4, .55, plan.inAt + .015, plan.start + .72);
    expect(fallback).toMatchObject({ mode: "classic", rate: 1, reason: "late-start" });
    expect(beginWhenReady(get("classic"), 2, 1)?.duration).toBeLessThan(2);
  });

  test("spans real bars and trades low frequencies within the DJ overlap", () => {
    const plan = get("dj", { outDuration: 152, inDuration: 168, manualAt: 39 });
    expect(plan.djBars).toBe(4);
    expect(plan.duration).toBeCloseTo(plan.djBars! * 4 * pair.out!.grid!.period, 3);
    expect(plan.duration).toBeGreaterThan(7);
    expect(mixFrame(plan, .3).inBass).toBeLessThan(-5);
    expect(mixFrame(plan, .75).outBass).toBeLessThan(-5);
    expect(mixFrame(plan, 1).inBass).toBe(0);
    expect(mixFrame(get("classic"), .5).outBass).toBe(0);
  });

  test("keeps CLASSIC available without PCM analysis and keeps non-rhythmic effects after a warm-up delay", () => {
    const classic = planTransition(options("classic"), { ...pair, outDuration: 8, out: null, in: null });
    expect(classic).toMatchObject({ mode: "classic", duration: 2, inAt: 0 });
    expect(beginWhenReady(get("bass"), 4, 1.15)?.mode).toBe("bass");
    expect(beginWhenReady(get("reverb"), 4, 1.15)?.mode).toBe("reverb");
  });

  test("migrates invalid persisted profiles and round-trips the intended controls", () => {
    expect(readProfile(null)).toEqual(DEFAULT_PROFILE);
    expect(readProfile(null).manual).toBe(true);
    expect(readProfile({ manual: false }).manual).toBe(false);
    expect(readProfile({ enabled: true, mode: "fake", seconds: 40, maxTempo: -4, reverbWet: NaN, preferred: ["dj", "dj", "no"] }))
      .toMatchObject({ enabled: true, mode: "classic", seconds: 20, maxTempo: 0, reverbWet: 15, preferred: ["dj"] });
    const result = readProfile({ ...DEFAULT_PROFILE, enabled: true, mode: "bass", manual: true, preservePitch: false });
    expect(readProfile(JSON.parse(JSON.stringify(result)))).toEqual(result);
    for (const mode of ["smart", "bass", "drop", "reverb", "auto"]) {
      for (const enabled of [true, false]) expect(readProfile({ mode, enabled })).toMatchObject({ mode: "classic", enabled });
    }
    expect(readProfile({ mode: "dj", enabled: true, syncBeats: false })).toMatchObject({ mode: "dj", enabled: true, syncBeats: true });
  });
});
