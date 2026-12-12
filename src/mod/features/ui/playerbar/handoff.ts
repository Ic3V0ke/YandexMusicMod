import { ARTWORK_FLIGHT, EASE_OUT, animate, canAnimate, duration, subscribeMotion } from "../../app-animations/motion";
import { readPlaybackSnapshot } from "../../stats/playback";
import { ARTWORK, DESCRIPTION, PLAYER_BAR, TRACK_TITLE } from "./native";

const WAVE_COVER = "[data-yavibe-wave-artwork] > img";
const WAVE_NATIVE_COVER = '[data-test-id="VIBE_ALBUM_COVER"] img';
const WAVE_TITLE = '[data-yavibe-wave-track] .yavibe-wave-track-name > button';
type Part = { box: DOMRect; source: string };

function visible(box: DOMRect) {
  return box.width > 0 && box.height > 0 && box.bottom > 0 && box.top < innerHeight;
}

function sameArtwork(a: string, b: string) {
  const normalize = (source: string) => source.replace(/\/\d+x\d+[^/?]*(?:\?.*)?$/, "");
  return normalize(a) === normalize(b);
}

function cover(wave: boolean): Part | null {
  const images = wave
    ? document.querySelectorAll<HTMLImageElement>(`${WAVE_COVER}, ${WAVE_NATIVE_COVER}`)
    : document.querySelector(PLAYER_BAR)?.querySelectorAll<HTMLImageElement>(`:is(${ARTWORK}) > img:not([data-yavibe-player-cover-copy])`);
  if (!images) return null;
  for (const image of Array.from(images).reverse()) {
    if (!image.complete || !image.naturalWidth || !image.checkVisibility()) continue;
    const box = image.getBoundingClientRect();
    if (visible(box)) return { box, source: image.currentSrc || image.src };
  }
  return null;
}

function artworkSlot(wave: boolean) {
  return wave
    ? document.querySelector<HTMLElement>("[data-yavibe-wave-artwork]")
    : document.querySelector(PLAYER_BAR)?.querySelector<HTMLElement>(ARTWORK);
}

function title(wave: boolean) {
  return wave
    ? document.querySelector<HTMLElement>(WAVE_TITLE)
    : document.querySelector(PLAYER_BAR)?.querySelector<HTMLElement>(`${DESCRIPTION}`)?.querySelector<HTMLElement>(TRACK_TITLE);
}

