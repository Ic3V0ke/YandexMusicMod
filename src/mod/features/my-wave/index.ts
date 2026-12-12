import { getSonata } from "../stats/playback";
import { readWaveLyricsShift } from "../lyrics/wave-shift";
import { createGlassHighlight } from "../ui/glass/highlight";
import { createWaveArtwork } from "./artwork";
import { createWavePlayerControls } from "./player-controls";
import { createWaveTrack, readWaveTrack } from "./track";
import "./my-wave.css";
import { createVibesPanel } from "./vibes-panel";

const META = '[data-test-id="VIBE_META"]';
const ROOT = '[class*="VibePage_root__"]';
const PLAYER = '[data-test-id="VIBE_PLAYERBAR"]';
const PLAY = 'button:is([data-test-id="PLAY_BUTTON"], [data-test-id="PAUSE_BUTTON"])';
const WHEEL = ':is([data-test-id="WHEEL_DESKTOP"], [data-test-id="WHEEL_MOBILE"])';
const WORDS = '[class*="VibePage_words__"]';
const SVG = "http://www.w3.org/2000/svg";

function updatePromotion(words: HTMLElement) {
  const action = words.querySelector<HTMLAnchorElement>('a[data-test-id="WORDS_CARD_ACTION"]');
  const label = action?.textContent?.trim().replace(/\s+/g, " ") ?? "";
  const ticketLink = action?.hostname === "afisha.yandex.ru";
  const promoAction = /^(смотреть билеты|купить билеты?|задонатить|отправить донат)$/iu.test(label);
  const message = words.querySelector('[data-test-id="WORDS_CARD_TEXT"]')?.textContent ?? "";
  const releasePromo = Boolean(action) && /(?:слушайте|послушайте)\s+(?:в числе первых\s+)?(?:новый\s+)?(?:релиз|альбом|сингл)/iu.test(message);
  words.toggleAttribute("data-yavibe-wave-promo", ticketLink || promoAction || releasePromo);
}

function svgIcon(): SVGSVGElement {
  const icon = document.createElementNS(SVG, "svg");
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("aria-hidden", "true");
  icon.classList.add("yavibe-wave-play-icon");
  const play = document.createElementNS(SVG, "path");
  // Place the centroid of the filled triangle at the center of the viewBox.
  play.setAttribute("d", "M7.473 5.2c0-1 .9-1.6 1.8-1.1l10.1 6.8a1.3 1.3 0 0 1 0 2.2l-10.1 6.8c-.9.5-1.8-.1-1.8-1.1Z");
  play.classList.add("yavibe-wave-icon-play");
  const pause = document.createElementNS(SVG, "path");
  pause.setAttribute("d", "M7.5 4.5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h2a1 1 0 0 0 1-1v-13a1 1 0 0 0-1-1Zm7 0a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h2a1 1 0 0 0 1-1v-13a1 1 0 0 0-1-1Z");
  pause.classList.add("yavibe-wave-icon-pause");
  icon.append(play, pause);
  return icon;
}

function setLayoutSize(root: HTMLElement, artwork: HTMLElement) {
  const viewport = root.closest<HTMLElement>('[class*="Content_root__"]');
  if (!viewport) return;
  const bounds = viewport.getBoundingClientRect();
  const content = root.getBoundingClientRect();
  if (!bounds.width || !content.width) return;
  const mobileRail = document.querySelector<HTMLElement>('[data-yavibe-sidebar="mobile"] [data-yavibe-sidebar-navigation]');
  const bottom = Math.min(document.documentElement.clientHeight, bounds.bottom, mobileRail?.getBoundingClientRect().top ?? Infinity);
  const viewportWidth = viewport.offsetWidth;
  const scale = viewportWidth ? bounds.width / viewportWidth : 1;
  const height = Math.max(0, Math.round((bottom - content.top) / scale));
  const setSize = (property: string, value: string) => {
    if (root.style.getPropertyValue(property) !== value) root.style.setProperty(property, value);
  };
  if (height) setSize("--yavibe-wave-height", `${height}px`);
  // Match the unused space on either side of the window in the player grid.
  const imbalance = (content.left + content.right - document.documentElement.clientWidth) / scale;
  setSize("--yavibe-wave-grid-start", `${Math.max(0, -imbalance).toFixed(2)}px`);
  setSize("--yavibe-wave-grid-end", `${Math.max(0, imbalance).toFixed(2)}px`);
  const cover = artwork.getBoundingClientRect();
  const lyricsShift = readWaveLyricsShift(root);
  if (cover.width) setSize("--yavibe-wave-glow-x", `${((cover.left + cover.width / 2 - content.left) / scale - lyricsShift).toFixed(2)}px`);
  if (cover.height) setSize("--yavibe-wave-glow-center", `${((cover.top + cover.height / 2 - content.top) / scale).toFixed(2)}px`);
}

