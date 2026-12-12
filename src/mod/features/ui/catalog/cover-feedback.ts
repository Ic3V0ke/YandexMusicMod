import { canAnimate, cancelMotionFrame, motionAmount, scheduleMotionFrame, subscribeMotion } from "../../app-animations/motion";
import { SPRINGS, stepGlassSpring, type SpringPoint } from "../glass/spring";

const artwork = '[data-yavibe-catalog] :is([data-test-id="ALBUM_CARD"], [data-test-id="PLAYLIST_CARD"], [data-test-id="ARTIST_CARD"])';
type Motion = SpringPoint & { target: number };

export function bindCoverFeedback(signal: AbortSignal) {
  const moving = new Map<HTMLElement, Motion>();
  let hovered: HTMLElement | null = null;
  let pressed: HTMLElement | null = null;
  function draw(seconds: number, settle: boolean) {
    for (const [cover, point] of moving) {
      if (!cover.isConnected || settle) {
        cover.style.removeProperty("--catalog-cover-scale");
        moving.delete(cover);
        continue;
      }
      const next = stepGlassSpring(point, point.target, seconds, SPRINGS.cover);
      if (Math.abs(next.value - point.target) < .001 && Math.abs(next.velocity) < .012) {
        if (point.target === 1) cover.style.removeProperty("--catalog-cover-scale");
        else cover.style.setProperty("--catalog-cover-scale", String(point.target));
        moving.delete(cover);
      } else {
        Object.assign(point, next);
        cover.style.setProperty("--catalog-cover-scale", next.value.toFixed(5));
      }
    }
    return moving.size > 0;
  }

  function retarget(cover: HTMLElement | null) {
    if (!cover) return;
    const target = 1 + (cover === pressed ? -.025 : cover === hovered ? .037 : 0) * motionAmount();
    const point = moving.get(cover);
    if (point) point.target = target;
    else moving.set(cover, { value: Number(cover.style.getPropertyValue("--catalog-cover-scale")) || 1, velocity: 0, target });
    scheduleMotionFrame(draw);
  }

  function hit(target: EventTarget | null) {
    return target instanceof Element ? target.closest<HTMLElement>(artwork) : null;
  }

  function hover(next: HTMLElement | null) {
    if (hovered === next) return;
    const previous = hovered;
    hovered = next;
    retarget(previous);
    retarget(hovered);
  }

  function release() {
    const last = pressed;
    pressed = null;
    retarget(last);
  }

  document.addEventListener("pointerover", (event) => {
    if (event.pointerType !== "touch" && canAnimate()) hover(hit(event.target));
  }, { passive: true, signal });
  document.addEventListener("pointerout", (event) => {
    if (event.pointerType !== "touch" && hovered) hover(hit(event.relatedTarget));
  }, { passive: true, signal });
  document.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !canAnimate()) return;
    pressed = hit(event.target);
    retarget(pressed);
  }, { passive: true, signal });
  document.addEventListener("pointerup", release, { passive: true, signal });
  document.addEventListener("pointercancel", release, { passive: true, signal });
  window.addEventListener("blur", () => { release(); hover(null); }, { signal });
  const reset = () => {
    cancelMotionFrame(draw);
    draw(0, true);
    hovered?.style.removeProperty("--catalog-cover-scale");
    pressed?.style.removeProperty("--catalog-cover-scale");
    hovered = pressed = null;
  };
  const unsubscribe = subscribeMotion(() => { if (!canAnimate()) reset(); });
  signal.addEventListener("abort", () => {
    unsubscribe();
    reset();
  }, { once: true });
}
