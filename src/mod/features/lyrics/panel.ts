// Панель текста песни: показывается поверх области контента, подсвечивает текущую строку и сама прокручивается

import panelStyles from "./lyrics.css?inline";
import wordStyles from "./words.css?inline";

import { animate, canAnimate, EASE_OUT } from "../app-animations/motion";
import { springWord, WordBall, type BallWord, type BallSpot, type BallViewport } from "./ball";
import { findActiveLine, type LyricLine } from "./lrc";
import { NEUTRAL_PALETTE, type Palette } from "./palette";
import { readLyricsClock, seekLyrics } from "./clock";
import { highlightLines, isTimelineJump, prepareTimeline, type LyricsTimeline } from "./timeline";
import { timeLine, type WordTiming } from "./words";
import { planFollowScroll, sampleFollowScroll } from "./follow-scroll";
import { bindDetentWheel } from "../ui/catalog/scroll";
import { WaveLyricsLayout } from "./wave-layout";
import { SceneStage, type SceneDef } from "./scenes/engine";
import { ALL_SCENES } from "./scenes/library/index";
import { matchScene, type SceneMatch } from "./scenes/match";

type WordState = {
  /** Нет, если подсветка по словам выключена: слово нужно только для картинок */
  el: HTMLElement | null;
  timing: WordTiming;
  /** 0 - ещё не звучало, 1 - звучит, 2 - спето */
  state: 0 | 1 | 2;
};

/** Момент, когда к слову появляется картинка */
type SceneCue = {
  time: number;
  scene: string;
  variant: string;
  word: WordState;
  /** Сколько мс до следующей картинки. В плотном тексте сцена проигрывается быстрее */
  slot: number;
};

export type FxIntensity = "calm" | "normal" | "wild";

const SCENES = new Map<string, SceneDef>(ALL_SCENES.map((scene) => [scene.id, scene]));
// Картинка появляется чуть раньше слова, чтобы успеть проявиться к моменту, когда оно звучит
const CUE_LEAD_MS = 150;
// Ближе этого две картинки не ставим: из пары слов остаётся более уверенное совпадение
const CUE_MIN_GAP_MS = 380;
// Протяжное слово: мячик не стоит на месте, а катится по нему, пока тянется нота
const LONG_WORD_MS = 900;

const STYLE_ID = "yandex-music-mod-lyrics-style";
const PANEL_ID = "yandex-music-mod-lyrics";

const CONTENT_SELECTOR = '[class*="CommonLayout_content__"]';
const PLAYER_SELECTOR = 'section[data-test-id="PLAYERBAR_DESKTOP"]';
const NAVBAR_SELECTOR = 'aside[data-test-id="NAVBAR"]';

// Активная строка держится на этой доле высоты, чтобы снизу было видно, что дальше
const ACTIVE_LINE_POSITION = 0.38;
// После ручной прокрутки автоследование возобновляется через это время
const USER_SCROLL_PAUSE_MS = 3500;

export type PanelSize = "s" | "m" | "l";

export type PanelSettings = {
  size: PanelSize;
  blur: boolean;
  /** Положительное значение: подсветка идёт раньше */
  offsetMs: number;
  coverColor: boolean;
  /** Подсветка по словам с анимацией каждого слова */
  wordMode: boolean;
  fxIntensity: FxIntensity;
  /** Анимированные картинки к словам */
  scenes: boolean;
};

export type PanelHeader = {
  id: string;
  title: string;
  artist: string;
  cover: string;
};

export type PanelView =
  | { type: "idle" }
  | { type: "loading" }
  | {
      type: "synced";
      lines: LyricLine[];
      timeline?: LyricsTimeline;
      durationMs?: number;
      source?: string;
      approximate?: boolean;
      translated?: boolean;
    }
  | { type: "plain"; lines: string[]; note?: string; source?: string; canAnchor?: boolean }
  | { type: "message"; title: string; hint?: string; retry?: boolean };

export type PanelCallbacks = {
  onClose: () => void;
  onRetry: () => void;
  onTranslate?: () => void;
  onOffsetStep: (deltaMs: number) => void;
  /** Текст без таймкодов: пользователь отметил строку, которую сейчас поют */
  onAnchor?: (index: number, timeMs: number) => void;
};

const ICONS = {
  close:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  minus:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M5 12h14"/></svg>',
  down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M6 13l6 6 6-6"/></svg>',
};

// Значок "текст песни": буква Т и строки, как у родной кнопки Яндекса. Используется, если родной кнопки нет
export const TRIGGER_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h9M8.5 5v11"/><path d="M15 10h5M15 14h5M4 19h16"/></svg>';

export function injectStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = panelStyles + "\n" + wordStyles;
  document.head.appendChild(style);
}

function createElement<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function iconButton(label: string, icon: string) {
  const button = createElement("button", "ymml-btn");
  button.type = "button";
  button.title = label;
  button.setAttribute("aria-label", label);
  button.innerHTML = icon;
  return button;
}

function formatOffset(offsetMs: number) {
  const seconds = (offsetMs / 1000).toFixed(1).replace(".", ",");
  return `${offsetMs > 0 ? "+" : ""}${seconds} с`;
}

export class LyricsPanel {
  private readonly root = createElement("div", "ymml-root");
  private readonly cover = createElement("img", "ymml-cover");
  private readonly title = createElement("div", "ymml-title");
  private readonly artist = createElement("div", "ymml-artist");
  private readonly offsetValue = createElement("span", "ymml-offset-value");
  private readonly scroll = createElement("div", "ymml-scroll");
  private readonly linesElement = createElement("div", "ymml-lines");
  private readonly state = createElement("div", "ymml-state");
  private readonly stateTitle = createElement("div", "ymml-state-title");
  private readonly stateHint = createElement("div", "ymml-state-hint");
  private readonly retryButton = createElement("button", "ymml-pill", "Искать снова");
  private readonly followButton = createElement("button", "ymml-follow");
  private readonly footNote = createElement("span");
  private readonly sourceLabel = createElement("span");
  private readonly anchorButton = createElement("button", "ymml-pill ymml-translate ymml-anchor", "Отметить строку");
  private readonly translateButton = createElement("button", "ymml-pill ymml-translate", "Перевести на русский");
  private readonly translationStatus = createElement("div", "ymml-translation-status");
  private readonly translationMessage = createElement("span");
  private readonly translationSource = createElement("a", "ymml-translation-source", "Перевод на Genius ↗");
  private translated = false;

  private readonly reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  private readonly resizeObserver: ResizeObserver;
  private readonly wave = new WaveLyricsLayout(this.root);

  private opened = false;
  private unbindWheel?: () => void;
  private mode: "none" | "synced" | "plain" = "none";
  private lines: LyricLine[] = [];
  private timeline: LyricsTimeline | null = null;
  private durationMs = 0;
  private trackId = "";
  private viewAnimation: Animation | null = null;
  private impactAnimation: Animation | null = null;
  private anchorMode = false;
  /** Время строк рассчитано примерно (у текста нет таймкодов) */
  private approximate = false;
  private lineElements: HTMLElement[] = [];
  private distances: number[] = [];
  private active = -2;

