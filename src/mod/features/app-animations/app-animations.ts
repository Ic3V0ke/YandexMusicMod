import animationStyles from "./app-animations.css?inline";

import { setLevel, type AnimLevel } from "./motion";
import { startImageFade } from "./image-fade";
import { startPageTransitions } from "./page-transitions";
import { startPressFeedback } from "./press-feedback";
import { startTrackChange } from "./track-change";

const stylesheetName = "yandex-music-mod-app-animations-style";

let stopCallbacks: Array<() => void> = [];

async function readLevel(): Promise<AnimLevel | null> {
  const enabled = (await window.yandexMusicMod.getStorageValue("animations/enabled")) === false ? false : true;
  const level = await window.yandexMusicMod.getStorageValue("animations/level");

  console.log("[app-animations]", { enabled, level });

  if (!enabled || level === "off") return null;
  return level === "soft" ? "soft" : "full";
}

function stopAll() {
  for (const stop of stopCallbacks) {
    try {
      stop();
    } catch (error) {
      console.error("[app-animations] stop failed", error);
    }
  }
  stopCallbacks = [];
}

function startAll() {
  if (stopCallbacks.length > 0) return;

  // Один сбойный модуль не должен ломать остальные
  for (const start of [startPageTransitions, startTrackChange, startPressFeedback, startImageFade]) {
    try {
      stopCallbacks.push(start());
    } catch (error) {
      console.error("[app-animations] start failed", error);
    }
  }
}

async function updateAnimations() {
  const level = await readLevel();

  setLevel(level);

  if (level) {
    document.documentElement.setAttribute("data-ymm-anim", level);
    startAll();
  } else {
    document.documentElement.removeAttribute("data-ymm-anim");
    stopAll();
  }
}

// Стили всегда в документе, но каждое правило работает только при атрибуте data-ymm-anim на корне
function injectStyles() {
  document.getElementById(stylesheetName)?.remove();

  const styleSheet = document.createElement("style");
  styleSheet.id = stylesheetName;
  styleSheet.innerHTML = animationStyles;
  document.head.appendChild(styleSheet);
}

window.yandexMusicMod.onStorageChanged((key: string, value: any) => {
  if (key.startsWith("animations/")) updateAnimations();
});

injectStyles();
updateAnimations();
