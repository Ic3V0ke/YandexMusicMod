import { DEFAULT_PALETTE_TRANSITION_MS } from "../color/palette-transition";

const DEFAULTS = {
  global: true,
  intensity: 100,
  saturation: 100,
  transparency: 50,
  duration: DEFAULT_PALETTE_TRANSITION_MS,
  reactive: false,
};

type Settings = typeof DEFAULTS;
type Option = keyof Settings;
const KEYS: Record<Option, string> = {
  global: "ambient/global",
  intensity: "ambient/intensity",
  saturation: "ambient/saturation",
  transparency: "ambient/transparency",
  duration: "visualizer/paletteTransitionMs",
  reactive: "ambient/reactive",
};
const options = Object.keys(KEYS) as Option[];
const subscribers = new Set<() => void>();
let current: Readonly<Settings> = DEFAULTS;
let initialization: Promise<void> | undefined;

function normalized(option: Option, value: unknown): number | boolean {
  const fallback = DEFAULTS[option];
  if (typeof fallback === "boolean") return typeof value === "boolean" ? value : fallback;
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  // Keep the entire previously supported range for values already on disk.
  return Math.max(0, Math.min(option === "duration" ? 5000 : 100, Math.round(value)));
}

function publish(next: Readonly<Settings>) {
  if (options.every((option) => next[option] === current[option])) return;
  current = next;
  for (const notify of subscribers) notify();
}

export const ambientSettings = {
  get: () => current,
  subscribe(notify: () => void) {
    subscribers.add(notify);
    return () => { subscribers.delete(notify); };
  },
  load() {
    if (initialization) return initialization;
    const storage = window.yandexMusicMod;
    const loadedFrom = current;
    const changed = new Set<Option>();
    storage.onStorageChanged((key: string, value: unknown) => {
      const option = options.find((item) => KEYS[item] === key);
      if (!option) return;
      changed.add(option);
      publish({ ...current, [option]: normalized(option, value) });
    });
    initialization = Promise.all(options.map(async (option) => [
      option, normalized(option, await storage.getStorageValue(KEYS[option])),
    ] as const)).then((values) => {
      const untouched = values.filter(([option]) => !changed.has(option) && current[option] === loadedFrom[option]);
      publish({ ...current, ...Object.fromEntries(untouched) });
    });
    return initialization;
  },
  preview<K extends Option>(option: K, value: Settings[K]) {
    publish({ ...current, [option]: normalized(option, value) });
  },
  save<K extends Option>(option: K, value: Settings[K]) {
    const next = normalized(option, value);
    publish({ ...current, [option]: next });
    window.yandexMusicMod.setStorageValue(KEYS[option], next);
  },
  reset() {
    publish(DEFAULTS);
    for (const option of options) window.yandexMusicMod.setStorageValue(KEYS[option], DEFAULTS[option]);
  },
};
