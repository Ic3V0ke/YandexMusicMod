import type { Rgb } from "~/mod/features/immersive-player/color";
import { attachGlassTint } from "../ui/glass/tint";
import { createMotionSpring } from "../app-animations/motion";
import type { VibeColorFrame } from "../visualizer/colors";
import type { ambientSettings } from "./settings";
import "./ambient.css";

export const VIBE_ANIMATION = '[class*="VibePage_vibeAnimation__"]';
const VIBE_PAGE = '[class*="VibePage_root__"]';
const LAYOUT = '[class*="CommonLayout_root__"]';
const PLAYERBAR = 'section:is([data-test-id="PLAYERBAR_DESKTOP"], [data-test-id="PLAYERBAR_MOBILE"], [data-test-id="MOBILE_PLAYERBAR"])';
const STATS_BACKDROP = ".ymm-backdrop";
const WAVE_SURFACES = [
  ".yavibe-glass-active-indicator",
  ".yavibe-glass-panel",
  ".yavibe-glass-tooltip",
  ".yavibe-wave-vibes",
  "[data-yavibe-wave-wheel]",
].join(", ");
const GLOBAL_SURFACES = [PLAYERBAR, ".yavibe-ui-panel", ".yavibe-select-menu", ".ymt-island", '[class*="TrackModal_root__"]', "[data-yavibe-catalog-optics]"].join(", ");
const WATCHED = `${LAYOUT}, ${VIBE_ANIMATION}, ${STATS_BACKDROP}, ${WAVE_SURFACES}, ${GLOBAL_SURFACES}`;
const SVG_NS = "http://www.w3.org/2000/svg";
type Options = ReturnType<typeof ambientSettings.get>;

const cssColor = ({ r, g, b }: Rgb) => `rgb(${r.toFixed(2)} ${g.toFixed(2)} ${b.toFixed(2)})`;

function setProperty(element: HTMLElement, property: string, value: string) {
  if (element.style.getPropertyValue(property) !== value) element.style.setProperty(property, value);
}

