import { EASE_IN, EASE_OUT, EASE_SPRING, animate, canAnimate, distance, duration, subscribeMotion } from "./motion";

export const NATIVE_SURFACE = '[role="menu"][aria-labelledby], [role="tooltip"][id], [data-test-id="QUALITY_SETTINGS_CONTEXT_MENU"], [data-test-id="PLAY_QUEUE"]';

type Appearance = { box: DOMRect; origin: string; background: string; radius: string; shadow: string; text?: string };

/** Native controls keep ownership of portals. The short close effect is a visual surface only. */
export function createNativeSurfaceMotion(signal: AbortSignal) {
  const surfaces = new Map<HTMLElement, Appearance>();
  const pending = new Set<HTMLElement>();
  let trigger: HTMLElement | null = null;
  let triggeredAt = 0;
  let frame = 0;
  let ghost: HTMLElement | null = null;
  let effect: Animation | null = null;

  function remember(event: Event) {
    trigger = event.target instanceof Element ? event.target.closest<HTMLElement>('button, [role="button"], [role="menuitem"]') : null;
    triggeredAt = performance.now();
  }

  function clearGhost() {
    effect?.cancel();
    ghost?.remove();
    effect = ghost = null;
  }

  function arrival() {
    frame = 0;
    for (const surface of pending) {
      if (!canAnimate() || !surface.isConnected || surfaces.has(surface)) continue;
      const box = surface.getBoundingClientRect();
      if (!box.width || !box.height) continue;
      const label = surface.getAttribute("aria-labelledby");
      const anchor = (label && document.getElementById(label)) || (performance.now() - triggeredAt < 800 ? trigger : null);
      const ref = anchor?.isConnected ? anchor.getBoundingClientRect() : null;
      const x = ref ? Math.min(box.width, Math.max(0, ref.left + ref.width / 2 - box.left)) : box.width / 2;
      const y = ref && ref.top >= box.top + box.height / 2 ? box.height : 0;
      const origin = `${Math.round(x)}px ${y}px`;
      const css = getComputedStyle(surface);
      const queue = surface.dataset.testId === "PLAY_QUEUE";
      const tooltip = surface.getAttribute("role") === "tooltip";
      surfaces.set(surface, {
        box, origin, background: css.backgroundColor, radius: css.borderRadius, shadow: css.boxShadow,
        text: tooltip ? surface.textContent?.trim() : undefined,
      });
      clearGhost();
      animate(surface, [
        { opacity: .46, translate: `0 ${distance(y ? 6 : -6)}px`, scale: queue ? 1 : .99, transformOrigin: origin },
        { opacity: 1, translate: "0 0", scale: 1, transformOrigin: origin },
      ], { id: "yavibe-native-surface-enter", duration: duration(tooltip ? 120 : queue ? 215 : 185), easing: queue ? EASE_OUT : EASE_SPRING });
    }
    pending.clear();
  }

  function dismiss(appearance: Appearance) {
    clearGhost();
    if (!canAnimate() || appearance.background === "rgba(0, 0, 0, 0)") return;
    const { box, origin, radius, shadow, background, text } = appearance;
    const layer = document.createElement("div");
    layer.className = "yavibe-dismissed-surface";
    layer.inert = true;
    layer.setAttribute("aria-hidden", "true");
    if (text) layer.textContent = text;
    Object.assign(layer.style, {
      left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px`,
      transformOrigin: origin, borderRadius: radius, boxShadow: shadow, backgroundColor: background,
    });
    ghost = layer;
    document.body.append(layer);
    effect = animate(layer, [{ opacity: text ? .78 : .44 }, { opacity: 0, translate: "0 3px", scale: .991 }], {
      id: "yavibe-native-surface-exit", duration: duration(120), easing: EASE_IN, fill: "both",
    });
    if (!effect) clearGhost();
    else {
      const started = effect;
      const cleanup = () => { if (effect === started) clearGhost(); };
      effect.onfinish = cleanup;
      effect.oncancel = cleanup;
    }
  }

  function reset() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    pending.clear();
    surfaces.clear();
    clearGhost();
  }

  document.addEventListener("pointerdown", remember, { capture: true, passive: true, signal });
  document.addEventListener("focusin", remember, { signal });
  window.addEventListener("resize", reset, { signal });
  const unsubscribe = subscribeMotion(() => { if (!canAnimate()) reset(); });
  signal.addEventListener("abort", () => { unsubscribe(); reset(); }, { once: true });

  return {
    open(surface: HTMLElement) {
      if (!canAnimate() || surfaces.has(surface)) return;
      pending.add(surface);
      if (!frame) frame = requestAnimationFrame(arrival);
    },
    prune() {
      for (const [surface, state] of surfaces) {
        if (surface.isConnected) continue;
        surfaces.delete(surface);
        dismiss(state);
      }
    },
  };
}
