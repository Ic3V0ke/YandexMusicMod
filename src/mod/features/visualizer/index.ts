// Волны частот на «Моей волне» и живая кнопка плея
import { installAudioTap } from "./audio-tap";
import { startAmbientEngine } from "~/mod/features/ambient/engine";
import { VIBE_ANIMATION } from "~/mod/features/ambient/view";
import { ambientSettings } from "~/mod/features/ambient/settings";
import type { VibeColorMode } from "./colors";
import { getSonata } from "~/mod/features/stats/playback";
import { startMyWave } from "~/mod/features/my-wave";
import { readWaveLyricsShift } from "../lyrics/wave-shift";

import { VibeScene, type Power, type SceneLayout } from "./scene";
import { Spectrum } from "./spectrum";
import { DEFAULT_SHADER_SCALE, readShaderScale } from "./native-scale";
import "./visualizer.css";

const META = '[class*="VibePage_meta__"]';
const ENTITY = '[class*="VibePage_entityMeta__"]';
// Двойное подчёркивание отделяет саму кнопку от её значка (VibePlayerControls_playButtonIcon__)
const PLAY_BUTTON = 'section[data-test-id="VIBE_PLAYERBAR"] button:is([data-test-id="PLAY_BUTTON"], [data-test-id="PAUSE_BUTTON"])';

// Отвод звука ставится сразу при загрузке мода, до того как плеер приложения соберёт свой Web Audio граф
installAudioTap();

/** Поверх «Моей волны» открыто что-то во весь экран: рисовать незачем */
const COVERING = '.ymm-stats-root, [class*="FullscreenPlayerDesktop_modalContent__"]';

interface Settings {
  waves: boolean;
  button: boolean;
  power: Power;
  palette: VibeColorMode;
  intensity: number;
  shaderScale: number;
}

let settings: Settings = {
  waves: true, button: true, power: "juicy", palette: "track", intensity: 100, shaderScale: DEFAULT_SHADER_SCALE,
};

const spectrum = new Spectrum();
let canvas: HTMLCanvasElement | null = null;
let scene: VibeScene | null = null;
let raf = 0;
let lastTime = 0;
let lastSpectrum = 0;
let lastPlaying: boolean | null = null;
let flipToggle = false;
let styledButton: HTMLElement | null = null;
let lastKick = "";
let structureChanged = true;
let anchorChanged = true;
let covering: HTMLElement | null = null;
let view: { meta: HTMLElement; entity: HTMLElement; button: HTMLElement | null } | null = null;
let layout: SceneLayout | null = null;
let pixelRatio = 0;
let ringBase = 0;
let waveRoot: HTMLElement | null = null;
let ambient: ReturnType<typeof startAmbientEngine> | null = null;
const sceneSize = new ResizeObserver(() => {
  layout = null;
  start();
});
const anchorPosition = new MutationObserver(() => {
  anchorChanged = true;
  start();
});

// ---------- Настройки ----------

