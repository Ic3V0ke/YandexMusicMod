import immersiveStyles from "./immersive-player.css?inline";
import { extractPalette, paletteFromPlayerBar, type Palette } from "./palette";
import { applyThemeVariables, buildTheme, clearThemeVariables } from "./theme";
import { onCoverChange, resizeCoverUrl, type CoverRef } from "./track-watch";

const STYLE_ID = "yandex-music-mod-immersive-player-style";
const BUTTON_ID = "ymm-immersive-open";
const BG_CLASS = "ymm-immersive-bg";

const MODAL_CONTENT_SELECTOR = '[class*="FullscreenPlayerDesktop_modalContent__"]';
const POSTER_IMAGE_SELECTOR = '[data-test-id="FULLSCREEN_PLAYER_POSTER_CONTENT"] img';
const PLAYER_BAR_META_SELECTOR =
  'section[data-test-id="PLAYERBAR_DESKTOP"] :is([class*="PlayerBarDesktopWithBackgroundProgressBar_meta__"], [class*="PlayerBarDesktop_meta__"])';
const NATIVE_FULLSCREEN_BUTTON_SELECTOR =
  'section[data-test-id="PLAYERBAR_DESKTOP"] button[data-test-id="FULLSCREEN_PLAYER_BUTTON"]';

const OPEN_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" x2="14" y1="3" y2="10"/><line x1="3" x2="10" y1="21" y2="14"/></svg>';

type Mode = "ambient" | "cover";

interface Settings {
  enabled: boolean;
  mode: Mode;
  largeCover: boolean;
  pauseScale: boolean;
  accentControls: boolean;
  showButton: boolean;
  tintPlayerBar: boolean;
  tintApp: boolean;
  /** 0-100 */
  intensity: number;
}

let settings: Settings = {
  enabled: false,
  mode: "cover",
  largeCover: true,
  pauseScale: true,
  accentControls: true,
  showButton: true,
  tintPlayerBar: false,
  tintApp: false,
  intensity: 70,
};

let started = false;
let unwatchCover: (() => void) | null = null;
let bodyObserver: MutationObserver | null = null;
let posterObserver: MutationObserver | null = null;
let observedPoster: HTMLImageElement | null = null;
let ensureTimer: number | undefined;

let palette: Palette | null = null;
let coverUrl: string | null = null;
let hasTheme = false;
let paletteRequest = 0;

async function readSettings(): Promise<Settings> {
  const get = (key: string) => window.yandexMusicMod.getStorageValue(`immersive/${key}`);

  const [enabled, mode, largeCover, pauseScale, accentControls, showButton, tintPlayerBar, tintApp, intensity] =
    await Promise.all([
      get("enabled"),
      get("mode"),
      get("largeCover"),
      get("pauseScale"),
      get("accentControls"),
      get("showButton"),
      get("tintPlayerBar"),
      get("tintApp"),
      get("intensity"),
    ]);

  return {
    enabled: enabled === false ? false : true,
    mode: mode === "ambient" ? "ambient" : "cover",
    largeCover: largeCover === false ? false : true,
    pauseScale: pauseScale === false ? false : true,
    accentControls: accentControls === false ? false : true,
    showButton: showButton === false ? false : true,
    tintPlayerBar: tintPlayerBar === true ? true : false,
    tintApp: tintApp === true ? true : false,
    intensity: typeof intensity === "number" ? Math.min(100, Math.max(0, intensity)) : 70,
  };
}

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;

  const styleSheet = document.createElement("style");
  styleSheet.id = STYLE_ID;
  styleSheet.innerHTML = immersiveStyles;
  document.head.appendChild(styleSheet);
}

