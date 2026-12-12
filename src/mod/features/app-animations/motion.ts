import { DEFAULT_MOTION, motionMode, type MotionPreferences } from "./preferences";
import { SPRINGS, stepGlassSpring } from "../ui/glass/spring";

export const EASE_OUT = "cubic-bezier(.22,1,.36,1)";
export const EASE_IN = "cubic-bezier(.45,0,.8,.42)";
export const EASE_SPRING = "linear(0,.34 15%,.72 38%,.96 64%,1.025 80%,1)";
export const ARTWORK_FLIGHT = "linear(0,.27 16%,.67 43%,.94 70%,1.012 89%,1)";

const systemMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const listeners = new Set<() => void>();
const animations = new Set<Animation>();
type Frame = (seconds: number, settle: boolean) => boolean;
const frames = new Map<Frame, number>();
let raf = 0;
let settings: MotionPreferences = DEFAULT_MOTION;
let mode: ReturnType<typeof motionMode> = "off";
let activeRoot: HTMLElement | null = null;
const rootObserver = new MutationObserver(() => configureMotion(settings));

export function getMotionPreferences() { return settings; }

export function subscribeMotion(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function configureMotion(next: MotionPreferences) {
  const rateChanged = next.speed !== settings.speed;
  const changed = rateChanged || next.enabled !== settings.enabled || next.level !== settings.level || next.reduced !== settings.reduced;
  if (changed) settings = next;
  const effective = motionMode(settings, systemMotion.matches);
  const root = document.documentElement;
  if (!changed && mode === effective && root.dataset.yavibeMotion === effective &&
    root.dataset.ymmAnim === (effective === "full" ? settings.level : undefined)) return;
  mode = effective;
  if (root !== activeRoot) {
    // The native renderer can replace the root while hydrating its layout.
    rootObserver.disconnect();
    rootObserver.observe(document, { childList: true });
    rootObserver.observe(root, { attributes: true, attributeFilter: ["data-yavibe-motion", "data-ymm-anim"] });
    activeRoot = root;
  }
  root.dataset.yavibeMotion = mode;
  root.style.setProperty("--yavibe-motion-time", String(1 / settings.speed));
  root.style.setProperty("--yavibe-motion-amount", String(motionAmount()));
  if (mode === "full") {
    root.dataset.ymmAnim = settings.level;
    if (rateChanged) for (const animation of animations) animation.updatePlaybackRate(settings.speed);
  } else {
    delete root.dataset.ymmAnim;
    settleMotion();
  }
  for (const listener of listeners) listener();
}

export function getLevel() {
  return mode === "full" && settings.level !== "off" ? settings.level : null;
}

export function canAnimate() { return mode === "full" && !document.hidden; }

export function duration(ms: number) {
  return Math.round(ms * (settings.level === "soft" ? .82 : 1));
}

export function motionTime(ms: number) {
  return canAnimate() ? duration(ms) / settings.speed : 0;
}

export function motionAmount() {
  return settings.level === "soft" ? .6 : settings.level === "strong" ? 1.18 : 1;
}

export function distance(px: number) { return px * motionAmount(); }

systemMotion.addEventListener("change", () => configureMotion(settings));
document.addEventListener("visibilitychange", () => { if (document.hidden) settleMotion(); });

function settleMotion() {
  for (const animation of animations) animation.cancel();
  animations.clear();
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
  const pending = [...frames.keys()];
  frames.clear();
  for (const frame of pending) frame(0, true);
}

function tick(now: number) {
  for (const [frame, last] of frames) {
    const seconds = Math.min(.064, Math.max(0, (now - last) / 1000)) * settings.speed;
    if (frame(seconds, false)) frames.set(frame, now);
    else frames.delete(frame);
  }
  raf = frames.size ? requestAnimationFrame(tick) : 0;
}

/** Use the display clock while a motion is active. The loop sleeps when all targets settle. */
export function scheduleMotionFrame(frame: Frame) {
  if (!canAnimate()) {
    frame(0, true);
    return;
  }
  if (!frames.has(frame)) frames.set(frame, performance.now());
  if (!raf) raf = requestAnimationFrame(tick);
}

export function cancelMotionFrame(frame: Frame) {
  frames.delete(frame);
  if (frames.size || !raf) return;
  cancelAnimationFrame(raf);
  raf = 0;
}

export function createMotionSpring(
  initial: readonly number[],
  preset: keyof typeof SPRINGS,
  render: (values: number[], resting: boolean) => void,
  positionEpsilon = .001,
  velocityEpsilon = .02,
) {
  let target = initial;
  let points = initial.map((value) => ({ value, velocity: 0 }));
  function values() { return points.map((point) => point.value); }

  function step(seconds: number, settle: boolean) {
    if (!settle) {
      points = points.map((point, index) => stepGlassSpring(point, target[index]!, seconds, SPRINGS[preset]));
      settle = points.every((point, index) => Math.abs(point.value - target[index]!) < positionEpsilon &&
        Math.abs(point.velocity) < velocityEpsilon);
    }
    if (settle) points = target.map((value) => ({ value, velocity: 0 }));
    render(values(), settle);
    return !settle;
  }

  return {
    values,
    to(next: readonly number[], immediate = false) {
      target = next;
      if (immediate) {
        cancelMotionFrame(step);
        step(0, true);
      } else scheduleMotionFrame(step);
    },
    stop() { cancelMotionFrame(step); },
  };
}

export function animate(el: Element | null | undefined, keyframes: Keyframe[], options: KeyframeAnimationOptions) {
  if (!el || !el.isConnected || !canAnimate() || typeof el.animate !== "function") return null;
  try {
    const animation = el.animate(keyframes, options);
    animation.playbackRate = settings.speed;
    animations.add(animation);
    const cleanup = () => { animations.delete(animation); };
    animation.addEventListener("finish", cleanup, { once: true });
    animation.addEventListener("cancel", cleanup, { once: true });
    return animation;
  } catch (error) {
    console.warn("[motion] animate failed", error);
    return null;
  }
}

/** Reuse the visible values when an effect on the same small surface is interrupted. */
export function retargetAnimation(el: HTMLElement, previous: Animation | null, from: Keyframe, to: Keyframe, options: KeyframeAnimationOptions) {
  const start = { ...from };
  if (previous?.playState === "running" && (previous.effect as KeyframeEffect | null)?.target === el) {
    const style = getComputedStyle(el);
    for (const property of ["opacity", "translate", "scale", "transform"] as const) {
      if (property in from || property in to) start[property] = style[property];
    }
  }
  previous?.cancel();
  return animate(el, [start, to], options);
}

export function whenImageReady(img: HTMLImageElement | null | undefined, callback: () => void, timeoutMs = 600) {
  if (!img || (img.complete && img.naturalWidth > 0)) {
    callback();
    return () => {};
  }

  let done = false;
  const cleanup = () => {
    done = true;
    clearTimeout(timer);
    img.removeEventListener("load", finish);
    img.removeEventListener("error", finish);
  };
  const finish = () => {
    if (done) return;
    cleanup();
    callback();
  };
  const timer = setTimeout(finish, timeoutMs);
  img.addEventListener("load", finish);
  img.addEventListener("error", finish);
  return cleanup;
}
