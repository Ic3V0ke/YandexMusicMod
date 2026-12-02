// Волны частот на «Моей волне» и живая кнопка плея
import { installAudioTap } from "./audio-tap";
import { startVibeAtmosphere, VIBE_ANIMATION } from "./atmosphere";
import { coverUrl, getSonata, readNowPlaying } from "~/mod/features/stats/playback";
import { hslToRgb, type Hsl } from "~/mod/features/immersive-player/color";
import { extractPalette } from "~/mod/features/immersive-player/palette";

import { VibeScene, type Power, type Rgb, type SceneLayout } from "./scene";
import { Spectrum } from "./spectrum";
import "./visualizer.css";

const META = '[class*="VibePage_meta__"]';
const ENTITY = '[class*="VibePage_entityMeta__"]';
// Двойное подчёркивание отделяет саму кнопку от её значка (VibePlayerControls_playButtonIcon__)
const PLAY_BUTTON = '[class*="VibePlayerControls_playButton__"]';

// Отвод звука ставится сразу при загрузке мода, до того как плеер приложения соберёт свой Web Audio граф
installAudioTap();

/** Поверх «Моей волны» открыто что-то во весь экран: рисовать незачем */
const COVERING = '.ymm-stats-root, [class*="FullscreenPlayerDesktop_modalContent__"]';

const AMBER: Rgb = { r: 243, g: 164, b: 59 };
const CORAL: Rgb = { r: 255, g: 112, b: 82 };

type Palette = "track" | "amber";

interface Settings {
  waves: boolean;
  button: boolean;
  power: Power;
  palette: Palette;
  intensity: number;
}

let settings: Settings = { waves: true, button: true, power: "juicy", palette: "track", intensity: 100 };

const spectrum = new Spectrum();
let canvas: HTMLCanvasElement | null = null;
let scene: VibeScene | null = null;
let raf = 0;
let lastTime = 0;
let lastPlaying: boolean | null = null;
let flipToggle = false;
let lastBox = "";
let styledButton: HTMLElement | null = null;
let colorCheckAt = 0;
let colorKey: string | null = null;

// ---------- Настройки ----------

async function loadSettings() {
  const get = (key: string) => window.yandexMusicMod.getStorageValue(`visualizer/${key}`);
  const [waves, button, power, palette, intensity] = await Promise.all([
    get("waves"),
    get("button"),
    get("power"),
    get("palette"),
    get("intensity"),
  ]);
  settings = {
    waves: waves !== false,
    button: button !== false,
    power: power === "soft" || power === "hard" ? power : "juicy",
    palette: palette === "amber" ? "amber" : "track",
    intensity:
      typeof intensity === "number" && Number.isFinite(intensity) ? Math.max(0, Math.min(200, intensity)) : 100,
  };
}

// ---------- Цвета из обложки ----------

function vivid(color: Hsl): Hsl {
  return { h: color.h, s: Math.min(1, Math.max(0.58, color.s)), l: Math.min(0.7, Math.max(0.56, color.l)) };
}

async function refreshColors() {
  if (!scene) return;
  if (settings.palette === "amber") {
    colorKey = "amber";
    scene.setColors(AMBER, CORAL);
    return;
  }

  const cover = readNowPlaying()?.cover ?? "";
  if (cover === colorKey) return;
  colorKey = cover;

  const url = coverUrl(cover, 200);
  if (!url) {
    scene.setColors(AMBER, CORAL);
    return;
  }

  try {
    const palette = await extractPalette(url, cover);
    if (colorKey !== cover || !scene) return;
    if (!palette || palette.grayscale) {
      scene.setColors(AMBER, CORAL);
      return;
    }
    const main = vivid(palette.vibrant);
    let second = vivid(palette.secondary);
    const hueGap = Math.abs(((second.h - main.h + 540) % 360) - 180);
    if (hueGap < 25) second = { ...second, h: (main.h + 38) % 360 };
    scene.setColors(hslToRgb(main), hslToRgb(second));
  } catch {
    if (colorKey === cover) scene?.setColors(AMBER, CORAL);
  }
}

// ---------- Место на странице ----------

function isPlaying(): boolean {
  try {
    return getSonata()?.state?.playerState?.status?.value === "playing";
  } catch {
    return false;
  }
}

/** Canvas живёт внутри блока с названием волны: выше анимации приложения, но ниже текста и плеера */
function mount(): { meta: HTMLElement; entity: HTMLElement } | null {
  if (!settings.waves && !settings.button) return null;
  const meta = document.querySelector<HTMLElement>(META);
  const entity = meta?.querySelector<HTMLElement>(ENTITY);
  if (!meta || !entity) return null;

  if (!canvas) {
    canvas = document.createElement("canvas");
    canvas.className = "ymv-canvas";
    canvas.setAttribute("aria-hidden", "true");
    scene = new VibeScene(canvas);
    colorKey = null;
  }

  if (canvas.parentElement !== entity) {
    const animation = entity.querySelector(`:scope > ${VIBE_ANIMATION}`);
    if (animation) animation.after(canvas);
    else entity.prepend(canvas);
    lastBox = "";
  }
  return { meta, entity };
}

