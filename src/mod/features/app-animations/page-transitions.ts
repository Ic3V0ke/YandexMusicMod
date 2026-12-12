import { activeSidebarRoute, type SidebarRoute } from "../ui/sidebar/routes";
import { catalogPage } from "../ui/catalog/routes";
import { animate, EASE_OUT, EASE_IN, EASE_SPRING, canAnimate, distance, duration, retargetAnimation } from "./motion";

const PAGE: Record<SidebarRoute, string> = {
  search: '[data-test-id="SEARCH_PAGE"] [class*="SearchPage_header__"], [data-test-id="SEARCH_PAGE"] [class*="SearchPage_input__"]',
  wave: '[data-yavibe-wave-layout] .yavibe-wave-heading',
  collection: '[class*="CollectionPageHeader_staticHeader__"], [data-test-id="COLLECTION_PLAYLISTS_PAGE_STATIC_HEADER"], [data-test-id="COLLECTION_ALBUMS_PAGE_STATIC_HEADER"], [data-test-id="COLLECTION_ARTISTS_PAGE"] [data-test-id="TEXT_HEADER"]',
  favorites: '[data-test-id="PLAYLIST_PAGE"] [data-test-id="ENTITY_TITLE"]',
};
const POSITION: Record<SidebarRoute, number> = { search: 0, wave: 1, collection: 2, favorites: 3 };
const TITLE = '[data-test-id="ENTITY_TITLE"], [data-test-id="TEXT_HEADER"], h1, [role="heading"][aria-level="1"]';

function surface(main: HTMLElement | null, route: SidebarRoute | null, url: URL) {
  if (!main) return null;
  const catalog = catalogPage(url);
  const scope = catalog ? main.querySelector(catalog.selector) : main;
  if (!scope) return null;
  const named = route && (scope.matches(PAGE[route]) ? scope as HTMLElement : scope.querySelector<HTMLElement>(PAGE[route]));
  return named || scope.querySelector<HTMLElement>(TITLE) ||
    (url.pathname === "/collection" ? main.querySelector<HTMLElement>(PAGE.collection) : null);
}

function reveal(node: HTMLElement, previous: Animation | null, from: SidebarRoute | null, to: SidebarRoute | null, waiting: number) {
  const side = from && to && POSITION[from] > POSITION[to] ? -1 : 1;
  let start: Keyframe = { opacity: .8 };
  let end: Keyframe = { opacity: 1 };
  let length = 200;
  if (waiting < 480 && to !== "wave") {
    const delta = to === "search" || to === "favorites" ? `${distance(8) * side}px 0` : `0 ${distance(6)}px`;
    const [x, y] = delta.split(" ");
    start = { opacity: .84, transform: "translate3d(" + x + "," + y + ",0)" };
    end = { opacity: 1, transform: "translate3d(0,0,0)" };
    length = 225;
    if (to === "favorites") {
      start.transform += " scale(.994)";
      end.transform += " scale(1)";
    }
  }
  previous?.cancel();
  return animate(node, [start, end], {
    duration: duration(length), easing: to === "favorites" ? EASE_SPRING : EASE_OUT,
    id: `yavibe-enter-${to ?? "page"}`,
  });
}

/** Only an identifiable heading moves. Virtual lists and the shader stay in their own layers. */
export function startPageTransitions() {
  let url = new URL(location.href);
  let current = activeSidebarRoute(url);
  let main = document.querySelector<HTMLElement>("main");
  let visible = surface(main, current, url);
  let effect: Animation | null = null;
  let timer = 0;
  let frame = 0;
  let pending: { previous: SidebarRoute | null; started: number; old: HTMLElement | null; text: string | null } | null = null;
  const observer = new MutationObserver(schedule);
  const events = new AbortController();

  function disarm() {
    observer.disconnect();
    clearTimeout(timer);
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    pending = null;
  }

  function watch(target: HTMLElement | null) {
    observer.disconnect();
    if (!target) {
      observer.observe(document.body, { childList: true, subtree: true });
      return;
    }
    observer.observe(target, { childList: true, characterData: true, subtree: true });
    for (let parent = target.parentElement; parent; parent = parent.parentElement) {
      observer.observe(parent, { childList: true });
    }
  }

  function schedule() {
    if (pending && !frame) frame = requestAnimationFrame(sync);
  }

  function sync() {
    frame = 0;
    if (!pending) return;
    const candidate = document.querySelector<HTMLElement>("main");
    if (candidate !== main) {
      main = candidate;
      watch(main);
    }
    const next = surface(main, current, url);
    if (!next || next === pending.old && next.textContent === pending.text) return;
    visible = next;
    effect = reveal(visible, effect, pending.previous, current, performance.now() - pending.started);
    disarm();
  }

  function onNavigate() {
    const next = new URL(location.href);
    if (next.pathname === url.pathname && next.search === url.search) return;
    const searchEdit = activeSidebarRoute(next) === "search" && activeSidebarRoute(url) === "search" && next.pathname === url.pathname;
    const previous = current;
    url = next;
    current = activeSidebarRoute(url);
    disarm();
    if (!canAnimate() || searchEdit) return;
    pending = { previous, started: performance.now(), old: visible, text: visible?.textContent ?? null };
    watch(main?.isConnected ? main : null);
    timer = window.setTimeout(disarm, 1700);
    schedule();
  }

  function starting(event: Event) {
    if (!canAnimate() || !visible?.isConnected) return;
    const destination = (event as Event & { destination?: { url: string; sameDocument?: boolean } }).destination;
    if (!destination?.url || destination.sameDocument === false) return;
    const next = new URL(destination.url);
    if (next.protocol !== url.protocol || next.host !== url.host || next.pathname === url.pathname) return;
    effect = retargetAnimation(visible, effect, { opacity: 1 }, { opacity: .82 }, {
      duration: duration(115), easing: EASE_IN, id: "yavibe-leaving-page",
    });
  }

  const navigation = (window as Window & { navigation?: EventTarget }).navigation;
  navigation?.addEventListener("navigate", starting, { signal: events.signal });
  navigation?.addEventListener("currententrychange", onNavigate, { signal: events.signal });
  if (!navigation) window.addEventListener("popstate", onNavigate, { signal: events.signal });

  return () => {
    events.abort();
    disarm();
    effect?.cancel();
  };
}