function mount(root: HTMLElement, meta: HTMLElement, initialPlayer: HTMLElement, requestSync: () => void) {
  const artwork = createWaveArtwork();
  const track = createWaveTrack();
  const controls = createWavePlayerControls(requestSync);
  const highlight = createGlassHighlight();
  const heading = document.createElement("h1");
  heading.className = "yavibe-wave-heading";
  heading.textContent = "Моя волна";
  const recommendations = document.createElement("button");
  recommendations.type = "button";
  recommendations.className = "yavibe-wave-vibes yavibe-glass-button";
  recommendations.textContent = "Вайбы";
  recommendations.setAttribute("aria-controls", "yavibe-wave-recommendations");
  recommendations.setAttribute("aria-expanded", "false");
  const lens = document.createElement("span");
  lens.className = "yavibe-wave-play-lens yavibe-glass-active-indicator";
  lens.setAttribute("aria-hidden", "true");
  lens.dataset.visible = "";
  const playIcon = svgIcon();
  const events = new AbortController();
  let words: HTMLElement | null = null;
  const wordsObserver = new MutationObserver(() => {
    if (words) updatePromotion(words);
  });
  let wheel: HTMLElement | null = null;
  let button: HTMLElement | null = null;
  let unwatch: (() => void) | null = null;
  let wheelId = "";
  let open = false;
  let focusFrame = 0;
  let controlsFrame = 0;
  let sizeFrame = 0;
  let controlsPlayer = initialPlayer;
  const vibesPanel = createVibesPanel(root, recommendations, () => setOpen(false, true));

  function setOpen(value: boolean, returnFocus = false) {
    if (value) vibesPanel.preparePosition();
    if (focusFrame) cancelAnimationFrame(focusFrame);
    focusFrame = 0;
    open = value;
    root.toggleAttribute("data-yavibe-wave-vibes-open", open);
    recommendations.setAttribute("aria-expanded", String(open));
    if (wheel) wheel.inert = !open;
    vibesPanel.show(open);
    if (returnFocus) recommendations.focus({ preventScroll: true });
  }

  function releaseWheel() {
    if (!wheel) return;
    vibesPanel.bind(null);
    wheel.inert = false;
    wheel.id = wheelId;
    wheel.removeAttribute("data-yavibe-wave-wheel");
  }

  recommendations.addEventListener("click", (event) => {
    setOpen(!open);
    if (open && event.detail === 0) {
      focusFrame = requestAnimationFrame(() => {
        focusFrame = requestAnimationFrame(() => {
          focusFrame = 0;
          if (open) wheel?.querySelector<HTMLElement>('.swiper-slide-active :is(a[href], button:not(:disabled))')?.focus({ preventScroll: true });
        });
      });
    }
  }, { signal: events.signal });
  document.addEventListener("keydown", (event) => {
    if (!open || event.key !== "Escape") return;
    setOpen(false, true);
    event.stopPropagation();
  }, { capture: true, signal: events.signal });
  document.addEventListener("pointerdown", (event) => {
    if (!open || !(event.target instanceof Node)) return;
    if (!wheel?.contains(event.target) && !recommendations.contains(event.target)) setOpen(false);
  }, { passive: true, signal: events.signal });
  root.addEventListener("pointermove", (event) => {
    highlight.move(event.target instanceof Node && button?.contains(event.target) ? lens : null, event);
  }, { passive: true, signal: events.signal });
  root.addEventListener("pointerleave", highlight.clear, { signal: events.signal });
  root.dataset.yavibeWaveLayout = "";
  root.classList.add("yavibe-glass-theme");
  function resize(alignControls = false) {
    if (alignControls) controls.invalidate();
    if (sizeFrame) return;
    sizeFrame = requestAnimationFrame(() => {
      sizeFrame = 0;
      setLayoutSize(root, artwork.element);
    });
  }
  const size = new ResizeObserver(() => resize(true));
  const viewport = root.closest('[class*="Content_root__"]');
  if (viewport) size.observe(viewport);
  size.observe(root);
  size.observe(artwork.element);
  setLayoutSize(root, artwork.element);
  window.addEventListener("resize", () => resize(true), { signal: events.signal });

  function sync(player = initialPlayer) {
    const nextWords = root.querySelector<HTMLElement>(WORDS);
    if (words !== nextWords) {
      wordsObserver.disconnect();
      words = nextWords;
      if (words) {
        updatePromotion(words);
        wordsObserver.observe(words, { subtree: true, childList: true, characterData: true, attributeFilter: ["href"] });
      }
    }

    const nextWheel = root.querySelector<HTMLElement>(WHEEL);
    if (nextWheel !== wheel) {
      releaseWheel();
      wheel = nextWheel;
      if (wheel) {
        wheelId = wheel.id;
        wheel.id = "yavibe-wave-recommendations";
        wheel.dataset.yavibeWaveWheel = "";
        wheel.inert = !open;
        vibesPanel.bind(wheel, open);
      }
    }
    recommendations.hidden = !wheel;
    if (!meta.contains(heading)) meta.prepend(heading);
    if (!meta.contains(recommendations)) meta.append(recommendations);
    if (artwork.element.parentElement !== player) player.prepend(artwork.element, track.element);
    resize();

    const nextButton = player.querySelector<HTMLElement>(PLAY);
    if (nextButton !== button) {
      button?.removeAttribute("data-yavibe-wave-play");
      button = nextButton;
    }
    if (button) {
      button.toggleAttribute("data-yavibe-wave-play", true);
      if (lens.parentElement !== button) button.append(lens, playIcon);
    }
    controlsPlayer = player;
    if (!controlsFrame) {
      controlsFrame = requestAnimationFrame(() => {
        controlsFrame = 0;
        if (controlsPlayer.isConnected) controls.sync(controlsPlayer);
      });
    }

    const song = readWaveTrack();
    const mark = player.querySelector('[class*="VibePlayerbarTimecodeContent_explicitMarkContainer"]');
    track.update(song, mark?.querySelector("svg") ? mark : null);
    void artwork.update(song?.coverUri ?? song?.ogImage);
    if (!unwatch) {
      const current = getSonata()?.state?.queueState?.currentEntity;
      if (typeof current?.onChange === "function") unwatch = current.onChange(requestSync);
    }
  }

  function dispose() {
    events.abort();
    if (focusFrame) cancelAnimationFrame(focusFrame);
    if (controlsFrame) cancelAnimationFrame(controlsFrame);
    if (sizeFrame) cancelAnimationFrame(sizeFrame);
    size.disconnect();
    wordsObserver.disconnect();
    words?.removeAttribute("data-yavibe-wave-promo");
    unwatch?.();
    releaseWheel();
    highlight.clear();
    controls.dispose();
    artwork.dispose();
    track.element.remove();
    heading.remove();
    recommendations.remove();
    lens.remove();
    playIcon.remove();
    button?.removeAttribute("data-yavibe-wave-play");
    root.classList.remove("yavibe-glass-theme");
    delete root.dataset.yavibeWaveLayout;
    delete root.dataset.yavibeWaveVibesOpen;
    root.style.removeProperty("--yavibe-wave-height");
    root.style.removeProperty("--yavibe-wave-grid-start");
    root.style.removeProperty("--yavibe-wave-grid-end");
    root.style.removeProperty("--yavibe-wave-glow-x");
    root.style.removeProperty("--yavibe-wave-glow-center");
  }

  return { sync, dispose };
}

