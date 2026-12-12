import { clamp } from "./profile";

export const SAMPLE_SECONDS = .04;
export const RHYTHM_WINDOW = 1160;
export const INTRO_WINDOW = 400;
export const CHROMA_SIZE = 12;

export type Frame = {
  at: number;
  rms: number;
  peak: number;
  onset: number; attackAt?: number; attackStrength?: number;
  bass: number;
  presence: number;
  chroma: number[];
};
export type BeatGrid = {
  bpm: number;
  period: number;
  beat: number;
  confidence: number;
  downbeat: number;
  barConfidence: number;
  phaseEvidence?: "bass-transient" | "spectral";
};
export type Key = { tonic: number; mode: "major" | "minor"; confidence: number };
export type Segment = { start: number; end: number; rms: number; peak: number; energy: number; bass: number; vocalRisk: number };
export type Analysis = {
  grid: BeatGrid | null;
  key: Key | null;
  recent: Segment | null;
  intro: Segment | null;
  entry?: Segment;
  outro: Segment | null;
  variableTempo?: boolean;
  quiet: number[];
  // A measured edge from an audible outgoing phrase into sustained low energy.
  phraseEdges?: { at: number; before: number; after: number }[];
  drops: { at: number; confidence: number }[];
  sampledSeconds: number;
};
const TAU = 2 * Math.PI;
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

export function modulo(value: number, period: number) {
  return ((value % period) + period) % period;
}

function amplitude(db: number) {
  return Number.isFinite(db) && db > -100 ? Math.pow(10, db / 20) : 0;
}

/** Converts one FFT and a short waveform to features. Only these features survive the call. */
export class FeatureExtractor {
  private readonly prior = new Float64Array(30);
  private readonly bands = new Float64Array(30);
  private first = true;

  read(at: number, spectrum: Float32Array, waveform: Float32Array, hzPerBin: number): Frame {
    let square = 0, peak = 0;
    for (const value of waveform) {
      square += value * value;
      peak = Math.max(peak, Math.abs(value));
    }
    this.bands.fill(0);
    const chroma = Array<number>(CHROMA_SIZE).fill(0);
    let bass = 0, presence = 0, total = 0;
    const limit = Math.min(spectrum.length - 1, Math.floor(4200 / hzPerBin));
    for (let bin = 2; bin < limit; bin++) {
      const hz = bin * hzPerBin;
      if (hz < 32) continue;
      const value = amplitude(spectrum[bin]!);
      if (value === 0) continue;
      const power = value * value;
      total += power;
      if (hz < 165) bass += power;
      if (hz >= 280 && hz < 2450) presence += power;
      const band = Math.min(29, Math.floor(6 * Math.log2(hz / 32)));
      this.bands[band] = this.bands[band]! + power;
      const db = spectrum[bin]!, left = spectrum[bin - 1]!, right = spectrum[bin + 1]!;
      if (hz < 145 || hz > 1950 || db < -63 || db < left || db <= right) continue;
      const curvature = left - 2 * db + right;
      const shift = Number.isFinite(curvature) && curvature < 0 ? clamp(.5 * (left - right) / curvature, -.5, .5) : 0;
      const midi = 69 + 12 * Math.log2((bin + shift) * hzPerBin / 440);
      const note = Math.round(midi);
      const pitch = modulo(note, 12);
      chroma[pitch] = chroma[pitch]! + power * (1 - 1.5 * Math.abs(midi - note)) / Math.sqrt(hz / 145);
    }
    let onset = 0;
    for (let index = 0; index < this.bands.length; index++) {
      const energy = Math.log1p(900 * this.bands[index]!);
      if (!this.first) onset += Math.max(0, energy - this.prior[index]!) * (index < 10 ? 1.5 : 1);
      this.prior[index] = energy;
    }
    this.first = false;
    return { at, rms: Math.sqrt(square / waveform.length), peak, onset, bass: total ? bass / total : 0,
      presence: total ? presence / total : 0, chroma };
  }
}

export function measureSegment(frames: readonly Frame[]): Segment | null {
  if (frames.length < 6) return null;
  let total = 0, peak = 0, bass = 0, presence = 0, onset = 0;
  for (const frame of frames) {
    const power = frame.rms ** 2;
    total += power;
    bass += power * frame.bass;
    presence += power * frame.presence;
    onset += Math.min(2, frame.onset);
    peak = Math.max(peak, frame.peak);
  }
  const rms = Math.sqrt(total / frames.length);
  return {
    start: frames[0]!.at, end: frames.at(-1)!.at, rms, peak,
    energy: clamp(.6 * (20 * Math.log10(Math.max(.0001, rms)) + 42) / 29 + .4 * onset / frames.length, 0, 1),
    bass: total ? bass / total : 0,
    // This is a conservative mid-band overlap estimate. Instruments can trigger it too.
    vocalRisk: total > .008 ? clamp((presence / total - .32) * 2.05, 0, 1) : 0,
  };
}

