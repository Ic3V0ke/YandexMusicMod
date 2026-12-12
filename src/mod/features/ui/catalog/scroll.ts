import { canAnimate, subscribeMotion } from "../../app-animations/motion";

const scrollKeys = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);
const nativeControls = 'select, textarea, input, [role="slider"], [role="menu"], [contenteditable="true"]';

function detentPixels(event: WheelEvent, scroller: HTMLElement): number {
  if (!event.deltaY || event.deltaX || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return 0;
  if (event.target instanceof Element && event.target.closest(nativeControls)) return 0;

  if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) {
    const line = parseFloat(getComputedStyle(scroller).lineHeight) || 16;
    return line * event.deltaY;
  }
  if (event.deltaMode !== WheelEvent.DOM_DELTA_PIXEL) return 0;

  const amount = Math.abs(event.deltaY);
  return amount >= 100 && (amount % 100 === 0 || amount % 120 === 0) ? event.deltaY : 0;
}

/** Use Chromium's compositor scrolling for discrete mouse-wheel steps. Trackpad, keyboard and drag stay native. */
export function bindDetentWheel(scroller: HTMLElement): () => void {
  const listeners = new AbortController();
  const { signal } = listeners;
  let destination: number | null = null;
  let limit = 0;
  let direction = 0;
  let frame = 0;
  let lastWheel = -Infinity;

  function interrupt() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    if (destination === null) return;
    destination = null;
    scroller.scrollTo({ top: scroller.scrollTop, behavior: "instant" });
  }

  function move() {
    frame = 0;
    if (destination !== null) scroller.scrollTo({ top: destination, behavior: "smooth" });
  }

  function wheel(event: WheelEvent) {
    if (event.defaultPrevented || !event.cancelable || !canAnimate()) return;
    const delta = detentPixels(event, scroller);
    if (!delta) {
      interrupt();
      return;
    }

    const nextDirection = Math.sign(delta);
    const pending = nextDirection === direction && event.timeStamp - lastWheel < 450 ? destination : null;
    const from = pending ?? scroller.scrollTop;
    if (pending === null || from + delta > limit) limit = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    const next = Math.max(0, Math.min(limit, from + delta));
    if (next === from) {
      if (pending === null) interrupt();
      else if (Math.abs(next - scroller.scrollTop) >= 1) event.preventDefault();
      return;
    }

    event.preventDefault();
    direction = nextDirection;
    lastWheel = event.timeStamp;
    destination = next;
    if (pending === null) {
      if (frame) cancelAnimationFrame(frame);
      move();
    } else if (!frame) {
      frame = requestAnimationFrame(move);
    }
  }

  scroller.addEventListener("wheel", wheel, { passive: false, signal });
  scroller.addEventListener("scrollend", () => {
    if (!frame && destination !== null && Math.abs(scroller.scrollTop - destination) < 1) destination = null;
  }, { passive: true, signal });
  scroller.addEventListener("pointerdown", interrupt, { passive: true, signal });
  scroller.addEventListener("keydown", (event) => { if (scrollKeys.has(event.key)) interrupt(); }, { signal });
  const unsubscribe = subscribeMotion(() => { if (!canAnimate()) interrupt(); });

  return () => {
    listeners.abort();
    unsubscribe();
    interrupt();
  };
}
