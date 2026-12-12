import { DEFAULT_MELTDOWN, MELTDOWN_MODES, type MeltdownMode, type MeltdownSettings } from "./meltdown";
import { DEFAULT_ORBIT, SPEEDS, type OrbitSettings } from "./orbit";
import { BAND_HZ, BAND_LIMIT, DEFAULT_BASS_INTENSITY, FACTORY, FLAT, PREAMP_MAX, PREAMP_MIN, clamp, halfDb, type FilterShape, type Sound } from "./presets";

export type SavedPreset = { id: string; name: string; sound: Sound };
export type Profile = {
  version: 2;
  enabled: boolean;
  autoHeadroom: boolean;
  owned: boolean;
  selected: string;
  sound: Sound;
  saved: readonly SavedPreset[];
  bassIntensity: number;
  orbit: OrbitSettings;
  meltdown: MeltdownSettings;
};

export const DEFAULT_PROFILE: Profile = {
  version: 2, enabled: false, autoHeadroom: true, owned: false, selected: "pure", sound: FLAT, saved: [],
  bassIntensity: DEFAULT_BASS_INTENSITY, orbit: DEFAULT_ORBIT, meltdown: DEFAULT_MELTDOWN,
};
export const NAME_LIMIT = 40;
export const presetName = (name: string) => name.trim().slice(0, NAME_LIMIT);

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? value as Record<string, unknown> : {};
}

function bounded(value: unknown, min: number, max: number) {
  return typeof value === "number" && Number.isFinite(value) ? clamp(value, min, max) : 0;
}

function readSound(value: unknown): Sound {
  const { bands, preamp, shape } = record(value);
  const raw = record(shape);
  const number = (key: keyof FilterShape, min: number, max: number) =>
    typeof raw[key] === "number" && Number.isFinite(raw[key]) ? clamp(raw[key], min, max) : undefined;
  const lowHz = number("lowHz", 35, 125);
  const highHz = number("highHz", 3500, 16000);
  const presenceHz = number("presenceHz", 1600, 3600);
  const presenceQ = number("presenceQ", .4, 1.5);
  return {
    bands: BAND_HZ.map((_, index) => bounded(Array.isArray(bands) ? bands[index] : 0, -BAND_LIMIT, BAND_LIMIT)),
    preamp: bounded(preamp, PREAMP_MIN, PREAMP_MAX),
    ...(lowHz || highHz || presenceHz || presenceQ ? { shape: { lowHz, highHz, presenceHz, presenceQ } } : {}),
  };
}

function percentage(value: unknown, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) ? Math.round(clamp(value, 0, 100)) : fallback;
}

export function readOrbit(value: unknown): OrbitSettings {
  const settings = record(value);
  const speed = settings.speed;
  return {
    enabled: settings.enabled === true,
    depth: percentage(settings.depth, DEFAULT_ORBIT.depth),
    direction: settings.direction === "counterclockwise" ? "counterclockwise" : "clockwise",
    speed: typeof speed === "string" && Object.hasOwn(SPEEDS, speed) ? speed as OrbitSettings["speed"] : DEFAULT_ORBIT.speed,
    bassLock: settings.bassLock !== false,
  };
}

export function readMeltdown(value: unknown): MeltdownSettings {
  const settings = record(value);
  const mode = typeof settings.mode === "string" && Object.hasOwn(MELTDOWN_MODES, settings.mode)
    ? settings.mode as MeltdownMode : DEFAULT_MELTDOWN.mode;
  return {
    enabled: settings.enabled === true,
    intensity: percentage(settings.intensity, DEFAULT_MELTDOWN.intensity),
    mode,
    mix: percentage(settings.mix, DEFAULT_MELTDOWN.mix),
  };
}

export function readProfile(value: unknown): Profile {
  const stored = record(value);
  if (stored.version !== 1 && stored.version !== 2) return DEFAULT_PROFILE;
  const saved: SavedPreset[] = [];
  const ids = new Set<string>();
  if (Array.isArray(stored.saved)) {
    for (const item of stored.saved) {
      const { id, name, sound } = record(item);
      if (typeof id !== "string" || !id.startsWith("user:") || ids.has(id) || typeof name !== "string" || !presetName(name)) continue;
      ids.add(id);
      saved.push({ id, name: presetName(name), sound: readSound(sound) });
    }
  }
  const selected = typeof stored.selected === "string" && (
    stored.selected === "custom" || stored.selected.startsWith("stock:") ||
    ids.has(stored.selected) || FACTORY.some(({ id }) => id === stored.selected)
  ) ? stored.selected : "custom";
  return {
    version: 2, enabled: stored.enabled === true, autoHeadroom: stored.autoHeadroom !== false,
    owned: stored.owned === true, selected, sound: readSound(stored.sound), saved,
    bassIntensity: percentage(stored.bassIntensity, DEFAULT_BASS_INTENSITY),
    orbit: readOrbit(stored.orbit),
    meltdown: readMeltdown(stored.meltdown),
  };
}

export function editBand(sound: Sound, index: number, db: number): Sound {
  if (!Number.isFinite(db) || !BAND_HZ[index]) return sound;
  const gain = halfDb(db, -BAND_LIMIT, BAND_LIMIT);
  if (sound.bands[index] === gain) return sound;
  return { ...sound, bands: sound.bands.map((value, i) => i === index ? gain : value) };
}

export function editPreamp(sound: Sound, db: number): Sound {
  if (!Number.isFinite(db)) return sound;
  const preamp = halfDb(db, PREAMP_MIN, PREAMP_MAX);
  return sound.preamp === preamp ? sound : { ...sound, preamp };
}
