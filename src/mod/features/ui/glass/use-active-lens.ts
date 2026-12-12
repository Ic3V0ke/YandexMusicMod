import { useLayoutEffect, useRef } from "react";
import { createGlassActiveIndicator } from "./active-indicator";

function place(rail: HTMLElement, indicator: ReturnType<typeof createGlassActiveIndicator>) {
  const active = rail.querySelector<HTMLElement>('[aria-current="page"], [role="tab"][aria-selected="true"]');
  if (!active) return;
  indicator.place({ x: active.offsetLeft, y: active.offsetTop, width: active.offsetWidth, height: active.offsetHeight });
}

/** Reuse the sidebar spring for another single-selection navigation surface. */
export function useGlassActiveLens<T extends HTMLElement = HTMLDivElement>(selected: string) {
  const railRef = useRef<T>(null);
  const scheduleRef = useRef<(() => void) | null>(null);

  useLayoutEffect(() => {
    const rail = railRef.current;
    if (!rail) return;
    const indicator = createGlassActiveIndicator();
    indicator.element.classList.add("yavibe-segmented-lens");
    rail.prepend(indicator.element);
    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        place(rail, indicator);
      });
    };
    scheduleRef.current = schedule;
    const resize = new ResizeObserver(schedule);
    resize.observe(rail);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      resize.disconnect();
      indicator.hide();
      indicator.element.remove();
      scheduleRef.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    scheduleRef.current?.();
  }, [selected]);

  return railRef;
}
