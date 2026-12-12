import { GraphRouter, STOCK_POLICY, toNativePreset, toSound, type AudioPolicy, type NativeGraph, type NativePreset } from "./engine";
import type { MeltdownSettings } from "./meltdown";
import { DEFAULT_ORBIT, type OrbitSettings } from "./orbit";
import { DEFAULT_PROFILE, editBand, editPreamp, presetName, readMeltdown, readOrbit, readProfile, type Profile } from "./profile";
import { FLAT, clamp, factorySound, isFlat, type Sound } from "./presets";
import { timeLab } from "../time-lab";

const STORAGE_KEY = "audioLab/profile";
const STOCK_NAMES: Record<string, string> = {
  DEFAULT: "Ровный", CLASSICAL: "Классика", CLUB: "Клуб", DANCE: "Танцевальный", BASS_BOOST: "Усиление баса",
  BASS_AND_TREBLE_BOOST: "Бас и высокие", TREBLE_BOOST: "Усиление высоких", SPEAKERS: "Динамики",
  LARGE_HALL: "Большой зал", CONCERT: "Концерт", PARTY: "Вечеринка", POP: "Поп", REGGAE: "Регги",
  ROCK: "Рок", SKA: "Ска", SOFT: "Мягкий", SOFT_ROCK: "Софт-рок", TECHNO: "Техно",
};

interface NativeModel {
  isEnabled: boolean;
  isAvailable: boolean;
  currentPreset: NativePreset;
  applyAudioLab(enabled: boolean, preset: NativePreset): void;
}

type LabState = {
  profile: Profile;
  available: boolean;
  sampleRate: number;
  classics: readonly NativePreset[];
  compareOriginal: boolean;
};

const router = new GraphRouter();
const listeners = new Set<() => void>();
let state: LabState = { profile: DEFAULT_PROFILE, available: false, sampleRate: 48000, classics: [], compareOriginal: false };
let model: NativeModel | undefined;
let nativeCustomId: string;
let expected: NativePreset | undefined;
let loaded = false;
let pendingWrite: ReturnType<typeof setTimeout> | undefined;
let graphManager: object | undefined;
let latestApply: (() => void) | undefined;
let adjustFrame = 0;

export function classicName(id: string) {
  return STOCK_NAMES[id] ?? id.replace(/[_-]/g, " ");
}

