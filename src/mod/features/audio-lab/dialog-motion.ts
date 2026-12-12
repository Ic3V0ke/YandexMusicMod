import { useCallback, useRef } from "react";
import { duration, EASE_IN, EASE_SPRING, retargetAnimation } from "../app-animations/motion";
import { clamp } from "./presets";
import type { createLabOpening } from "./triggers";

export function useLabDialog<T extends HTMLElement = HTMLDivElement>(anchor: HTMLButtonElement, opening: ReturnType<typeof createLabOpening>) {
  const content = useRef<T | null>(null);
  const detach = useRef<(() => void) | undefined>(undefined);
  const animation = useRef<Animation | null>(null);
  const closing = useRef(false);

  const setElement = useCallback((element: T | null) => {
    detach.current?.();
    detach.current = undefined;
    content.current = element;
    if (!element) return;
    closing.current = false;
    function position(rect: DOMRect | null) {
      if (!element || !anchor.isConnected || !rect) return;
      const { left, top, width } = rect;
      const maxWidth = element.classList.contains("ytl-panel") ? 390 : element.classList.contains("yte-panel") ? 474 : 516;
      const panelWidth = Math.min(maxWidth, Math.max(0, innerWidth - 24));
      const center = left + width / 2;
      const x = clamp(center - panelWidth / 2, 12, Math.max(12, innerWidth - panelWidth - 12));
      const bottom = Math.max(12, Math.min(innerHeight - top + 8, innerHeight - 440));
      element.style.left = `${x}px`;
      element.style.bottom = `${bottom}px`;
      element.style.setProperty("--yal-bottom", `${bottom}px`);
      element.style.setProperty("--yal-origin", `${clamp(center - x, 20, panelWidth - 20)}px`);
    }
    position(opening.anchorRect());
    element.style.willChange = "transform, opacity";
    animation.current = retargetAnimation(element, null,
      { opacity: 0, transform: "translate3d(0,15px,0) scale(.955)" },
      { opacity: 1, transform: "translate3d(0,0,0) scale(1)" },
      { duration: duration(250), easing: EASE_SPRING });
    const entered = animation.current;
    if (entered) void entered.finished.then(() => {
      if (animation.current === entered) element.style.removeProperty("will-change");
    }, () => {});
    else element.style.removeProperty("will-change");
    const onResize = () => position(anchor.getBoundingClientRect());
    window.addEventListener("resize", onResize, { passive: true });
    detach.current = () => {
      window.removeEventListener("resize", onResize);
      animation.current?.cancel();
      animation.current = null;
      element.style.removeProperty("will-change");
    };
  }, [anchor, opening]);

  function close() {
    const element = content.current;
    if (!element || closing.current) return;
    closing.current = true;
    element.style.willChange = "transform, opacity";
    animation.current = retargetAnimation(element, animation.current,
      { opacity: 1, transform: "translate3d(0,0,0) scale(1)" },
      { opacity: 0, transform: "translate3d(0,10px,0) scale(.975)" },
      { duration: duration(145), easing: EASE_IN, fill: "forwards" });
    const finish = () => { if (opening.snapshot() === anchor) opening.set(null); };
    if (animation.current) void animation.current.finished.then(finish, finish);
    else finish();
  }
  return { setElement, close };
}
