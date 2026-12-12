import { ARTWORK_FLIGHT, animate, canAnimate, duration, subscribeMotion } from "../../app-animations/motion";
import { artworkDestination, catalogPage } from "./routes";

export type CatalogNavigation = EventTarget & {
  currentEntry?: { key: string };
};

const virtualPlaylist = '[data-test-id="virtuoso-scroller"]';
const scrollers = [
  virtualPlaylist,
  '[data-test-id="SEARCH_PAGE_CONTENT"]',
  '[class*="CommonAlbumPage_content__"]',
].join(", ");
const cover = 'img[data-test-id="ENTITY_COVER_IMAGE"]';
const coverCard = [
  '[data-test-id="ALBUM_ITEM"]',
  '[data-test-id="PLAYLIST_ITEM"]',
  '[data-test-id="BLOCK_HEADER"]',
  '[class*="AlbumCard_root__"]',
  '[class*="PlaylistCard_root__"]',
].join(", ");
const artworkImage = `${cover}, [data-test-id="BLOCK_HEADER_COVER"]`;

function isLocal(url: URL) {
  return url.protocol === location.protocol && url.host === location.host;
}

function artworkKey(image: HTMLImageElement) {
  const url = new URL(image.currentSrc || image.src, location.href);
  return url.host + url.pathname.replace(/\/\d+x\d+[^/]*$/, "");
}

function primaryScroller(page: HTMLElement) {
  if (page.matches('[data-test-id="PLAYLIST_PAGE"]')) {
    const list = page.querySelector<HTMLElement>(virtualPlaylist);
    if (list) return list;
  }
  if (/(auto|scroll)/.test(getComputedStyle(page).overflowY)) return page;
  return page.querySelector<HTMLElement>(scrollers) ?? page;
}