function publish(patch: Partial<LabState>) {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

function writeProfile() {
  if (pendingWrite === undefined) return;
  clearTimeout(pendingWrite);
  pendingWrite = undefined;
  window.yandexMusicMod.setStorageValue(STORAGE_KEY, state.profile);
}

function save(deferred = false) {
  clearTimeout(pendingWrite);
  pendingWrite = setTimeout(writeProfile, deferred ? 180 : 0);
  if (!deferred) writeProfile();
}

function matches(a: NativePreset, b: NativePreset) {
  return a.id === b.id && Math.abs(a.preamp - b.preamp) < .000001 &&
    a.frequencies.length === b.frequencies.length &&
    a.frequencies.every(({ key, value }) => b.frequencies.find((band) => band.key === key)?.value === value);
}

function applyToModel() {
  const { owned, enabled, selected, sound } = state.profile;
  if (!model || !loaded || !owned) return;
  expected = toNativePreset(selected.startsWith("stock:") ? selected.slice(6) : nativeCustomId, sound);
  if (model.isEnabled !== enabled || !matches(model.currentPreset, expected)) model.applyAudioLab(enabled, expected);
}

function policy({ profile, compareOriginal }: LabState): AudioPolicy {
  return {
    autoHeadroom: profile.owned && profile.autoHeadroom,
    guardPeaks: profile.owned,
    shape: profile.owned ? profile.sound.shape : undefined,
    orbit: profile.orbit,
    meltdown: profile.meltdown,
    compareOriginal,
  };
}

function readModel(current: NativeModel): AudioPolicy {
  if (model !== current || !loaded) return STOCK_POLICY;
  const available = current.isAvailable;
  if (available !== state.available) publish({ available });
  const native = current.currentPreset;
  if (!native) return STOCK_POLICY;
  const { profile } = state;
  if (profile.owned && expected && matches(native, expected)) {
    if (profile.enabled !== current.isEnabled) {
      publish({ profile: { ...profile, enabled: current.isEnabled } });
      save();
    }
    return policy(state);
  }

  const sound = toSound(native);
  const selected = native.id === nativeCustomId ? "custom" : isFlat(sound) ? "pure" : `stock:${native.id}`;
  if (profile.owned || profile.enabled !== current.isEnabled || selected !== profile.selected ||
    profile.sound.preamp !== sound.preamp || sound.bands.some((db, index) => db !== profile.sound.bands[index])) {
    publish({ profile: { ...profile, owned: false, enabled: current.isEnabled, selected, sound } });
    if (profile.owned) save();
  }
  return policy(state);
}

function bindModel(current: NativeModel, presets: readonly NativePreset[], customId: string) {
  model = current;
  nativeCustomId = customId;
  publish({ available: loaded && current.isAvailable, classics: presets.filter(({ id }) => id !== customId) });
  if (state.profile.owned) applyToModel();
  else readModel(current);
  return () => {
    if (model !== current) return;
    model = undefined;
    expected = undefined;
    graphManager = undefined;
    latestApply = undefined;
    router.setMetering(false);
    router.route([], undefined, false, STOCK_POLICY);
    publish({ available: false });
  };
}

function transmit(deferred: boolean) {
  if (deferred) {
    if (adjustFrame) return;
    adjustFrame = requestAnimationFrame(() => {
      adjustFrame = 0;
      applyToModel();
      latestApply?.();
    });
  } else {
    cancelAnimationFrame(adjustFrame);
    adjustFrame = 0;
    applyToModel();
    latestApply?.();
  }
}

function updateProfile(patch: Partial<Profile>, affectAudio = true, deferred = false) {
  if (affectAudio) window.__yavibeTransition?.effectsChanged();
  publish({ profile: { ...state.profile, ...patch } });
  if (affectAudio) transmit(deferred);
  save(deferred);
}

function edit(sound: Sound) {
  if (sound !== state.profile.sound) updateProfile({ owned: true, selected: "custom", sound }, true, true);
}

/** The native layout registers a single model and passes its existing playback graphs. */
const nativeBridge = {
  bindModel,
  bindManager(manager: object, refresh: () => void) {
    graphManager = manager;
    latestApply = refresh;
  },
  readModel,
  routeGraphs(manager: object, graphs: readonly NativeGraph[], preset: NativePreset | undefined, enabled: boolean, policy: AudioPolicy) {
    if (manager !== graphManager) return false;
    router.route(graphs, preset, enabled, { ...policy, ...timeLab.getProcessing() });
    if (router.sampleRate !== state.sampleRate) publish({ sampleRate: router.sampleRate });
    return true;
  },
};

declare global {
  interface Window { __yavibeAudioLab?: typeof nativeBridge }
}

window.__yavibeAudioLab = nativeBridge;
timeLab.subscribe(() => {
  window.__yavibeTransition?.effectsChanged();
  latestApply?.();
});
window.dispatchEvent(new Event("yavibe:audio-lab-ready"));
window.addEventListener("pagehide", writeProfile);
document.addEventListener("visibilitychange", () => { if (document.hidden) writeProfile(); });
void (async () => {
  try {
    publish({ profile: readProfile(await window.yandexMusicMod.getStorageValue(STORAGE_KEY)) });
  } catch (error) {
    console.warn("[Audio Lab] Failed to read settings", error);
  }
  loaded = true;
  if (model) {
    if (state.profile.owned) applyToModel();
    readModel(model);
    latestApply?.();
  }
})();

export const audioLab = {
  snapshot: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  setMetering: (enabled: boolean) => router.setMetering(enabled),
  samplePeak: () => router.samplePeak(),
  orbitPhase: () => router.orbitPhase(),
  select(id: string) {
    const classic = state.classics.find((preset) => `stock:${preset.id}` === id);
    const sound = factorySound(id, state.profile.bassIntensity) ??
      (classic ? toSound(classic) : state.profile.saved.find((preset) => preset.id === id)?.sound);
    if (sound) updateProfile({ owned: true, enabled: true, selected: id, sound });
  },
  setEnabled(enabled: boolean) {
    updateProfile({ owned: true, enabled });
  },
  setAutoHeadroom(autoHeadroom: boolean) {
    updateProfile({ owned: true, autoHeadroom });
  },
  setBassIntensity(value: number) {
    if (!Number.isFinite(value) || state.profile.selected !== "bass-boost") return;
    const bassIntensity = Math.round(clamp(value, 0, 100));
    const sound = factorySound("bass-boost", bassIntensity);
    if (sound && bassIntensity !== state.profile.bassIntensity) updateProfile({ bassIntensity, sound }, true, true);
  },
  setCompareOriginal(compareOriginal: boolean) {
    if (compareOriginal === state.compareOriginal) return;
    window.__yavibeTransition?.effectsChanged();
    publish({ compareOriginal });
    latestApply?.();
  },
  setOrbit(change: Partial<OrbitSettings>) {
    updateProfile({ orbit: readOrbit({ ...state.profile.orbit, ...change }) }, true, change.depth !== undefined);
  },
  setMeltdown(change: Partial<MeltdownSettings>) {
    const current = state.profile.meltdown;
    const next = readMeltdown({ ...current, ...change });
    if (next.enabled !== current.enabled || next.intensity !== current.intensity || next.mode !== current.mode || next.mix !== current.mix) {
      updateProfile({ meltdown: next }, true, change.intensity !== undefined || change.mix !== undefined);
    }
  },
  resetOrbit() {
    updateProfile({ orbit: { ...DEFAULT_ORBIT, enabled: state.profile.orbit.enabled } });
  },
  setBand: (index: number, db: number) => edit(editBand(state.profile.sound, index, db)),
  setPreamp: (db: number) => edit(editPreamp(state.profile.sound, db)),
  reset: () => updateProfile({ owned: true, selected: "pure", sound: FLAT }),
  saveAs(name: string) {
    if (!presetName(name)) return;
    const id = `user:${crypto.randomUUID()}`;
    const { saved, sound } = state.profile;
    updateProfile({ owned: true, selected: id, saved: [...saved, { id, name: presetName(name), sound }] });
  },
  rename(id: string, name: string) {
    if (!presetName(name)) return;
    const saved = state.profile.saved.map((preset) => preset.id === id ? { ...preset, name: presetName(name) } : preset);
    updateProfile({ saved }, false);
  },
  delete(id: string) {
    const { saved, selected } = state.profile;
    updateProfile({ saved: saved.filter((preset) => preset.id !== id), selected: selected === id ? "custom" : selected }, false);
  },
};
