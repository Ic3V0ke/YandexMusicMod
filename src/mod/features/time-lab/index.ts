import { togetherService } from "../listen-together/service";
import {
  DEFAULT_TIME_PROFILE, MAX_TIME_PRESETS, ORIGINAL, TIME_NAME_LIMIT, TIME_PRESETS,
  readTimeProfile, readTimeSound, timeRate, type TimeProfile, type TimeSound,
} from "./profile";

const STORAGE_KEY = "timeLab/profile";
const listeners = new Set<() => void>();
function roomClock() {
  const room = togetherService.getSnapshot().session;
  const legacy = !!room?.legacyRate;
  return { inRoom: !!room, legacy, roomRate: room?.role === "listener" || legacy ? room?.rate : undefined };
}
let state = { profile: DEFAULT_TIME_PROFILE, ...roomClock() };
let revision = 0;
let pendingWrite: ReturnType<typeof setTimeout> | undefined;

function publish(profile: TimeProfile) {
  state = { profile, ...roomClock() };
  togetherService.setTimeRate(timeRate(profile));
  for (const listener of listeners) listener();
}

function flush() {
  if (pendingWrite === undefined) return;
  clearTimeout(pendingWrite);
  pendingWrite = undefined;
  window.yandexMusicMod.setStorageValue(STORAGE_KEY, state.profile);
}

function update(patch: Partial<TimeProfile>, delayed = false) {
  revision++;
  publish({ ...state.profile, ...patch });
  clearTimeout(pendingWrite);
  pendingWrite = setTimeout(flush, 150);
  if (!delayed) flush();
}

togetherService.subscribe(() => {
  const { inRoom, legacy, roomRate } = roomClock();
  if (inRoom !== state.inRoom || legacy !== state.legacy || roomRate !== state.roomRate) publish(state.profile);
});
window.addEventListener("pagehide", flush);
document.addEventListener("visibilitychange", () => { if (document.hidden) flush(); });
void (async () => {
  try {
    const stored = await window.yandexMusicMod.getStorageValue(STORAGE_KEY);
    if (!revision) publish(readTimeProfile(stored));
  } catch (error) {
    console.warn("[Time Lab] Failed to read settings", error);
  }
})();

export const timeLab = {
  snapshot: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  getProcessing() {
    const { profile, inRoom, roomRate } = state;
    const rate = timeRate(profile, roomRate);
    return {
      clock: inRoom || rate !== 1 ? { rate, preservePitch: !profile.enabled || profile.sound.preservePitch } : undefined,
      reverb: profile.enabled ? profile.sound.reverb : undefined,
    };
  },
  setEnabled(enabled: boolean) {
    update({ enabled });
  },
  select(id: string) {
    const preset = [...TIME_PRESETS, ...state.profile.saved].find((item) => item.id === id);
    if (preset) update({ enabled: id !== "original", selected: id, sound: preset.sound });
  },
  edit(patch: Partial<TimeSound>) {
    update({ enabled: true, selected: "custom", sound: readTimeSound({ ...state.profile.sound, ...patch }) }, true);
  },
  reset() {
    update({ enabled: false, selected: "original", sound: ORIGINAL });
  },
  save(name: string) {
    const label = name.trim().slice(0, TIME_NAME_LIMIT);
    if (!label || state.profile.saved.length >= MAX_TIME_PRESETS) return;
    const id = "user:" + crypto.randomUUID();
    update({ selected: id, saved: [...state.profile.saved, { id, name: label, sound: state.profile.sound }] });
  },
  remove(id: string) {
    update({ saved: state.profile.saved.filter((item) => item.id !== id),
      selected: state.profile.selected === id ? "custom" : state.profile.selected });
  },
};
