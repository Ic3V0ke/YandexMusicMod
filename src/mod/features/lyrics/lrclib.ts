// Клиент LRCLIB: https://lrclib.net/docs

import { pickBest, titleVariants, type MatchInfo } from "./match";
import { delayRequest, TransientError, type RequestContext } from "./requests";
import { http } from "./sources/http";

const BASE_URL = "https://lrclib.net/api";
const TOTAL_BUDGET_MS = 8000;
const REQUEST_TIMEOUT_MS = 5000;

const BREAKER_THRESHOLD = 3;
const BREAKER_PAUSE_MS = 2 * 60 * 1000;

export type LrclibItem = {
  id: number;
  trackName: string;
  artistName: string;
  albumName?: string | null;
  duration: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
  hasWordSync?: boolean;
  lyricsfile?: string | null;
};

export type LookupResult =
  | { kind: "found"; item: LrclibItem }
  | { kind: "instrumental"; item: LrclibItem }
  | { kind: "miss" };

export { TransientError } from "./requests";

const USER_AGENT = "YAVIBE/" + (import.meta.env?.VITE_MOD_VERSION ?? "dev");
let failStreak = 0;
let blockedUntil = 0;

async function request(
  path: string, params: Record<string, string>, deadline: number, context?: RequestContext,
): Promise<unknown> {
  const url = BASE_URL + path + "?" + new URLSearchParams(params);
  const delays = [300, 900];

  for (let attempt = 0; ; attempt++) {
    context?.signal.throwIfAborted();
    const remaining = deadline - Date.now();
    if (remaining < 500) throw new TransientError("Время ожидания истекло");
    try {
      const response = await http({
        url, timeoutMs: Math.min(REQUEST_TIMEOUT_MS, remaining),
        headers: { "User-Agent": USER_AGENT, "Lrclib-Client": USER_AGENT },
      }, context);
      if (response.status === 200) return response.data;
      if (response.status === 404 || response.status === 400) return null;
      throw new TransientError("LRCLIB ответил " + response.status, response.retryAfterMs);
    } catch (error) {
      if (!(error instanceof TransientError)) throw error;
      const delay = error.retryAfterMs ?? (delays[attempt] ?? 0) + Math.random() * 150;
      if (attempt >= delays.length || deadline - Date.now() < delay + 1200) throw error;
      await delayRequest(delay, context?.signal);
    }
  }
}

function asItem(value: any): LrclibItem | null {
  if (!value || typeof value !== "object" || typeof value.trackName !== "string") return null;
  return {
    id: Number(value.id) || 0,
    trackName: value.trackName,
    artistName: String(value.artistName ?? ""),
    albumName: value.albumName ?? null,
    duration: Number(value.duration) || 0,
    instrumental: !!value.instrumental,
    plainLyrics: typeof value.plainLyrics === "string" && value.plainLyrics.trim() ? value.plainLyrics : null,
    syncedLyrics: typeof value.syncedLyrics === "string" && value.syncedLyrics.trim() ? value.syncedLyrics : null,
    hasWordSync: !!value.hasWordSync,
    lyricsfile: typeof value.lyricsfile === "string" && value.lyricsfile.trim() ? value.lyricsfile : null,
  };
}

function asItems(value: any): LrclibItem[] {
  const list = Array.isArray(value) ? value : value ? [value] : [];
  return list.map(asItem).filter((item): item is LrclibItem => item !== null);
}

/** Поиск текста: точный запрос и поиск по названию идут параллельно, дальше запросы расширяются */
export async function lookup(info: MatchInfo, context?: RequestContext): Promise<LookupResult> {
  if (Date.now() < blockedUntil) throw new TransientError("LRCLIB временно недоступен");

  const deadline = Date.now() + TOTAL_BUDGET_MS;
  const [title = info.title, ...otherTitles] = titleVariants(info);
  const artist = info.artists[0] ?? "";
  const duration = info.durationSec ? String(Math.round(info.durationSec)) : "";

  const getParams = (withAlbum: boolean, name: string) => {
    const params: Record<string, string> = { artist_name: artist, track_name: name };
    if (withAlbum && info.album) params.album_name = info.album;
    if (duration) params.duration = duration;
    return params;
  };

  const rounds = [
    () => request("/get", getParams(true, title), deadline, context),
    () => request("/search", { track_name: title, artist_name: artist }, deadline, context),
    () => request("/get", getParams(false, otherTitles[0] ?? title), deadline, context),
    () => request("/search", { q: title }, deadline, context),
  ];
  let failures = 0;
  let requests = 0;
  const seen = new Set<number>();
  const candidates: LrclibItem[] = [];
  let outcome: LookupResult = { kind: "miss" };

  for (const run of rounds) {
    context?.signal.throwIfAborted();
    if (deadline - Date.now() < 800) break;

    requests++;
    try {
      for (const item of asItems(await run())) {
        if (item.id && seen.has(item.id)) continue;
        if (item.id) seen.add(item.id);
        candidates.push(item);
      }
    } catch {
      context?.signal.throwIfAborted();
      failures++;
    }

    const best = pickBest(info, candidates);
    if (best) {
      outcome = best.instrumental && !best.syncedLyrics && !best.plainLyrics
        ? { kind: "instrumental", item: best }
        : { kind: "found", item: best };
      if (best.syncedLyrics || best.lyricsfile || best.instrumental) break;
    }
  }

  // Если ничего не нашли, а часть запросов упала, нельзя считать, что текста нет
  if (outcome.kind === "miss" && failures > 0 && (failures === requests || candidates.length === 0)) {
    failStreak++;
    if (failStreak >= BREAKER_THRESHOLD) blockedUntil = Date.now() + BREAKER_PAUSE_MS;
    throw new TransientError("Не удалось получить ответ от LRCLIB");
  }

  failStreak = 0;
  return outcome;
}