  private scrollCurrent = 0;
  private scrollApplied = 0;
  private scrollNative = 0;
  private nativeScrollDirty = true;
  private scrollResidual = 0;
  private firstTextLayout = 0;
  private nativeFollowTarget?: number;
  private followLayer?: { animation: Animation; from: number; to: number };
  private gapProgress = "";
  private scrollTarget = 0;
  private scrollRun?: ReturnType<typeof planFollowScroll>;
  private userScrollUntil = 0;
  private lastFrameAt = 0;
  private lastClockMs: number | null = null;
  private clockMedia: HTMLMediaElement | null = null;
  private mediaEvents = new AbortController();
  private rafId = 0;
  private timerId = 0;

  private palette: Palette = NEUTRAL_PALETTE;
  private headerKey = "";

  // Подсветка по словам
  private wordLines: Array<WordState[] | null> = [];
  private currentWord: WordState | null = null;
  private wordTime = -Infinity;
  private nextWordChange = -Infinity;

  // Мячик, который прыгает по словам
  private readonly ball = new WordBall((element, loud) => this.onBallLand(element, loud));
  private ballLines: Array<BallWord[] | null> = [];
  private ballSequence: BallWord[] = [];
  private restingBall: BallWord[] = [];
  private ballFont = 32;
  private ballViewport: BallViewport = { left: 0, top: 0, width: 0, height: 0 };
  private ballSpots = new Map<HTMLElement, BallSpot | null>();
  private ballMeasured: BallWord[] | null = null;

  // Картинки к словам
  private readonly stage = new SceneStage(SCENES);
  private cues: SceneCue[] = [];
  private cueIndex = 0;

  constructor(
    private readonly callbacks: PanelCallbacks,
    private settings: PanelSettings,
  ) {
    injectStyles();
    this.stage.onImpact = this.onImpact;
    this.build();
    this.applySettings();
    this.applyPalette();

    this.resizeObserver = new ResizeObserver(() => this.onScrollResize());
    window.addEventListener("resize", this.onWindowResize);
    document.addEventListener("keydown", this.onKeyDown);
    document.addEventListener("visibilitychange", this.onVisibilityChange);
  }

  private build() {
    const root = this.root;
    root.id = PANEL_ID;
    root.dataset.open = "false";
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-label", "Текст песни");
    root.inert = true;

    const background = createElement("div", "ymml-bg");
    const scrim = createElement("div", "ymml-scrim");
    background.setAttribute("aria-hidden", "true");
    scrim.setAttribute("aria-hidden", "true");

    // Шапка
    const head = createElement("div", "ymml-head");
    this.cover.alt = "";
    this.cover.decoding = "async";
    const meta = createElement("div", "ymml-meta");
    meta.append(this.title, this.artist);

    const tools = createElement("div", "ymml-tools");
    const offset = createElement("div", "ymml-offset yavibe-glass-button");
    offset.setAttribute("role", "group");
    offset.setAttribute("aria-label", "Сдвиг подсветки");
    const later = iconButton("Подсветка позже на 0,1 с", ICONS.minus);
    const earlier = iconButton("Подсветка раньше на 0,1 с", ICONS.plus);
    later.addEventListener("click", () => this.callbacks.onOffsetStep(-100));
    earlier.addEventListener("click", () => this.callbacks.onOffsetStep(100));
    offset.append(later, this.offsetValue, earlier);

    const close = iconButton("Закрыть текст", ICONS.close);
    close.classList.add("ymml-close", "yavibe-glass-button");
    close.addEventListener("click", () => this.callbacks.onClose());
    this.translateButton.type = "button";
    this.translateButton.hidden = true;
    this.translateButton.setAttribute("aria-pressed", "false");
    this.translateButton.addEventListener("click", () => this.callbacks.onTranslate?.());
    tools.append(this.translateButton, offset, close);
    head.append(this.cover, meta, tools);

    // Текст
    this.scroll.tabIndex = -1;
    this.scroll.append(this.linesElement);
    this.linesElement.addEventListener("click", this.onLineClick);
    this.scroll.addEventListener("scroll", () => {
      this.nativeScrollDirty = true;
      if (this.mode === "plain") this.kick();
    }, { passive: true });
    for (const eventName of ["wheel", "touchstart", "pointerdown"]) {
      this.scroll.addEventListener(eventName, this.markUserScroll, { passive: true });
    }

    // Сообщения и загрузка
    this.retryButton.type = "button";
    this.retryButton.addEventListener("click", () => this.callbacks.onRetry());
    this.state.setAttribute("role", "status");
    this.state.append(this.stateTitle, this.stateHint, this.retryButton);

    this.followButton.type = "button";
    this.followButton.innerHTML = `${ICONS.down}К текущей строке`;
    this.followButton.addEventListener("click", () => {
      this.userScrollUntil = 0;
      this.followButton.classList.remove("is-shown");
    });

    // Подвал
    const foot = createElement("div", "ymml-foot");
    this.anchorButton.type = "button";
    this.anchorButton.hidden = true;
    this.anchorButton.setAttribute("aria-pressed", "false");
    this.anchorButton.addEventListener("click", () => {
      this.anchorMode = !this.anchorMode;
      this.anchorButton.setAttribute("aria-pressed", String(this.anchorMode));
      this.root.toggleAttribute("data-anchor-mode", this.anchorMode);
      this.updateNote();
    });
    foot.append(this.sourceLabel, this.footNote, this.anchorButton);

    this.translationStatus.hidden = true;
    this.translationStatus.setAttribute("role", "status");
    this.translationSource.target = "_blank";
    this.translationSource.rel = "noopener noreferrer";
    this.translationSource.hidden = true;
    this.translationStatus.append(this.translationMessage, this.translationSource);
    root.append(
      background,
      scrim,
      this.stage.canvas,
      head,
      this.translationStatus,
      this.scroll,
      this.ball.canvas,
      this.state,
      this.followButton,
      foot,
    );
    document.body.appendChild(root);
  }

  // Настройки и оформление

  setSettings(settings: PanelSettings) {
    const previous = this.settings;
    this.settings = settings;
    this.applySettings();
    this.applyPalette();

    // Разметка слов и выбор картинок зависят от этих настроек: перестраиваем текущий текст
    if (
      this.mode === "synced" &&
      (previous.wordMode !== settings.wordMode ||
        previous.scenes !== settings.scenes ||
        previous.fxIntensity !== settings.fxIntensity)
    ) {
      if (this.timeline) this.showSynced(this.timeline, this.approximate);
      this.updateNote();
    }
    if (previous.offsetMs !== settings.offsetMs) {
      this.syncNow(true);
      this.kick();
    }
    if (previous.fxIntensity !== settings.fxIntensity || previous.size !== settings.size) this.layoutStage();
    if (previous.wordMode !== settings.wordMode) this.kick();
  }

