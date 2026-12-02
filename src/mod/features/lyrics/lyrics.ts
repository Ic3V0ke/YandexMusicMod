import { addAnchor, estimateTimes, loadAnchors, saveAnchors, type Anchor } from "./approx";
import type { CacheEntry } from "./cache";
import { parseLrc, parsePlain } from "./lrc";
import { LyricsPanel, TRIGGER_ICON, injectStyles, type PanelSettings, type PanelSize, type PanelView } from "./panel";
import { NEUTRAL_PALETTE, paletteFromCover, paletteFromHex } from "./palette";
import { onPlaybackHint } from "./playback";
import { resolveLyrics } from "./provider";
import { alignTranslation, isTranslatable, resolveBestTranslation } from "./translation";
import { SOURCE_NAMES } from "./sources/types";
import { coverUrl, getTrackSignature, readTrackInfo, type TrackInfo, type TrackReadResult } from "./track";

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

let signature = "";
let trackStatus: "none" | "ad" | "ok" = "none";
let currentTrack: TrackInfo | null = null;
// Для какого трека сейчас построен вид в панели
let viewKey: string | null = null;
let loadToken = 0;
let readTimer = 0;
let idleTicks = 0;
// Текст без таймкодов, показанный с примерным временем строк
let approxState: { trackId: string; lines: string[]; durationMs: number; anchors: Anchor[] } | null = null;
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
    instance.setTranslationControl({ available: true });
    return;
  }
  if (translatedView) {
    translationActive = true;
    instance.setView(translatedView);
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
      ? { type: "synced", lines: synced, source: translationSource(), translated: true }
      : {
          type: "plain",
          lines: translation.russian,
          source: translationSource(),
          note: "Для этого перевода не удалось надёжно перенести время строк",
        };
    translationUrl = translation.url;
    translationActive = true;
    instance.setView(translatedView);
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
    panel?.close();
    button?.remove();
    button = null;
    return;
  }

  panel?.setSettings(panelSettings());
  ensureButton();
  updateButtonState();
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

// Панель создаём при первом открытии

function getPanel() {
  if (!panel) {
    panel = new LyricsPanel(
      {
        onClose: () => closePanel(),
        onTranslate: () => {
          void toggleTranslation();
        },
        onRetry: () => {
          if (currentTrack) loadLyrics(currentTrack, true);
        },
        onOffsetStep: (delta) => {
          settings.offsetMs = Math.max(-2000, Math.min(2000, settings.offsetMs + delta));
          panel?.setSettings(panelSettings());
          window.yandexMusicMod.setStorageValue("lyrics/offsetMs", settings.offsetMs);
        },
        onAnchor: (index, timeMs) => {
          const state = approxState;
          if (!state || state.trackId !== currentTrack?.id) return;
          // В панели перед текстом стоит строка вступления, поэтому индекс в тексте на единицу меньше
          state.anchors = addAnchor(state.anchors, { index: index - 1, t: timeMs });
          saveAnchors(state.trackId, state.anchors);
          panel?.retime(estimateTimes(state.lines, state.durationMs, state.anchors));
        },
      },
      panelSettings(),
    );
  }
  return panel;
}

function openPanel() {
  if (!settings.enabled) return;
  const instance = getPanel();
  instance.open();
  updateButtonState();

  // Трек мог ещё не быть прочитан, например если панель открыли сразу после запуска
  if (!currentTrack && trackStatus === "none") applyTrackResult(readTrackInfo());
  else showCurrentTrack();
}

function closePanel() {
  panel?.close();
  updateButtonState();
}

function togglePanel() {
  if (panel?.isOpen()) closePanel();
  else openPanel();
}

// Кнопка в панели плеера

function updateButtonState() {
  button?.setAttribute("aria-pressed", String(!!panel?.isOpen()));
}

function ensureButton() {
  if (!settings.enabled || button?.isConnected) return;

  const native = document.querySelector<HTMLElement>(NATIVE_LYRICS_BUTTON);
  let container = native?.parentElement ?? document.querySelector<HTMLElement>(BAR_META_CONTAINER);
  // На странице "Моя волна" нижней панели нет: кнопку ставим рядом с "Нравится" в панели волны
  let before: Element | null = native && native.parentElement === container ? native : null;
  if (!container) {
    const menuWrapper = document.querySelector<HTMLElement>(VIBE_CONTEXT_MENU_BUTTON)?.parentElement;
    container = menuWrapper?.parentElement ?? null;
    before = menuWrapper ?? null;
  }
  if (!container) return;

  button?.remove();
  button = document.createElement("button");
  button.id = BUTTON_ID;
  button.type = "button";
  button.className = "ymml-trigger";
  button.title = "Текст песни";
  button.setAttribute("aria-label", "Текст песни");
  // Значок берём у родной кнопки, чтобы кнопка выглядела привычно; родная кнопка скрыта стилями
  const nativeIcon = native?.querySelector("svg");
  button.innerHTML = nativeIcon ? nativeIcon.outerHTML : TRIGGER_ICON;
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    togglePanel();
  });

  if (before && before.parentElement === container) container.insertBefore(button, before);
  else container.prepend(button);
  updateButtonState();
}

// Текущий трек

function applyTrackResult(result: TrackReadResult) {
  if (result.status !== "ok" || currentTrack?.id !== result.track.id) {
    ++loadToken;
    approxState = null;
    resetTranslation();
  }
  if (result.status === "ok") {
    trackStatus = "ok";
    if (currentTrack?.id !== result.track.id) {
      currentTrack = result.track;
      viewKey = null;
    }
  } else {
    trackStatus = result.status;
    currentTrack = null;
    viewKey = null;
  }

  if (panel?.isOpen()) showCurrentTrack();
}

