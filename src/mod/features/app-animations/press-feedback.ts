import { canAnimate, createMotionSpring, motionAmount } from "./motion";

const SCOPE = 'main, .yavibe-glass-navigation, .yavibe-ui-theme, [data-yavibe-sidebar], [data-yavibe-playerbar], .ymt-island, [data-test-id*="FULLSCREEN_PLAYER_MODAL"]';
const KEEP_NATIVE = '[role="switch"], [role="slider"], [data-yavibe-player-primary], [data-yavibe-wave-control], [data-yavibe-catalog] :is([class*="CommonTrack_root__"], [data-test-id$="_CARD"])';
const ACTION = 'button, a[href], [role="button"], [role="menuitem"]';

export function startPressFeedback() {
  const events = new AbortController();
  const { signal } = events;
  const surfaces = new Map<HTMLElement, { spring: ReturnType<typeof createMotionSpring>; remove: () => void }>();
  let active: HTMLElement | null = null;

  function surface(button: HTMLElement) {
    const existing = surfaces.get(button);
    if (existing) return existing;
    const lens = button.querySelector<HTMLElement>(":scope > .yavibe-wave-play-lens");
    const layer = lens ?? document.createElement("span");
    if (!lens) {
      layer.className = "yavibe-motion-press";
      layer.setAttribute("aria-hidden", "true");
      button.append(layer);
      button.dataset.yavibePressHost = "";
    }
    function remove() {
      if (lens) lens.style.removeProperty("--yavibe-press-value");
      else layer.remove();
      delete button.dataset.yavibePressHost;
      surfaces.delete(button);
    }
    const spring = createMotionSpring([1], "press", ([value = 1], resting) => {
      layer.style.setProperty("--yavibe-press-value", value.toFixed(5));
      if (resting && active !== button) remove();
    });
    const handle = { spring, remove };
    surfaces.set(button, handle);
    return handle;
  }

  function release() {
    const previous = active;
    active = null;
    if (previous) surfaces.get(previous)?.spring.to([1]);
  }

  function press(target: EventTarget | null) {
    if (!canAnimate() || !(target instanceof Element)) return;
    const button = target.closest<HTMLElement>(ACTION);
    if (!button?.closest(SCOPE) || button.matches(KEEP_NATIVE) || button.matches(':disabled,[aria-disabled="true"]')) return;
    if (button === active) return;
    release();
    active = button;
    surface(button).spring.to([1 - (button.matches('[data-yavibe-wave-play]') ? .071 : .034) * motionAmount()]);
  }

  document.addEventListener("pointerdown", (event) => {
    if (event.isPrimary && event.button === 0) press(event.target);
  }, { passive: true, signal });
  for (const event of ["pointerup", "pointercancel"]) document.addEventListener(event, release, { passive: true, signal });
  document.addEventListener("keydown", (event) => {
    if (!event.repeat && (event.key === " " || event.key === "Enter")) press(event.target);
  }, { signal });
  document.addEventListener("keyup", (event) => { if (event.key === " " || event.key === "Enter") release(); }, { signal });
  window.addEventListener("blur", release, { signal });

  return () => {
    events.abort();
    active = null;
    for (const { spring, remove } of surfaces.values()) {
      spring.stop();
      remove();
    }
  };
}
