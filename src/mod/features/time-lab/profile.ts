import { clamp } from "../audio-lab/presets";

export type ReverbSettings = { level: number; size: number; decay: number; mix: number };
export type TimeSound = { rate: number; preservePitch: boolean; reverb: ReverbSettings };
export type TimePreset = { id: string; name: string; sound: TimeSound };
export type TimeProfile = { version: 1; enabled: boolean; selected: string; sound: TimeSound; saved: TimePreset[] };

export const DEFAULT_REVERB: ReverbSettings = { level: 0, size: 45, decay: 1.6, mix: 38 };
export const ORIGINAL: TimeSound = { rate: 1, preservePitch: true, reverb: DEFAULT_REVERB };
export const TIME_PRESETS: readonly TimePreset[] = [
  { id: "original", name: "ORIGINAL", sound: ORIGINAL },
  { id: "hyperspeed", name: "HYPERSPEED", sound: { ...ORIGINAL, rate: 1.25, preservePitch: false } },
  { id: "nightcore", name: "NIGHTCORE", sound: { ...ORIGINAL, rate: 1.4, preservePitch: false } },
  { id: "slow-motion", name: "SLOW MOTION", sound: { ...ORIGINAL, rate: .85, preservePitch: false } },
  { id: "afterlife", name: "AFTERLIFE", sound: { rate: .8, preservePitch: false, reverb: { level: 62, size: 53, decay: 1.8, mix: 42 } } },
  { id: "deep-dream", name: "DEEP DREAM", sound: { rate: .65, preservePitch: false, reverb: { level: 85, size: 76, decay: 2.8, mix: 62 } } },
];
export const DEFAULT_TIME_PROFILE: TimeProfile = { version: 1, enabled: false, selected: "original", sound: ORIGINAL, saved: [] };
export const MIN_RATE = .5;
export const MAX_RATE = 2;
export const MAX_TIME_PRESETS = 40;
export const TIME_NAME_LIMIT = 40;

type Untrusted = Record<string, unknown> | undefined;
const record = (value: unknown): Untrusted => value && typeof value === "object" ? value as Untrusted : undefined;

function bounded(value: unknown, fallback: number, min: number, max: number, places = 1) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.round(clamp(value, min, max) * places) / places : fallback;
}

export function readTimeSound(value: unknown): TimeSound {
  const sound = record(value);
  const reverb = record(sound?.reverb);
  return {
    rate: bounded(sound?.rate, 1, MIN_RATE, MAX_RATE, 100),
    preservePitch: sound?.preservePitch !== false,
    reverb: {
      level: bounded(reverb?.level, DEFAULT_REVERB.level, 0, 100),
      size: bounded(reverb?.size, DEFAULT_REVERB.size, 0, 100),
      decay: bounded(reverb?.decay, DEFAULT_REVERB.decay, .3, 3.8, 10),
      mix: bounded(reverb?.mix, DEFAULT_REVERB.mix, 0, 100),
    },
  };
}

export function readTimeProfile(value: unknown): TimeProfile {
  const raw = record(value);
  if (!raw) return DEFAULT_TIME_PROFILE;
  const ids = new Set<string>();
  const saved: TimePreset[] = [];
  if (Array.isArray(raw.saved)) {
    for (const value of raw.saved) {
      const item = record(value);
      if (typeof item?.id !== "string" || !item.id.startsWith("user:") || ids.has(item.id)) continue;
      const name = typeof item.name === "string" ? item.name.trim().slice(0, TIME_NAME_LIMIT) : "";
      if (!name) continue;
      ids.add(item.id);
      saved.push({ id: item.id, name, sound: readTimeSound(item.sound) });
      if (saved.length === MAX_TIME_PRESETS) break;
    }
  }
  const preset = [...TIME_PRESETS, ...saved].find(({ id }) => id === raw.selected);
  return {
    version: 1,
    enabled: raw.enabled === true,
    selected: preset?.id ?? "custom",
    sound: preset?.sound ?? readTimeSound(raw.sound),
    saved,
  };
}

export const reverbIsActive = (reverb: ReverbSettings | undefined) => !!reverb && reverb.level > 0 && reverb.mix > 0;
export const timeRate = (profile: TimeProfile, roomRate?: number) => roomRate ?? (profile.enabled ? profile.sound.rate : 1);
export const timeIsActive = (profile: TimeProfile, roomRate?: number) =>
  timeRate(profile, roomRate) !== 1 || (profile.enabled && reverbIsActive(profile.sound.reverb));
