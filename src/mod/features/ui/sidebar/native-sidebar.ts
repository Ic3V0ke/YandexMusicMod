import { activeSidebarRoute, isFavoritesUrl, sidebarRoutes, type SidebarRoute } from "./routes";
import { bindServiceBrand } from "./service-brand";
import { createGlassActiveIndicator } from "../glass/active-indicator";
import { createGlassHighlight } from "../glass/highlight";
import { createGlassRefraction } from "../glass/refraction";
import { createGlassTooltip } from "../glass/tooltip";
import "../glass/glass.css";
import "./sidebar.css";

const NAVBAR = 'aside[data-test-id="NAVBAR"]';
const PIN_LIST = '[data-test-id="PIN_LIST"]';
const PROFILE = '[data-test-id="USER_PROFILE"]';
const ROW = "[data-yavibe-nav], [data-yavibe-tooltip]";

/** Adapt the original DOM in place and keep the React portal host stable across native remounts. */
export function bindNativeSidebar(tools: HTMLDivElement, overlays: HTMLDivElement): () => void {
  const indicator = createGlassActiveIndicator();
  const highlight = createGlassHighlight();
  const tooltip = createGlassTooltip("yavibe-sidebar-tooltip");
  const refraction = createGlassRefraction();
  tools.classList.add("yavibe-glass-panel");
  overlays.classList.add("yavibe-glass-theme");
  overlays.append(refraction, tooltip.element);

  let sidebar: HTMLElement | null = null;
  let active: HTMLElement | null = null;
  let favoriteRow: HTMLElement | null = null;
  let priorAriaCurrent: string | null = null;
  let frame = 0;
  let placement = 0;
  let sidebarWidth = Infinity;

  function schedule() {
    if (!frame) frame = requestAnimationFrame(sync);
  }

  function showTooltip(event: Event) {
    const element = event.target instanceof Element ? event.target.closest<HTMLElement>(ROW) : null;
    if (!element || !sidebar?.contains(element) || sidebar.dataset.yavibeSidebarSize !== "compact") return;
    const label = element.dataset.yavibeTooltip;
    if (!label) return;
    tooltip.show(element, label, sidebar.dataset.yavibeSidebar === "mobile" ? "top" : "right", event.type === "focusin");
  }

  function onPointerMove(event: PointerEvent) {
    if (!(event.target instanceof Node)) return;
    if (active?.contains(event.target)) highlight.move(indicator.element, event);
    else highlight.move(tools.contains(event.target) ? tools : null, event);
  }

  function press(event: PointerEvent) {
    if (event.button !== 0 || !(event.target instanceof Node)) return;
    tooltip.close();
    if (active?.contains(event.target)) indicator.element.dataset.pressed = "";
  }

  function release() {
    delete indicator.element.dataset.pressed;
  }

  function leave() {
    highlight.clear();
    release();
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key === "Escape") tooltip.close();
  }

  const mutations = new MutationObserver(schedule);
  const resize = new ResizeObserver((entries) => {
    const entry = entries.find(({ target }) => target === sidebar);
    if (!entry) return;
    sidebarWidth = entry.borderBoxSize[0]?.inlineSize ?? entry.contentRect.width;
    schedule();
  });
  const navigation = (window as Window & { navigation?: EventTarget }).navigation;

  function onScroll() {
    tooltip.close();
    schedule();
  }

  function clearActive() {
    if (!active) return;
    delete active.dataset.yavibeNavCurrent;
    if (priorAriaCurrent === null) active.removeAttribute("aria-current");
    else active.setAttribute("aria-current", priorAriaCurrent);
    active = null;
  }

  function observe() {
    mutations.disconnect();
    resize.disconnect();
    if (!sidebar) {
      mutations.observe(document.body, { childList: true, subtree: true });
      return;
    }
    mutations.observe(sidebar, { childList: true, subtree: true, attributes: true, attributeFilter: ["href"] });
    for (let parent = sidebar.parentElement; parent; parent = parent.parentElement) {
      mutations.observe(parent, { childList: true });
    }
    resize.observe(sidebar);
  }

  function disconnectSidebar() {
    if (sidebar) {
      sidebar.removeEventListener("scroll", onScroll, true);
      sidebar.removeEventListener("pointerover", showTooltip);
      sidebar.removeEventListener("pointerout", tooltip.dismiss);
      sidebar.removeEventListener("focusin", showTooltip);
      sidebar.removeEventListener("focusout", tooltip.dismiss);
      sidebar.removeEventListener("pointermove", onPointerMove);
      sidebar.removeEventListener("pointerdown", press);
      sidebar.removeEventListener("pointerleave", leave);
      sidebar.classList.remove("yavibe-glass-navigation", "yavibe-glass-theme");
      delete sidebar.dataset.yavibeSidebar;
      delete sidebar.dataset.yavibeSidebarSize;
    }
    clearActive();
    indicator.hide();
    indicator.element.remove();
    tools.remove();
    tooltip.close();
    highlight.clear();
  }

  function markRow(row: HTMLElement, key: SidebarRoute, label: string) {
    if (!row.classList.contains("yavibe-glass-button")) row.classList.add("yavibe-glass-button");
    if (row.dataset.yavibeNav !== key) row.dataset.yavibeNav = key;
    if (row.dataset.yavibeTooltip !== label) row.dataset.yavibeTooltip = label;
    if (!row.hasAttribute("aria-label")) row.setAttribute("aria-label", label);
    const icon = key === "favorites" ? row.querySelector(':scope > [data-test-id="PIN_COVER"]') : row.firstElementChild;
    icon?.toggleAttribute(key === "favorites" ? "data-yavibe-favorite-cover" : "data-yavibe-native-icon", true);
    icon?.nextElementSibling?.toggleAttribute("data-yavibe-nav-label", true);
  }

  function sync() {
    frame = 0;
    // The original client can replace body children on first hydration.
    if (!overlays.isConnected) document.body.append(overlays);
    const next = document.querySelector<HTMLElement>(NAVBAR);
    if (next !== sidebar) {
      disconnectSidebar();
      sidebar = next;
      sidebarWidth = Infinity;
      observe();
      if (sidebar) {
        sidebar.addEventListener("scroll", onScroll, true);
        sidebar.addEventListener("pointerover", showTooltip);
        sidebar.addEventListener("pointerout", tooltip.dismiss);
        sidebar.addEventListener("focusin", showTooltip);
        sidebar.addEventListener("focusout", tooltip.dismiss);
        sidebar.addEventListener("pointermove", onPointerMove, { passive: true });
        sidebar.addEventListener("pointerdown", press, { passive: true });
        sidebar.addEventListener("pointerleave", leave);
      }
    }
    const nativeNav = sidebar?.querySelector("nav");
    if (!sidebar || !nativeNav) return;
    const shell = Array.from(sidebar.children).find(
      (child): child is HTMLElement => child instanceof HTMLElement && child.contains(nativeNav),
    );
    if (!shell) return;

    const brand = bindServiceBrand(sidebar);
    const layout = brand ? "desktop" : "mobile";
    const size = layout === "mobile" || sidebarWidth < 144 ? "compact" : "expanded";
    const layoutChanged = sidebar.dataset.yavibeSidebar !== layout;
    const sizeChanged = sidebar.dataset.yavibeSidebarSize !== size;
    if (sizeChanged) {
      tooltip.close();
      sidebar.dataset.yavibeSidebarSize = size;
    }
    if (layoutChanged) sidebar.dataset.yavibeSidebar = layout;
    if (!sidebar.classList.contains("yavibe-glass-navigation")) sidebar.classList.add("yavibe-glass-navigation", "yavibe-glass-theme");
    shell.toggleAttribute("data-yavibe-sidebar-shell", true);
    nativeNav.toggleAttribute("data-yavibe-sidebar-navigation", true);
    const pins = shell.querySelector(PIN_LIST);
    const profile = shell.querySelector(PROFILE);
    const profileSlot = Array.from(shell.children).find(
      (child) => (profile && child.contains(profile)) || child.className.toString().includes("NavbarDesktopUserWidget_userProfileContainer"),
    );
    profileSlot?.toggleAttribute("data-yavibe-sidebar-profile", true);
    const scrollGroup = Array.from(shell.children).find((child) => child !== nativeNav && child.contains(nativeNav));
    if (layout === "desktop") scrollGroup?.toggleAttribute("data-yavibe-sidebar-scroll", true);
    if (layout === "mobile") {
      if (tools.previousElementSibling !== nativeNav) nativeNav.after(tools);
    } else {
      const toolAnchor = profileSlot ?? null;
      if (tools.parentElement !== shell || tools.nextElementSibling !== toolAnchor) shell.insertBefore(tools, toolAnchor);
    }
    if (indicator.element.parentElement !== sidebar) sidebar.append(indicator.element);

    const selected = activeSidebarRoute(new URL(location.href));
    // My Wave keeps its dark track background even in the native light theme.
    document.documentElement.toggleAttribute("data-yavibe-wave", selected === "wave");
    const links = new Map<SidebarRoute, HTMLElement>();
    for (const [key, route] of Object.entries(sidebarRoutes) as [keyof typeof sidebarRoutes, (typeof sidebarRoutes)[keyof typeof sidebarRoutes]][]) {
      const link = nativeNav.querySelector<HTMLAnchorElement>(`a[data-test-id="${route.testId}"]`);
      if (!link) continue;
      markRow(link, key, route.label);
      links.set(key, link);
    }
    const favoriteLink = Array.from(pins?.querySelectorAll<HTMLAnchorElement>("a[href]") ?? []).find(
      (link) => isFavoritesUrl(new URL(link.href, location.href)),
    );
    // The active native pin renders the contents directly and temporarily has no anchor.
    const nativeSelectedPin = selected === "favorites"
      ? pins?.querySelector<HTMLElement>('[data-test-id="PIN_ITEM"]:has(> [data-test-id="PIN_COVER"])')
      : null;
    const nextFavorite = favoriteLink ?? nativeSelectedPin ?? null;
    if (nextFavorite !== favoriteRow && favoriteRow) {
      delete favoriteRow.dataset.yavibeNav;
      delete favoriteRow.dataset.yavibeTooltip;
      favoriteRow.classList.remove("yavibe-glass-button");
      favoriteRow.closest('[data-test-id="PIN_ITEM"]')?.removeAttribute("data-yavibe-favorite-pin");
    }
    favoriteRow = nextFavorite;
    if (favoriteRow) {
      markRow(favoriteRow, "favorites", "Мне нравится");
      const pin = favoriteRow.closest('[data-test-id="PIN_ITEM"]');
      pin?.toggleAttribute("data-yavibe-favorite-pin", true);
      pin?.parentElement?.toggleAttribute("data-yavibe-pinned-content", true);
      links.set("favorites", favoriteRow);
    }

    const current = selected ? links.get(selected) ?? null : null;
    if (active !== current) {
      clearActive();
      active = current;
      if (active) {
        priorAriaCurrent = active.getAttribute("aria-current");
        active.dataset.yavibeNavCurrent = "";
        active.setAttribute("aria-current", "page");
      }
    }

    if (placement) cancelAnimationFrame(placement);
    const rail = sidebar;
    // Let the browser apply navigation markers and any native remount before measuring.
    placement = requestAnimationFrame(() => {
      placement = 0;
      if (!rail.isConnected || rail !== sidebar) return;
      const origin = rail.getBoundingClientRect();
      const bounds = active?.getBoundingClientRect();
      const clip = scrollGroup?.getBoundingClientRect();
      const width = active ? active.offsetWidth - 2 : 0;
      const height = active ? active.offsetHeight - 3 : 0;
      if (layout === "mobile") {
        // The desktop title bar can extend the original mobile rail below the viewport.
        const bottom = `${Math.max(0, Math.ceil(origin.bottom - document.documentElement.clientHeight))}px`;
        if (shell.style.getPropertyValue("--yavibe-rail-safe-bottom") !== bottom) shell.style.setProperty("--yavibe-rail-safe-bottom", bottom);
      }
      if (!bounds || width <= 0 || height <= 0 ||
        (layout === "desktop" && clip && (bounds.bottom <= clip.top || bounds.top >= clip.bottom))) {
        indicator.hide();
        return;
      }
      indicator.place({
        x: bounds.left + (bounds.width - width) / 2 - origin.left,
        y: bounds.top + (bounds.height - height) / 2 - origin.top,
        width,
        height,
      }, layoutChanged || sizeChanged);
    });
  }

  window.addEventListener("resize", schedule);
  window.addEventListener("popstate", schedule);
  window.addEventListener("keydown", onKeydown);
  window.addEventListener("pointerup", release);
  window.addEventListener("pointercancel", release);
  navigation?.addEventListener("currententrychange", schedule);
  observe();
  sync();

  return () => {
    if (frame) cancelAnimationFrame(frame);
    if (placement) cancelAnimationFrame(placement);
    document.documentElement.removeAttribute("data-yavibe-wave");
    mutations.disconnect();
    resize.disconnect();
    window.removeEventListener("resize", schedule);
    window.removeEventListener("popstate", schedule);
    window.removeEventListener("keydown", onKeydown);
    window.removeEventListener("pointerup", release);
    window.removeEventListener("pointercancel", release);
    navigation?.removeEventListener("currententrychange", schedule);
    disconnectSidebar();
    tooltip.element.remove();
    refraction.remove();
    overlays.remove();
  };
}
