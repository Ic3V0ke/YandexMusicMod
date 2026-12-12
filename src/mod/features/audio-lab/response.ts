import { BAND_HZ, bandCenter, bandQuality, isFlat, type FilterShape, type Sound } from "./presets";
import { orbitIsActive, orbitPeakDb, type OrbitSettings } from "./orbit";

type Coefficients = readonly [number, number, number, number, number, number];
type ResponsePoint = { cos: number; sin: number; cos2: number; sin2: number };

function coefficients(hz: number, db: number, q: number, index: number, sampleRate: number): Coefficients {
  const omega = 2 * Math.PI * Math.min(hz / sampleRate, .499999);
  const c = Math.cos(omega);
  const s = Math.sin(omega);
  const a = 10 ** (db / 40);
  if (index !== 0 && index !== BAND_HZ.length - 1) {
    const alpha = s / (2 * q);
    return [1 + alpha * a, -2 * c, 1 - alpha * a, 1 + alpha / a, -2 * c, 1 - alpha / a];
  }
  // Web Audio shelves use the Audio EQ Cookbook slope S = 1.
  const p = a + 1;
  const m = a - 1;
  const beta = Math.sqrt(2 * a) * s;
  if (index === 0) {
    return [a * (p - m * c + beta), 2 * a * (m - p * c), a * (p - m * c - beta),
      p + m * c + beta, -2 * (m + p * c), p + m * c - beta];
  }
  return [a * (p + m * c + beta), -2 * a * (m + p * c), a * (p + m * c - beta),
    p - m * c + beta, 2 * (m - p * c), p - m * c - beta];
}

function power([b0, b1, b2, a0, a1, a2]: Coefficients, { cos, sin, cos2, sin2 }: ResponsePoint) {
  const re = b0 + b1 * cos + b2 * cos2;
  const im = b1 * sin + b2 * sin2;
  const ar = a0 + a1 * cos + a2 * cos2;
  const ai = a1 * sin + a2 * sin2;
  return (re * re + im * im) / (ar * ar + ai * ai);
}

export function logFrequencies(from: number, to: number, count: number) {
  return Array.from({ length: count }, (_, index) => from * (to / from) ** (index / (count - 1)));
}

export function responseSampler(frequencies: readonly number[], sampleRate: number) {
  const points = frequencies.map((hz) => {
    const omega = 2 * Math.PI * Math.min(hz / sampleRate, .499999);
    return { cos: Math.cos(omega), sin: Math.sin(omega), cos2: Math.cos(2 * omega), sin2: Math.sin(2 * omega) };
  });
  return (bands: readonly number[], shape?: FilterShape) => {
    const filters = BAND_HZ.flatMap((_, index) => {
      const db = bands[index] ?? 0;
      return db === 0 ? [] : [coefficients(bandCenter(index, shape), db, bandQuality(index, shape), index, sampleRate)];
    });
    return points.map((point) => 10 * Math.log10(filters.reduce((total, filter) => total * power(filter, point), 1)));
  };
}

const headroomSamplers = new Map<number, { frequencies: number[]; sample: ReturnType<typeof responseSampler> }>();

export function filterPeak(bands: readonly number[], sampleRate: number, shape?: FilterShape, orbit?: OrbitSettings) {
  const spatial = orbitIsActive(orbit);
  if (bands.every((value) => value === 0)) return orbitPeakDb(orbit);
  let grid = headroomSamplers.get(sampleRate);
  if (!grid) {
    const frequencies = logFrequencies(2, sampleRate * .4999, 384);
    grid = { frequencies, sample: responseSampler(frequencies, sampleRate) };
    headroomSamplers.set(sampleRate, grid);
  }
  const values = grid.sample(bands, shape);
  return spatial
    ? Math.max(...grid.frequencies.map((hz, index) => values[index]! + orbitPeakDb(orbit, hz, sampleRate)))
    : Math.max(...values);
}

const referenceSamplers = new Map<number, ReturnType<typeof responseSampler>>();
const REFERENCE_HZ = [40, 63, 100, 160, 250, 400, 630, 1000, 1600, 2500, 4000, 6300, 10000, 16000];
const REFERENCE_WEIGHT = [1, 2, 4, 6, 7, 9, 10, 10, 10, 11, 12, 8, 5, 1];
const WEIGHT_SUM = REFERENCE_WEIGHT.reduce((sum, weight) => sum + weight, 0);

/** Programme-reference weighting for relative level only. Live PCM peaks remain separately protected. */
export function referenceLevel(sound: Sound, sampleRate: number) {
  if (sound.bands.every((value) => value === 0)) return 0;
  let sample = referenceSamplers.get(sampleRate);
  if (!sample) {
    sample = responseSampler(REFERENCE_HZ, sampleRate);
    referenceSamplers.set(sampleRate, sample);
  }
  const power = sample(sound.bands, sound.shape).reduce((sum, value, index) =>
    sum + 10 ** (value / 10) * REFERENCE_WEIGHT[index]!, 0);
  return 10 * Math.log10(power / WEIGHT_SUM);
}

export function effectivePreamp(sound: Sound, auto: boolean, sampleRate: number, orbit?: OrbitSettings) {
  if (!auto) return sound.preamp;
  if (isFlat(sound)) return 0;
  const peak = filterPeak(sound.bands, sampleRate, sound.shape, orbit);
  const relativeLevel = referenceLevel(sound, sampleRate);
  // Leave modest transient headroom for narrow boosts without turning down the entire mix to match DC.
  return Math.min(sound.preamp - Math.max(0, relativeLevel), 3.5 - peak);
}