function scheduleTrackRead(delay = 250, attempt = 0) {
  clearTimeout(readTimer);
  readTimer = window.setTimeout(() => {
    const result = readTrackInfo();

    // React мог ещё не обновить дерево, пробуем ещё несколько раз
    if (result.status === "none" && signature !== "" && attempt < 4) {
      scheduleTrackRead(700, attempt + 1);
      return;
    }

    applyTrackResult(result);
  }, delay);
}

function checkSignature() {
  const next = getTrackSignature();
  if (next === signature) return;
  signature = next;
  scheduleTrackRead();
}

function showCurrentTrack() {
  const instance = panel;
  if (!instance) return;

  if (trackStatus === "ad") {
    instance.setView({ type: "message", title: "Сейчас играет реклама", hint: "У рекламы нет текста" });
    viewKey = "ad";
    return;
  }
  if (!currentTrack) {
    instance.setView({ type: "idle" });
    viewKey = null;
    return;
  }
  if (viewKey === currentTrack.id) return;

  loadLyrics(currentTrack, false);
}

function entryToView(entry: CacheEntry, track: TrackInfo): PanelView {
  const source = SOURCE_NAMES[entry.source ?? "lrclib"];
  approxState = null;

  if (entry.kind === "synced" && entry.lrc) {
    const lines = parseLrc(entry.lrc).map((line) => ({
      ...line,
      wordTimes: entry.wordLevel ? line.wordTimes : undefined,
    }));
    if (lines.length > 0)
      return {
        type: "synced",
        lines,
        source,
        note: "Текст синхронизирован со временем трека",
      };
  }

  if ((entry.kind === "synced" || entry.kind === "plain") && entry.plain) {
    const lines = parsePlain(entry.plain);
    const durationMs = track.durationSec * 1000;
    // Без таймкодов строки идут по примерному времени, которое можно подстроить нажатием на строку
    if (durationMs > 30000 && lines.filter((line) => line.trim()).length >= 4) {
      approxState = { trackId: track.id, lines, durationMs, anchors: loadAnchors(track.id) };
      return {
        type: "synced",
        approximate: true,
        lines: estimateTimes(lines, durationMs, approxState.anchors),
        source,
      };
    }
    if (lines.length > 0) return { type: "plain", lines, source, note: "Текст без синхронизации" };
  }

  if (entry.kind === "instrumental") {
    return { type: "message", title: "Инструментальная композиция", hint: "В этом треке нет слов" };
  }

  return {
    type: "message",
    title: "Текст не найден",
    hint: "Его пока нет ни в Яндексе, LRCLIB, Deezer, Musixmatch, NetEase, QQ Music, Kugou и Genius. Можно попробовать позже",
    retry: true,
  };
}

async function loadLyrics(track: TrackInfo, force: boolean) {
  const instance = panel;
  if (!instance) return;

  const token = ++loadToken;
  resetTranslation();
  viewKey = track.id;

  instance.setHeader({
    title: track.title + (track.version ? ` (${track.version})` : ""),
    artist: track.artists.join(", "),
    cover: coverUrl(track.coverUri, 200),
  });
  applyPalette(track, token);

  if (!track.isMusic) {
    instance.setView({ type: "message", title: "Для этого выпуска текста нет", hint: "Тексты ищем только для музыки" });
    return;
  }

  // Закэшированный текст приходит мгновенно, поэтому загрузку показываем только если ответ задерживается
  const loadingTimer = window.setTimeout(() => {
    if (token === loadToken) instance.setView({ type: "loading" });
  }, 150);

  try {
    const entry = await resolveLyrics(track, { force });
    clearTimeout(loadingTimer);
    if (token !== loadToken) return;
    const view = entryToView(entry, track);
    originalView = view;
    instance.setView(view);
    instance.setTranslationControl({ available: canTranslate(view) });
  } catch (error) {
    clearTimeout(loadingTimer);
    if (token !== loadToken) return;
    console.warn("[lyrics] Не удалось получить текст:", error);
    viewKey = null;
    instance.setView({
      type: "message",
      title: "Не удалось загрузить текст",
      hint: "Проверьте подключение к интернету и попробуйте снова",
      retry: true,
    });
  }
}

async function applyPalette(track: TrackInfo, token: number) {
  const fromColor = track.averageColor ? paletteFromHex(track.averageColor) : null;
  if (fromColor) {
    panel?.setPalette(fromColor);
    return;
  }

  panel?.setPalette(NEUTRAL_PALETTE);
  const fromCover = await paletteFromCover(coverUrl(track.coverUri, 100));
  if (fromCover && token === loadToken) panel?.setPalette(fromCover);
}

function tick() {
  try {
    if (!settings.enabled) return;
    ensureButton();
    checkSignature();

    if (panel?.isOpen()) {
      panel.refreshLayout();
      // Если трек так и не определился, раз в 5 секунд пробуем ещё раз
      if (!currentTrack && trackStatus === "none" && ++idleTicks % 5 === 0) scheduleTrackRead(0);
    }
  } catch (error) {
    console.error("[lyrics] tick", error);
  }
}

function start() {
  injectStyles();

  window.yandexMusicMod.onStorageChanged((key: string, value: unknown) => {
    if (key.startsWith("lyrics/")) applyKey(key, value);
  });
  loadSettings().then(() => {
    onSettingsChanged();
    tick();
  });

  onPlaybackHint(checkSignature);
  window.setInterval(tick, 1000);
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
else start();
