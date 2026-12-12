import { togetherService } from "../listen-together/service";
import { timeLab } from "../time-lab";
import { reverbIsActive } from "../time-lab/profile";
import { PlaybackController } from "./playback";
import { DEFAULT_PROFILE, DJ_MIX_AVAILABLE, effectiveProfile, readProfile, type Profile } from "./profile";

const KEY = "transitionEngine/profile";
const ANALYSIS_KEY = "transitionEngine/analysis-v3";
let storedProfile = readProfile(DEFAULT_PROFILE);
let profile = effectiveProfile(storedProfile);
// Only the host may schedule the next track. Listeners follow the host transport.
let inRoom = togetherService.getSnapshot().session?.role === "listener";
let revision = 0;
let pending: ReturnType<typeof setTimeout> | undefined;
let analysisPending: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const controller = new PlaybackController(() => ({
  profile, room: inRoom, timeRate: !!timeLab.getProcessing().clock,
  timeReverb: reverbIsActive(timeLab.getProcessing().reverb),
}), () => {
  analysisPending ??= setTimeout(flushAnalysis, 6500);
});

function flushAnalysis() {
  if (analysisPending === undefined) return;
  clearTimeout(analysisPending);
  analysisPending = undefined;
  window.yandexMusicMod.setStorageValue(ANALYSIS_KEY, controller.saveAnalysis());
}

function flush() {
  if (!pending) return;
  clearTimeout(pending);
  pending = undefined;
  window.yandexMusicMod.setStorageValue(KEY, storedProfile);
}

function publish(next: Profile) {
  const wasEnabled = profile.enabled;
  storedProfile = next;
  profile = effectiveProfile(next);
  if (wasEnabled || profile.enabled) controller.settingsChanged();
  for (const listener of listeners) listener();
}

function update(changes: Partial<Profile>, reset = false) {
  revision++;
  publish(readProfile(reset ? DEFAULT_PROFILE : { ...storedProfile, ...changes }));
  clearTimeout(pending);
  pending = setTimeout(flush, 150);
}

export const transitionEngine = {
  profile: () => profile,
  subscribeProfile(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  snapshot: controller.snapshot,
  subscribe: controller.subscribe,
  refresh: controller.refresh,
  setAnalysisPreview: controller.setAnalysisPreview,
  update,
  reset: () => update({}, true),
};

const native = {
  bind: (...args: Parameters<PlaybackController["bind"]>) => {
    if (controller.bind(...args) && profile.enabled) controller.settingsChanged();
  },
  ownsTiming: controller.ownsTiming, registerDecoder: controller.registerDecoder,
  decoderBarrier: controller.decoderBarrier,
  yieldPreview: controller.yieldPreview,
  prepare: (...args: Parameters<PlaybackController["prepare"]>) => {
    try { return controller.prepare(...args); }
    catch {
      try { controller.cancel(args[0]); } catch { /* Native playback remains authoritative. */ }
      return null;
    }
  },
  started: controller.started,
  failed: controller.failed,
  cancel: controller.cancel,
  invalidate: controller.invalidate,
  ownsOutgoing: controller.ownsOutgoing,
  preloaded: controller.preloaded,
  effectsChanged: controller.effectsChanged,
  diagnostics: () => ({ ...controller.snapshot(), transport: controller.transport(), preanalysis: controller.previewDiagnostics() }),
  signalLevels: controller.signalLevels,
  startEvidence: controller.startEvidence,
  evidence: controller.evidence,
};

declare global {
  interface Window { __yavibeTransition?: typeof native }
}

window.__yavibeTransition = native;
togetherService.subscribe(() => {
  const room = togetherService.getSnapshot().session?.role === "listener";
  if (room === inRoom) return;
  inRoom = room;
  if (profile.enabled) controller.settingsChanged();
});
window.addEventListener("offline", () => { if (profile.enabled) controller.settingsChanged(); });
window.addEventListener("online", () => { if (profile.enabled) controller.settingsChanged(); });
window.addEventListener("pagehide", () => { flush(); flushAnalysis(); controller.close(); });
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { flush(); flushAnalysis(); }
});
void (async () => {
  try {
    const stored = await window.yandexMusicMod.getStorageValue(KEY);
    if (!revision) {
      const loaded = readProfile(stored);
      publish(loaded);
      if (stored && typeof stored === "object" && "mode" in stored && stored.mode !== loaded.mode) {
        window.yandexMusicMod.setStorageValue(KEY, loaded);
      }
    }
  } catch (error) {
    console.warn("[Transition Engine] Failed to read settings", error);
  }
})();
if (DJ_MIX_AVAILABLE) void (async () => {
  try {
    controller.restoreAnalysis(await window.yandexMusicMod.getStorageValue(ANALYSIS_KEY));
  } catch { /* Analysis cache is optional and must not prevent startup. */ }
})();
