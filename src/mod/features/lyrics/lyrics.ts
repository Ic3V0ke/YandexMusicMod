import { fillMissingWordTiming } from "./timeline";
import { canEstimateUntimedLyrics, plainVocalLines } from "./approx";
import { refineRecordingLyrics } from "./recording-refinement";

import { addAnchor, estimateTimes, loadAnchors, saveAnchors, type Anchor } from "./approx";
import { onLyricsCacheClear, type CacheEntry } from "./cache";
import { lyricsPlaybackStarted, watchLyricsQueue } from "./clock";
import { parsePlain } from "./lrc";
import { LyricsPanel, TRIGGER_ICON, injectStyles, type PanelSettings, type PanelSize, type PanelView } from "./panel";
import { NEUTRAL_PALETTE, paletteFromCover, paletteFromHex } from "./palette";
import { onPlaybackHint } from "./playback";
import { lyricsKey, resolveLyrics } from "./provider";
import { alignTranslation, isTranslatable, resolveBestTranslation } from "./translation";
import { SOURCE_NAMES } from "./sources/types";
import { coverUrl, readNextLyricsTrack, readTrackInfo, type TrackInfo, type TrackReadResult } from "./track";

const BUTTON_ID = "yandex-music-mod-lyrics-button";
const PLAYER_SELECTOR = 'section[data-test-id="PLAYERBAR_DESKTOP"]';
const NATIVE_LYRICS_BUTTON = `${PLAYER_SELECTOR} button[data-test-id="PLAYERBAR_DESKTOP_SYNC_LYRICS_BUTTON"]`;
const BAR_META_CONTAINER = `${PLAYER_SELECTOR} [class*="PlayerBarDesktop"][class*="_meta__"]`;
const VIBE_CONTEXT_MENU_BUTTON =
  'section[data-test-id="VIBE_PLAYERBAR"] button[data-test-id="VIBE_CONTEXT_MENU_BUTTON"]';

type Settings = PanelSettings & { enabled: boolean };

const settings: Settings = {
  enabled: true,
  size: "m",
  blur: true,
  offsetMs: 0,
  coverColor: true,
  wordMode: true,
  fxIntensity: "normal",
  scenes: true,
};

let panel: LyricsPanel | null = null;
let button: HTMLButtonElement | null = null;

let currentKey = "";
let trackStatus: TrackReadResult["status"] = "none";
let currentTrack: TrackInfo | null = null;
let listening = false;
let trackReadQueued = false;
let unwatchQueue: (() => void) | null = null;
let currentLoad: AbortController | null = null;
let entryState: "idle" | "loading" | "ready" | "error" = "idle";
let lastEntry: CacheEntry | null = null;
let next: { key: string; abort: AbortController } | null = null;
let nextTimer = 0;
let presented: PanelView | null = null;
let approxState: { lines: string[]; durationMs: number; anchors: Anchor[] } | null = null;
const IDLE: PanelView = { type: "idle" };
const LOADING: PanelView = { type: "loading" };
const ADVERTISEMENT: PanelView = { type: "message", title: "Сейчас играет реклама", hint: "У рекламы нет текста" };
const NOT_MUSIC: PanelView = { type: "message", title: "Для этого выпуска текста нет" };
const FAILED: PanelView = { type: "message", title: "Не удалось загрузить текст",
  hint: "Проверьте интернет или попробуйте ещё раз", retry: true };
let originalView: PanelView | null = null;
let translatedView: PanelView | null = null;
let translationToken = 0;
let translationBusy = false;
let translationActive = false;
let translationUrl = "";

function resetTranslation() {
  ++translationToken;
  originalView = translatedView = null;
  translationBusy = translationActive = false;
  translationUrl = "";
  translationProvider = "Genius";
  panel?.setTranslationControl({ available: false });
}

let translationProvider: "Genius" | "Google" | "Bing" = "Genius";

function translationKind(): string {
  return translationProvider === "Genius" ? "Перевод людей" : "Автоперевод";
}

function translationSource(): string {
  return translationProvider === "Genius" ? "Genius · русский перевод" : `${translationProvider} · автоперевод`;
}

