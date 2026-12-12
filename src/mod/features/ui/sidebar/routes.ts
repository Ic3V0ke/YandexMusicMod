export const sidebarRoutes = {
  search: { testId: "NAVBAR_NAVIGATION_ITEM_SEARCH", label: "Поиск" },
  wave: { testId: "NAVBAR_NAVIGATION_ITEM_HOME", label: "Моя волна" },
  collection: { testId: "NAVBAR_NAVIGATION_ITEM_COLLECTION", label: "Коллекция" },
} as const;

export type SidebarRoute = keyof typeof sidebarRoutes | "favorites";

export function isFavoritesUrl(url: URL): boolean {
  return url.pathname === "/playlists" && (url.searchParams.get("playlistUuid")?.startsWith("lk.") ?? false);
}

export function activeSidebarRoute(url: URL): SidebarRoute | null {
  if (isFavoritesUrl(url)) return "favorites";
  if (url.pathname === "/") return "wave";
  if (/^\/search(?:\/|$)/.test(url.pathname)) return "search";
  if (/^\/(?:collection|mymusic)(?:\/|$)/.test(url.pathname)) return "collection";
  return null;
}
