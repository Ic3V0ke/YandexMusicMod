import { EASE_OUT, animate, canAnimate, duration } from "../../app-animations/motion";
import { createGlassActiveIndicator } from "../glass/active-indicator";
import { createGlassHighlight } from "../glass/highlight";
import { bindCoverFeedback } from "./cover-feedback";
import { bindCatalogNavigation, type CatalogNavigation } from "./navigation";
import { catalogPage, collectionLinks } from "./routes";
import { bindDetentWheel } from "./scroll";
import "./catalog.css";

const optics = '[class*="AnimatedSearchInput_root__"], [class*="SearchPlaylistInput_root__"]';
const tabs = '[data-test-id="TAB_CAROUSEL"], [data-yavibe-collection-links]';
const selected = '[role="tab"][aria-selected="true"], [aria-current="page"]';
const contextMenu = '[role="menu"][aria-labelledby]';
const collectionHeader = '[class*="CollectionPageHeader_staticContent__"]';
const artwork = '[data-test-id="ENTITY_HEADER"] img[data-test-id="ENTITY_COVER_IMAGE"]';
const hero = '[class*="PlaylistPageHeader_header__"], [class*="CommonAlbumPage_header__"], [class*="ArtistPage_header__"]';
const results = '[data-test-id^="SEARCH_PAGE_RESULTS_"], [class*="SearchMixed_root__"], [class*="SearchPage_main__"]';
const changes = `${optics}, ${tabs}, ${collectionHeader}, [data-test-id="ENTITY_HEADER"], ${results}`;
type Lens = ReturnType<typeof createGlassActiveIndicator>;

function collectionNavigation() {
  const rail = document.createElement("nav");
  rail.dataset.yavibeCollectionLinks = "";
  rail.setAttribute("aria-label", "Разделы коллекции");
  for (const [path, name] of collectionLinks) {
    const link = document.createElement("a");
    link.href = path;
    link.textContent = name;
    if (path === "/collection") link.setAttribute("aria-current", "page");
    rail.append(link);
  }
  rail.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const link = (event.target as Element).closest("a");
    const router = (window as Window & { next?: { router: { push: (path: string) => Promise<boolean> } } }).next?.router;
    const path = link?.getAttribute("href");
    if (!router || !path) return;
    event.preventDefault();
    if (path !== location.pathname) void router.push(path).catch(() => {});
  });
  return rail;
}

