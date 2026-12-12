import { describe, expect, test } from "bun:test";
import { activeSidebarRoute, isFavoritesUrl, type SidebarRoute } from "../src/mod/features/ui/sidebar/routes";

const internalUrl = (path: string) => new URL(`music-application://desktop${path}`);

describe("native sidebar routes", () => {
  test.each([
    ["/", "wave"],
    ["/search?q=focus", "search"],
    ["/search/history", "search"],
    ["/collection/playlist?kind=40", "collection"],
    ["/mymusic/downloads/tracks", "collection"],
    ["/playlists?playlistUuid=lk.example", "favorites"],
    ["/playlists?playlistUuid=cu.example", null],
    ["/landing?skeleton=main", null],
    ["/concerts", null],
    ["/non-music", null],
  ] satisfies [string, SidebarRoute | null][])("maps %s", (path, active) => {
    expect(activeSidebarRoute(internalUrl(path))).toBe(active);
  });

  test("identifies the native liked-tracks pin by route and playlist kind", () => {
    expect(isFavoritesUrl(internalUrl("/playlists?from=desktop&playlistUuid=lk.example"))).toBe(true);
    expect(isFavoritesUrl(internalUrl("/album?playlistUuid=lk.example"))).toBe(false);
    expect(isFavoritesUrl(internalUrl("/playlists?title=Мне нравится"))).toBe(false);
  });
});