function spectralGrid(frames: readonly Frame[], short = false): BeatGrid | null {
  const first = frames[0]?.at ?? 0;
  const span = (frames.at(-1)?.at ?? 0) - first;
  if (span < (short ? 9.5 : 12) || span > 60 || frames.length < 230) return null;
  // Resample on media time. The renderer timer may skip frames.
  const signal = new Float64Array(Math.round(span / SAMPLE_SECONDS) + 1);
  let strength = 0;
  for (const { at, onset } of frames) {
    const bin = Math.round((at - first) / SAMPLE_SECONDS);
    signal[bin] = Math.max(signal[bin]!, Math.min(6, onset));
  }
  const mean = signal.reduce((sum, value) => sum + value, 0) / signal.length;
  const hits = frames.filter(({ onset, rms }) => onset > Math.max(.16, mean * 1.7) && rms > .009);
  for (let i = 0; i < signal.length; i++) {
    signal[i] = Math.max(0, signal[i]! - mean * 1.15);
    strength += signal[i]! ** 2;
  }
  if (hits.length < 16 || strength < 1.2) return null;
  const periodicity = (bpm: number) => {
    const lag = 60 / bpm / SAMPLE_SECONDS;
    const n = Math.floor(lag), fraction = lag - n;
    let sum = 0;
    for (let i = n + 1; i < signal.length; i++) {
      sum += signal[i]! * (signal[i - n]! * (1 - fraction) + signal[i - n - 1]! * fraction);
    }
    return sum / strength;
  };
  const rank = (bpm: number) => {
    const base = periodicity(bpm), harmonic = periodicity(bpm / 2);
    const angle = TAU * bpm / 60;
    let x = 0, y = 0, weight = 0;
    for (const hit of hits) {
      const attack = Math.min(6, hit.onset);
      const time = hit.at;
      x += attack * Math.cos((time - first) * angle);
      y += attack * Math.sin((time - first) * angle);
      weight += attack;
    }
    const lock = Math.hypot(x, y) / weight;
    return { bpm, phase: Math.atan2(y, x), lock, score: .48 * base + .17 * harmonic + .35 * lock };
  };
  let best = rank(64);
  for (let bpm = 65; bpm <= 185; bpm++) {
    const option = rank(bpm);
    if (option.score > best.score) best = option;
  }
  const coarse = best.bpm;
  for (let offset = -5; offset <= 5; offset++) {
    const option = rank(coarse + offset / 10);
    if (option.score > best.score) best = option;
  }
  const fast = best.bpm;
  for (let offset = -9; offset <= 9; offset++) {
    const option = rank(fast + offset / 100);
    if (option.score > best.score) best = option;
  }
  const confidence = clamp((best.score - .19) * 1.85, 0, 1);
  if (confidence < .28 || best.lock < .29) return null;
  const period = 60 / best.bpm;
  const pulses = frames.filter(f => f.attackAt !== undefined && (f.attackStrength ?? 0) >= .39);
  let pulseX = 0, pulseY = 0, pulseWeight = 0;
  for (const pulse of pulses) {
    const angle = TAU * (pulse.attackAt! - first) / period;
    const weight = Math.min(1.6, pulse.attackStrength!);
    pulseX += Math.cos(angle) * weight; pulseY += Math.sin(angle) * weight; pulseWeight += weight;
  }
  const pulseLock = pulseWeight ? Math.hypot(pulseX, pulseY) / pulseWeight : 0;
  const pulseSpan = (pulses.at(-1)?.attackAt ?? 0) - (pulses[0]?.attackAt ?? 0);
  // Do not inflate BPM confidence: this is independent evidence for phase only.
  const fine = pulses.length >= 13 && pulseSpan >= 7 && pulseLock >= .36;
  const phase = fine ? Math.atan2(pulseY, pulseX) : best.phase;
  const beat = modulo(first + phase / TAU * period, period);
  const accents = [0, 0, 0, 0];
  const counts = [0, 0, 0, 0];
  for (const frame of fine ? pulses : hits) {
    const time = fine ? frame.attackAt! : frame.at;
    const index = Math.round((time - beat) / period);
    if (Math.abs(time - beat - index * period) > .09) continue;
    const place = modulo(index, 4);
    accents[place] = accents[place]! + Math.min(5, frame.onset) * (.35 + frame.bass);
    counts[place] = counts[place]! + 1;
  }
  const bars = accents.map((accent, index) => ({ index, score: accent / Math.max(1, counts[index]!) }))
    .sort((a, b) => b.score - a.score);
  const head = bars[0]!, runnerUp = bars[1]!;
  const barConfidence = counts.every((count) => count >= 4) && head.score > 0
    ? clamp((head.score - runnerUp.score) / head.score * 2.4, 0, confidence) : 0;
  return { bpm: best.bpm, period, beat, confidence, downbeat: beat + head.index * period, barConfidence, phaseEvidence: fine ? "bass-transient" : "spectral" };
}