  private applySettings() {
    this.root.dataset.size = this.settings.size;
    this.root.dataset.blur = String(this.settings.blur);
    this.root.dataset.fx = this.settings.fxIntensity;
    this.root.dataset.words = String(this.settings.wordMode);
    this.root.dataset.scenes = String(this.settings.scenes);
    this.offsetValue.textContent = formatOffset(this.settings.offsetMs);
    this.stage.power = this.settings.fxIntensity === "calm" ? 0.7 : this.settings.fxIntensity === "wild" ? 1.4 : 1;
    this.ball.power = this.settings.fxIntensity === "calm" ? 0.7 : this.settings.fxIntensity === "wild" ? 1.35 : 1;
    if (!this.settings.scenes) this.stage.clear();
    if (!this.settings.wordMode) this.ball.clear();
  }

  setPalette(palette: Palette) {
    this.palette = palette;
    this.applyPalette();
  }

  private applyPalette() {
    const palette = this.settings.coverColor ? this.palette : NEUTRAL_PALETTE;
    const style = this.root.style;
    style.setProperty("--ymml-base", palette.base);
    style.setProperty("--ymml-glow-a", palette.glowA);
    style.setProperty("--ymml-glow-b", palette.glowB);
    style.setProperty("--ymml-accent", palette.accent);
    this.ball.setColor(palette.accent);
  }

  setHeader(header: PanelHeader) {
    this.trackId = header.id;
    const key = `${header.title}|${header.artist}|${header.cover}`;
    if (key === this.headerKey) return;
    this.headerKey = key;
    this.title.textContent = header.title;
    this.artist.textContent = header.artist;
    this.title.title = header.title;
    this.cover.style.visibility = header.cover ? "visible" : "hidden";
    if (header.cover) this.cover.src = header.cover;

    if (this.opened) {
      const options = { duration: 260, easing: EASE_OUT };
      animate(this.cover,
        [
          { opacity: 0, transform: "scale(.88)" },
          { opacity: 1, transform: "none" },
        ],
        options,
      );
      for (const element of [this.title, this.artist]) {
        animate(element,
          [
            { opacity: 0, transform: "translateY(8px)" },
            { opacity: 1, transform: "none" },
          ],
          options,
        );
      }
    }
  }

  // Состояния

  setView(view: PanelView) {
    this.viewAnimation?.cancel();
    this.anchorMode = false;
    this.root.removeAttribute("data-anchor-mode");
    this.anchorButton.setAttribute("aria-pressed", "false");
        this.anchorButton.hidden = !(view.type === "plain" && view.canAnchor || view.type === "synced" && view.approximate);
    this.durationMs = view.type === "synced" ? view.durationMs ?? 0 : 0;
    this.translated = view.type === "synced" && !!view.translated;
    switch (view.type) {
      case "idle":
        this.showMessage("Ничего не играет", "Запустите трек, и здесь появится его текст", false, false);
        break;
      case "loading":
        this.showMessage("Подготавливаем текст…", "", false, true);
        break;
      case "message":
        this.showMessage(view.title, view.hint ?? "", !!view.retry, false);
        break;
      case "synced":
        this.setSource(view.source);
        this.showSynced(view.timeline ?? prepareTimeline(view.lines, this.durationMs, view.translated
          ? { alignment: "estimated" } : { estimatedLines: !!view.approximate }), !!view.approximate);
        this.updateNote();
        break;
      case "plain":
        this.setSource(view.source);
        this.showPlain(view.lines);
        this.root.dataset.sync = "unsynced";
        this.footNote.textContent = view.note ?? "Без синхронизации";
        break;
    }
    if (this.opened && this.mode !== "none" && !this.firstTextLayout) this.fadeText();
  }

  private fadeText() {
    this.viewAnimation = animate(this.scroll, [{ opacity: .24 }, { opacity: 1 }], { duration: 170, easing: EASE_OUT });
  }

  private cancelTextLayout() {
    if (!this.firstTextLayout) return;
    cancelAnimationFrame(this.firstTextLayout);
    this.firstTextLayout = 0;
    this.scroll.style.removeProperty("visibility");
  }

  setTranslationControl(state: {
    available: boolean;
    busy?: boolean;
    active?: boolean;
    message?: string;
    url?: string;
    sourceLabel?: string;
  }) {
    this.translateButton.hidden = !state.available;
    // Во время поиска повторное нажатие возвращает оригинал и отменяет показ результата.
    this.translateButton.textContent = state.busy
      ? "Ищем перевод… ×"
      : state.active
        ? "Оригинал"
        : "Перевести на русский";
    this.translateButton.setAttribute("aria-pressed", String(!!state.active));
    this.translateButton.setAttribute("aria-busy", String(!!state.busy));
    this.translationMessage.textContent = state.message ?? "";
    this.translationStatus.hidden = !state.message && !state.url;
    const url =
      state.url && /^https:\/\/(?:genius\.com\/|translate\.google\.com\/|www\.bing\.com\/translator)/.test(state.url)
        ? state.url
        : undefined;
    this.translationSource.textContent = state.sourceLabel ?? "Перевод на Genius ↗";
    this.translationSource.hidden = !url;
    if (url) this.translationSource.href = url;
    else this.translationSource.removeAttribute("href");
    this.root.dataset.translated = String(!!state.active);
  }

  private setSource(source: string | undefined) {
    this.sourceLabel.textContent = source ? `Источник: ${source}` : "";
  }

  /** Новое примерное время строк после того, как пользователь отметил строку. Разметка не перестраивается */
  retime(lines: LyricLine[]) {
    this.showSynced(prepareTimeline(lines, this.durationMs, { estimatedLines: true }), true);
    this.updateNote();
  }

  private showMessage(title: string, hint: string, retry: boolean, loading: boolean) {
    this.resetLines();
    this.stopLoop();
    this.mode = "none";
    this.timeline = null;
    this.root.dataset.sync = loading ? "loading" : "none";
    this.setSource(undefined);
    this.lines = [];
    this.ball.clear();
    this.footNote.textContent = "";
    this.followButton.classList.remove("is-shown");
    this.scroll.classList.add("is-hidden");

    this.stateTitle.textContent = title;
    this.stateTitle.hidden = !title;
    this.stateHint.textContent = hint;
    this.stateHint.hidden = !hint;
    this.retryButton.hidden = !retry;
    this.state.setAttribute("aria-busy", String(loading));
    this.state.classList.add("is-shown");
  }

  private resetLines() {
    this.cancelTextLayout();
    this.stopNativeFollow();
    this.approximate = false;
    this.root.dataset.approx = "false";
    this.linesElement.replaceChildren();
    this.lineElements = [];
    this.wordLines = [];
    this.ballLines = [];
    this.ballSequence = [];
    this.restingBall = [];
    this.ballSpots = new Map();
    this.wordTime = this.nextWordChange = -Infinity;
    this.gapProgress = "";
    this.ball.clear();
    this.cues = [];
    this.cueIndex = 0;
    this.lastClockMs = null;
    this.stage.clear();
    this.impactAnimation?.cancel();
    this.currentWord = null;
    this.distances = [];
    this.active = -2;
    this.scrollCurrent = 0;
    this.scrollTarget = 0;
    this.scrollRun = undefined;
    this.userScrollUntil = 0;
    this.applyScroll(0);
    this.state.classList.remove("is-shown");
    this.scroll.classList.remove("is-hidden");
  }

