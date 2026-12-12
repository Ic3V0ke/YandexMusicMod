import { fitGlassGlyph } from "../ui/glass/glyph";
import { audioLab } from "./index";
import { meltdownIsActive } from "./meltdown";
import { orbitIsActive } from "./orbit";

export const AUDIO_LAB_ID = "yavibe-audio-lab";
const SVG_NS = "http://www.w3.org/2000/svg";

export function createLabOpening() {
  const listeners = new Set<() => void>();
  let anchor: HTMLButtonElement | null = null;
  let anchorRect: DOMRect | null = null;
  return {
    snapshot: () => anchor,
    anchorRect: () => anchorRect,
    set(next: HTMLButtonElement | null) {
      if (next === anchor) return;
      // Measure before notifying React to mount the dialog; its cold tree is not dirty yet.
      anchorRect = next?.getBoundingClientRect() ?? null;
      anchor = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export const labOpening = createLabOpening();
export const setAudioLabAnchor = labOpening.set;

type Options = {
  name: string;
  id: string;
  attribute: string;
  path: string;
  opening: ReturnType<typeof createLabOpening>;
  isActive: () => boolean;
  subscribe: (listener: () => void) => () => void;
};

export function createLabTrigger(surface: "wave" | "player", options: Options) {
  const { name, id, attribute, opening, isActive, subscribe } = options;
  const button = document.createElement("button");
  button.type = "button";
  button.setAttribute(attribute, surface);
  button.setAttribute("aria-haspopup", "dialog");
  button.setAttribute("aria-controls", id);
  const icon = document.createElementNS(SVG_NS, "svg");
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("aria-hidden", "true");
  icon.setAttribute("fill", "none");
  icon.setAttribute("stroke", "currentColor");
  icon.setAttribute("stroke-width", "1.65");
  icon.setAttribute("stroke-linecap", "round");
  icon.setAttribute("stroke-linejoin", "round");
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", options.path);
  icon.append(path);
  button.append(icon);
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    opening.set(opening.snapshot() === button ? null : button);
  });
  let unsubscribe: (() => void) | undefined;

  function reflect() {
    const enabled = isActive();
    const label = enabled ? `${name} · обработка включена` : name;
    button.setAttribute("aria-label", label);
    button.title = label;
    button.setAttribute("aria-expanded", String(opening.snapshot() === button));
    button.toggleAttribute("data-audio-active", enabled);
  }

  function mount(parent: HTMLElement, before: Element | null = null) {
    if (!unsubscribe) {
      const state = subscribe(reflect);
      const expansion = opening.subscribe(reflect);
      unsubscribe = () => { state(); expansion(); };
      reflect();
    }
    if (button.parentElement === parent && button.nextElementSibling === before) return;
    parent.insertBefore(button, before);
    if (surface === "player") {
      const fit = fitGlassGlyph(icon);
      if (fit) icon.style.setProperty("--player-glyph-offset", `${fit.dx}px ${fit.dy}px`);
    }
  }

  function remove() {
    if (opening.snapshot() === button) opening.set(null);
    unsubscribe?.();
    unsubscribe = undefined;
    button.remove();
  }

  return { button, mount, remove };
}

export function createAudioLabTrigger(surface: "wave" | "player") {
  return createLabTrigger(surface, {
    name: "Audio Lab",
    id: AUDIO_LAB_ID,
    attribute: "data-yavibe-audio-lab",
    path: "M6 4v3m0 4v9m6-16v8m0 4v4m6-16v1m0 4v11M3.9 9h4.2m1.8 5h4.2m1.8-7h4.2",
    opening: labOpening,
    subscribe: audioLab.subscribe,
    isActive() {
      const { profile, compareOriginal } = audioLab.snapshot();
      return !compareOriginal && (profile.enabled || orbitIsActive(profile.orbit) || meltdownIsActive(profile.meltdown));
    },
  });
}
