import { getSonata } from "../stats/playback";
import { EASE_OUT, distance, duration, retargetAnimation } from "../app-animations/motion";

type Artist = { id?: number | string; name?: string };
type TrackMeta = {
  id?: number | string;
  realId?: number | string;
  title?: string;
  version?: string;
  artists?: Artist[];
  albums?: { id?: number | string }[];
  coverUri?: string;
  ogImage?: string;
  contentWarning?: string;
};

type AppRouter = { push: (href: string) => void };
type TrackDialog = { open: (track: { trackId: string; albumId?: number | string }) => void };

let trackDialog: TrackDialog | undefined;

function showTrack(trackId: string, albumId?: number | string) {
  if (!trackDialog) {
    type Fiber = { tag?: number; memoizedProps?: { value?: { track?: TrackDialog } }; child?: Fiber; sibling?: Fiber };
    const host = document as unknown as Record<string, Fiber>;
    const root = Object.keys(document).find((key) => key.startsWith("__reactContainer$"));
    const stack = root ? [host[root]] : [];
    while (stack.length) {
      const fiber = stack.pop();
      if (!fiber) continue;
      const store = fiber.memoizedProps?.value?.track;
      if (fiber.tag === 10 && typeof store?.open === "function") {
        trackDialog = store;
        break;
      }
      stack.push(fiber.child, fiber.sibling);
    }
  }
  if (trackDialog) trackDialog.open({ trackId, albumId });
  else if (albumId) (window as Window & { next?: { router?: AppRouter } }).next?.router?.push(`/album?albumId=${encodeURIComponent(String(albumId))}`);
}

export function readWaveTrack(): TrackMeta | null {
  const meta = getSonata()?.state?.queueState?.currentEntity?.value?.entity?.data?.meta as TrackMeta | undefined;
  return meta?.id ? meta : null;
}

function nativeLink(label: string, href: string): HTMLAnchorElement {
  const link = document.createElement("a");
  link.textContent = label;
  link.title = label;
  link.href = href;
  link.addEventListener("click", (event) => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const router = (window as Window & { next?: { router?: AppRouter } }).next?.router;
    if (!router) return;
    event.preventDefault();
    router.push(href);
  });
  return link;
}

export function createWaveTrack() {
  const element = document.createElement("div");
  element.dataset.yavibeWaveTrack = "";
  const name = document.createElement("div");
  name.className = "yavibe-wave-track-name";
  const artists = document.createElement("div");
  artists.className = "yavibe-wave-artists";
  const version = document.createElement("div");
  version.className = "yavibe-wave-version";
  element.append(name, artists, version);
  let signature: string | undefined;
  let animation: Animation | null = null;

  function update(track: TrackMeta | null, explicitMark: Element | null) {
    const key = JSON.stringify([track?.id, track?.title, track?.artists?.map(({ id, name }) => [id, name]), track?.version, !!explicitMark]);
    if (key === signature) return;
    signature = key;
    name.replaceChildren();
    artists.replaceChildren();
    version.textContent = track?.version ?? "";
    if (!track?.id) return;

    const album = track.albums?.[0]?.id;
    const title = document.createElement("button");
    title.type = "button";
    title.textContent = track.title || "Без названия";
    title.title = title.textContent;
    const trackId = String(track.realId ?? track.id).split(":")[0]!;
    // The original “Go to track” menu opens a dialog in the existing player route.
    title.addEventListener("click", () => showTrack(trackId, album));
    name.append(title);
    if (explicitMark) {
      const badge = explicitMark.cloneNode(true) as HTMLElement;
      badge.removeAttribute("id");
      badge.dataset.yavibeWaveExplicit = "";
      badge.setAttribute("aria-label", "Ненормативная лексика");
      name.append(badge);
    }
    for (const artist of track.artists ?? []) {
      if (!artist.name) continue;
      if (artists.childNodes.length) artists.append(", ");
      if (artist.id) artists.append(nativeLink(artist.name, `/artist?artistId=${encodeURIComponent(String(artist.id))}`));
      else artists.append(artist.name);
    }

    animation = retargetAnimation(element, animation,
      { opacity: .66, translate: `0 ${distance(4)}px` }, { opacity: 1, translate: "0 0" },
      { duration: duration(220), easing: EASE_OUT });
  }

  return { element, update };
}