/** A second estimate based on measured bass attacks when a busy spectrum masks the beat. */
function gridFromBassAttacks(frames: readonly Frame[]): BeatGrid | null {
  const attacks = frames.flatMap(frame => frame.attackAt !== undefined && (frame.attackStrength ?? 0) >= .53 &&
    frame.rms > .013 ? [{ at: frame.attackAt, weight: Math.min(1.6, frame.attackStrength!) }] : []);
  const start = attacks[0]?.at ?? 0, end = attacks.at(-1)?.at ?? 0;
  if (attacks.length < 15 || end - start < 8) return null;
  const split = (start + end) / 2;
  const halves = [attacks.filter(pulse => pulse.at <= split), attacks.filter(pulse => pulse.at > split)];
  if (halves.some(half => half.length < 6)) return null;
  const lock = (pulses: typeof attacks, bpm: number) => {
    let x = 0, y = 0, sum = 0;
    for (const { at, weight } of pulses) {
      const angle = TAU * (at - start) * bpm / 60;
      x += Math.cos(angle) * weight;
      y += Math.sin(angle) * weight;
      sum += weight;
    }
    return { phase: Math.atan2(y, x), strength: Math.hypot(x, y) / sum };
  };
  const rank = (bpm: number) => {
    const period = 60 / bpm;
    const coverage = attacks.length * period / (end - start);
    if (coverage < .60 || coverage > 1.15) return undefined;
    const coherence = lock(attacks, bpm);
    return { bpm, period, coverage, ...coherence, score: coherence.strength * (1 - .20 * Math.abs(1 - coverage)) };
  };
  let best: ReturnType<typeof rank>;
  for (let bpm = 64; bpm <= 215; bpm++) {
    const candidate = rank(bpm);
    if (candidate && (!best || candidate.score > best.score)) best = candidate;
  }
  if (!best || best.strength < .74) return null;
  const coarse = best.bpm;
  for (let step = -9; step <= 9; step++) {
    const candidate = rank(coarse + step * .055);
    if (candidate && candidate.score > best.score) best = candidate;
  }
  const early = lock(halves[0]!, best.bpm), late = lock(halves[1]!, best.bpm);
  const phaseDrift = Math.abs(modulo(early.phase - late.phase + Math.PI, TAU) - Math.PI) * best.period / TAU;
  if (Math.min(early.strength, late.strength) < .70 || phaseDrift > .038) return null;
  const beat = modulo(start + best.phase * best.period / TAU, best.period);
  const residuals = attacks.map(({ at }) => Math.abs(modulo(at - beat + best.period / 2, best.period) - best.period / 2))
    .sort((a, b) => a - b);
  const median = residuals[Math.floor(residuals.length / 2)]!;
  const inliers = residuals.filter(residual => residual <= Math.min(.058, best!.period * .13)).length / residuals.length;
  if (median > .023 || inliers < .74) return null;
  const confidence = Math.min(best.strength, early.strength, late.strength, inliers) * .92;
  return { bpm: best.bpm, period: best.period, beat, downbeat: beat, confidence, barConfidence: 0, phaseEvidence: "bass-transient" };
}

