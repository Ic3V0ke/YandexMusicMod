// Панель текста песни: показывается поверх области контента, подсвечивает текущую строку и сама прокручивается

import panelStyles from "./lyrics.css?inline";
import wordStyles from "./words.css?inline";

import { springWord, WordBall, type BallWord } from "./ball";
import { findActiveLine, type LyricLine } from "./lrc";
import { NEUTRAL_PALETTE, type Palette } from "./palette";
import { getPlayback, seekTo } from "./playback";
import { timeLines, type WordTiming } from "./words";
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
const SCROLL_TIME_CONSTANT = 0.14;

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
      note?: string;
      source?: string;
      approximate?: boolean;
      translated?: boolean;
    }
  | { type: "plain"; lines: string[]; note?: string; source?: string }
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
  private readonly skeleton = createElement("div", "ymml-skeleton");
  private readonly retryButton = createElement("button", "ymml-pill", "Искать снова");
  private readonly followButton = createElement("button", "ymml-follow");
  private readonly footNote = createElement("span");
  private readonly sourceLabel = createElement("span");
  private readonly translateButton = createElement("button", "ymml-pill ymml-translate", "Перевести на русский");
  private readonly translationStatus = createElement("div", "ymml-translation-status");
  private readonly translationMessage = createElement("span");
  private readonly translationSource = createElement("a", "ymml-translation-source", "Перевод на Genius ↗");
  private translated = false;

  private readonly reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  private readonly resizeObserver: ResizeObserver;

  private opened = false;
  private mode: "none" | "synced" | "plain" = "none";
  private lines: LyricLine[] = [];
  /** Время строк рассчитано примерно (у текста нет таймкодов) */
  private approximate = false;
  private lineElements: HTMLElement[] = [];
  private distances: number[] = [];
  private active = -2;

  private scrollCurrent = 0;
  private scrollTarget = 0;
  private userScrollUntil = 0;
  private lastFrameAt = 0;
  private rafId = 0;
  private timerId = 0;

  private palette: Palette = NEUTRAL_PALETTE;
  private headerKey = "";

  // Подсветка по словам
  private wordLines: Array<WordState[] | null> = [];
  private currentWord: WordState | null = null;
  private exactWords = false;

  // Мячик, который прыгает по словам
  private readonly ball = new WordBall((element, loud) => this.onBallLand(element, loud));
  private ballLines: Array<BallWord[] | null> = [];
  private ballFont = 32;

  // Картинки к словам
  private readonly stage = new SceneStage(SCENES);
  private cues: SceneCue[][] = [];
  private lastCueTime = -1;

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
    const offset = createElement("div", "ymml-offset");
    offset.setAttribute("role", "group");
    offset.setAttribute("aria-label", "Сдвиг подсветки");
    const later = iconButton("Подсветка позже на 0,1 с", ICONS.minus);
    const earlier = iconButton("Подсветка раньше на 0,1 с", ICONS.plus);
    later.addEventListener("click", () => this.callbacks.onOffsetStep(-100));
    earlier.addEventListener("click", () => this.callbacks.onOffsetStep(100));
    offset.append(later, this.offsetValue, earlier);

    const close = iconButton("Закрыть текст", ICONS.close);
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
    for (const eventName of ["wheel", "touchstart", "pointerdown"]) {
      this.scroll.addEventListener(eventName, this.markUserScroll, { passive: true });
    }

    // Сообщения и загрузка
    for (let i = 0; i < 5; i++) this.skeleton.append(createElement("i"));
    this.retryButton.type = "button";
    this.retryButton.addEventListener("click", () => this.callbacks.onRetry());
    this.state.setAttribute("role", "status");
    this.state.append(this.skeleton, this.stateTitle, this.stateHint, this.retryButton);

    this.followButton.type = "button";
    this.followButton.innerHTML = `${ICONS.down}К текущей строке`;
    this.followButton.addEventListener("click", () => {
      this.userScrollUntil = 0;
      this.followButton.classList.remove("is-shown");
    });

    // Подвал
    const foot = createElement("div", "ymml-foot");
    foot.append(this.sourceLabel, this.footNote);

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
      this.showSynced(this.lines, this.approximate);
      this.updateNote();
    }
    if (previous.fxIntensity !== settings.fxIntensity || previous.size !== settings.size) this.layoutStage();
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
    const key = `${header.title}|${header.artist}|${header.cover}`;
    if (key === this.headerKey) return;
    this.headerKey = key;
    this.title.textContent = header.title;
    this.artist.textContent = header.artist;
    this.title.title = header.title;
    this.cover.style.visibility = header.cover ? "visible" : "hidden";
    if (header.cover) this.cover.src = header.cover;

    if (!this.reducedMotion.matches && this.opened) {
      const options = { duration: 420, easing: "cubic-bezier(.22,1,.36,1)" };
      this.cover.animate(
        [
          { opacity: 0, transform: "scale(.88)" },
          { opacity: 1, transform: "none" },
        ],
        options,
      );
      for (const element of [this.title, this.artist]) {
        element.animate(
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
    this.translated = view.type === "synced" && !!view.translated;
    switch (view.type) {
      case "idle":
        this.showMessage("Ничего не играет", "Запустите трек, и здесь появится его текст", false, false);
        break;
      case "loading":
        this.showMessage("", "", false, true);
        break;
      case "message":
        this.showMessage(view.title, view.hint ?? "", !!view.retry, false);
        break;
      case "synced":
        this.setSource(view.source);
        this.showSynced(view.lines, !!view.approximate);
        this.updateNote();
        break;
      case "plain":
        this.setSource(view.source);
        this.showPlain(view.lines);
        this.footNote.textContent = view.note ?? "";
        break;
    }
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
    if (this.mode !== "synced" || !this.approximate || lines.length !== this.lines.length) return;
    this.lines = lines;
    this.userScrollUntil = 0;
    this.syncNow(false);
  }

  private showMessage(title: string, hint: string, retry: boolean, loading: boolean) {
    this.mode = "none";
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
    this.skeleton.hidden = !loading;
    this.retryButton.hidden = !retry;
    this.state.setAttribute("aria-busy", String(loading));
    this.state.classList.add("is-shown");
  }

  private resetLines() {
    this.approximate = false;
    this.root.dataset.approx = "false";
    this.linesElement.replaceChildren();
    this.lineElements = [];
    this.wordLines = [];
    this.ballLines = [];
    this.ball.clear();
    this.cues = [];
    this.lastCueTime = -1;
    this.stage.clear();
    this.currentWord = null;
    this.distances = [];
    this.active = -2;
    this.scrollCurrent = 0;
    this.scrollTarget = 0;
    this.userScrollUntil = 0;
    this.scroll.scrollTop = 0;
    this.state.classList.remove("is-shown");
    this.scroll.classList.remove("is-hidden");
  }

  private showSynced(lines: LyricLine[], approximate = false) {
    this.resetLines();
    this.mode = "synced";
    this.lines = lines;
    this.approximate = approximate;
    this.root.dataset.approx = String(approximate);

    const durationMs = (getPlayback()?.duration ?? 0) * 1000;
    const timedLines = timeLines(lines, durationMs);
    this.exactWords = lines.every((line, index) => !line.text || timedLines[index]?.exact);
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
        const timed = timedLines[index]!;

        words = timed.words.map((timing) => ({ el: null, timing, state: 0 as const }));
        if (scenes) cues = this.pickCues(words);

        if (wordMode) {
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
            if (wordIndex > 0) element.append(" ");
            element.append(span);
            word.el = span;
            ballLine.push({
              el: span,
              start: timing.start,
              end: timing.end,
              loud: span.classList.contains("is-loud"),
              long: span.classList.contains("is-long"),
              glow: cue ? (SCENES.get(cue.scene)?.glow ?? null) : null,
            });
          });
        } else {
          element.textContent = line.text;
        }
      } else {
        element.textContent = line.text;
      }

      fragment.append(element);
      this.lineElements.push(element);
      this.wordLines.push(words);
      this.ballLines.push(ballLine.length ? ballLine : null);
      this.cues.push(cues);
      this.distances.push(6);
    });
    this.linesElement.append(fragment);
    this.assignCueSlots();

    this.updatePadding();
    this.layoutStage();
    this.syncNow(true);
    this.kick();
  }

  /** Каждой картинке - время до следующей, чтобы в быстром рэпе сцены успевали сыграть и не наслаивались */
  private assignCueSlots() {
    const all = this.cues.flat().sort((a, b) => a.time - b.time);
    all.forEach((cue, index) => {
      const next = all[index + 1];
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

    const fragment = document.createDocumentFragment();
    for (const line of lines) {
      const element = createElement("p", "ymml-line is-plain", line);
      if (line === "") element.classList.add("is-blank");
      fragment.append(element);
    }
    this.linesElement.append(fragment);

    this.updatePadding();
    this.kick();
  }

  // Открытие и закрытие

  isOpen() {
    return this.opened;
  }

  open() {
    if (this.opened) return;
    this.opened = true;

    this.refreshLayout();
    this.root.dataset.open = "true";
    this.root.inert = false;
    this.resizeObserver.observe(this.scroll);

    this.updatePadding();
    this.layoutStage();
    this.syncNow(true);
    this.kick();
  }

  close() {
    if (!this.opened) return;
    this.opened = false;

    this.root.dataset.open = "false";
    this.root.inert = true;
    this.resizeObserver.disconnect();
    this.stopLoop();
    this.stage.clear();
    this.ball.clear();
  }

  destroy() {
    this.close();
    window.removeEventListener("resize", this.onWindowResize);
    document.removeEventListener("keydown", this.onKeyDown);
    document.removeEventListener("visibilitychange", this.onVisibilityChange);
    this.root.remove();
  }

  /** Подгоняет панель под область контента: слева меню, снизу плеер */
  refreshLayout() {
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

  // Прокрутка и подсветка

  private updatePadding() {
    const height = this.scroll.clientHeight;
    if (height === 0) return;
    this.linesElement.style.paddingTop = `${Math.round(height * ACTIVE_LINE_POSITION)}px`;
    this.linesElement.style.paddingBottom = `${Math.round(height * (1 - ACTIVE_LINE_POSITION))}px`;
  }

  private onScrollResize() {
    this.updatePadding();
    this.layoutStage();
    if (this.mode === "synced") this.scrollTarget = this.computeTarget(this.active);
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
    const size = Math.max(150, Math.min(scrollHeight * 0.66, width * (narrow ? 0.42 : 0.32), 340)) * factor;
    const y = scrollTop + scrollHeight * ACTIVE_LINE_POSITION + size * 0.08;

    this.root.dataset.narrow = String(narrow);
    this.ball.setSize(width, height);
    const sample = this.lineElements.find((line) => !line.classList.contains("is-gap")) ?? this.linesElement;
    this.ballFont = parseFloat(getComputedStyle(sample).fontSize) || this.ballFont;
    this.stage.setLayout({
      width,
      height,
      x: width - size * 0.6 - 20,
      y: Math.max(scrollTop + size * 0.5, Math.min(height - size * 0.5 - 10, y)),
      size,
    });
  }

  /** Толчок текста от выстрела, взрыва или удара баса */
  private onImpact = (strength: number) => {
    if (this.settings.fxIntensity === "calm" || this.reducedMotion.matches || !this.opened) return;
    const shift = Math.min(9, 2.5 + strength * 4);
    this.linesElement.animate(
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
  private checkCues(timeMs: number, playing: boolean) {
    const previous = this.lastCueTime;
    this.lastCueTime = timeMs;
    if (!this.settings.scenes || this.reducedMotion.matches || !playing) return;
    // Перемотка: пропущенные картинки не показываем
    if (previous < 0 || timeMs < previous || timeMs - previous > 1500) return;

    for (const index of [this.active, this.active + 1]) {
      const cues = this.cues[index];
      if (!cues) continue;
      for (const cue of cues) {
        if (cue.time > previous && cue.time <= timeMs) this.playCue(cue);
      }
    }
  }

  private playCue(cue: SceneCue) {
    // Повтор той же картинки, пока она на экране, движок превращает в ещё один удар (выстрел, вспышку)
    this.stage.play(cue.scene, cue.variant, { slot: cue.slot / 1000 });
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
    if (!words) return;

    let current: WordState | null = null;
    for (const word of words) {
      const { start, end } = word.timing;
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
  private updateBall(timeMs: number, playing: boolean, now: number) {
    if (!this.settings.wordMode || this.reducedMotion.matches || this.mode !== "synced") return false;
    const active = this.active;
    const sequence: BallWord[] = [];
    for (let i = active - 1; i >= Math.max(0, active - 3); i--) {
      const line = this.ballLines[i];
      if (line) {
        sequence.push(line[line.length - 1]!);
        break;
      }
    }
    const current = active >= 0 ? this.ballLines[active] : null;
    if (current) sequence.push(...current);
    for (let i = Math.max(0, active + 1); i < Math.min(this.ballLines.length, active + 6); i++) {
      const line = this.ballLines[i];
      if (line) {
        sequence.push(line[0]!);
        break;
      }
    }
    const origin = this.root.getBoundingClientRect();
    const clip = this.scroll.getBoundingClientRect();
    return this.ball.update(timeMs, sequence, this.ballFont, clip, origin, playing, now);
  }

  /** Слово пружинит под мячиком, соседние слегка покачиваются вслед */
  private onBallLand(element: HTMLElement, loud: boolean) {
    if (this.reducedMotion.matches) return;
    const fx = this.settings.fxIntensity;
    const amount = (loud ? 1.2 : 1) * (fx === "calm" ? 0.6 : fx === "wild" ? 1.3 : 1);
    springWord(element, amount);
    for (const neighbour of [element.previousElementSibling, element.nextElementSibling]) {
      if (neighbour instanceof HTMLElement && neighbour.classList.contains("ymw"))
        springWord(neighbour, amount * 0.28, 45);
    }
  }

  private updateNote() {
    if (this.translated) {
      this.footNote.textContent = "Строки — по времени оригинала; движение по русским словам приблизительное";
    } else if (this.mode === "synced" && this.approximate) {
      this.footNote.textContent =
        "не идеальная разметка · время строк примерное. Нажмите на строку, которую сейчас поют, чтобы подстроить";
    } else if (this.mode === "synced") {
      this.footNote.textContent = this.exactWords ? "точная разметка" : "не идеальная разметка";
    }
  }

  private setActive(index: number, instant: boolean, timeMs = index >= 0 ? (this.lines[index]?.t ?? 0) : 0) {
    const previous = this.active;
    this.active = index;
    if (previous !== index) this.enterWordLine(index, previous, timeMs);

    for (let i = 0; i < this.lineElements.length; i++) {
      const distance = Math.min(6, index < 0 ? i + 1 : Math.abs(i - index));
      if (this.distances[i] !== distance) {
        this.distances[i] = distance;
        this.lineElements[i]!.style.setProperty("--ymml-d", String(distance));
      }
    }
    if (previous >= 0) this.lineElements[previous]?.classList.remove("is-active");
    if (index >= 0) this.lineElements[index]?.classList.add("is-active");

    this.scrollTarget = this.computeTarget(index);
    if (instant || this.reducedMotion.matches) {
      this.scrollCurrent = this.scrollTarget;
      this.scroll.scrollTop = this.scrollTarget;
    }
  }

  /** Сразу ставит подсветку по текущему времени, без плавной прокрутки */
  private syncNow(instant: boolean) {
    if (this.mode !== "synced") return;
    const playback = getPlayback();
    const timeMs = playback ? playback.position * 1000 + this.settings.offsetMs : 0;
    const index = playback ? findActiveLine(this.lines, timeMs) : -1;
    this.setActive(index, instant, timeMs);
    if (playback) this.updateWords(timeMs);
    // Скачок времени: след мячика не тянется через весь текст, пропущенные слова не пружинят
    this.ball.reset();
    // Картинки запускаются только при обычном проигрывании, не при скачке времени
    this.lastCueTime = -1;
  }

  private markUserScroll = () => {
    if (this.mode !== "synced") return;
    this.userScrollUntil = performance.now() + USER_SCROLL_PAUSE_MS;
  };

  private onLineClick = (event: MouseEvent) => {
    if (this.mode !== "synced") return;
    const element = (event.target as HTMLElement).closest<HTMLElement>(".ymml-line");
    const index = Number(element?.dataset.index);
    const line = this.lines[index];
    if (!line) return;

    // Текст без таймкодов: нажатая строка звучит сейчас, по ней пересчитывается время остальных
    if (this.approximate) {
      const playback = getPlayback();
      if (playback && line.text) this.callbacks.onAnchor?.(index, playback.position * 1000 + this.settings.offsetMs);
      return;
    }

    // Нажатие на слово перематывает к этому слову, на строку - к началу строки
    const wordElement = (event.target as HTMLElement).closest<HTMLElement>(".ymw");
    const word = wordElement ? this.wordLines[index]?.[Number(wordElement.dataset.w)] : undefined;
    const targetMs = word ? word.timing.start : line.t;

    // Время плеера = время строки минус сдвиг подсветки
    const seconds = Math.max(0, (targetMs - this.settings.offsetMs) / 1000) + 0.02;
    if (seekTo(seconds)) {
      this.userScrollUntil = 0;
      this.setActive(index, false, targetMs + 20);
      this.updateWords(targetMs + 20);
      this.lastCueTime = -1;
    }
  };

  // Главный цикл: пока панель открыта, следим за временем плеера

  private kick() {
    if (!this.opened || document.hidden || this.mode !== "synced") return;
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
    if (!this.opened || document.hidden || this.mode !== "synced") return;

    const now = performance.now();
    const playback = getPlayback();
    let ballTime = -1;

    if (playback) {
      const timeMs = playback.position * 1000 + this.settings.offsetMs;
      ballTime = timeMs;
      const index = findActiveLine(this.lines, timeMs, this.active);
      if (index !== this.active) this.setActive(index, false, timeMs);
      this.updateWords(timeMs);
      this.checkCues(timeMs, playback.playing);

      // Прогресс проигрыша: точки загораются по мере приближения следующей строки
      const current = this.lines[index];
      if (current && current.text === "") {
        const nextStart = this.lines[index + 1]?.t ?? current.t + 5000;
        const progress = Math.min(1, Math.max(0, (timeMs - current.t) / Math.max(1, nextStart - current.t)));
        this.lineElements[index]?.style.setProperty("--ymml-gp", progress.toFixed(3));
      }
    }

    let animating = this.stepScroll(now);
    // Мячик меряет слова после прокрутки, чтобы не отставать от текста на кадр
    if (ballTime >= 0 && this.updateBall(ballTime, !!playback?.playing, now)) animating = true;

    this.lastFrameAt = now;
    if ((playback && playback.playing) || animating) this.rafId = requestAnimationFrame(this.frame);
    else this.timerId = window.setTimeout(this.frame, 200);
  };

  private stepScroll(now: number) {
    const userScrolling = now < this.userScrollUntil;
    const offTarget = Math.abs(this.scroll.scrollTop - this.scrollTarget) > 120;
    this.followButton.classList.toggle("is-shown", userScrolling && offTarget);

    // Пока пользователь листает сам, не мешаем
    if (userScrolling) {
      this.scrollCurrent = this.scroll.scrollTop;
      return false;
    }

    const diff = this.scrollTarget - this.scrollCurrent;
    if (Math.abs(diff) < 0.4) {
      if (this.scrollCurrent !== this.scrollTarget) {
        this.scrollCurrent = this.scrollTarget;
        this.scroll.scrollTop = this.scrollTarget;
      }
      return false;
    }

    const delta = Math.min(0.05, Math.max(0.001, (now - this.lastFrameAt) / 1000));
    const factor = this.reducedMotion.matches ? 1 : 1 - Math.exp(-delta / SCROLL_TIME_CONSTANT);
    this.scrollCurrent += diff * factor;
    this.scroll.scrollTop = this.scrollCurrent;
    return true;
  }

  // Глобальные обработчики

  private onWindowResize = () => {
    if (this.opened) this.refreshLayout();
  };

  private onVisibilityChange = () => {
    if (document.hidden) this.stopLoop();
    else if (this.opened) {
      this.syncNow(true);
      this.kick();
    }
  };

  private onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && this.opened && !event.defaultPrevented) this.callbacks.onClose();
  };
}