/** Decorate the service's live views while the original router, data and events stay in charge. */
export function bindCatalog() {
  const navigation = (window as Window & { navigation?: CatalogNavigation }).navigation;
  const listeners = new AbortController();
  const { signal } = listeners;
  const rail = collectionNavigation();
  const highlight = createGlassHighlight();
  const lenses = new Map<HTMLElement, { lens: Lens; host: HTMLElement }>();
  const dirtyNodes = new MutationObserver(onMutation);
  const selection = new MutationObserver(schedule);
  const geometry = new ResizeObserver((entries) => {
    for (const { target, contentRect } of entries) {
      if (target === main) updateCatalogWidth(main, contentRect.width);
    }
    if (lenses.size) scheduleLenses();
  });
  const media = window.matchMedia("(prefers-reduced-motion: reduce)");
  const navigator = bindCatalogNavigation(navigation, () => page, schedule);
  bindCoverFeedback(signal);
  let main: HTMLElement | null = null;
  let page: HTMLElement | null = null;
  let liked: HTMLElement | null = null;
  let wheelTarget: HTMLElement | null = null;
  let disposeWheel: (() => void) | null = null;
  let frame = 0;
  let lensFrame = 0;
  let resultKey = "";
  let resultAnimation: Animation | null = null;
  let selectedPath = "";

  function schedule() {
    if (!frame) frame = requestAnimationFrame(sync);
  }

  function updateCatalogWidth(region: HTMLElement, width: number) {
    if (width <= 0) return;
    const unit = `${width / 100}px`;
    if (region.style.getPropertyValue("--catalog-unit") !== unit) region.style.setProperty("--catalog-unit", unit);
    const size = width <= 490 ? "compact" : width <= 700 ? "narrow" : undefined;
    if (region.dataset.yavibeCatalogSize === size) return;
    if (size) region.dataset.yavibeCatalogSize = size;
    else delete region.dataset.yavibeCatalogSize;
  }

  function syncCatalogWheel(scroller: HTMLElement | null) {
    if (wheelTarget === scroller) return;
    disposeWheel?.();
    wheelTarget = scroller;
    disposeWheel = scroller ? bindDetentWheel(scroller) : null;
  }

  function onMutation(records: MutationRecord[]) {
    if (page && !page.isConnected || main && !main.isConnected) {
      schedule();
      return;
    }
    if (!catalogPage(new URL(location.href))) return;
    if (!page) {
      schedule();
      return;
    }
    for (const { target, addedNodes } of records) {
      if (main?.contains(target)) continue;
      for (const node of Array.from(addedNodes)) {
        if (!(node instanceof HTMLElement)) continue;
        const menus = Array.from(node.querySelectorAll<HTMLElement>(contextMenu));
        if (node.matches(contextMenu)) menus.unshift(node);
        for (const menu of menus) {
          const label = menu.getAttribute("aria-labelledby");
          const trigger = label && document.getElementById(label);
          if (trigger && (main?.contains(trigger) || trigger.closest("[data-yavibe-catalog-menu]"))) {
            menu.dataset.yavibeCatalogMenu = "";
          }
        }
      }
    }
    if (records.some(({ target, addedNodes }) =>
      target === main || target === page ||
      (target instanceof Element && page!.contains(target) &&
        (Boolean(target.closest(tabs)) || Array.from(addedNodes).some((node) =>
          node instanceof Element && (node.matches(changes) || node.querySelector(changes))))) ||
      (target instanceof Element && target.matches(results)))) schedule();
  }

  function removeLens(container: HTMLElement, entry: { lens: Lens; host: HTMLElement }) {
    entry.lens.hide();
    entry.host.remove();
    container.removeAttribute("data-yavibe-catalog-lens");
    geometry.unobserve(container);
    lenses.delete(container);
  }

  function scheduleLenses() {
    if (lensFrame) return;
    lensFrame = requestAnimationFrame(() => {
      lensFrame = 0;
      const snap = !canAnimate();
      const bounds = Array.from(lenses, ([container, { lens }]) => {
        const active = container.querySelector<HTMLElement>(selected);
        const item = active?.getBoundingClientRect();
        if (!item?.width) return { lens, box: null };
        const region = container.getBoundingClientRect();
        return { lens, box: {
          x: item.left - region.left + container.scrollLeft - container.clientLeft,
          y: item.top - region.top + container.scrollTop - container.clientTop,
          width: item.width,
          height: item.height,
        } };
      });
      for (const { lens, box } of bounds) {
        if (box) lens.place(box, snap);
        else lens.hide();
      }
    });
  }

  function syncLenses(region: HTMLElement) {
    const activeRails = new Set(Array.from(region.querySelectorAll<HTMLElement>(tabs)));
    if (rail.isConnected) activeRails.add(rail);
    for (const [container, entry] of lenses) {
      if (!activeRails.has(container) || !region.contains(container)) removeLens(container, entry);
    }
    for (const container of activeRails) {
      if (!region.contains(container)) continue;
      if (!container.querySelector(selected)) {
        const entry = lenses.get(container);
        if (entry) removeLens(container, entry);
        continue;
      }
      let entry = lenses.get(container);
      if (!entry || !entry.host.isConnected) {
        if (entry) removeLens(container, entry);
        const lens = createGlassActiveIndicator();
        const host = document.createElement(container.localName === "ol" ? "li" : "span");
        host.dataset.yavibeCatalogLensHost = "";
        host.setAttribute("aria-hidden", "true");
        host.append(lens.element);
        container.prepend(host);
        container.dataset.yavibeCatalogLens = "";
        geometry.observe(container);
        entry = { lens, host };
        lenses.set(container, entry);
      }
    }
    if (lenses.size) scheduleLenses();
  }

  function revealResults(url: URL, region: HTMLElement) {
    if (!url.searchParams.get("text")) {
      resultKey = "";
      return;
    }
    const root = region.querySelector<HTMLElement>(results);
    if (!root?.querySelector('a[href], [data-test-id="TRACK_PLAYLIST"]')) return;
    const key = `${url.search}:${root.dataset.testId ?? ""}`;
    if (resultKey === key) return;
    resultKey = key;
    resultAnimation?.cancel();
    // Animate the first real result group once, leaving the scrollbox and virtual lists alone.
    const first = root.querySelector<HTMLElement>('[class*="SearchBestResults_root__"], [data-test-id="BLOCK_HEADER"], [data-test-id="SEARCH_TRACK_CARD"], [class*="CommonTrack_root__"]');
    resultAnimation = animate(first, [{ opacity: .73, translate: "0 3px" }, { opacity: 1, translate: "0 0" }], {
      duration: duration(160), easing: EASE_OUT,
    });
  }

  function clearRegion() {
    if (lensFrame) cancelAnimationFrame(lensFrame);
    lensFrame = 0;
    if (main) {
      geometry.unobserve(main);
      main.classList.remove("yavibe-glass-theme");
      main.removeAttribute("data-yavibe-catalog");
      main.removeAttribute("data-yavibe-catalog-size");
      main.style.removeProperty("--catalog-unit");
    }
    syncCatalogWheel(null);
    liked?.removeAttribute("data-yavibe-likes-page");
    liked = null;
    for (const [container, entry] of lenses) removeLens(container, entry);
    selection.disconnect();
    rail.remove();
    highlight.clear();
    resultAnimation?.cancel();
    resultAnimation = null;
    resultKey = "";
    page = null;
    main = null;
  }

  function sync() {
    frame = 0;
    const url = new URL(location.href);
    const route = catalogPage(url);
    const nextMain = document.querySelector<HTMLElement>("main");
    const nextPage = route && nextMain?.querySelector<HTMLElement>(route.selector);
    if (!route || !nextMain || !nextPage) {
      if (main) clearRegion();
      return;
    }
    if (nextPage !== page || nextMain !== main || main.dataset.yavibeCatalog !== route.kind) {
      clearRegion();
      main = nextMain;
      page = nextPage;
      main.classList.add("yavibe-glass-theme");
      main.dataset.yavibeCatalog = route.kind;
      geometry.observe(main);
      selection.observe(main, { subtree: true, attributes: true, attributeFilter: ["aria-selected", "aria-current"] });
      if (route.kind === "likes") {
        liked = page.closest<HTMLElement>('[class*="PlaylistPage_wrapper__"]');
        liked?.setAttribute("data-yavibe-likes-page", "");
      }
    }
    if (!wheelTarget?.isConnected) {
      let scroller = nextPage.querySelector<HTMLElement>('[data-test-id="virtuoso-scroller"], [class*="VirtualScroll_scroller"], [data-overlayscrollbars-viewport], [class*="SearchMixed_root__"]');
      // Collection and Search can use the native page viewport rather than a virtual list.
      if (!scroller) {
        for (let node: HTMLElement | null = nextPage; node && nextMain.contains(node); node = node.parentElement) {
          if (/^(auto|scroll|overlay)$/.test(getComputedStyle(node).overflowY)) { scroller = node; break; }
        }
      }
      syncCatalogWheel(scroller);
    }
    if (route.kind === "collection") {
      const header = main.querySelector(collectionHeader);
      if (header && rail.parentElement !== header) header.append(rail);
    }
    nextPage.querySelector(hero)?.toggleAttribute("data-yavibe-catalog-hero", true);
    for (const input of Array.from(main.querySelectorAll<HTMLElement>(optics))) {
      if (!input.hasAttribute("data-yavibe-catalog-optics")) input.dataset.yavibeCatalogOptics = "";
    }
    if (selectedPath !== url.pathname + url.search) {
      resultAnimation?.cancel();
      selectedPath = url.pathname + url.search;
    }
    syncLenses(main);
    if (route.kind === "search") revealResults(url, nextPage);
    navigator.update(nextPage);
  }

  navigation?.addEventListener("currententrychange", schedule, { signal });
  window.addEventListener("popstate", schedule, { signal });
  media.addEventListener("change", schedule, { signal });
  document.addEventListener("load", (event) => {
    if (event.target instanceof HTMLImageElement && main?.contains(event.target) && event.target.matches(artwork)) schedule();
  }, { capture: true, signal });
  document.addEventListener("pointermove", (event) => {
    if (event.target instanceof Element) {
      highlight.move(event.target.closest<HTMLElement>("[data-yavibe-catalog-optics]"), event);
    }
  }, { passive: true, signal });
  document.addEventListener("pointerout", (event) => {
    if (!event.relatedTarget) highlight.clear();
  }, { passive: true, signal });
  document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.repeat || (event.key !== "Enter" && event.key !== " ")) return;
    const button = event.target;
    if (!(button instanceof HTMLButtonElement) || button.disabled || !main?.contains(button)) return;
    if (!button.matches('[data-test-id="SEARCH_PAGE_SEARCH_INPUT_RESET_BUTTON"], [data-test-id="SEARCH_PLAYLIST_INPUT_RESET_BUTTON"]')) return;
    event.preventDefault();
    button.click();
  }, { signal });
  dirtyNodes.observe(document.body, { childList: true, subtree: true });
  sync();

  return () => {
    if (frame) cancelAnimationFrame(frame);
    listeners.abort();
    dirtyNodes.disconnect();
    geometry.disconnect();
    navigator.dispose();
    clearRegion();
  };
}