/** Transfer the visible picture between views while the single native player keeps running. */
export function bindPlayerHandoff(signal: AbortSignal) {
  const navigation = (window as Window & { navigation?: EventTarget }).navigation;
  const observer = new MutationObserver(schedule);
  const arrival = new IntersectionObserver(schedule, { threshold: .6 });
  let pending: { wave: boolean; part: Part | null; label: string | undefined; trackId: string | null } | null = null;
  let layer: HTMLImageElement | null = null;
  let mark: HTMLElement | null = null;
  let motion: Animation | null = null;
  let titleMotion: Animation | null = null;
  let transportMotion: Animation | null = null;
  let frame = 0;
  let timer = 0;
  let observedSlot: HTMLElement | null = null;

  function stopWaiting() {
    observer.disconnect();
    arrival.disconnect();
    observedSlot = null;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    window.clearTimeout(timer);
    pending = null;
  }

  function stopFlight() {
    motion?.cancel();
    layer?.remove();
    mark?.removeAttribute("data-yavibe-player-flight-target");
    layer = mark = motion = null;
  }

  function cancel() {
    stopWaiting();
    stopFlight();
    titleMotion?.cancel();
    transportMotion?.cancel();
    titleMotion = null;
    transportMotion = null;
  }

  function schedule() {
    if (pending && !frame) frame = requestAnimationFrame(sync);
  }

  function sync() {
    frame = 0;
    if (!pending || (location.pathname === "/") !== pending.wave) return;
    if (!canAnimate()) {
      cancel();
      return;
    }
    const { part, wave, label, trackId } = pending;
    const slot = artworkSlot(wave);
    const box = slot?.getBoundingClientRect();
    if (part && (!box || !visible(box) || box.top + box.height * .6 > innerHeight)) {
      if (slot && slot !== observedSlot) {
        arrival.disconnect();
        arrival.observe(slot);
        observedSlot = slot;
      }
      return;
    }
    const currentTrack = readPlaybackSnapshot()?.trackId;
    const currentArt = cover(wave);
    const sameTrack = trackId && currentTrack && trackId === currentTrack;
    const matchingCover = currentArt && part && sameArtwork(part.source, currentArt.source);
    const incomingTitle = title(wave);
    if (incomingTitle && (!label || incomingTitle.textContent?.trim() === label)) {
      titleMotion = animate(incomingTitle, [{ opacity: .63, translate: "0 3px" }, { opacity: 1, translate: "0 0" }], {
        duration: duration(185), easing: EASE_OUT,
      });
    }
    const incomingControls = wave
      ? document.querySelector<HTMLElement>('[data-yavibe-wave-play]')
      : document.querySelector<HTMLElement>('[data-yavibe-playerbar] [data-yavibe-player-symbol]');
    transportMotion = animate(incomingControls, [{ opacity: .76 }, { opacity: 1 }], {
      duration: duration(145), easing: EASE_OUT,
    });
    stopWaiting();
    if (!part || !slot || !box || (!sameTrack && !matchingCover)) return;
    if (trackId && currentTrack && trackId !== currentTrack) return;
    const { x, y, width, height } = box;
    const initial = part.box;
    const copy = new Image();
    copy.alt = "";
    copy.setAttribute("aria-hidden", "true");
    copy.className = "yavibe-player-flight";
    copy.src = part.source;
    Object.assign(copy.style, { left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px` });
    layer = copy;
    document.body.append(copy);
    motion = animate(copy, [
      { transform: `translate(${initial.x - x}px,${initial.y - y}px) scale(${initial.width / width},${initial.height / height})`, borderRadius: wave ? "17%" : "9%" },
      { transform: "none", borderRadius: wave ? "9%" : "17%" },
    ], { duration: duration(335), easing: ARTWORK_FLIGHT, fill: "both" });
    if (!motion) {
      stopFlight();
      return;
    }
    // Hide only the artwork during the flight. Its native links and controls stay in place.
    mark = slot;
    mark.dataset.yavibePlayerFlightTarget = "";
    const started = motion;
    const clear = () => { if (motion === started) stopFlight(); };
    motion.onfinish = clear;
    motion.oncancel = clear;
  }

  navigation?.addEventListener("navigate", (event) => {
    const destination = (event as Event & { destination?: { url: string; sameDocument: boolean } }).destination;
    if (!destination?.sameDocument || destination.url === location.href) return;
    const target = new URL(destination.url);
    const fromWave = location.pathname === "/";
    const toWave = target.pathname === "/";
    // Restarts of a pending route keep its original picture, including rapid Back/Forward.
    if (pending && pending.wave === toWave && target.protocol === location.protocol && target.host === location.host) return;
    cancel();
    if (fromWave === toWave || target.protocol !== location.protocol || target.host !== location.host || !canAnimate()) return;
    pending = {
      wave: toWave,
      part: cover(fromWave),
      label: title(fromWave)?.textContent?.trim(),
      trackId: readPlaybackSnapshot()?.trackId ?? null,
    };
    observer.observe(document.body, { childList: true, subtree: true });
    timer = window.setTimeout(stopWaiting, 1800);
    schedule();
  }, { signal });
  navigation?.addEventListener("currententrychange", schedule, { signal });
  document.addEventListener("load", (event) => {
    if (pending && event.target instanceof HTMLImageElement) schedule();
  }, { capture: true, signal });
  window.addEventListener("resize", cancel, { signal });
  const unsubscribe = subscribeMotion(() => { if (!canAnimate()) cancel(); });
  signal.addEventListener("abort", () => { unsubscribe(); cancel(); }, { once: true });
}