function translationLinkLabel(): string {
  return translationProvider === "Genius" ? "Перевод на Genius ↗" : `Открыть ${translationProvider} Translate ↗`;
}

function translationStatus(synced: boolean): string {
  return `${translationKind()} · ${synced ? "с ритмом оригинала" : "строки не удалось синхронизировать"}`;
}

function canTranslate(view: PanelView | null): boolean {
  return (
    !!view &&
    (view.type === "synced" || view.type === "plain") &&
    isTranslatable(view.type === "synced" ? view.lines.map((line) => line.text) : view.lines)
  );
}

async function toggleTranslation() {
  const instance = panel;
  const track = currentTrack;
  const original = originalView;
  if (!instance || !track || !original || !canTranslate(original)) return;
  if (translationBusy || translationActive) {
    ++translationToken;
    translationBusy = translationActive = false;
    instance.setView(original);
    presented = original;
    instance.setTranslationControl({ available: true });
    return;
  }
  if (translatedView) {
    translationActive = true;
    instance.setView(translatedView);
    presented = translatedView;
    instance.setTranslationControl({
      available: true,
      active: true,
      url: translationUrl,
      sourceLabel: translationLinkLabel(),
      message: translationStatus(translatedView.type === "synced"),
    });
    return;
  }
  const token = ++translationToken;
  translationBusy = true;
  instance.setTranslationControl({
    available: true,
    busy: true,
    message: "Ищем готовый перевод или переводим автоматически… Оригинал продолжает играть",
  });
  try {
    const sourceLines =
      original.type === "synced"
        ? original.lines.map((line) => line.text)
        : original.type === "plain"
          ? original.lines
          : [];
    const translation = await resolveBestTranslation(track, sourceLines);
    if (token !== translationToken || currentTrack?.id !== track.id) return;
    translationBusy = false;
    if (!translation) {
      instance.setTranslationControl({
        available: true,
        message: "Не удалось получить перевод этой версии. Можно попробовать ещё раз",
      });
      return;
    }
    translationProvider = translation.provider ?? "Genius";
    const synced =
      original.type === "synced" && !original.approximate
        ? alignTranslation(original.lines, translation, track.durationSec * 1000)
        : null;
    translatedView = synced
      ? { type: "synced", lines: synced, durationMs: track.durationSec * 1000, source: translationSource(), translated: true }
      : {
          type: "plain",
          lines: translation.russian,
          source: translationSource(),
          note: "Для этого перевода не удалось надёжно перенести время строк",
        };
    translationUrl = translation.url;
    translationActive = true;
    instance.setView(translatedView);
    presented = translatedView;
    instance.setTranslationControl({
      available: true,
      active: true,
      url: translation.url,
      sourceLabel: translationLinkLabel(),
      message: translationStatus(!!synced),
    });
  } catch (error) {
    if (token !== translationToken) return;
    translationBusy = false;
    console.warn("[lyrics] Не удалось получить перевод", error);
    instance.setTranslationControl({
      available: true,
      message: "Не удалось загрузить перевод. Проверьте интернет и нажмите ещё раз",
    });
  }
}

function panelSettings(): PanelSettings {
  return {
    size: settings.size,
    blur: settings.blur,
    offsetMs: settings.offsetMs,
    coverColor: settings.coverColor,
    wordMode: settings.wordMode,
    fxIntensity: settings.fxIntensity,
    scenes: settings.scenes,
  };
}

function applyKey(key: string, value: unknown) {
  switch (key) {
    case "lyrics/enabled":
      settings.enabled = value !== false;
      break;
    case "lyrics/size":
      settings.size = value === "s" || value === "l" ? (value as PanelSize) : "m";
      break;
    case "lyrics/blur":
      settings.blur = value !== false;
      break;
    case "lyrics/offsetMs":
      settings.offsetMs = Math.max(-2000, Math.min(2000, Number(value) || 0));
      break;
    case "lyrics/wordMode":
      settings.wordMode = value !== false;
      break;
    case "lyrics/fxIntensity":
      settings.fxIntensity = value === "calm" || value === "wild" ? value : "normal";
      break;
    case "lyrics/scenes":
      settings.scenes = value !== false;
      break;
    case "lyrics/coverColor":
      settings.coverColor = value !== false;
      break;
    default:
      return;
  }
  onSettingsChanged();
}

