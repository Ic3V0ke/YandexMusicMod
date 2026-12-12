import animationStyles from "./app-animations.css?inline";

import { configureMotion, getLevel, getMotionPreferences, subscribeMotion } from "./motion";
import { DEFAULT_MOTION, MOTION_KEYS, parseMotionPreferences, type MotionPreferences } from "./preferences";
import { startImageFade } from "./image-fade";
import { startPageTransitions } from "./page-transitions";
import { startPressFeedback } from "./press-feedback";
import { startTrackChange } from "./track-change";

const options = Object.keys(MOTION_KEYS) as (keyof MotionPreferences)[];
const stylesheetName = "yandex-music-mod-app-animations-style";
let stops: Array<() => void> = [];

export function setMotionOptions(change: Partial<MotionPreferences>) {
  const values = parseMotionPreferences({ ...getMotionPreferences(), ...change });
  configureMotion(values);
  for (const option of options) {
    if (option in change) window.yandexMusicMod.setStorageValue(MOTION_KEYS[option], values[option]);
  }
}

function syncBindings() {
  if (getLevel()) {
    if (stops.length) return;
    for (const start of [startPageTransitions, startTrackChange, startPressFeedback, startImageFade]) {
      try {
        stops.push(start());
      } catch (error) {
        console.error("[motion] could not bind", error);
      }
    }
  } else {
    for (const stop of stops) stop();
    stops = [];
  }
}

function initialize() {
  const storage = window.yandexMusicMod;
  const changed = new Set<keyof MotionPreferences>();
  storage.onStorageChanged((key: string, value: unknown) => {
    const option = options.find((item) => MOTION_KEYS[item] === key);
    if (!option) return;
    changed.add(option);
    configureMotion(parseMotionPreferences({ ...getMotionPreferences(), [option]: value }));
  });
  const initial = getMotionPreferences();
  void Promise.all(options.map(async (option) => [option, await storage.getStorageValue(MOTION_KEYS[option])] as const))
    .then((values) => {
      const current = getMotionPreferences();
      const untouched = values.filter(([option]) => !changed.has(option) && current[option] === initial[option]);
      configureMotion(parseMotionPreferences({ ...current, ...Object.fromEntries(untouched) }));
    })
    .catch((error) => {
      console.error("[motion] could not read preferences", error);
      configureMotion(DEFAULT_MOTION);
    });
}

const style = document.createElement("style");
style.id = stylesheetName;
style.textContent = animationStyles;
document.getElementById(stylesheetName)?.remove();
document.head.append(style);
subscribeMotion(syncBindings);
initialize();