// Fit a recurring bass pulse, rather than asking syncopated/offbeat attacks to
// share one phase. Learn phase on one half and require it to predict the other.
function gridFromRecurringAttacks(frames: readonly Frame[], corroboration?: BeatGrid | null): BeatGrid | null {
  const pulses = frames.flatMap(frame => frame.attackAt !== undefined && (frame.attackStrength ?? 0) >= .53 &&
    frame.rms > .013 ? [{ at: frame.attackAt, weight: Math.min(1.6, frame.attackStrength!) }] : []);
  if (pulses.length < 24) return null;
  const start = pulses[0]!.at, end = pulses.at(-1)!.at;
  const short = end - start < 13;
  if (short && (end - start < 9.5 || !corroboration || corroboration.confidence < .38)) return null;
  const mid = (start + end) / 2;
  const first = pulses.filter(p => p.at < mid);
  const second = pulses.filter(p => p.at >= mid);
  if (first.length < 10 || second.length < 10) return null;
  const count = 24;
  const fit = (bpm: number) => {
    // A shorter grid must agree with the independent spectral pulse.
    // Reject octave aliases rather than reporting a convenient tempo.
    if (short && Math.abs(bpm - corroboration!.bpm) > Math.max(1.05, bpm * .009)) return;
    const period = 60 / bpm;
    const histogram = new Float64Array(count);
    for (const p of first) {
      const i = Math.floor(modulo(p.at - start, period) / period * count);
      histogram[i] = histogram[i]! + p.weight;
    }
    const mass = (i: number) => histogram[modulo(i - 1, count)]! + histogram[i]! * 1.15 + histogram[modulo(i + 1, count)]!;
    let best = 0;
    for (let i = 1; i < count; i++) if (mass(i) > mass(best)) best = i;
    const seed = start + (best + .5) * period / count;
    const signed = (time: number, anchor: number) => modulo(time - anchor + period / 2, period) - period / 2;
    const tolerance = Math.min(.036, period * .10);
    const refine = first.map(p => signed(p.at, seed)).filter(x => Math.abs(x) <= tolerance).sort((a,b) => a-b);
    if (refine.length < 8) return;
    const anchor = seed + refine[Math.floor(refine.length / 2)]!;
    const evidence = (part: typeof pulses, lo: number, hi: number) => {
      const hits = new Set<number>();
      const errors: number[] = [];
      let on = 0, all = 0;
      for (const p of part) {
        all += p.weight;
        const error = signed(p.at, anchor);
        if (Math.abs(error) > tolerance) continue;
        const beat = Math.round((p.at - anchor) / period);
        hits.add(beat); errors.push(error); on += p.weight;
      }
      const expected = Math.max(1, Math.round((hi - lo) / period));
      errors.sort((a,b) => a-b);
      const abs = errors.map(Math.abs).sort((a,b) => a-b);
      return { hits: hits.size, coverage: Math.min(1, hits.size / expected), share: on / all,
        median: errors[Math.floor(errors.length / 2)] ?? Infinity,
        residual: abs[Math.floor(abs.length / 2)] ?? Infinity };
    };
    const a = evidence(first, start, mid), b = evidence(second, mid, end);
    const coverage = Math.min(a.coverage, b.coverage);
    const share = Math.min(a.share,b.share);
    const residual = Math.max(a.residual,b.residual);
    const drift = Math.abs(a.median-b.median);
    if (a.hits < 8 || b.hits < 8 || coverage < .68 || share < .43 || residual > .019 || drift > .022) return;
    if (short && (coverage < .82 || share < .55 || residual > .013 || drift > .014)) return;
    const confidence = Math.min(coverage, 1-residual/.062, 1-drift/.066) * .94;
    const score = confidence * .66 + share * .34;
    return { bpm, period, beat: modulo(anchor, period), confidence, score };
  };
  let best: ReturnType<typeof fit>;
  for (let bpm = 64; bpm <= 215; bpm += .5) {
    const result = fit(bpm);
    if (result && (!best || result.score > best.score)) best = result;
  }
  if (!best) return null;
  const coarse = best.bpm;
  for (let i = -10; i <= 10; i++) {
    const result = fit(coarse + i * .025);
    if (result && result.score > best.score) best = result;
  }
  const { bpm, period, beat, confidence } = best;
  return { bpm, period, beat, confidence, downbeat: beat, barConfidence: 0, phaseEvidence: "bass-transient" };
}

export function estimateGrid(frames: readonly Frame[]): BeatGrid | null {
  const spectral = spectralGrid(frames);
  if ((spectral?.confidence ?? 0) >= .61) return spectral;
  return gridFromBassAttacks(frames) ??
    gridFromRecurringAttacks(frames, spectral ?? spectralGrid(frames, true)) ?? spectral;
}