  private showSynced(timeline: LyricsTimeline, approximate = false) {
    this.resetLines();
    this.mode = "synced";
    this.timeline = timeline;
    const lines = this.lines = highlightLines(timeline);
    this.approximate = approximate;
    this.root.dataset.approx = String(approximate);
    this.root.dataset.sync = timeline.quality;
    const wordMode = this.settings.wordMode;
    const scenes = this.settings.scenes;

    const fragment = document.createDocumentFragment();
    lines.forEach((line, index) => {
      const element = createElement("p", "ymml-line");
      element.dataset.index = String(index);
      let words: WordState[] | null = null;
      let cues: SceneCue[] = [];
      const ballLine: BallWord[] = [];

      if (line.text === "") {
        element.classList.add("is-gap");
        element.setAttribute("aria-label", "Проигрыш");
        const dots = createElement("span", "ymml-dots");
        dots.setAttribute("aria-hidden", "true");
        dots.append(createElement("i"), createElement("i"), createElement("i"));
        element.append(dots);
      } else if (wordMode || scenes) {
        const timed = timeline.timing[index]!;
        const displayWordTiming = wordMode && timed.words.length > 0;
        const sceneTiming = timed.words.length ? timed.words
          : scenes ? timeLine(line, lines[index + 1]?.t ?? null).words : [];

        words = sceneTiming.map((timing) => ({ el: null, timing, state: 0 as const }));
        if (scenes) cues = this.pickCues(words);

        if (displayWordTiming) {
          element.dataset.wordTiming = timed.quality;
          element.setAttribute("aria-label", line.text);
          words.forEach((word, wordIndex) => {
            const { timing } = word;
            const span = createElement("span", "ymw", timing.text);
            span.dataset.w = String(wordIndex);
            span.dataset.t = timing.text;
            span.setAttribute("aria-hidden", "true");
            if (timing.adlib) span.classList.add("is-adlib");
            if (timing.end - timing.start >= LONG_WORD_MS) span.classList.add("is-long");
            const letters = timing.text.replace(/[^\p{L}]/gu, "");
            if (
              /!/.test(timing.text) ||
              (letters.length > 1 && letters === letters.toUpperCase() && letters !== letters.toLowerCase())
            ) {
              span.classList.add("is-loud");
            }
            const cue = cues.find((item) => item.word === word);
            if (cue) {
              span.classList.add("is-scene");
              span.style.setProperty("--glow", SCENES.get(cue.scene)?.glow ?? "#fff");
            }
            if (wordIndex > 0 && timing.spaceBefore !== false) element.append(" ");
            element.append(span);
            word.el = span;
            ballLine.push({
              el: span,
              start: timing.start,
              loud: span.classList.contains("is-loud"),
              glow: cue ? (SCENES.get(cue.scene)?.glow ?? null) : null,
            });
          });
        } else {
          element.textContent = line.text;
        }
      } else {
        element.textContent = line.text;
      }

      if (wordMode && line.text && !ballLine.length) {
        // A line onset is a contact in its own right; no invented syllable timestamps.
        ballLine.push({ el: element, start: line.t, loud: false, glow: null });
      }
      fragment.append(element);
      this.lineElements.push(element);
      this.wordLines.push(words);
      this.ballLines.push(ballLine.length ? ballLine : null);
      this.cues.push(...cues);
      this.distances.push(6);
    });
    this.linesElement.append(fragment);
    this.assignCueSlots();

    if (this.opened) {
      // Let the browser compute the new subtree once before reading word and
      // scroll geometry, instead of forcing style/layout in the insertion task.
      this.scroll.style.visibility = "hidden";
      this.firstTextLayout = requestAnimationFrame(() => {
        this.firstTextLayout = requestAnimationFrame(() => {
          this.firstTextLayout = 0;
          if (!this.opened) { this.scroll.style.removeProperty("visibility"); return; }
          this.updatePadding();
          this.layoutStage();
          this.syncNow(true);
          this.scroll.style.removeProperty("visibility");
          this.fadeText();
          this.kick();
        });
      });
    }
  }

  /** Каждой картинке - время до следующей, чтобы в быстром рэпе сцены успевали сыграть и не наслаивались */
  private assignCueSlots() {
    this.cues.sort((a, b) => a.time - b.time);
    this.cues.forEach((cue, index) => {
      const next = this.cues[index + 1];
      cue.slot = next ? Math.max(250, next.time - cue.time) : 4000;
    });
  }

  /** Какие слова строки получат картинку: самые уверенные совпадения, не ближе CUE_MIN_GAP_MS друг к другу */
  private pickCues(words: WordState[]): SceneCue[] {
    const limit = this.settings.fxIntensity === "calm" ? 1 : this.settings.fxIntensity === "wild" ? 5 : 3;
    const candidates: Array<{ word: WordState; match: SceneMatch }> = [];
    for (const word of words) {
      const match = matchScene(word.timing.text);
      if (match && SCENES.has(match.scene)) candidates.push({ word, match });
    }
    candidates.sort((a, b) => b.match.score - a.match.score || a.word.timing.start - b.word.timing.start);

    const chosen: SceneCue[] = [];
    for (const { word, match } of candidates) {
      if (chosen.length >= limit) break;
      if (
        chosen.some(
          (cue) => cue.scene === match.scene || Math.abs(cue.word.timing.start - word.timing.start) < CUE_MIN_GAP_MS,
        )
      )
        continue;
      chosen.push({
        time: word.timing.start - CUE_LEAD_MS,
        scene: match.scene,
        variant: match.variant,
        word,
        slot: 4000,
      });
    }
    return chosen.sort((a, b) => a.time - b.time);
  }

  private showPlain(lines: string[]) {
    this.resetLines();
    this.mode = "plain";
    this.timeline = null;

    const fragment = document.createDocumentFragment();
    for (const [index, line] of lines.entries()) {
      const element = createElement("p", "ymml-line is-plain", line);
      element.dataset.index = String(index);
      if (line === "") element.classList.add("is-blank");
      fragment.append(element);
      this.lineElements.push(element);
    }
    this.linesElement.append(fragment);

    if (this.opened) {
      this.updatePadding();
      this.layoutStage();
      this.kick();
    }
  }

  // Открытие и закрытие

  prepareClosedWave() { if (!this.opened) this.wave.prepareClosedWave(); }

  afterOpening(callback: () => void) { this.wave.afterOpening(callback); }

  isOpen() {
    return this.opened;
  }

  open() {
    if (this.opened) return;
    this.opened = true;

    this.refreshLayout();
    this.root.dataset.open = "true";
    this.root.inert = false;
    this.unbindWheel = bindDetentWheel(this.scroll);
    this.resizeObserver.observe(this.scroll);
    this.resizeObserver.observe(this.linesElement);

    if (this.mode !== "none") {
      this.updatePadding();
      this.layoutStage();
      this.syncNow(true);
      this.kick();
    }
  }