function onSettingsChanged() {
  // Родная кнопка текста без Плюса неактивна и путает: пока работает панель мода, вместо неё стоит кнопка мода
  document.documentElement.toggleAttribute("data-ymml-own-button", settings.enabled);
  if (!settings.enabled) {
    closePanel();
    if (listening) resetTrack();
    button?.remove();
    button = null;
    return;
  }

  panel?.setSettings(panelSettings());
  ensureButton();
  updateButtonState();
  if (listening) queueTrackRead();
}

async function loadSettings() {
  const keys = [
    "lyrics/enabled",
    "lyrics/size",
    "lyrics/blur",
    "lyrics/offsetMs",
    "lyrics/coverColor",
    "lyrics/wordMode",
    "lyrics/fxIntensity",
    "lyrics/scenes",
  ];
  for (const key of keys) {
    try {
      applyKey(key, await window.yandexMusicMod.getStorageValue(key));
    } catch {}
  }
}

function getPanel() {
  if (!panel) {
    panel = new LyricsPanel(
      {
        onClose: closePanel,
        onTranslate: () => { void toggleTranslation(); },
        onRetry: () => { if (currentTrack) prepareCurrent(currentTrack, true); },
        onOffsetStep: (delta) => {
          settings.offsetMs = Math.max(-2000, Math.min(2000, settings.offsetMs + delta));
          panel?.setSettings(panelSettings());
          void window.yandexMusicMod.setStorageValue("lyrics/offsetMs", settings.offsetMs);
        },
        onAnchor: (index, timeMs) => {
          const track = currentTrack;
          const state = approxState;
          if (!track || !state || index < 0 || !state.lines[index]?.trim()) return;
          const t = Math.max(0, Math.min(state.durationMs - 1, timeMs));
          state.anchors = addAnchor(state.anchors, { index, t });
          saveAnchors(track.id, state.anchors);
          originalView = anchoredView(state, lastEntry?.source ? SOURCE_NAMES[lastEntry.source] : undefined);
          resetTranslatedView();
          present();
        },
      },
      panelSettings(),
    );
  }
  return panel;
}

let pendingInitialText: symbol | undefined;
function openPanel() {
  if (!settings.enabled) return;
  const instance = getPanel();
  const needsTree = presented?.type !== "synced" && presented?.type !== "plain";
  const entrance = needsTree ? Symbol() : undefined;
  if (entrance && currentTrack?.isMusic) assignPanelView(LOADING);
  pendingInitialText = entrance;
  instance.open();
  // Commit one detached text tree after the opening style change, not after
  // the entire player spring. Data resolution is still independent of rendering.
  if (entrance) requestAnimationFrame(() => {
    if (pendingInitialText !== entrance) return;
    pendingInitialText = undefined;
    if (panel === instance && instance.isOpen()) { setHeader(); present(); }
  });
  updateButtonState();
  if (listening) readCurrent();
  if (!pendingInitialText) setHeader();
  present();
}

function closePanel() {
  pendingInitialText = undefined;
  const returnFocus = panel?.hasFocus();
  panel?.close();
  updateButtonState();
  if (returnFocus) button?.focus({ preventScroll: true });
}

function togglePanel() {
  if (panel?.isOpen()) closePanel();
  else openPanel();
}

function updateButtonState() {
  button?.setAttribute("aria-expanded", String(!!panel?.isOpen()));
  button?.setAttribute("aria-pressed", String(!!panel?.isOpen()));
}

let pendingWaveWarmup = false;
function warmWavePanel() {
  if (pendingWaveWarmup) return;
  pendingWaveWarmup = true;
  const warm = () => {
    pendingWaveWarmup = false;
    if (settings.enabled && button?.closest("[data-yavibe-wave-layout]") && !panel?.isOpen()) {
      getPanel().prepareClosedWave();
    }
  };
  if ("requestIdleCallback" in window) window.requestIdleCallback(warm, { timeout: 800 });
  else setTimeout(warm, 0);
}

