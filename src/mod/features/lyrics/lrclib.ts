// Клиент LRCLIB: https://lrclib.net/docs

import { pickBest, titleVariants, type MatchInfo } from "./match";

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

/** Временная ошибка: сеть, таймаут, ответ 5xx. Такой результат нельзя кэшировать */
export class TransientError extends Error {
  retryAfterMs: number | undefined;

  constructor(message: string, retryAfterMs?: number) {
    super(message);
    this.name = "TransientError";
    this.retryAfterMs = retryAfterMs;
  }
}

type IpcAxios = (config: Record<string, unknown>) => Promise<{
  success: boolean;
  data?: any;
  status?: number;
  headers?: Record<string, unknown>;
}>;

const USER_AGENT = `YandexMusicBetaMod/${import.meta.env?.VITE_MOD_VERSION ?? "dev"} (https://github.com/Stephanzion/YandexMusicBetaMod)`;

let failStreak = 0;
let blockedUntil = 0;

function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new TransientError("Время ожидания истекло")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

type RawResponse = { status: number; data: any; retryAfterMs?: number | undefined };

// Запрос идёт через main процесс: там можно задать User-Agent, который просит указывать LRCLIB
async function rawGet(url: string, timeoutMs: number): Promise<RawResponse> {
  const ipcAxios = window.yandexMusicMod?.axios as unknown as IpcAxios | undefined;

  if (typeof ipcAxios === "function") {
    try {
      const response = await withTimeout(
        ipcAxios({
          url,
          method: "GET",
          timeout: timeoutMs,
          headers: { "User-Agent": USER_AGENT, "Lrclib-Client": USER_AGENT },
        }),
        timeoutMs + 500,
      );
      const retryAfter = Number(response.headers?.["retry-after"]);
      return {
        status: response.status ?? 0,
        data: response.data,
        retryAfterMs: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : undefined,
      };
    } catch (error) {
      console.warn("[lyrics] Запрос через main процесс не удался, пробуем fetch:", error);
    }
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { signal: controller.signal, headers: { "Lrclib-Client": USER_AGENT } });
      const text = await response.text();
      let data: any = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {}
      const retryAfter = Number(response.headers.get("retry-after"));
      return {
        status: response.status,
        data,
        retryAfterMs: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : undefined,
      };
    } finally {
      clearTimeout(timer);
    }
  } catch (error) {
    throw new TransientError(`Сеть недоступна: ${error}`);
  }
}

/** GET с повторами при временных ошибках. Возвращает null для 404 */
async function request(path: string, params: Record<string, string>, deadline: number): Promise<any | null> {
  const url = `${BASE_URL}${path}?${new URLSearchParams(params).toString()}`;
  const delays = [300, 900];

  for (let attempt = 0; ; attempt++) {
    const remaining = deadline - Date.now();
    if (remaining < 500) throw new TransientError("Время ожидания истекло");

    try {
      const response = await rawGet(url, Math.min(REQUEST_TIMEOUT_MS, remaining));

      if (response.status === 200) return response.data;
      if (response.status === 404 || response.status === 400) return null;
      throw new TransientError(`LRCLIB ответил ${response.status}`, response.retryAfterMs);
    } catch (error) {
      if (!(error instanceof TransientError)) throw error;

      const delay = error.retryAfterMs ?? (delays[attempt] ?? 0) + Math.random() * 150;
      if (attempt >= delays.length || deadline - Date.now() < delay + 1200) throw error;
      await sleep(delay);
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
export async function lookup(info: MatchInfo): Promise<LookupResult> {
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

  const rounds: Array<Array<() => Promise<any>>> = [
    [
      () => request("/get", getParams(true, title), deadline),
      () => request("/search", { track_name: title, artist_name: artist }, deadline),
    ],
    [
      () => request("/get", getParams(false, otherTitles[0] ?? title), deadline),
      () => request("/search", { q: `${artist} ${title}`.trim() }, deadline),
    ],
    [() => request("/search", { q: title }, deadline)],
  ];

  let failures = 0;
  let requests = 0;
  const seen = new Set<number>();
  const candidates: LrclibItem[] = [];
  let outcome: LookupResult = { kind: "miss" };

  for (const round of rounds) {
    if (deadline - Date.now() < 800) break;

    const settled = await Promise.allSettled(round.map((run) => run()));
    for (const result of settled) {
      requests++;
      if (result.status === "rejected") {
        failures++;
        continue;
      }
      for (const item of asItems(result.value)) {
        if (item.id && seen.has(item.id)) continue;
        if (item.id) seen.add(item.id);
        candidates.push(item);
      }
    }

    const best =
      pickBest(
        info,
        candidates.filter((item) => item.hasWordSync && item.lyricsfile),
      ) ?? pickBest(info, candidates);
    if (best) {
      outcome =
        best.instrumental && !best.syncedLyrics && !best.plainLyrics
          ? { kind: "instrumental", item: best }
          : { kind: "found", item: best };
      break;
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