export function createAmbientView(shaderIntensity: number, shaderScale: number, wake: () => void) {
  let active: HTMLElement | null = null;
  let currentScale = shaderScale / 100;
  function paintShaderScale() {
    if (!active) return;
    setProperty(active, "--ymv-native-scale", currentScale.toFixed(4));
    if (active.parentElement) {
      const shade = Math.min(1, Math.max(0, (currentScale - 1.3) / 1.7));
      setProperty(active.parentElement, "--ymv-shader-contrast", shade.toFixed(3));
    }
  }
  const shaderSize = createMotionSpring([currentScale], "panel", ([scale = 1]) => {
    currentScale = scale;
    paintShaderScale();
  });
  let layout: HTMLElement | null = null;
  let statsBackdrop: HTMLElement | null = null;
  let options: Options | undefined;
  let dirty = true;
  const background = document.createElement("div");
  background.dataset.yavibeAmbientBackdrop = "";
  background.setAttribute("aria-hidden", "true");
  background.hidden = true;
  const pulse = background.appendChild(document.createElement("div"));
  pulse.className = "yavibe-ambient-pulse";
  const surfaces = new Map<HTMLElement, ReturnType<typeof attachGlassTint>>();
  let colors: VibeColorFrame | undefined;
  let lastMatrix = "";
  let lastPulse = -1;
  const definitions = document.createElementNS(SVG_NS, "svg");
  definitions.setAttribute("width", "0");
  definitions.setAttribute("height", "0");
  definitions.setAttribute("aria-hidden", "true");
  definitions.style.position = "absolute";
  const filter = document.createElementNS(SVG_NS, "filter");
  filter.id = "ymv-cover-light";
  filter.setAttribute("color-interpolation-filters", "sRGB");
  const tintMatrix = document.createElementNS(SVG_NS, "feColorMatrix");
  filter.append(tintMatrix);
  definitions.append(filter);
  document.body.append(background, definitions);

  function paintBackdrop(layer: HTMLElement, next: VibeColorFrame) {
    setProperty(layer, "--ymv-ambient-base", cssColor(next.base));
    setProperty(layer, "--ymv-ambient-glow", cssColor(next.glow));
    setProperty(layer, "--ymv-ambient-glow2", cssColor(next.glow2));
  }

  function setColors(next: VibeColorFrame) {
    colors = next;
    paintBackdrop(background, next);
    if (statsBackdrop) paintBackdrop(statsBackdrop, next);
    for (const tint of surfaces.values()) tint?.paint(next.animation);

    // У родного шейдера насыщенные красные и синие кадры очень темны после обычной
    // десатурации. Для ахроматических палитр остаётся исходная яркость.
    const { r, g, b } = next.animation;
    const boost = Math.min(1, (Math.max(r, g, b) - Math.min(r, g, b)) / 120);
    const red = 0.2126 + 0.2074 * boost;
    const green = 0.7152 - 0.1752 * boost;
    const blue = 0.0722 + 0.1278 * boost;
    const rgb = [r, g, b].map((channel) => {
      const scale = channel / 255;
      return `${(red * scale).toFixed(6)} ${(green * scale).toFixed(6)} ${(blue * scale).toFixed(6)} 0 ${(0.03 * boost * scale).toFixed(6)}`;
    });
    const matrix = [...rgb, "0 0 0 1 0"].join(" ");
    if (matrix !== lastMatrix) {
      lastMatrix = matrix;
      tintMatrix.setAttribute("values", matrix);
    }
  }

  function setShaderIntensity(value: number) {
    shaderIntensity = value;
    if (active) setProperty(active, "--ymv-native-intensity", String(value / 100));
  }

  function setShaderScale(value: number) {
    if (shaderScale === value) return;
    shaderScale = value;
    shaderSize.to([value / 100], !active);
  }

  function material(surface: HTMLElement) {
    if (!options?.global) return;
    const transparency = options.transparency / 100;
    setProperty(surface, "--yavibe-ambient-panel-opacity", (0.95 - 0.26 * transparency).toFixed(3));
    setProperty(surface, "--yavibe-ambient-tint-strength", (options.intensity / 100).toFixed(2));
    setProperty(surface, "--yavibe-ambient-glass-alpha", (0.14 - 0.12 * transparency).toFixed(3));
  }

  function setOptions(next: Options) {
    const previous = options;
    options = next;
    if (previous?.global !== next.global) dirty = true;
    const strength = next.global ? next.intensity : 100;
    setProperty(background, "--ymv-ambient-strength", (strength / 100).toFixed(2));
    if (statsBackdrop) setProperty(statsBackdrop, "--ymv-ambient-strength", (strength / 100).toFixed(2));
    background.toggleAttribute("data-yavibe-ambient-reactive", next.global && next.reactive);
    if (previous?.intensity !== next.intensity || previous?.transparency !== next.transparency || dirty) {
      for (const surface of surfaces.keys()) material(surface);
    }
  }

  function sync() {
    if (!dirty) return;
    dirty = false;
    // The native document may discard injected siblings while hydrating its layout.
    if (!background.isConnected) document.body.append(background);
    if (!definitions.isConnected) document.body.append(definitions);
    const global = options?.global ?? true;
    const animation = document.querySelector<HTMLElement>(`${VIBE_PAGE} ${VIBE_ANIMATION}`);
    const nextLayout = document.querySelector<HTMLElement>(LAYOUT);
    if (layout !== nextLayout) {
      layout?.removeAttribute("data-yavibe-ambient-layout");
      layout?.removeAttribute("data-yavibe-wave-atmosphere");
      layout = nextLayout;
    }
    const wave = Boolean(animation);
    const visible = Boolean(layout) && (global || wave);
    document.body.toggleAttribute("data-yavibe-ambient-global", global);
    document.body.toggleAttribute("data-yavibe-ambient-visible", visible);
    layout?.toggleAttribute("data-yavibe-ambient-layout", global);
    layout?.toggleAttribute("data-yavibe-wave-atmosphere", wave);
    background.hidden = !visible;
    background.toggleAttribute("data-yavibe-wave-backdrop", wave);

    const nextStats = global ? document.querySelector<HTMLElement>(STATS_BACKDROP) : null;
    if (statsBackdrop !== nextStats) {
      statsBackdrop?.removeAttribute("data-yavibe-ambient-stats");
      statsBackdrop = nextStats;
      if (statsBackdrop) {
        setProperty(statsBackdrop, "--ymv-ambient-strength", background.style.getPropertyValue("--ymv-ambient-strength"));
        if (colors) paintBackdrop(statsBackdrop, colors);
        statsBackdrop.setAttribute("data-yavibe-ambient-stats", "");
      }
    }

    const selector = global ? `${WAVE_SURFACES}, ${GLOBAL_SURFACES}` : WAVE_SURFACES;
    const nextSurfaces = new Set(Array.from(document.querySelectorAll<HTMLElement>(selector)));
    for (const [surface, tint] of surfaces) {
      if (!nextSurfaces.has(surface)) {
        tint?.dispose();
        surfaces.delete(surface);
      }
    }
    for (const surface of nextSurfaces) {
      const tint = surfaces.get(surface);
      if (tint && tint.element.parentElement !== surface) {
        surface.prepend(tint.element);
      } else if (!surfaces.has(surface)) {
        const layer = attachGlassTint(surface);
        surfaces.set(surface, layer);
        if (colors) layer?.paint(colors.animation);
      }
      material(surface);
    }

    if (animation === active) return;
    active?.removeAttribute("data-ymv-atmosphere");
    active?.style.removeProperty("--ymv-native-scale");
    active?.parentElement?.style.removeProperty("--ymv-shader-contrast");
    active = animation;
    if (active) {
      setShaderIntensity(shaderIntensity);
      paintShaderScale();
      active.setAttribute("data-ymv-atmosphere", "");
    }
  }

  const relevant = (node: Node) => node instanceof Element && (node.matches(WATCHED) || !!node.querySelector(WATCHED));
  new MutationObserver((records) => {
    const lostLayers = !background.isConnected || !definitions.isConnected;
    const changed = !dirty && records.some((record) => record.type === "attributes" ||
      !(record.target instanceof Element && record.target.closest(".ymml-lines")) &&
      (Array.from(record.addedNodes).some(relevant) || Array.from(record.removedNodes).some(relevant)));
    if (lostLayers || changed) {
      dirty = true;
      wake();
    }
  }).observe(document.body, { subtree: true, childList: true, attributeFilter: ["data-yavibe-wave-wheel", "data-yavibe-catalog-optics"] });

  function setPulse(value: number) {
    const opacity = Math.round(value * 1000);
    if (opacity === lastPulse) return;
    lastPulse = opacity;
    pulse.style.opacity = String(opacity / 1000);
  }

  return { setShaderIntensity, setShaderScale, setColors, setOptions, setPulse, sync };
}