function renderTokens() {
  const tokens: string[] = [settings.mode];

  if (settings.largeCover) tokens.push("large");
  if (settings.pauseScale) tokens.push("pause");
  if (settings.accentControls) tokens.push("accent");
  // этим правилам нужны переменные с цветами альбома
  if (hasTheme) tokens.push("themed");
  if (hasTheme && settings.tintPlayerBar) tokens.push("bar");
  if (hasTheme && settings.tintApp) tokens.push("app");

  document.documentElement.setAttribute("data-ymm-immersive", tokens.join(" "));
}

function applyTheme() {
  if (!palette) {
    clearThemeVariables();
    hasTheme = false;
  } else {
    applyThemeVariables(buildTheme(palette, settings.intensity / 100), coverUrl);
    hasTheme = true;
  }

  renderTokens();
}

function handleCover(cover: CoverRef | null) {
  // без обложки (реклама, пустой плеер) оставляем прежние цвета
  if (!cover) return;

  const request = ++paletteRequest;

  extractPalette(cover.at(100), cover.key)
    .then((result) => result ?? paletteFromPlayerBar())
    .then((result) => {
      // за время загрузки трек мог смениться
      if (request !== paletteRequest || !result) return;

      palette = result;
      coverUrl = cover.at(200);
      applyTheme();
      syncBackground();
    });
}

function createBackground() {
  const background = document.createElement("div");
  background.className = `${BG_CLASS} is-instant`;
  background.setAttribute("aria-hidden", "true");

  for (let i = 0; i < 2; i++) {
    const layer = document.createElement("div");
    layer.className = `${BG_CLASS}__img`;
    background.appendChild(layer);
  }

  return background;
}

function setBackgroundImage(background: HTMLElement, url: string) {
  if (background.dataset.ymmUrl === url) return;
  background.dataset.ymmUrl = url;

  const layers = Array.from(background.querySelectorAll<HTMLElement>(`.${BG_CLASS}__img`));
  const active = layers.find((layer) => layer.classList.contains("is-active"));
  const next = layers.find((layer) => layer !== active);
  if (!next) return;

  const preloader = new Image();
  preloader.onload = () => {
    // за время загрузки трек мог смениться
    if (background.dataset.ymmUrl !== url) return;

    next.style.backgroundImage = `url("${url}")`;
    next.classList.add("is-active");
    active?.classList.remove("is-active");

    // первая обложка появляется сразу, плавно меняются только следующие
    if (!active) {
      requestAnimationFrame(() => requestAnimationFrame(() => background.classList.remove("is-instant")));
    } else {
      background.classList.remove("is-instant");
    }
  };
  preloader.src = url;
}

/** Добавляет слой фона в полноэкранный плеер и обновляет на нём обложку */
function syncBackground() {
  const content = document.querySelector<HTMLElement>(MODAL_CONTENT_SELECTOR);
  if (!content) return;

  let background = content.querySelector<HTMLElement>(`:scope > .${BG_CLASS}`);
  if (!background) {
    background = createBackground();
    content.prepend(background);
  }

  if (coverUrl && settings.mode === "cover") setBackgroundImage(background, coverUrl);
}

/** Подменяет постер на версию 1000x1000, иначе большая обложка получится мутной. src и srcset принадлежат React, поэтому подмена повторяется после смены трека */
function upgradePoster(image: HTMLImageElement) {
  if (!settings.largeCover) return;

  const hq = resizeCoverUrl(image.getAttribute("src") ?? "", 1000);
  if (!hq) return;

  const srcset = `${hq} 1x`;
  if (image.getAttribute("srcset") === srcset) return;

  if (image.dataset.ymmSrcset === undefined) image.dataset.ymmSrcset = image.getAttribute("srcset") ?? "";
  image.setAttribute("srcset", srcset);
}

function restorePoster(image: HTMLImageElement | null) {
  if (!image || image.dataset.ymmSrcset === undefined) return;

  if (image.dataset.ymmSrcset) image.setAttribute("srcset", image.dataset.ymmSrcset);
  else image.removeAttribute("srcset");
  delete image.dataset.ymmSrcset;
}