export function bindCatalogNavigation(navigation: CatalogNavigation | undefined, currentPage: () => HTMLElement | null, schedule: () => void) {
  const positions = new Map<string, number>();
  const listeners = new AbortController();
  const { signal } = listeners;
  let clicked: { key: string; image: HTMLImageElement; bounds: DOMRect; time: number } | null = null;
  let flight: HTMLImageElement | null = null;
  let flying: Animation | null = null;
  let target: HTMLImageElement | null = null;
  let flightUntil = 0;
  let restore: { key: string; top: number; appliedAt?: number } | null = null;
  let restoreTimer = 0;
  let restoreRetry = 0;

  function finishFlight() {
    flying?.cancel();
    flying = null;
    flight?.remove();
    flight = null;
    target?.removeAttribute("data-yavibe-artwork-target");
    target = null;
  }

  function cancelRestore() {
    window.clearTimeout(restoreTimer);
    window.clearTimeout(restoreRetry);
    restoreRetry = 0;
    restore = null;
  }

  document.addEventListener("click", (event) => {
    clicked = null;
    if (!canAnimate() || event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (!(event.target instanceof Element) || !event.target.closest("[data-yavibe-catalog]")) return;
    const anchor = event.target.closest<HTMLAnchorElement>("a[href]");
    if (!anchor) return;
    const url = new URL(anchor.href);
    const key = isLocal(url) && artworkDestination(url);
    const image = anchor.closest(coverCard)?.querySelector<HTMLImageElement>(artworkImage);
    if (!key || !image?.complete || !image.naturalWidth) return;
    const bounds = image.getBoundingClientRect();
    if (!bounds.width || bounds.bottom < 0 || bounds.top > innerHeight) return;
    clicked = { key, image, bounds, time: performance.now() };
  }, { capture: true, signal });

  navigation?.addEventListener("navigate", (event) => {
    const change = event as Event & { destination?: { url: string; key: string; sameDocument: boolean }; navigationType: string };
    const destination = change.destination;
    // Next replaces its own history state after mounting a route. The visible page hasn't changed.
    if (change.navigationType === "replace" && destination?.url === location.href) return;
    finishFlight();
    cancelRestore();
    flightUntil = 0;
    const key = navigation.currentEntry?.key;
    const source = currentPage();
    if (source && key) {
      positions.delete(key);
      positions.set(key, primaryScroller(source).scrollTop);
      if (positions.size > 64) positions.delete(positions.keys().next().value!);
    }

    if (!destination?.sameDocument) {
      clicked = null;
      return;
    }
    const url = new URL(destination.url);
    if (!isLocal(url) || !catalogPage(url)) {
      clicked = null;
      return;
    }
    const top = positions.get(destination.key);
    if (change.navigationType === "traverse" && top !== undefined) {
      restore = { key: destination.key, top };
      restoreTimer = window.setTimeout(cancelRestore, 2300);
    }
    if (clicked && artworkDestination(url) === clicked.key && performance.now() - clicked.time < 450) {
      flightUntil = performance.now() + 950;
    } else {
      clicked = null;
    }
  }, { signal });

  window.addEventListener("resize", () => {
    flightUntil = 0;
    finishFlight();
  }, { signal });
  const unsubscribe = subscribeMotion(() => {
    if (canAnimate()) return;
    finishFlight();
    flightUntil = 0;
  });
  document.addEventListener("wheel", cancelRestore, { capture: true, passive: true, signal });
  document.addEventListener("pointerdown", cancelRestore, { capture: true, signal });
  document.addEventListener("keydown", cancelRestore, { capture: true, signal });

  return {
    update(page: HTMLElement) {
      if (restore && !restoreRetry && navigation?.currentEntry?.key === restore.key) {
        const scroll = primaryScroller(page);
        if (scroll.scrollHeight - scroll.clientHeight >= restore.top - 1) {
          if (Math.abs(scroll.scrollTop - restore.top) > 1) scroll.scrollTop = restore.top;
          const now = performance.now();
          restore.appliedAt ??= now;
          if (!scroll.matches(virtualPlaylist) || now - restore.appliedAt >= 420) cancelRestore();
        }
        if (restore) {
          // A remounted playlist can adjust its own offset as the virtual rows and header are measured.
          restoreRetry = window.setTimeout(() => {
            restoreRetry = 0;
            schedule();
          }, 85);
        }
      }

      if (!flightUntil || !clicked || performance.now() > flightUntil || !canAnimate()) return;
      const { image, bounds, key } = clicked;
      if (artworkDestination(new URL(location.href)) !== key) return;
      const destination = page.querySelector<HTMLImageElement>(`[data-test-id="ENTITY_HEADER"] ${cover}`);
      if (!destination?.complete || !destination.naturalWidth || !destination.getBoundingClientRect().width) return;
      flightUntil = 0;
      clicked = null;
      if (artworkKey(image) !== artworkKey(destination)) return;
      const end = destination.getBoundingClientRect();
      const overlay = new Image();
      overlay.src = destination.currentSrc || destination.src;
      overlay.alt = "";
      overlay.setAttribute("aria-hidden", "true");
      overlay.className = "yavibe-catalog-flying-artwork";
      Object.assign(overlay.style, {
        left: `${end.left}px`, top: `${end.top}px`, width: `${end.width}px`, height: `${end.height}px`,
        borderRadius: getComputedStyle(destination).borderRadius,
      });
      flight = overlay;
      document.body.append(overlay);
      flying = animate(overlay, [
        { transform: `translate(${bounds.left - end.left}px,${bounds.top - end.top}px) scale(${bounds.width / end.width},${bounds.height / end.height})` },
        { transform: "none" },
      ], { duration: duration(310), easing: ARTWORK_FLIGHT, fill: "both" });
      if (!flying) {
        finishFlight();
        return;
      }
      target = destination;
      target.setAttribute("data-yavibe-artwork-target", "");
      const started = flying;
      const clear = () => { if (flying === started) finishFlight(); };
      flying.onfinish = clear;
      flying.oncancel = clear;
    },
    dispose() {
      listeners.abort();
      unsubscribe();
      cancelRestore();
      finishFlight();
    },
  };
}
