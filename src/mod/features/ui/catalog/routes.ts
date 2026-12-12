import { isFavoritesUrl } from "../sidebar/routes";

export const collectionLinks = [
  ["/collection", "Обзор"],
  ["/collection/playlists", "Плейлисты"],
  ["/collection/albums", "Альбомы"],
  ["/collection/artists", "Исполнители"],
] as const;

const pages = {
  collection: '[class*="CollectionPage_root__"]',
  playlists: '[data-test-id="COLLECTION_PLAYLISTS_PAGE"]',
  albums: '[data-test-id="COLLECTION_ALBUMS_PAGE"]',
  artists: '[data-test-id="COLLECTION_ARTISTS_PAGE"]',
  search: '[data-test-id="SEARCH_PAGE"]',
  playlist: '[data-test-id="PLAYLIST_PAGE"]',
  likes: '[data-test-id="PLAYLIST_PAGE"]',
  album: '[data-test-id="ALBUM_PAGE"]',
  artist: '[data-test-id="ARTIST_PAGE"], [class*="ArtistTracksPage_root__"], [class*="ArtistAlbumsPage_root__"], [class*="ArtistPlaylistsPage_root__"]',
};

export function catalogPage(url: URL) {
  const path = url.pathname;
  const kinds = {
    "/collection": "collection",
    "/collection/playlists": "playlists",
    "/collection/albums": "albums",
    "/collection/artists": "artists",
    "/search": "search",
    "/search/history": "search",
    "/album": "album",
    "/album/track": "album",
    "/playlists": isFavoritesUrl(url) ? "likes" : "playlist",
    "/users/playlists": "playlist",
  } as const;
  const kind = kinds[path as keyof typeof kinds] ?? (/^\/artist(?:\/|$)/.test(path) ? "artist" : null);
  return kind ? { kind, selector: pages[kind] } : null;
}

export function artworkDestination(url: URL) {
  if (url.pathname === "/album") {
    const id = url.searchParams.get("albumId");
    return id ? `album:${id}` : null;
  }
  if (url.pathname === "/playlists") {
    const id = url.searchParams.get("playlistUuid");
    return id ? `playlist:${id}` : null;
  }
  if (url.pathname === "/users/playlists") {
    const owner = url.searchParams.get("owner") ?? url.searchParams.get("uid");
    const kind = url.searchParams.get("kind");
    return owner && kind ? `playlist:${owner}:${kind}` : null;
  }
  return null;
}
