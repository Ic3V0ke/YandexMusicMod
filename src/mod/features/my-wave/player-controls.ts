import { fitGlassGlyph } from "../ui/glass/glyph";
import { createAudioLabTrigger } from "../audio-lab/triggers";
import { createTimeLabTrigger } from "../time-lab/trigger";
import { createTransitionTrigger } from "../transition-engine/trigger";

const TRANSPORT = 'button:is([data-test-id="PREVIOUS_TRACK_BUTTON"], [data-test-id="NEXT_TRACK_BUTTON"])';
const ACTIONS = 'button:is([data-test-id="CHANGE_VOLUME_BUTTON"], [data-test-id="DISLIKE_BUTTON"], [data-test-id="LIKE_BUTTON"], .ymml-trigger, [data-test-id="VIBE_CONTEXT_MENU_BUTTON"], [data-yavibe-audio-lab], [data-yavibe-time-lab])';
const CONTROL = `${TRANSPORT}, ${ACTIONS}`;
const GLYPH_SIZE = 20;

/** Native buttons and popup anchors stay in their original DOM. */
export function createWavePlayerControls(requestSync: () => void) {
  const lab = createAudioLabTrigger("wave");
  const timeLab = createTimeLabTrigger("wave");
  const transition = createTransitionTrigger("wave");
  let observed: HTMLElement | null = null;
  let pending = true;
  let buttons = new Set<HTMLButtonElement>();
  let slots = new Set<HTMLElement>();
  const glyphs = new Map<SVGSVGElement, Element | null>();
  const dirty = new WeakSet<SVGSVGElement>();
  function invalidate() {
    if (pending) return;
    pending = true;
    requestSync();
  }

  const containsControl = (node: Node) => node instanceof Element && (node.matches(CONTROL) || !!node.querySelector(CONTROL));
  const structure = new MutationObserver((records) => {
    if (records.some(({ target, type, addedNodes, removedNodes }) => type === "attributes"
      ? containsControl(target)
      : (target instanceof Element && !!target.closest(CONTROL)) ||
        Array.from(addedNodes).some(containsControl) || Array.from(removedNodes).some(containsControl))) invalidate();
  });
  const shapes = new MutationObserver((records) => {
    for (const { target } of records) {
      const svg = (target as Element).closest<SVGSVGElement>("svg[data-yavibe-wave-glyph]");
      if (svg) dirty.add(svg);
    }
    invalidate();
  });

  function releaseGlyph(svg: SVGSVGElement) {
    glyphs.get(svg)?.removeAttribute("data-yavibe-wave-glyph-box");
    svg.removeAttribute("data-yavibe-wave-glyph");
    svg.style.removeProperty("--wave-glyph-scale");
    svg.style.removeProperty("--wave-glyph-translate");
    glyphs.delete(svg);
    dirty.delete(svg);
  }

  function sync(player: HTMLElement) {
    if (player !== observed) {
      structure.disconnect();
      structure.observe(player, { subtree: true, childList: true, attributeFilter: ["class", "hidden"] });
      observed = player;
      pending = true;
    }
    if (!pending) return;
    pending = false;

    const dock = player.querySelector<HTMLElement>('[class*="VibePlayerControls_root__"]') ?? player;
    const menu = dock.querySelector('[data-test-id="VIBE_CONTEXT_MENU_BUTTON"]');
    transition.mount(dock, Array.from(dock.children).find((child) => menu && child.contains(menu)) ?? null);
    timeLab.mount(dock, transition.button);
    lab.mount(dock, timeLab.button);

    const actions = Array.from(player.querySelectorAll<HTMLButtonElement>(ACTIONS))
      .filter((button) => !button.hidden && button.checkVisibility({ visibilityProperty: true }));
    const nextButtons = new Set(Array.from(player.querySelectorAll<HTMLButtonElement>(TRANSPORT)).concat(actions));
    const nextSlots = new Set<HTMLElement>();
    const nextGlyphs = new Set<SVGSVGElement>();
    let glyphsChanged = false;

    for (const button of nextButtons) {
      const svg = button.querySelector<SVGSVGElement>("svg");
      if (!svg) continue;
      nextGlyphs.add(svg);
      if (glyphs.has(svg)) continue;
      const wrapper = svg.parentElement === button ? null : svg.parentElement;
      glyphs.set(svg, wrapper);
      svg.toggleAttribute("data-yavibe-wave-glyph", true);
      dirty.add(svg);
      glyphsChanged = true;
    }

    for (const button of buttons) {
      if (!nextButtons.has(button)) button.removeAttribute("data-yavibe-wave-control");
    }
    for (const button of nextButtons) button.toggleAttribute("data-yavibe-wave-control", true);
    buttons = nextButtons;

    // Two grid columns per control let both even and odd action counts share the same centre.
    actions.forEach((button, index) => {
      const parent = button.parentElement;
      const slot = !parent || parent === player || button === lab.button || button === timeLab.button ||
        (parent === dock && button.classList.contains("ymml-trigger")) ||
        parent.matches('[class*="VibePlayerBar_progress__"]') ? button : parent;
      const column = String(8 - actions.length + index * 2);
      slot.toggleAttribute("data-yavibe-wave-action", true);
      if (slot.style.gridColumnStart !== column) slot.style.gridColumnStart = column;
      nextSlots.add(slot);
    });
    for (const slot of slots) {
      if (nextSlots.has(slot)) continue;
      slot.removeAttribute("data-yavibe-wave-action");
      slot.style.removeProperty("grid-column-start");
    }
    slots = nextSlots;

    for (const svg of glyphs.keys()) {
      if (nextGlyphs.has(svg)) continue;
      releaseGlyph(svg);
      glyphsChanged = true;
    }
    if (glyphsChanged) {
      shapes.disconnect();
      for (const [svg, wrapper] of glyphs) {
        wrapper?.toggleAttribute("data-yavibe-wave-glyph-box", true);
        shapes.observe(svg, { subtree: true, childList: true, attributeFilter: ["href", "xlink:href", "d", "viewBox"] });
      }
    }

    const fits = [];
    for (const svg of glyphs.keys()) {
      if (!dirty.has(svg)) continue;
      const fit = fitGlassGlyph(svg, GLYPH_SIZE);
      if (fit) fits.push({ svg, ...fit });
    }
    for (const { svg, scale, dx, dy } of fits) {
      // Transform the SVG as a whole so implicit sizes inside native <use> stay unchanged.
      svg.style.setProperty("--wave-glyph-scale", scale.toFixed(5));
      svg.style.setProperty("--wave-glyph-translate", `${dx.toFixed(4)}px ${dy.toFixed(4)}px`);
      dirty.delete(svg);
    }
  }

  function dispose() {
    structure.disconnect();
    shapes.disconnect();
    lab.remove();
    timeLab.remove();
    transition.remove();
    for (const svg of glyphs.keys()) releaseGlyph(svg);
    for (const button of buttons) button.removeAttribute("data-yavibe-wave-control");
    for (const slot of slots) {
      slot.removeAttribute("data-yavibe-wave-action");
      slot.style.removeProperty("grid-column-start");
    }
    buttons.clear();
    slots.clear();
  }

  return { sync, invalidate, dispose };
}