export function startMyWave() {
  let currentMeta: HTMLElement | null = null;
  let page: ReturnType<typeof mount> | null = null;
  let frame = 0;
  const observer = new MutationObserver((records) => {
    // Rendering an already attached Lyrics panel cannot replace native Wave controls.
    if (records.some(({ target }) => !(target instanceof Element && target.closest(".ymml-root")))) schedule();
  });

  function schedule() {
    if (!frame) frame = requestAnimationFrame(sync);
  }

  function sync() {
    frame = 0;
    const meta = document.querySelector<HTMLElement>(META);
    const root = meta?.closest<HTMLElement>(ROOT);
    const player = meta?.querySelector<HTMLElement>(PLAYER);
    if (meta !== currentMeta || (!page && root && player)) {
      page?.dispose();
      page = null;
      currentMeta = meta;
      observer.disconnect();
      if (root) {
        observer.observe(root, { subtree: true, childList: true });
        for (let ancestor = root.parentElement; ancestor; ancestor = ancestor.parentElement) {
          observer.observe(ancestor, { childList: true });
        }
      } else {
        observer.observe(document.body, { subtree: true, childList: true });
      }
      if (root && meta && player) page = mount(root, meta, player, schedule);
    }
    if (page && player) page.sync(player);
  }

  observer.observe(document.body, { subtree: true, childList: true });
  const navigation = (window as Window & { navigation?: EventTarget }).navigation;
  navigation?.addEventListener("currententrychange", schedule);
  window.addEventListener("resize", schedule);
  sync();
}