function unmount() {
  canvas?.remove();
  canvas = null;
  scene = null;
  lastBox = "";
  releaseButton();
}

function releaseButton() {
  if (!styledButton) return;
  styledButton.removeAttribute("data-ymv");
  styledButton.removeAttribute("data-ymv-flip");
  styledButton.style.removeProperty("--ymv-kick");
  styledButton = null;
}

// ---------- Кадр ----------

function frame(timestamp: number) {
  raf = 0;
  if (document.hidden) return;

  const place = mount();
  if (!place || !canvas || !scene) {
    if (canvas) unmount();
    return;
  }

  if (document.querySelector(COVERING)) {
    lastTime = 0;
    setTimeout(start, 400);
    return;
  }

  const now = timestamp / 1000;
  const playing = isPlaying();

  // 60 кадров в секунду хватает и на мониторах 144 Гц, а на затихшей паузе хватает 30
  // Запас в 4 мс: кадры монитора приходят неровно, без него на 144 Гц выходило меньше 60
  const minStep = (playing || scene.busy ? 1 / 60 : 1 / 30) - 0.004;
  if (lastTime && now - lastTime < minStep) {
    raf = requestAnimationFrame(frame);
    return;
  }
  const dt = Math.min(0.05, lastTime ? now - lastTime : 1 / 60);
  lastTime = now;

  const data = spectrum.update(dt, now);

  // Сначала читаем раскладку, потом пишем стили: так браузер не пересчитывает её дважды
  const metaRect = place.meta.getBoundingClientRect();
  const entityRect = place.entity.getBoundingClientRect();
  const button = settings.button ? place.meta.querySelector<HTMLElement>(PLAY_BUTTON) : null;
  const buttonRect = button?.getBoundingClientRect();

  const dpr = Math.min(1.5, window.devicePixelRatio || 1);
  const width = Math.max(1, Math.round(metaRect.width));
  const height = Math.max(1, Math.round(metaRect.height));
  const box = `${metaRect.left - entityRect.left}|${metaRect.top - entityRect.top}|${width}|${height}|${dpr}`;
  if (box !== lastBox) {
    lastBox = box;
    canvas.style.left = `${metaRect.left - entityRect.left}px`;
    canvas.style.top = `${metaRect.top - entityRect.top}px`;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }

  const layout: SceneLayout = {
    width,
    height,
    centerX: width / 2,
    button: null,
  };
  if (button && buttonRect && buttonRect.width > 0) {
    layout.button = {
      x: buttonRect.left + buttonRect.width / 2 - metaRect.left,
      y: buttonRect.top + buttonRect.height / 2 - metaRect.top,
      r: button.offsetWidth / 2,
    };
    layout.centerX = layout.button.x;
  }

  if (now > colorCheckAt) {
    colorCheckAt = now + 0.6;
    void refreshColors();
  }

  // Кнопка плея: пружинит от бочки и вспыхивает при нажатии
  if (button !== styledButton) {
    releaseButton();
    if (button) {
      button.setAttribute("data-ymv", "on");
      styledButton = button;
    }
  }
  if (button) {
    button.style.setProperty("--ymv-kick", (data.punch * (playing ? 1 : 0)).toFixed(3));
    if (lastPlaying !== null && lastPlaying !== playing) {
      flipToggle = !flipToggle;
      button.setAttribute("data-ymv-flip", flipToggle ? "a" : "b");
      scene.burst(layout);
    }
  }
  lastPlaying = playing;

  scene.draw(
    data,
    layout,
    { waves: settings.waves, ring: settings.button, power: settings.power },
    playing,
    now,
    dt,
    dpr,
  );

  raf = requestAnimationFrame(frame);
}

function start() {
  if (!raf && !document.hidden) {
    lastTime = 0;
    raf = requestAnimationFrame(frame);
  }
}

// ---------- Запуск ----------

async function init() {
  await loadSettings();
  const setAtmosphereIntensity = startVibeAtmosphere(settings.intensity);

  window.yandexMusicMod.onStorageChanged((key: string, value: unknown) => {
    if (!key.startsWith("visualizer/")) return;
    if (key === "visualizer/intensity" && typeof value === "number" && Number.isFinite(value)) {
      settings.intensity = Math.max(0, Math.min(200, value));
      setAtmosphereIntensity(settings.intensity);
    }
    void loadSettings().then(() => {
      colorKey = null;
      setAtmosphereIntensity(settings.intensity);
      if (!settings.waves && !settings.button) unmount();
      start();
    });
  });

  // Страница приложения перерисовывается сама: ловим момент, когда появляется «Моя волна»
  let pending = false;
  const observer = new MutationObserver(() => {
    if (raf || pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      if (document.querySelector(META)) start();
    });
  });
  observer.observe(document.body, { childList: true, subtree: true });

  document.addEventListener("visibilitychange", start);
  start();
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => void init());
else void init();
