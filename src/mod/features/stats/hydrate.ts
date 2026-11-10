import { getTrackMeta, setArtistMeta, setTrackMeta } from "./store";
import type { TrackMeta } from "./types";
import { getYandexClientHeader } from "~/mod/features/utils/api";

// Подгрузка названий, исполнителей и обложек для треков из статистики.
// Запросы идут отдельно от utils/api.ts: там токен читается один раз при загрузке модуля.
const API_URL = "https://api.music.yandex.net";
const BATCH_SIZE = 100;
const DEBOUNCE_MS = 2000;
const SPACING_MS = 1500;
const MAX_ATTEMPTS = 4;

const pending = new Set<string>();
const attempts = new Map<string, number>();
let timer: ReturnType<typeof setTimeout> | null = null;
let running = false;

function getHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    "X-Yandex-Music-Client": getYandexClientHeader(),
    "X-Yandex-Music-Frontend": "new",
    "X-Yandex-Music-Without-Invocation-Info": "1",
  };

  try {
    const oauth = localStorage.getItem("oauth");
    if (oauth) headers.Authorization = "OAuth " + JSON.parse(oauth).value;
  } catch {}

  return headers;
}

function normalizeHex(value: unknown): string | undefined {
  const raw = typeof value === "string" ? value : (value as any)?.color;
  return typeof raw === "string" && /^#[0-9a-f]{6}$/i.test(raw) ? raw : undefined;
}

function convertTrack(track: any): TrackMeta {
  const version = typeof track.version === "string" && track.version ? ` (${track.version})` : "";
  const artists: any[] = Array.isArray(track.artists) ? track.artists : [];
  const mainArtists = artists.filter((artist) => !artist?.various && !artist?.composer && artist?.id != null);

  for (const artist of mainArtists) {
    setArtistMeta(String(artist.id), { n: String(artist.name ?? ""), c: artist.cover?.uri ?? artist.ogImage });
  }

  const albumId = Number(track.albums?.[0]?.id ?? track.albumId);
  const durationMs = Number(track.durationMs);

  const result: TrackMeta = {
    t: String(track.title ?? "") + version,
    a: mainArtists.map((artist) => String(artist.id)),
    al: Number.isFinite(albumId) ? albumId : undefined,
    c: typeof track.coverUri === "string" ? track.coverUri : undefined,
    d: Number.isFinite(durationMs) && durationMs > 0 ? Math.round(durationMs / 1000) : undefined,
    col: normalizeHex(track.derivedColors?.average),
  };

  // Подкасты и аудиокниги, а также реклама самого приложения не должны попадать в топы
  if ((track.type && track.type !== "music") || track.title === "Промокод Upgrade") result.k = 1;

  return result;
}

async function fetchTracks(ids: string[]): Promise<any[]> {
  // Строка вместо Request: такие запросы обходят fetch interceptor мода
  const response = await fetch(
    `${API_URL}/tracks?trackIds=${ids.join(",")}&removeDuplicates=false&withProgress=true`,
    { headers: getHeaders() },
  );
  if (!response.ok) throw new Error(`HTTP ${response.status}`);

  const json = await response.json();
  const list = Array.isArray(json) ? json : json?.result;
  if (!Array.isArray(list)) throw new Error("Unexpected response format");
  return list;
}

function schedule(delay: number) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(run, delay);
}

async function run() {
  timer = null;
  if (running || pending.size === 0) return;
  running = true;

  const ids = [...pending].slice(0, BATCH_SIZE);
  ids.forEach((id) => pending.delete(id));

  try {
    const tracks = await fetchTracks(ids);
    const received = new Set<string>();

    for (const track of tracks) {
      const key = String(track?.realId ?? track?.id ?? "").split(":")[0];
      if (!key) continue;
      received.add(key);
      setTrackMeta(key, convertTrack(track));
      attempts.delete(key);
    }

    // Ответа по треку нет: он удалён или недоступен, повторно не запрашиваем
    for (const id of ids) {
      if (!received.has(id) && !getTrackMeta(id)) setTrackMeta(id, { t: "", a: [], x: 1 });
    }
  } catch (e) {
    console.warn("[stats] не удалось загрузить информацию о треках", e);

    let retryDelay = 0;
    for (const id of ids) {
      const count = (attempts.get(id) ?? 0) + 1;
      attempts.set(id, count);
      if (count > MAX_ATTEMPTS) continue;
      pending.add(id);
      retryDelay = Math.max(retryDelay, 5000 * 2 ** (count - 1));
    }
    if (pending.size > 0) schedule(retryDelay);
  } finally {
    running = false;
    if (pending.size > 0 && !timer) schedule(SPACING_MS);
  }
}

/** Поставить трек в очередь на загрузку метаданных, если их ещё нет */
export function queueHydrate(trackId: string) {
  if (getTrackMeta(trackId) || pending.has(trackId)) return;
  pending.add(trackId);
  if (!timer && !running) schedule(DEBOUNCE_MS);
}