  close() {
    if (!this.opened) return;
    this.opened = false;
    this.cancelTextLayout();
    this.stopNativeFollow();

    this.root.dataset.open = "false";
    this.root.inert = true;
    this.unbindWheel?.();
    this.unbindWheel = undefined;
    this.resizeObserver.disconnect();
    this.stopLoop();
    this.bindMedia(null);
    this.wave.refresh(false);
    this.viewAnimation?.cancel();
    this.impactAnimation?.cancel();
    this.stage.clear();
    this.ball.clear();
  }

  destroy() {
    this.close();
    this.wave.destroy();
    window.removeEventListener("resize", this.onWindowResize);
    document.removeEventListener("keydown", this.onKeyDown);
    document.removeEventListener("visibilitychange", this.onVisibilityChange);
    this.root.remove();
  }

  /** Подгоняет панель под область контента: слева меню, снизу плеер */
  refreshLayout() {
    if (this.wave.refresh(this.opened)) return;
    const content = document.querySelector(CONTENT_SELECTOR)?.getBoundingClientRect();
    const player = document.querySelector(PLAYER_SELECTOR)?.getBoundingClientRect();
    const navbar = document.querySelector(NAVBAR_SELECTOR)?.getBoundingClientRect();

    const width = window.innerWidth;
    const height = window.innerHeight;
    const margin = 8;

    let left = navbar && navbar.width > 0 && navbar.right < width / 2 ? navbar.right : (content?.left ?? 0);
    let top = content && content.top > 0 && content.top < height / 2 ? content.top : 0;
    let right = content && content.right > width / 2 && content.right <= width ? width - content.right : 0;
    let bottom = player && player.top > height / 2 ? height - player.top : 80;

    left = Math.max(0, left) + margin;
    top += margin;
    right += margin;
    bottom += margin;

    const style = this.root.style;
    style.setProperty("--ymml-l", `${Math.round(left)}px`);
    style.setProperty("--ymml-t", `${Math.round(top)}px`);
    style.setProperty("--ymml-r", `${Math.round(right)}px`);
    style.setProperty("--ymml-b", `${Math.round(bottom)}px`);
    if (this.opened) this.layoutStage();
  }

  hasFocus() {
    return this.root.contains(document.activeElement);
  }

  // Прокрутка и подсветка

  private updatePadding() {
    const height = this.scroll.clientHeight;
    if (height === 0) return;
    const top = `${Math.round(height * ACTIVE_LINE_POSITION)}px`;
    const bottom = `${Math.round(height * (1 - ACTIVE_LINE_POSITION))}px`;
    if (this.linesElement.style.paddingTop !== top) this.linesElement.style.paddingTop = top;
    if (this.linesElement.style.paddingBottom !== bottom) this.linesElement.style.paddingBottom = bottom;
  }

  private onScrollResize() {
    if (this.firstTextLayout) return;
    this.updatePadding();
    this.layoutStage();
    this.readScrollPosition();
    this.scrollRun = undefined;
    if (this.mode === "synced") this.scrollTarget = this.computeTarget(this.active);
    this.kick();
  }

  /** Холст картинок на всю панель, сама картинка справа на уровне текущей строки */
  private layoutStage() {
    const width = this.root.clientWidth;
    const height = this.root.clientHeight;
    if (width === 0 || height === 0) return;

    const scrollTop = this.scroll.offsetTop;
    const scrollHeight = this.scroll.clientHeight || height * 0.7;
    const narrow = width < 720;
    const factor = this.settings.fxIntensity === "calm" ? 0.85 : this.settings.fxIntensity === "wild" ? 1.12 : 1;
    const side = this.root.hasAttribute("data-wave");
    const size = Math.min(scrollHeight * .74, width * (side ? .58 : narrow ? .42 : .32), 340) * factor;
    const y = scrollTop + scrollHeight * ACTIVE_LINE_POSITION + size * 0.08;

    const viewport = { left: this.scroll.offsetLeft, top: scrollTop,
      width: this.scroll.clientWidth, height: this.scroll.clientHeight };
    const sample = this.lineElements.find((line) => !line.classList.contains("is-gap")) ?? this.linesElement;
    const font = parseFloat(getComputedStyle(sample).fontSize) || this.ballFont;
    if (this.root.dataset.narrow !== String(narrow)) this.root.dataset.narrow = String(narrow);
    this.ball.setSize(width, height);
    this.ballSpots = new Map();
    this.ballMeasured = null;
    this.ballViewport = viewport;
    this.ballFont = font;
    this.stage.setLayout({
      width,
      height,
      x: width - size * 0.56 - 16,
      y: Math.max(scrollTop + size * 0.5, Math.min(height - size * 0.5 - 10, y)),
      size,
    });
  }

  /** Толчок текста от выстрела, взрыва или удара баса */
  private onImpact = (strength: number) => {
    if (this.settings.fxIntensity === "calm" || this.reducedMotion.matches || !this.opened) return;
    const shift = Math.min(9, 2.5 + strength * 4);
    this.impactAnimation?.cancel();
    this.impactAnimation = animate(this.linesElement,
      [
        { transform: "translate3d(0, 0, 0)" },
        { transform: `translate3d(${-shift * 0.7}px, ${shift * 0.35}px, 0)` },
        { transform: `translate3d(${shift * 0.35}px, ${-shift * 0.2}px, 0)` },
        { transform: "translate3d(0, 0, 0)" },
      ],
      { duration: 380, easing: "cubic-bezier(0.2, 0.7, 0.3, 1)" },
    );
  };