async function loadSettings() {
  const get = (key: string) => window.yandexMusicMod.getStorageValue(`visualizer/${key}`);
  const [waves, button, power, palette, intensity, shaderScale] = await Promise.all([
    get("waves"),
    get("button"),
    get("power"),
    get("palette"),
    get("intensity"),
    get("shaderScale"),
  ]);
  settings = {
    waves: waves !== false,
    button: button !== false,
    power: power === "soft" || power === "hard" ? power : "juicy",
    palette: palette === "amber" ? "amber" : "track",
    intensity:
      typeof intensity === "number" && Number.isFinite(intensity) ? Math.max(0, Math.min(200, intensity)) : 100,
    shaderScale: readShaderScale(shaderScale),
  };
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
function syncScene() {
  structureChanged = false;
  anchorChanged = true;
  const wasCovering = covering;
  covering = document.querySelector<HTMLElement>(COVERING);
  if (wasCovering && !covering) layout = null;
  if (!ambient || (!settings.waves && !settings.button)) return;
  const meta = document.querySelector<HTMLElement>(META);
  const entity = meta?.querySelector<HTMLElement>(ENTITY);
  if (!meta || !entity) {
    if (canvas) unmount();
    return;
  }
  const button = settings.button ? meta.querySelector<HTMLElement>(PLAY_BUTTON) : null;

  if (!canvas) {
    canvas = document.createElement("canvas");
    canvas.className = "ymv-canvas";
    canvas.setAttribute("aria-hidden", "true");
    const colors = ambient.colors;
    scene = new VibeScene(canvas, colors.wavePrimary, colors.waveSecondary);
  }

  if (meta === view?.meta && entity === view.entity && button === view.button && canvas.parentElement === entity) return;
  view = { meta, entity, button };
  layout = null;
  sceneSize.disconnect();
  anchorPosition.disconnect();
  sceneSize.observe(meta);
  sceneSize.observe(entity);
  const player = meta.querySelector('[data-test-id="VIBE_PLAYERBAR"]');
  if (player) sceneSize.observe(player);
  const playerBlock = player?.closest('[class*="VibePage_playerBlock__"]');
  if (playerBlock) sceneSize.observe(playerBlock);
  if (button) sceneSize.observe(button);
  waveRoot = meta.closest<HTMLElement>('[class*="VibePage_root__"]');
  if (waveRoot) anchorPosition.observe(waveRoot, { attributeFilter: ["style", "data-yavibe-wave-layout","data-yavibe-lyrics-stacked"] });

  if (canvas.parentElement !== entity) {
    const animation = entity.querySelector(`:scope > ${VIBE_ANIMATION}`);
    if (animation) animation.after(canvas);
    else entity.prepend(canvas);
  }
}

function unmount() {
  sceneSize.disconnect();
  anchorPosition.disconnect();
  canvas?.remove();
  canvas = null;
  scene = null;
  view = null;
  waveRoot = null;
  layout = null;
  releaseButton();
}

function releaseButton() {
  if (!styledButton) return;
  styledButton.removeAttribute("data-ymv");
  styledButton.removeAttribute("data-ymv-flip");
  styledButton.style.removeProperty("--ymv-kick");
  styledButton = null;
  lastKick = "";
}

function measureScene(place: NonNullable<typeof view>, output: HTMLCanvasElement, dpr: number): SceneLayout {
  const metaRect = place.meta.getBoundingClientRect();
  const entityRect = place.entity.getBoundingClientRect();
  const radius = (place.button?.offsetWidth ?? 0) / 2;

  const width = Math.max(1, Math.round(metaRect.width));
  const height = Math.max(1, Math.round(metaRect.height));
  output.style.left = `${metaRect.left - entityRect.left}px`;
  output.style.top = `${metaRect.top - entityRect.top}px`;
  output.style.width = `${width}px`;
  output.style.height = `${height}px`;
  const bitmapWidth = Math.round(width * dpr);
  const bitmapHeight = Math.round(height * dpr);
  if (output.width !== bitmapWidth) output.width = bitmapWidth;
  if (output.height !== bitmapHeight) output.height = bitmapHeight;

  return { width, height, centerX: width / 2, button: radius ? { x: 0, y: 0, r: radius } : null };
}

/** A new title or native transition can move the button without resizing it. */
function alignRing(place: NonNullable<typeof view>, output: HTMLCanvasElement, bounds: SceneLayout) {
  if (!place.button || !bounds.button) return;
  const button = place.button.getBoundingClientRect();
  const viewport = output.getBoundingClientRect();
  const { width, height } = bounds;
  ringBase = (button.left + button.width / 2 - viewport.left) * width / (viewport.width || width) - readWaveLyricsShift(waveRoot);
  bounds.button.x = ringBase + readWaveLyricsShift(waveRoot);
  bounds.button.y = (button.top + button.height / 2 - viewport.top) * height / (viewport.height || height);
  bounds.centerX = bounds.button.x;
}

// ---------- Кадр ----------

function frame(timestamp: DOMHighResTimeStamp) {
  raf = 0;
  if (document.hidden || !ambient) return;

  if (structureChanged) syncScene();
  const dpr = Math.min(1.5, window.devicePixelRatio || 1);
  if (view && canvas && !covering) {
    if (!layout || pixelRatio !== dpr) {
      layout = measureScene(view, canvas, dpr);
      pixelRatio = dpr;
      anchorChanged = true;
    }
    if (anchorChanged) {
      alignRing(view, canvas, layout);
      anchorChanged = false;
    }
    if (layout.button) layout.centerX = layout.button.x = ringBase + readWaveLyricsShift(waveRoot);
  }
  const now = timestamp / 1000;
  const dt = Math.min(0.05, lastTime ? now - lastTime : 0);
  lastTime = now;
  const wave = Boolean(view && layout && scene && !covering);
  const playing = (wave || ambient.usesAudio()) && isPlaying();
  if (wave || (playing && now - lastSpectrum >= 0.032)) {
    spectrum.update(Math.min(0.05, lastSpectrum ? now - lastSpectrum : dt), now, playing);
    lastSpectrum = now;
  }
  const data = spectrum.frame;
  const ambientActive = ambient.advance(timestamp, dt, playing, data.bass * .65 + data.energy * .35);
  if (!view || !layout || !scene || covering) {
    if (ambientActive) raf = requestAnimationFrame(frame);
    return;
  }
  const { button } = view;

  // Кнопка плея: пружинит от бочки и вспыхивает при нажатии
  if (button !== styledButton) {
    releaseButton();
    if (button) {
      button.setAttribute("data-ymv", "on");
      styledButton = button;
    }
  }
  if (button) {
    const kick = (playing ? data.punch : 0).toFixed(3);
    if (kick !== lastKick) {
      button.style.setProperty("--ymv-kick", kick);
      lastKick = kick;
    }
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
  await Promise.all([loadSettings(), ambientSettings.load()]);
  startMyWave();
  const engine = startAmbientEngine(settings.palette, settings.intensity, settings.shaderScale,
    (colors) => scene?.setColors(colors.wavePrimary, colors.waveSecondary), start);
  ambient = engine;

  const applyScale = (value: unknown) => {
    settings.shaderScale = readShaderScale(value);
    engine.setShaderScale(settings.shaderScale);
  };
  window.addEventListener("yavibe:shader-scale", (event) => {
    if (event instanceof CustomEvent) applyScale(event.detail);
  });
  window.yandexMusicMod.onStorageChanged((key: string, value: unknown) => {
    if (!key.startsWith("visualizer/") || key === "visualizer/paletteTransitionMs") return;
    if (key === "visualizer/shaderScale") {
      applyScale(value);
      return;
    }
    if (key === "visualizer/intensity" && typeof value === "number" && Number.isFinite(value)) {
      settings.intensity = Math.max(0, Math.min(200, value));
      engine.setShaderIntensity(settings.intensity);
    }
    void loadSettings().then(() => {
      engine.setWaveColorMode(settings.palette);
      engine.setShaderIntensity(settings.intensity);
      if (!settings.waves && !settings.button) unmount();
      structureChanged = true;
      start();
    });
  });
  // Страница приложения перерисовывается сама: ловим момент, когда появляется «Моя волна»
  const observer = new MutationObserver((records) => {
    if (structureChanged) return;
    const current = view;
    const added = (selector: string) => records.some((record) =>
      !(record.target instanceof Element && record.target.closest(".ymml-lines")) && Array.from(record.addedNodes).some(
      (node) => node instanceof Element && (node.matches(selector) || node.querySelector(selector)),
    ));
    if (covering && !covering.isConnected || !covering && added(COVERING) ||
      current && (!current.meta.isConnected || !current.entity.isConnected ||
        records.some(({ target }) => current.meta.contains(target))) ||
      !current && (settings.waves || settings.button) && added(`${META}, ${ENTITY}`)) {
      structureChanged = true;
      start();
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });

  window.addEventListener("resize", () => {
    layout = null;
    start();
  });
  document.addEventListener("visibilitychange", () => {
    structureChanged = true;
    layout = null;
    void engine.refresh();
    start();
  });
  start();
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => void init());
else void init();
