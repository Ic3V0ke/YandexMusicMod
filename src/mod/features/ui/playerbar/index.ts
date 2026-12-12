import { createGlassHighlight } from "../glass/highlight";
import { NATIVE_SURFACE, createNativeSurfaceMotion } from "../../app-animations/native-surface";
import { createPlayerArtwork } from "./artwork";
import { createPlayerControls } from "./controls";
import { bindPlayerHandoff } from "./handoff";
import { ARTWORK, PLAYER_BAR } from "./native";
import { createPlayerTimeline } from "./timeline";
import "./playerbar.css";

const PORTAL = '[role="menu"][aria-labelledby], [role="tooltip"][id]';
const MOBILE = '[data-test-id="MOBILE_PLAYERBAR"], [data-test-id="PLAYERBAR_MOBILE"]';
const INTEGRATED = '[class*="PlayerBarDesktopWithBackgroundProgressBar_playerBar__"]';

/** Mount the glass composition on the native controls without moving them in the DOM. */
export function bindPlayerBar() {
  const listeners = new AbortController();
  const { signal } = listeners;
  const portals = createNativeSurfaceMotion(signal);
  const highlight = createGlassHighlight();
  const controls = createPlayerControls(signal);
  const artwork = createPlayerArtwork();
  const timeline = createPlayerTimeline();
  const viewChanges = new MutationObserver(schedule);
  const tree = new MutationObserver(onTreeChange);
  const navigation = (window as Window & { navigation?: EventTarget }).navigation;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  let bar: HTMLElement | null = null;
  let frame = 0;
  bindPlayerHandoff(signal);

  function schedule() {
    if (!frame) frame = requestAnimationFrame(sync);
  }

  function onTreeChange(records: MutationRecord[]) {
    portals.prune();
    if (bar && !bar.isConnected) schedule();
    for (const { target, addedNodes } of records) {
      if (bar?.contains(target) || (target instanceof Element && target.closest("main, aside"))) continue;
      for (const entry of Array.from(addedNodes)) {
        if (!(entry instanceof HTMLElement)) continue;
        if (entry.matches(PLAYER_BAR) || entry.querySelector(PLAYER_BAR)) schedule();
        if (entry.matches(NATIVE_SURFACE)) openSurface(entry);
        for (const portal of Array.from(entry.querySelectorAll<HTMLElement>(NATIVE_SURFACE))) openSurface(portal);
      }
    }
  }

  function openSurface(portal: HTMLElement) {
    if (portal.matches(PORTAL)) markPortal(portal);
    if (!portal.closest(".yavibe-ui-theme, [data-slot], .ymm-stats-root")) portals.open(portal);
  }

  function markPortal(portal: HTMLElement) {
    if (!bar) return;
    const label = portal.getAttribute("aria-labelledby");
    const trigger = label && document.getElementById(label);
    if (trigger && (bar.contains(trigger) || trigger.closest("[data-yavibe-player-portal]"))) {
      portal.dataset.yavibePlayerPortal = "";
    } else if (portal.id && Array.from(bar.querySelectorAll("[aria-describedby]")).some((button) =>
      button.getAttribute("aria-describedby")?.split(" ").includes(portal.id))) {
      portal.dataset.yavibePlayerPortal = "";
    }
  }

  function release() {
    viewChanges.disconnect();
    controls.dispose();
    timeline.dispose();
    artwork.dispose();
    highlight.clear();
    bar?.classList.remove("yavibe-glass-theme");
    bar?.removeAttribute("data-yavibe-playerbar");
    bar = null;
  }

  function sync() {
    frame = 0;
    const next = document.querySelector<HTMLElement>(PLAYER_BAR);
    if (next !== bar) {
      release();
      bar = next;
      if (bar) {
        bar.classList.add("yavibe-glass-theme");
        bar.dataset.yavibePlayerbar = bar.matches(MOBILE) ? "compact" : bar.querySelector(INTEGRATED) ? "desktop" : "classic";
        viewChanges.observe(bar, {
          subtree: true, childList: true, characterData: true,
          attributes: true, attributeFilter: ["data-test-id", "src", "srcset", "href", "xlink:href", "d", "viewBox"],
        });
      }
    }
    if (!bar) return;
    controls.sync(bar);
    timeline.sync(bar);
    artwork.sync(bar);
  }

  navigation?.addEventListener("currententrychange", schedule, { signal });
  window.addEventListener("resize", schedule, { passive: true, signal });
  reduced.addEventListener("change", schedule, { signal });
  document.addEventListener("load", (event) => {
    if (event.target instanceof HTMLImageElement && bar?.contains(event.target) &&
      event.target.closest(ARTWORK) && !event.target.hasAttribute("data-yavibe-player-cover-copy")) schedule();
  }, { capture: true, signal });
  document.addEventListener("pointermove", (event) => {
    const target = event.target;
    if (bar && target instanceof Node && bar.contains(target)) highlight.move(bar, event);
    else if (bar?.hasAttribute("data-glass-hover")) highlight.clear();
  }, { passive: true, signal });
  document.addEventListener("pointerout", (event) => {
    if (!event.relatedTarget) highlight.clear();
  }, { passive: true, signal });
  tree.observe(document.body, { childList: true, subtree: true });
  sync();

  return () => {
    listeners.abort();
    tree.disconnect();
    release();
    if (frame) cancelAnimationFrame(frame);
  };
}