function ensureButton() {
  if (!settings.enabled) return;
  const native = document.querySelector<HTMLElement>(NATIVE_LYRICS_BUTTON);
  const waveMenu = document.querySelector<HTMLElement>(
    "[data-yavibe-wave-layout] " + VIBE_CONTEXT_MENU_BUTTON,
  );
  const waveSlot = waveMenu?.parentElement;
  const container = waveSlot?.parentElement ?? native?.parentElement ?? document.querySelector<HTMLElement>(BAR_META_CONTAINER);
  if (!container) return;
  const before = waveSlot ?? native;
  if (button?.parentElement === container) return;

  if (!button) {
    button = document.createElement("button");
    button.id = BUTTON_ID;
    button.type = "button";
    button.className = "ymml-trigger";
    button.title = "Текст песни";
    button.setAttribute("aria-label", "Текст песни");
    button.setAttribute("aria-controls", "yandex-music-mod-lyrics");
    button.innerHTML = native?.querySelector("svg")?.outerHTML ?? TRIGGER_ICON;
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      togglePanel();
    });
  }
  if (before?.parentElement === container) container.insertBefore(button, before);
  else container.prepend(button);
  if (waveSlot) warmWavePanel();
  updateButtonState();
}

function resetTranslatedView() {
  ++translationToken;
  translatedView = null;
  translationBusy = translationActive = false;
  panel?.setTranslationControl({ available: false });
}

function resetTrack() {
  currentLoad?.abort();
  currentLoad = null;
  resetTranslation();
  currentTrack = null;
  currentKey = "";
  trackStatus = "none";
  lastEntry = null;
  approxState = null;
  entryState = "idle";
  cancelNext();
}

function cancelNext() {
  window.clearTimeout(nextTimer);
  nextTimer = 0;
  next?.abort.abort();
  next = null;
}

function queueNext() {
  const track = entryState === "ready" ? readNextLyricsTrack() : null;
  const key = track ? lyricsKey(track) : "";
  if (key && key === next?.key) return;
  cancelNext();
  if (!track || key === currentKey) return;
  const abort = new AbortController();
  const scheduled = next = { key, abort };
  nextTimer = window.setTimeout(() => {
    nextTimer = 0;
    if (next === scheduled) void resolveLyrics(track, { signal: abort.signal, next: true }).catch(() => {});
  }, 650);
}

function readCurrent() {
  const result = readTrackInfo();
  const track = result.status === "ok" ? result.track : null;
  const key = track && track.title ? lyricsKey(track) : "";
  const shouldPrepare = !!panel?.isOpen() || lyricsPlaybackStarted();
  if (trackStatus === result.status && key === currentKey) {
    if (track && key && entryState === "idle" && shouldPrepare) prepareCurrent(track, false);
    else if (entryState === "ready") queueNext();
    return;
  }

  const retiring = currentLoad;
  currentLoad = null;
  currentKey = key;
  trackStatus = result.status;
  currentTrack = track;
  lastEntry = null;
  approxState = null;
  resetTranslation();
  entryState = "idle";
  if (panel?.isOpen() && !pendingInitialText) setHeader();

  // Join a speculative search before releasing its queue subscriber.
  if (track && key && shouldPrepare) prepareCurrent(track, false);
  else present();
  retiring?.abort();
  if (next && next.key !== key) cancelNext();
  else if (next && currentLoad) cancelNext();
}

function queueTrackRead() {
  if (!listening || !settings.enabled || trackReadQueued) return;
  trackReadQueued = true;
  queueMicrotask(() => {
    trackReadQueued = false;
    if (!settings.enabled) return;
    try {
      readCurrent();
      ensureButton();
    } catch (error) {
      console.warn("[lyrics] Не удалось обновить состояние плеера", error);
    }
  });
}

function present() {
  if (pendingInitialText) return;
  if (!panel?.isOpen()) return;
  const view = trackStatus === "ad" ? ADVERTISEMENT
    : !currentTrack ? IDLE
    : !currentTrack.isMusic ? NOT_MUSIC
    : entryState === "error" ? FAILED
    : (translationActive ? translatedView : originalView) ?? LOADING;
  assignPanelView(view);
}

function assignPanelView(view: PanelView) {
  if (!panel || view === presented) return;
  panel.setView(view);
  if (!translationActive && !translationBusy) panel.setTranslationControl({ available: canTranslate(view) });
  presented = view;
}