function syncPoster() {
  const image = settings.largeCover ? document.querySelector<HTMLImageElement>(POSTER_IMAGE_SELECTOR) : null;

  if (image !== observedPoster) {
    posterObserver?.disconnect();
    restorePoster(observedPoster);
    observedPoster = image;

    if (image) {
      posterObserver ??= new MutationObserver(() => {
        if (observedPoster) upgradePoster(observedPoster);
      });
      posterObserver.observe(image, { attributes: true, attributeFilter: ["src", "srcset"] });
    }
  }

  if (image) upgradePoster(image);
}

function openFullscreenPlayer() {
  document.querySelector<HTMLElement>(NATIVE_FULLSCREEN_BUTTON_SELECTOR)?.click();
}

function createButton() {
  const button = document.createElement("button");
  button.id = BUTTON_ID;
  button.type = "button";
  button.className = "ymm-immersive-open";
  button.title = "Во весь экран";
  button.setAttribute("aria-label", "Открыть плеер во весь экран");
  button.innerHTML = OPEN_ICON;
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    openFullscreenPlayer();
  });

  return button;
}

function syncButton() {
  const existing = document.getElementById(BUTTON_ID);
  const host = settings.showButton ? document.querySelector<HTMLElement>(PLAYER_BAR_META_SELECTOR) : null;

  if (!host) {
    existing?.remove();
    return;
  }

  const button = existing ?? createButton();
  if (host.firstElementChild !== button) host.prepend(button);

  // в «Моей волне» и при рекламе нативной кнопки нет, открывать нечего
  button.hidden = !document.querySelector(NATIVE_FULLSCREEN_BUTTON_SELECTOR);
}

function ensure() {
  ensureTimer = undefined;
  if (!settings.enabled) return;

  syncButton();
  syncBackground();
  syncPoster();
}

function scheduleEnsure() {
  if (ensureTimer !== undefined) return;
  ensureTimer = window.setTimeout(ensure, 50);
}

function whenBodyReady(callback: () => void) {
  if (document.body) callback();
  else document.addEventListener("DOMContentLoaded", callback, { once: true });
}

function start() {
  if (started) return;
  started = true;

  unwatchCover = onCoverChange(handleCover);

  whenBodyReady(() => {
    if (!started) return;

    bodyObserver = new MutationObserver(scheduleEnsure);
    bodyObserver.observe(document.body, { childList: true, subtree: true });
    ensure();
  });
}

function stop() {
  if (!started) return;
  started = false;

  unwatchCover?.();
  unwatchCover = null;

  bodyObserver?.disconnect();
  bodyObserver = null;

  window.clearTimeout(ensureTimer);
  ensureTimer = undefined;

  posterObserver?.disconnect();
  restorePoster(observedPoster);
  observedPoster = null;

  document.getElementById(BUTTON_ID)?.remove();
  document.querySelectorAll(`.${BG_CLASS}`).forEach((element) => element.remove());

  paletteRequest++;
  palette = null;
  coverUrl = null;
  hasTheme = false;

  clearThemeVariables();
  document.documentElement.removeAttribute("data-ymm-immersive");
  document.getElementById(STYLE_ID)?.remove();
}

async function updateImmersivePlayer() {
  settings = await readSettings();

  console.log("[immersive-player]", settings);

  if (!settings.enabled) {
    stop();
    return;
  }

  ensureStyle();
  start();
  renderTokens();

  // перекрасить под новую насыщенность и переключить кнопку и обложку
  if (palette) applyTheme();
  ensure();
}

let updateTimer: number | undefined;

window.yandexMusicMod.onStorageChanged((key: string, value: any) => {
  if (!key.includes("immersive/")) return;

  // ползунок насыщенности шлёт десятки изменений подряд
  window.clearTimeout(updateTimer);
  updateTimer = window.setTimeout(updateImmersivePlayer, 80);
});

updateImmersivePlayer();