export function estimateKey(frames: readonly Frame[]): Key | null {
  const chroma = Array<number>(12).fill(0);
  let used = 0;
  for (const { chroma: notes, rms } of frames) {
    const power = notes.reduce((sum, note) => sum + note, 0);
    if (rms < .012 || power < .00004) continue;
    used++;
    notes.forEach((value, index) => { chroma[index] = chroma[index]! + Math.sqrt(value / power); });
  }
  if (used < 160) return null;
  const mean = chroma.reduce((sum, value) => sum + value, 0) / 12;
  const spread = Math.hypot(...chroma.map((value) => value - mean));
  if (spread < mean * .34) return null;
  const ranked: { tonic: number; mode: Key["mode"]; score: number }[] = [];
  for (const [mode, profile] of [["major", MAJOR], ["minor", MINOR]] as const) {
    const avg = profile.reduce((sum, value) => sum + value, 0) / 12;
    const norm = Math.hypot(...profile.map((value) => value - avg));
    for (let tonic = 0; tonic < 12; tonic++) {
      const score = chroma.reduce((sum, value, note) => sum + (value - mean) * (profile[modulo(note - tonic, 12)]! - avg), 0);
      ranked.push({ tonic, mode, score: score / (norm * spread) });
    }
  }
  ranked.sort((a, b) => b.score - a.score);
  const { tonic, mode, score } = ranked[0]!;
  const confidence = clamp((score - .48) * 1.05 + (score - ranked[1]!.score) * 1.6, 0, 1);
  return confidence >= .26 ? { tonic, mode, confidence } : null;
}

export function summarize(frames: readonly Frame[], beginning: readonly Frame[], duration: number): Analysis {
  const recent = measureSegment(frames.slice(-75));
  const intro = beginning[0] && beginning[0].at <= .8 ? measureSegment(beginning.filter(({ at }) => at <= 4)) : null;
  let entry: Segment | undefined;
  if (intro && intro.rms < .012) {
    for (let i = 12; i + 30 < beginning.length && beginning[i]!.at <= 13; i += 5) {
      const before = measureSegment(beginning.slice(i - 12, i));
      const next = measureSegment(beginning.slice(i, i + 30));
      if (before && next && before.rms < .014 && next.rms > Math.max(.022, before.rms * 2.2) && next.peak > .035) {
        entry = next;
        break;
      }
    }
  }
  const outro = recent && duration - recent.end < 4 ? measureSegment(frames.filter(({ at }) => at >= duration - 14)) : null;
  const drops: Analysis["drops"] = [];
  const quiet: number[] = [];
  const phraseEdges: NonNullable<Analysis["phraseEdges"]> = [];
  for (let i = 20; i + 30 <= frames.length; i += 5) {
    const before = measureSegment(frames.slice(i - 20, i));
    const after = measureSegment(frames.slice(i, i + 30));
    if (!before || !after || after.end - before.start > 2.8 || duration - after.start > 15) continue;
    if (before.rms >= .022 && after.rms <= Math.max(.003, before.rms * .18) &&
        after.peak <= Math.max(.018, before.peak * .29) &&
        !phraseEdges.some(edge => Math.abs(edge.at - after.start) < 1)) {
      phraseEdges.push({ at: after.start, before: before.rms, after: after.rms });
    }
  }
  for (const series of [beginning, frames]) {
    for (let offset = 24; offset + 24 <= series.length; offset += 10) {
      const before = measureSegment(series.slice(offset - 24, offset));
      const after = measureSegment(series.slice(offset, offset + 24));
      if (!before || !after || after.end - before.start > 3.8) continue;
      if (before.rms > .018 && after.rms < before.rms * .4) quiet.push(after.start);
      const strength = after.rms / Math.max(.012, before.rms);
      if (strength >= 1.9 && after.energy >= .55 && after.bass >= .23) {
        drops.push({ at: after.start, confidence: clamp(.48 + (strength - 1.9) * .17 + after.bass * .28, 0, 1) });
      }
    }
  }
  const grid = estimateGrid(frames);
  let variableTempo = false;
  if (grid && frames.length >= 630) {
    const midpoint = Math.floor(frames.length / 2);
    const early = estimateGrid(frames.slice(0, midpoint));
    const late = estimateGrid(frames.slice(midpoint));
    if (early && late && Math.min(early.confidence, late.confidence) >= .64) {
      const ratio = early.bpm / late.bpm;
      variableTempo = Math.min(...[ratio / 2, ratio, ratio * 2].map(value => Math.abs(Math.log(value)))) > .05;
    }
  }
  return { grid, key: estimateKey(frames), recent, intro, entry, outro, variableTempo,
    quiet: quiet.slice(-24), phraseEdges: phraseEdges.slice(-8), drops: drops.sort((a, b) => b.confidence - a.confidence).slice(0, 16),
    sampledSeconds: frames.length * SAMPLE_SECONDS };
}

export function harmonicCompatibility(a: Key | null | undefined, b: Key | null | undefined) {
  if (!a || !b || Math.min(a.confidence, b.confidence) < .48) return "unknown";
  const interval = modulo(b.tonic - a.tonic, 12);
  if (a.mode === b.mode) return interval === 0 || interval === 5 || interval === 7 ? "compatible" : "conflict";
  return interval === (a.mode === "major" ? 9 : 3) ? "compatible" : "conflict";
}
