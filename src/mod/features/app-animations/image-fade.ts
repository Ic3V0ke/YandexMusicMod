import { EASE_OUT, animate, duration, getLevel } from "./motion";

const MAX_LAYER_COUNT = 8;

/** Keep image reveals cheap when a virtualized list receives a burst of covers. */
export function startImageFade() {
  const active = new Set<Animation>();

  function onLoad(event: Event) {
    const img = event.target;
    if (!(img instanceof HTMLImageElement) || getLevel() === "soft" || active.size >= MAX_LAYER_COUNT) return;
    if (!img.closest("main") || img.closest('[data-test-id="virtuoso-scroller"], [data-yavibe-wave-layout]')) return;
    const motion = animate(img, [{ opacity: .76 }, { opacity: 1 }], { duration: duration(165), easing: EASE_OUT });
    if (!motion) return;
    active.add(motion);
    const retire = () => { active.delete(motion); };
    motion.finished.then(retire, retire);
  }

  document.addEventListener("load", onLoad, true);
  return () => {
    document.removeEventListener("load", onLoad, true);
    for (const motion of active) motion.cancel();
    active.clear();
  };
}