function setHeader() {
  const track = currentTrack;
  panel?.setHeader(track ? {
    id: track.id,
    title: track.title + (track.version ? " (" + track.version + ")" : ""),
    artist: track.artists.join(", "),
    cover: coverUrl(track.coverUri, 200),
  } : { id: "", title: "", artist: "", cover: "" });
  if (track) void applyPalette(track, currentKey);
}

function anchoredView(state: NonNullable<typeof approxState>, source?: string): PanelView {
  return {
    type: "synced", approximate: true, source, durationMs: state.durationMs,
    lines: estimateTimes(state.lines, state.durationMs, state.anchors),
  };
}

function entryToView(entry: CacheEntry, track: TrackInfo): PanelView {
  const source = SOURCE_NAMES[entry.source ?? "lrclib"];
  const durationMs = track.durationSec * 1000;
  approxState = null;
  if (entry.kind === "synced" && entry.timeline) {
    const timeline = fillMissingWordTiming(refineRecordingLyrics(entry.timeline, track.id, durationMs, entry.source), durationMs);
    return { type: "synced", lines: timeline.lines, timeline, durationMs, source };
  }
  if (entry.plain) {
    const lines = plainVocalLines(parsePlain(entry.plain));
    const anchors = loadAnchors(track.id);
    const canAnchor = canEstimateUntimedLyrics(lines, durationMs, anchors);
    if (canAnchor) {
      approxState = { lines, durationMs, anchors };
      return anchoredView(approxState, source);
    }
    if (lines.length > 0) return { type: "plain", lines, source, canAnchor };
  }
  if (entry.kind === "instrumental") {
    return { type: "message", title: "Инструментальная композиция", hint: "В этом треке нет слов" };
  }
  return { type: "message", title: "Текст не найден", hint: "Можно поискать ещё раз позже", retry: true };
}

function prepareCurrent(track: TrackInfo, force: boolean) {
  if (!track.isMusic) {
    entryState = "ready";
    present();
    return;
  }
  currentLoad?.abort();
  const request = currentLoad = new AbortController();
  const key = currentKey;
  entryState = "loading";
  resetTranslation();
  present();
  void resolveLyrics(track, { force, signal: request.signal }).then((entry) => {
    if (currentLoad !== request || request.signal.aborted || currentKey !== key) return;
    lastEntry = entry;
    originalView = entryToView(entry, track);
    entryState = "ready";
    present();
    queueNext();
  }).catch((error) => {
    if (currentLoad !== request || request.signal.aborted || currentKey !== key) return;
    entryState = "error";
    console.warn("[lyrics] Не удалось получить текст", error instanceof Error ? error.message : "");
    present();
  });
}

async function applyPalette(track: TrackInfo, key: string) {
  const fromColor = track.averageColor ? paletteFromHex(track.averageColor) : null;
  if (fromColor) {
    panel?.setPalette(fromColor);
    return;
  }

  panel?.setPalette(NEUTRAL_PALETTE);
  const fromCover = await paletteFromCover(coverUrl(track.coverUri, 100));
  if (fromCover && key === currentKey) panel?.setPalette(fromCover);
}

function tick() {
  if (!settings.enabled) return;
  unwatchQueue ??= watchLyricsQueue(queueTrackRead);
  queueTrackRead();
  if (panel?.isOpen()) panel.refreshLayout();
}

function start() {
  injectStyles();

  window.yandexMusicMod.onStorageChanged((key: string, value: unknown) => {
    if (key.startsWith("lyrics/")) applyKey(key, value);
  });
  void loadSettings().then(() => {
    listening = true;
    onSettingsChanged();
    tick();
  });
  onPlaybackHint(queueTrackRead);
  onLyricsCacheClear(() => {
    cancelNext();
    if (settings.enabled && currentTrack && currentKey) prepareCurrent(currentTrack, false);
  });
  window.addEventListener("online", () => {
    if (settings.enabled && currentTrack && currentKey && entryState === "error") prepareCurrent(currentTrack, true);
  });
  window.addEventListener("pagehide", () => { resetTrack(); unwatchQueue?.(); });
  window.setInterval(tick, 850);
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
else start();
