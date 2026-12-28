import { expect, spyOn, test } from "bun:test";
import * as tap from "../src/mod/features/visualizer/audio-tap";
import { Spectrum, type SpectrumFrame } from "../src/mod/features/visualizer/spectrum";

const count = tap.FFT_SIZE / 2;

function analyser(bins: Float32Array, sampleRate: number): AnalyserNode {
  return {
    context: { sampleRate }, frequencyBinCount: bins.length,
    getFloatFrequencyData(output: Float32Array) { output.set(bins); },
  } as unknown as AnalyserNode;
}

function equalFrames(a: SpectrumFrame, b: SpectrumFrame) {
  expect(a.bands).toEqual(b.bands);
  expect(a.slow).toEqual(b.slow);
  for (const field of ["active", "bass", "mid", "high", "energy", "kick", "punch"] as const) {
    expect(a[field]).toBe(b[field]);
  }
}

test("single-source spectrum equals per-bin maxima through crossfades, resume and source replacement", () => {
  const a = Float32Array.from({ length: count }, (_, i) => -62 + 16 * Math.sin(i * .029));
  const b = Float32Array.from({ length: count }, (_, i) => -58 + 10 * Math.cos(i * .057));
  a[1] = NaN; a[3] = -Infinity; b[5] = NaN; a[100] = Infinity;
  const maxima = Float32Array.from(a, (v, i) =>
    Math.max(Number.isNaN(v) ? -Infinity : v, Number.isNaN(b[i]!) ? -Infinity : b[i]!));
  const silence = new Float32Array(count).fill(-Infinity);
  const correct = new Spectrum(), observed = new Spectrum();
  let current: AnalyserNode[] = [];
  const reads = spyOn(tap, "liveAnalysers").mockImplementation(() => current);
  try {
    for (let i = 0; i < 540; i++) {
      const rate = i < 260 ? 48000 : 44100;
      const one = analyser(a, rate), two = analyser(b, rate), wrong = analyser(b.subarray(0, 5), rate);
      const routes: [AnalyserNode[], AnalyserNode[]][] = [
        [[one], [one, one]], [[one, two], [analyser(maxima, rate)]],
        [[wrong], [analyser(silence, rate)]], [[wrong, one], [one]], [[], []],
        [[two, wrong], [two]], [[two, one, two], [analyser(maxima, rate)]],
      ];
      const [actual, reference] = routes[Math.floor(i / 13) % routes.length]!;
      const args = [1 / (i % 3 ? 144 : 60), i / 110, i % 61 < 52] as const;
      current = reference;
      const expected = correct.update(...args);
      current = actual;
      equalFrames(observed.update(...args), expected);
    }
  } finally {
    reads.mockRestore();
  }
});
