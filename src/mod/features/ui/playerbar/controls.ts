import { canAnimate, createMotionSpring, motionAmount, subscribeMotion } from "../../app-animations/motion";
import { createAudioLabTrigger } from "../../audio-lab/triggers";
import { createTimeLabTrigger } from "../../time-lab/trigger";
import { createTransitionTrigger } from "../../transition-engine/trigger";
import { fitGlassGlyph } from "../glass/glyph";
import { PLAY_TOGGLE } from "./native";

const svg = "http://www.w3.org/2000/svg";

export function createPlayerControls(signal: AbortSignal) {
  const lab = createAudioLabTrigger("player");
  const timeLab = createTimeLabTrigger("player");
  const transition = createTransitionTrigger("player");
  const symbol = document.createElementNS(svg, "svg");
  symbol.setAttribute("viewBox", "0 0 24 24");
  symbol.setAttribute("aria-hidden", "true");
  symbol.setAttribute("focusable", "false");
  symbol.dataset.yavibePlayerSymbol = "";
  symbol.append(document.createElementNS(svg, "path"), document.createElementNS(svg, "path"));
  let control: HTMLButtonElement | null = null;
  let pressed = false;
  const spring = createMotionSpring([1], "press", ([value = 1]) => {
    control?.style.setProperty("--player-press", value.toFixed(5));
  });
  const glyphs = new Map<SVGSVGElement, string>();

  function centerNativeGlyphs(bar: HTMLElement) {
    const current = new Set(Array.from(bar.querySelectorAll<SVGSVGElement>('button:not([data-yavibe-player-primary]) svg')));
    for (const native of glyphs.keys()) {
      if (current.has(native)) continue;
      native.style.removeProperty("--player-glyph-offset");
      glyphs.delete(native);
    }
    const updates = [];
    for (const native of current) {
      const shape = `${native.getAttribute("viewBox")}|${native.innerHTML}`;
      if (glyphs.get(native) === shape) continue;
      const fit = fitGlassGlyph(native);
      if (fit) updates.push({ native, shape, fit });
    }
    for (const { native, shape, fit } of updates) {
      glyphs.set(native, shape);
      native.style.setProperty("--player-glyph-offset", `${fit.dx.toFixed(3)}px ${fit.dy.toFixed(3)}px`);
    }
  }

  function press(next: boolean) {
    if (next === pressed || (next && !canAnimate())) return;
    pressed = next;
    spring.to([pressed ? 1 - .072 * motionAmount() : 1]);
  }

  function reset() {
    lab.remove();
    timeLab.remove();
    transition.remove();
    pressed = false;
    spring.to([1], true);
    control?.style.removeProperty("--player-press");
    control?.removeAttribute("data-yavibe-player-primary");
    symbol.remove();
    for (const native of glyphs.keys()) native.style.removeProperty("--player-glyph-offset");
    glyphs.clear();
    control = null;
  }

  document.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !control || control.disabled || !(event.target instanceof Node)) return;
    if (control.contains(event.target)) press(true);
  }, { passive: true, signal });
  const release = () => press(false);
  document.addEventListener("pointerup", release, { passive: true, signal });
  document.addEventListener("pointercancel", release, { passive: true, signal });
  document.addEventListener("keydown", (event) => {
    if ((event.key === " " || event.key === "Enter") && event.target === control && !control?.disabled) press(true);
  }, { signal });
  document.addEventListener("keyup", (event) => { if (event.key === " " || event.key === "Enter") release(); }, { signal });
  window.addEventListener("blur", release, { signal });
  const unsubscribe = subscribeMotion(() => { if (!canAnimate()) release(); });
  signal.addEventListener("abort", unsubscribe, { once: true });

  function sync(bar: HTMLElement) {
    const next = bar.querySelector<HTMLButtonElement>(PLAY_TOGGLE);
    if (!next) {
      reset();
      return;
    }
    if (next !== control) {
      control?.removeAttribute("data-yavibe-player-primary");
      control?.style.removeProperty("--player-press");
      control = next;
      control.style.setProperty("--player-press", (spring.values()[0] ?? 1).toFixed(5));
    }
    control.dataset.yavibePlayerPrimary = "";
    if (symbol.parentElement !== control) control.append(symbol);
    symbol.toggleAttribute("data-playing", control.dataset.testId === "PAUSE_BUTTON");
    const actions = bar.querySelector<HTMLElement>(
      '[class*="PlayerBarDesktopWithBackgroundProgressBar_meta__"], [class*="PlayerBarDesktop_meta__"], [class*="PlayerBarMobile_infoButtons__"]',
    ) ?? control.parentElement;
    if (actions) {
      const volume = actions.querySelector('[data-test-id="CHANGE_VOLUME_BUTTON"]');
      transition.mount(actions, Array.from(actions.children).find((child) => volume && child.contains(volume)) ?? null);
      timeLab.mount(actions, transition.button);
      lab.mount(actions, timeLab.button);
    }
    centerNativeGlyphs(bar);
  }

  return { sync, dispose: reset };
}