  /** Запуск картинок, время которых наступило с прошлого кадра */
  private seekCues(timeMs: number) {
    let low = 0, high = this.cues.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (this.cues[mid]!.time <= timeMs) low = mid + 1;
      else high = mid;
    }
    this.cueIndex = low;
    this.stage.clear();
    this.impactAnimation?.cancel();
  }

  private checkCues(timeMs: number, rate: number) {
    const render = this.settings.scenes && canAnimate();
    while (this.cueIndex < this.cues.length && this.cues[this.cueIndex]!.time <= timeMs) {
      const cue = this.cues[this.cueIndex++]!;
      if (render) this.stage.play(cue.scene, cue.variant, { slot: cue.slot / (1000 * rate) });
    }
  }

  private computeTarget(index: number) {
    if (index < 0) return 0;
    const element = this.lineElements[index];
    if (!element) return 0;

    const max = Math.max(0, this.scroll.scrollHeight - this.scroll.clientHeight);
    const target = element.offsetTop + element.offsetHeight / 2 - this.scroll.clientHeight * ACTIVE_LINE_POSITION;
    return Math.min(max, Math.max(0, target));
  }

  // ---------- Слова ----------

  private setWordState(word: WordState, state: 0 | 1 | 2) {
    if (word.state === state) return;
    word.state = state;
    const element = word.el;
    if (!element) return;
    const classes = element.classList;

    if (state === 0) {
      classes.remove("is-on", "is-done", "is-cur");
    } else if (state === 1) {
      classes.add("is-on");
      classes.remove("is-done");
    } else {
      classes.add("is-on", "is-done");
      classes.remove("is-cur");
    }
  }

  private enterWordLine(index: number, previous: number, timeMs: number) {
    this.wordTime = this.nextWordChange = -Infinity;
    if (previous >= 0 && previous !== index) {
      const old = this.wordLines[previous];
      // Уходя вперёд, строка остаётся спетой; при перемотке назад - сбрасывается
      if (old) for (const word of old) this.setWordState(word, index > previous ? 2 : 0);
    }
    this.currentWord?.el?.classList.remove("is-cur");
    this.currentWord = null;

    const words = index >= 0 ? this.wordLines[index] : null;
    if (!words) return;
    for (const word of words) {
      if (timeMs >= word.timing.end) this.setWordState(word, 2);
      else this.setWordState(word, 0);
    }
  }

  private updateWords(timeMs: number) {
    const words = this.active >= 0 ? this.wordLines[this.active] : null;
    if (!words || (timeMs >= this.wordTime && timeMs < this.nextWordChange)) return;
    this.wordTime = timeMs;
    this.nextWordChange = Infinity;

    let current: WordState | null = null;
    for (const word of words) {
      const { start, end } = word.timing;
      if (start > timeMs) this.nextWordChange = Math.min(this.nextWordChange, start);
      if (end > timeMs) this.nextWordChange = Math.min(this.nextWordChange, end);
      if (timeMs < start) {
        if (word.state !== 0) this.setWordState(word, 0);
        continue;
      }
      if (timeMs >= end) {
        if (word.state === 0) this.setWordState(word, 1);
        if (word.state !== 2) this.setWordState(word, 2);
        continue;
      }
      // Слово загорается целиком в момент, когда на него приземляется мячик
      if (word.state !== 1) this.setWordState(word, 1);
      current = word;
    }

    if (current !== this.currentWord) {
      this.currentWord?.el?.classList.remove("is-cur");
      current?.el?.classList.add("is-cur");
      this.currentWord = current;
    }
  }

  /** Мячик скачет по текущей строке; с прошлой строки и на следующую он перепрыгивает */
  private prepareBall() {
    const active = this.active;
    const sequence: BallWord[] = [];
    const gap = active < 0 || this.lines[active]?.text === "";
    const current = active >= 0 ? this.ballLines[active] : null;
    // Carry the same visual anchors through explicit instrumental rows. Do not jump
    // over a non-empty line whose timings are not sufficient for word animation.
    const neighbour = (step: -1 | 1) => {
      let index = active + step;
      while (this.lines[index]?.text === "") index += step;
      return this.ballLines[index]?.at(step < 0 ? -1 : 0);
    };
    const previous = neighbour(-1);
    const next = neighbour(1);
    if (current || gap) {
      if (previous && previous.start < (current?.[0]?.start ?? next?.start ?? Infinity)) sequence.push(previous);
      if (current) sequence.push(...current);
      if (next && (sequence.at(-1)?.start ?? -1) < next.start) sequence.push(next);
    }
    this.ballSequence = sequence;
  }

  /** Layout coordinates are unaffected by the word spring and by scrollTop. Read them
   * once per word, only after text, font, or viewport layout has changed. */
  private measureBall(sequence: BallWord[]) {
    if (this.ballMeasured === sequence) return;
    this.ballMeasured = sequence;
    for (const { el } of sequence) {
      if (this.ballSpots.has(el)) continue;
      let x = 0, y = 0;
      let node: HTMLElement | null = el;
      while (node && node !== this.scroll) {
        x += node.offsetLeft;
        y += node.offsetTop;
        node = node.offsetParent as HTMLElement | null;
      }
      let width = el.offsetWidth, height = el.offsetHeight;
      if (node && width && (height > this.ballFont * 1.8 || el.classList.contains("ymml-line"))) {
        const range = document.createRange();
        range.selectNodeContents(el);
        const fragment = range.getClientRects()[0];
        const box = el.getBoundingClientRect();
        if (fragment && box.width && box.height) {
          x += (fragment.left - box.left) * width / box.width;
          y += (fragment.top - box.top) * height / box.height;
          width *= fragment.width / box.width;
          height *= fragment.height / box.height;
        }
      }
      if (node && width && height) {
        this.ballSpots.set(el, { left: x + this.ballViewport.left, contact: y + height * .24, width });
      } else this.ballSpots.set(el, null);
    }
  }

  private canDrawBall() {
    return this.settings.wordMode && canAnimate() && !this.reducedMotion.matches && this.ballSequence.length > 0;
  }

  private restingSequence() {
    const active = this.lineElements[this.active];
    let element = active && !active.matches(".is-gap,.is-blank") ? active : undefined;
    if (!element && this.mode === "plain") {
      const top = this.scrollApplied + this.scroll.clientHeight * .11;
      element = this.lineElements.find(line => !line.classList.contains("is-blank") &&
        line.offsetTop + line.offsetHeight > top);
    }
    element ??= this.lineElements.find(line => !line.matches(".is-gap,.is-blank"));
    if (this.restingBall[0]?.el !== element) {
      this.restingBall = element ? [{ el: element, start: 0, loud: false, glow: null }] : [];
    }
    return this.restingBall;
  }

  private updateBall(timeMs: number | null, sequence: BallWord[], playing: boolean, now: number) {
    if (!this.settings.wordMode) {
      if (!this.ball.canvas.hidden) {
        this.ball.canvas.hidden = true;
        this.ball.clear();
      }
      return false;
    }
    const timed = timeMs !== null;
    if (!sequence.length) return false;
    if (this.ball.canvas.hidden) this.ball.canvas.hidden = false;
    this.ball.canvas.dataset.timing = timed ? "timed" : "resting";
    return this.ball.update(timed ? timeMs : 0, sequence, this.ballFont, this.ballViewport, this.ballSpots,
      this.scrollApplied, timed && playing, now);
  }

  /** Слово пружинит под мячиком, соседние слегка покачиваются вслед */
  private onBallLand(element: HTMLElement, loud: boolean) {
    if (!canAnimate()) return;
    const fx = this.settings.fxIntensity;
    const amount = (loud ? 1.2 : 1) * (fx === "calm" ? 0.6 : fx === "wild" ? 1.3 : 1);
    springWord(element, amount);
    for (const neighbour of [element.previousElementSibling, element.nextElementSibling]) {
      if (neighbour instanceof HTMLElement && neighbour.classList.contains("ymw"))
        springWord(neighbour, amount * 0.28, 45);
    }
  }

  private updateNote() {
    if (this.mode === "plain") {
      this.footNote.textContent = this.anchorMode ? "Нажмите на строку в момент её начала" : "Без синхронизации";
      return;
    }
    if (this.mode !== "synced" || !this.timeline) return;
    const timing = this.lines[this.active]?.text ? this.timeline.timing[this.active] : undefined;
    const quality = timing?.quality ?? this.timeline.quality;
    this.footNote.textContent = this.translated ? "Приблизительно по ритму оригинала"
      : this.approximate ? (timing?.words.length ? "Пословно · оценка по длительности · отметьте строку" : "Примерно по длительности · отметьте строку")
      : this.root.hasAttribute("data-clock-coarse") || quality === "line" ? "Построчно"
      : quality === "word" ? "Пословно · метки источника"
      : quality === "audio" ? "Пословно · по вокалу" : "Пословно · приблизительно";
  }

  private setActive(index: number, instant: boolean, timeMs = index >= 0 ? (this.lines[index]?.t ?? 0) : 0) {
    const previous = this.active;
    this.active = index;
    if (previous !== index) {
      this.gapProgress = "";
      this.enterWordLine(index, previous, timeMs);
      this.prepareBall();
      this.updateNote();
    }

    const updateDistance = (i: number) => {
      const distance = Math.min(6, index < 0 ? i + 1 : Math.abs(i - index));
      if (this.distances[i] !== distance) {
        this.distances[i] = distance;
        this.lineElements[i]!.style.setProperty("--ymml-d", String(distance));
      }
    };
    if (previous !== index) {
      for (const center of [previous, index]) {
        const from = Math.max(0, center - 5);
        const to = Math.min(this.lineElements.length - 1, Math.max(-1, center) + 5);
        for (let i = from; i <= to; i++) updateDistance(i);
      }
    }
    if (previous >= 0) this.lineElements[previous]?.classList.remove("is-active");
    if (index >= 0) this.lineElements[index]?.classList.add("is-active");

    this.scrollTarget = this.computeTarget(index);
    if (instant || this.reducedMotion.matches) {
      this.scrollCurrent = this.scrollTarget;
      this.scrollRun = undefined;
      this.applyScroll(this.scrollTarget);
    }
  }

  /** Сразу ставит подсветку по текущему времени, без плавной прокрутки */
  private syncNow(instant: boolean) {
    if (this.mode !== "synced") return;
    const playback = readLyricsClock(this.trackId);
    const timeMs = playback ? playback.position * 1000 + this.settings.offsetMs : 0;
    const index = playback ? findActiveLine(this.lines, timeMs) : -1;
    this.setActive(index, instant, timeMs);
    if (playback?.media) {
      this.wordTime = this.nextWordChange = -Infinity;
      this.updateWords(timeMs);
    }
    // Скачок времени: след мячика не тянется через весь текст, пропущенные слова не пружинят
    this.ball.reset();
    // Картинки запускаются только при обычном проигрывании, не при скачке времени
    this.lastClockMs = null;
    this.seekCues(timeMs);
  }

  private markUserScroll = () => {
    if (this.mode !== "synced") return;
    this.stopNativeFollow();
    this.userScrollUntil = performance.now() + USER_SCROLL_PAUSE_MS;
  };

  private onLineClick = (event: MouseEvent) => {
    const element = (event.target as HTMLElement).closest<HTMLElement>(".ymml-line");
    const index = Number(element?.dataset.index);
    if (this.mode === "plain" && this.anchorMode && element?.textContent?.trim()) {
      const clock = readLyricsClock(this.trackId);
      if (clock) this.callbacks.onAnchor?.(index, clock.position * 1000 + this.settings.offsetMs);
      return;
    }
    if (this.mode !== "synced") return;
    const line = this.lines[index];
    if (!line) return;

    // Текст без таймкодов: нажатая строка звучит сейчас, по ней пересчитывается время остальных
    if (this.approximate) {
      const playback = readLyricsClock(this.trackId);
      if (playback && line.text) this.callbacks.onAnchor?.(index - 1, playback.position * 1000 + this.settings.offsetMs);
      return;
    }

    // Нажатие на слово перематывает к этому слову, на строку - к началу строки
    const wordElement = (event.target as HTMLElement).closest<HTMLElement>(".ymw");
    const word = wordElement ? this.wordLines[index]?.[Number(wordElement.dataset.w)] : undefined;
    const targetMs = word ? word.timing.start : line.t;

    // Время плеера = время строки минус сдвиг подсветки
    const seconds = Math.max(0, (targetMs - this.settings.offsetMs) / 1000);
    if (seekLyrics(this.trackId, seconds)) {
      this.userScrollUntil = 0;
      this.lastClockMs = null;
      this.kick();
    }
  };

  /** Wake a paused panel for a real seek or resume, without waiting for the poll. */
  private bindMedia(media: HTMLMediaElement | null) {
    if (media === this.clockMedia) return;
    this.mediaEvents.abort();
    this.clockMedia = media;
    this.mediaEvents = new AbortController();
    if (!media) return;
    const signal = this.mediaEvents.signal;
    for (const event of ["seeking", "emptied", "loadedmetadata"]) {
      media.addEventListener(event, () => { this.lastClockMs = null; this.kick(); }, { signal });
    }
    for (const event of ["seeked", "playing", "pause", "ratechange"]) {
      media.addEventListener(event, () => this.kick(), { signal });
    }
  }

  // Главный цикл: пока панель открыта, следим за временем плеера

  private kick() {
    if (!this.opened || document.hidden || this.mode === "none") return;
    this.stopLoop();
    this.lastFrameAt = performance.now();
    this.rafId = requestAnimationFrame(this.frame);
  }

  private stopLoop() {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    if (this.timerId) clearTimeout(this.timerId);
    this.rafId = 0;
    this.timerId = 0;
  }

  private frame = () => {
    this.rafId = 0;
    this.timerId = 0;
    if (!this.opened || document.hidden || this.mode === "none" || this.firstTextLayout) return;

    const now = performance.now();
    if (this.mode === "plain") {
      this.bindMedia(null);
      this.scrollApplied = this.scroll.scrollTop;
      const resting = this.settings.wordMode ? this.restingSequence() : [];
      this.measureBall(resting);
      this.updateBall(null, resting, false, now);
      return;
    }
    const playback = readLyricsClock(this.trackId);
    this.bindMedia(playback?.media ?? null);
    const coarse = !!playback && !playback.media;
    if (coarse !== this.root.hasAttribute("data-clock-coarse")) {
      this.root.toggleAttribute("data-clock-coarse", coarse);
      this.updateNote();
    }
    let jump = false;
    let ballTime: number | null = null;

    if (playback) {
      const timeMs = playback.position * 1000 + this.settings.offsetMs;
      if (playback.media) ballTime = timeMs;
      jump = playback.seeking || isTimelineJump(this.lastClockMs, timeMs, now - this.lastFrameAt, playback.rate);
      this.lastClockMs = timeMs;
      const index = findActiveLine(this.lines, timeMs, this.active);
      if (index !== this.active || jump) this.setActive(index, jump, timeMs);
      if (jump) this.wordTime = this.nextWordChange = -Infinity;
      if (playback.media) this.updateWords(timeMs);
      if (jump) {
        this.ball.reset();
        this.seekCues(timeMs);
      } else if (playback.playing) {
        this.checkCues(timeMs, playback.rate);
      }

      // Прогресс проигрыша: точки загораются по мере приближения следующей строки
      const current = this.lines[index];
      if (current && current.text === "") {
        const nextStart = this.lines[index + 1]?.t ?? current.t + 5000;
        const progress = Math.min(1, Math.max(0, (timeMs - current.t) / Math.max(1, nextStart - current.t)));
        const value = progress.toFixed(3);
        if (value !== this.gapProgress) {
          this.gapProgress = value;
          this.lineElements[index]?.style.setProperty("--ymml-gp", value);
        }
      }
    } else this.lastClockMs = null;

    if (!canAnimate() && this.stage.isBusy()) this.stage.clear();
    this.stage.setPaused(!playback?.playing);
    const timed = ballTime !== null && this.canDrawBall();
    const sequence = !this.settings.wordMode ? [] : timed ? this.ballSequence : this.restingSequence();
    this.measureBall(sequence);
    const scrolling = this.stepScroll(now);
    const animating = this.updateBall(timed ? ballTime : null, sequence, !!playback?.playing && !jump, now) || scrolling;

    this.lastFrameAt = now;
    if ((playback && playback.playing) || animating) this.rafId = requestAnimationFrame(this.frame);
    else this.timerId = window.setTimeout(this.frame, 200);
  };

  private setScrollResidual(residual: number) {
    if (residual === this.scrollResidual) return;
    this.scrollResidual = residual;
    if (!residual) this.linesElement.style.removeProperty("translate");
    else this.linesElement.style.translate = "0 " + residual + "px";
  }

  private readScrollPosition() {
    this.setScrollResidual(0);
    this.nativeScrollDirty = false;
    this.scrollCurrent = this.scrollApplied = this.scrollNative = this.scroll.scrollTop;
  }

  private layerPosition() {
    const layer = this.followLayer;
    if (!layer) return null;
    const progress = layer.animation.effect?.getComputedTiming().progress ?? 0;
    return layer.from + (layer.to - layer.from) * progress;
  }

  private stopNativeFollow() {
    if (this.followLayer) {
      const position = this.layerPosition();
      const { animation } = this.followLayer;
      this.followLayer = undefined;
      animation.cancel();
      if (position !== null) this.scroll.scrollTo({ top: position, behavior: "instant" });
      this.readScrollPosition();
    }
    if (this.nativeFollowTarget === undefined) return;
    this.nativeFollowTarget = undefined;
    this.scroll.scrollTo({ top: this.scroll.scrollTop, behavior: "instant" });
    this.readScrollPosition();
  }

  private applyScroll(target: number) {
    this.stopNativeFollow();
    const next = Math.round(target);
    if (this.scrollNative !== next) {
      this.scrollNative = next;
      this.scroll.scrollTop = next;
    }
    // Chromium rounds native scrolling to physical pixels. Preserve fractional
    // displacement on the visible text without changing its native scroll extent.
    const residual = this.scrollRun ? Math.round((next - target) * 100) / 100 : 0;
    this.setScrollResidual(residual);
    this.scrollApplied = next - residual;
  }

  private composeFollow(from: number, target: number) {
    if (!canAnimate() || Math.abs(target - from) < 16 || Math.abs(target - from) > 250) return false;
    this.stopNativeFollow();
    this.scroll.scrollTo({ top: target, behavior: "instant" });
    const to = this.scroll.scrollTop;
    // Move the existing text surface rather than writing scrollTop each frame.
    // The native viewport owns the final address and manual scrolling still wins.
    const animation = animate(this.linesElement, [
      { translate: "0 " + (to - from) + "px" }, { translate: "0 0px" },
    ], { duration: 255, easing: "cubic-bezier(.27,.20,.27,1)", fill: "both", id: "yavibe-lyrics-follow" });
    if (!animation) {
      this.scroll.scrollTo({ top: from, behavior: "instant" });
      this.readScrollPosition();
      return false;
    }
    const layer = { animation, from, to };
    this.followLayer = layer;
    this.scrollNative = to;
    this.scrollCurrent = this.scrollApplied = from;
    const cleanup = () => {
      if (this.followLayer !== layer) return;
      this.followLayer = undefined;
      this.scrollCurrent = this.scrollApplied = this.scrollNative = to;
      animation.cancel();
    };
    void animation.finished.then(cleanup, cleanup);
    return true;
  }

  private stepScroll(now: number) {
    // Only read native scroll during user interaction; auto-follow owns its applied value.
    if (now < this.userScrollUntil) {
      this.readScrollPosition();
      this.scrollRun = undefined;
      this.followButton.classList.toggle("is-shown", Math.abs(this.scrollCurrent - this.scrollTarget) > 120);
      return false;
    }
    this.followButton.classList.remove("is-shown");

    if (!this.reducedMotion.matches && CSS.supports("scroll-behavior", "smooth")) {
      this.scrollRun = undefined;
      // Preserve the actual compositor position for the overlapping scene,
      // but never read layout on idle frames where the viewport hasn't moved.
      const target = Math.round(this.scrollTarget);
      if (this.followLayer) {
        const where = this.layerPosition() ?? this.scrollCurrent;
        if (this.followLayer.to === target) {
          this.scrollCurrent = this.scrollApplied = where;
          return true;
        }
        if (this.composeFollow(where, target)) return true;
        this.stopNativeFollow();
      }
      if (this.nativeScrollDirty) this.readScrollPosition();
      if (this.nativeFollowTarget === undefined && this.composeFollow(this.scrollCurrent, target)) return true;
      if (Math.abs(target - this.scrollCurrent) < 1) {
        this.nativeFollowTarget = undefined;
        return false;
      }
      if (this.nativeFollowTarget !== target) {
        this.nativeFollowTarget = target;
        // Keep the addressable viewport and its ball coordinates native; the
        // compositor owns intermediate scroll positions during follow motion.
        this.scroll.scrollTo({ top: target, behavior: "smooth" });
      }
      return true;
    }

    if (this.reducedMotion.matches || Math.abs(this.scrollTarget - this.scrollCurrent) < .4) {
      this.scrollRun = undefined;
      this.scrollCurrent = this.scrollTarget;
      this.applyScroll(this.scrollCurrent);
      return false;
    }
    let run = this.scrollRun;
    if (!run || run.to !== this.scrollTarget) {
      const previous = run ? sampleFollowScroll(run, now) : { position: this.scrollCurrent, velocity: 0 };
      run = this.scrollRun = planFollowScroll(previous.position, this.scrollTarget, now, previous.velocity);
    }
    const next = sampleFollowScroll(run, now);
    this.scrollCurrent = next.position;
    if (next.ended) this.scrollRun = undefined;
    this.applyScroll(next.position);
    return !next.ended;
  }

  // Глобальные обработчики

  private onWindowResize = () => {
    if (this.opened) this.refreshLayout();
  };

  private onVisibilityChange = () => {
    if (document.hidden) {
      this.stopLoop();
      this.stage.clear();
      this.ball.clear();
    }
    else if (this.opened) {
      this.syncNow(true);
      this.kick();
    }
  };

  private onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && this.opened && !event.defaultPrevented) this.callbacks.onClose();
  };
}
