import { coverUrl } from "../stats/playback";
import { EASE_OUT, animate, canAnimate, duration } from "../app-animations/motion";

type Frame = HTMLCanvasElement | HTMLImageElement | HTMLDivElement;

function placeholder(): HTMLDivElement {
  const element = document.createElement("div");
  element.className = "yavibe-wave-art-fallback";
  return element;
}

async function load(url: string): Promise<HTMLImageElement | null> {
  const image = new Image();
  image.alt = "";
  image.decoding = "async";
  image.draggable = false;
  image.src = url;
  try {
    await image.decode();
    return image;
  } catch {
    return null;
  }
}

function paint(context: CanvasRenderingContext2D, frame: Frame, size: number, opacity: number) {
  if (frame instanceof HTMLDivElement) return;
  const w = frame instanceof HTMLImageElement ? frame.naturalWidth : frame.width;
  const h = frame instanceof HTMLImageElement ? frame.naturalHeight : frame.height;
  const side = Math.min(w, h);
  if (!side) return;
  context.globalAlpha = opacity;
  context.drawImage(frame, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size);
}

export function createWaveArtwork() {
  const element = document.createElement("div");
  element.dataset.yavibeWaveArtwork = "";
  element.setAttribute("aria-hidden", "true");
  let base: Frame = placeholder();
  let front: Frame | null = null;
  let fade: Animation | null = null;
  let revision = 0;
  let requested: string | null = null;
  element.append(base);

  function show(next: Frame) {
    if (front) {
      // Flatten the current crossfade into one bounded texture before retargeting it.
      const composite = document.createElement("canvas");
      const size = Math.max(168, Math.min(420, Math.round(element.clientWidth * (window.devicePixelRatio || 1))));
      composite.width = composite.height = size;
      const context = composite.getContext("2d");
      if (context) {
        paint(context, base, size, 1);
        paint(context, front, size, Number(getComputedStyle(front).opacity));
        base = composite;
      } else {
        base = front;
      }
      fade?.cancel();
    }
    if (!canAnimate()) {
      base = next;
      front = fade = null;
      element.replaceChildren(next);
      return;
    }
    front = next;
    element.replaceChildren(base, next);
    fade = animate(next, [{ opacity: 0 }, { opacity: 1 }], {
      duration: duration(345), easing: EASE_OUT,
    });
    const settle = () => {
      if (front !== next) return;
      base.remove();
      base = next;
      front = fade = null;
    };
    if (!fade) settle();
    else {
      fade.onfinish = settle;
      fade.oncancel = settle;
    }
  }

  async function update(uri: string | undefined) {
    const key = uri ?? "";
    if (requested === key) return;
    requested = key;
    const request = ++revision;
    const high = coverUrl(uri, 400);
    let image = high ? await load(high) : null;
    if (request !== revision) return;
    const low = coverUrl(uri, 200);
    if (!image && low && low !== high) image = await load(low);
    if (request !== revision) return;
    show(image ?? placeholder());
  }

  function dispose() {
    revision += 1;
    fade?.cancel();
    element.remove();
  }

  return { element, update, dispose };
}
