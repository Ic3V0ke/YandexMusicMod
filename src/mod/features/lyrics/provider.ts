// Получение текста трека: кэш, затем несколько источников.
// Сначала параллельно LRCLIB и Deezer, если синхронизированного текста нет - ещё NetEase и Genius.
// Из всех ответов выбирается лучший: время каждого слова > синхронизированные строки > обычный текст.

import { cacheGet, cacheSet, type CacheEntry } from "./cache";
import { lookup, TransientError } from "./lrclib";
import { parseLrc } from "./lrc";
import { lookupDeezer } from "./sources/deezer";
import { lookupGenius } from "./sources/genius";
import { lookupNetease } from "./sources/netease";
import type { SourceId, SourceResult } from "./sources/types";
import type { TrackInfo } from "./track";

// После временной ошибки не ходим в сеть за тем же треком минуту
const ERROR_COOLDOWN_MS = 60 * 1000;
// Один медленный источник не должен задерживать остальные
const SOURCE_TIMEOUT_MS = 9000;

const inflight = new Map<string, Promise<CacheEntry>>();
const cooldown = new Map<string, { until: number; message: string }>();

// При равном качестве: LRCLIB сверяет длительность трека точнее всех, Genius - только текст
const PRIORITY: SourceId[] = ["lrclib", "deezer", "netease", "genius"];

type Attempt = { results: SourceResult[]; failed: SourceId[] };

function timeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new TransientError("Источник не ответил вовремя")), ms);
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

async function fromLrclib(track: TrackInfo): Promise<SourceResult | null> {
  const result = await lookup(track);
  if (result.kind === "miss") return null;
  const item = result.item;
  const matched = { title: item.trackName, artist: item.artistName, duration: item.duration };
  const synced = item.syncedLyrics && parseLrc(item.syncedLyrics).length > 0 ? item.syncedLyrics : undefined;
  return {
    source: "lrclib",
    lrc: synced,
    wordLevel: !!synced && /<\d{1,3}:\d{2}/.test(synced),
    plain: item.plainLyrics ?? undefined,
    instrumental: result.kind === "instrumental" || (!!item.instrumental && !synced && !item.plainLyrics),
    matched,
  };
}

const LOOKUPS: Record<SourceId, (track: TrackInfo) => Promise<SourceResult | null>> = {
  lrclib: fromLrclib,
  deezer: lookupDeezer,
  netease: lookupNetease,
  genius: lookupGenius,
};

async function run(track: TrackInfo, sources: SourceId[], attempt: Attempt) {
  const settled = await Promise.allSettled(sources.map((source) => timeout(LOOKUPS[source](track), SOURCE_TIMEOUT_MS)));
  settled.forEach((result, index) => {
    const source = sources[index]!;
    if (result.status === "fulfilled") {
      if (result.value) attempt.results.push(result.value);
    } else {
      attempt.failed.push(source);
      if (!(result.reason instanceof TransientError)) console.warn(`[lyrics] ${source}:`, result.reason);
    }
  });
}

function rank(result: SourceResult): number {
  if (result.lrc && parseLrc(result.lrc).length > 0) return result.wordLevel ? 3 : 2;
  if (result.plain) return 1;
  return 0;
}

function pickResult(results: SourceResult[]): SourceResult | null {
  let best: SourceResult | null = null;
  for (const result of results) {
    if (rank(result) === 0) continue;
    if (
      !best ||
      rank(result) > rank(best) ||
      (rank(result) === rank(best) && PRIORITY.indexOf(result.source) < PRIORITY.indexOf(best.source))
    ) {
      best = result;
    }
  }
  return best;
}

function toEntry(attempt: Attempt): CacheEntry {
  const best = pickResult(attempt.results);
  const now = Date.now();

  if (!best) {
    const instrumental = attempt.results.find((result) => result.instrumental);
    if (instrumental) return { v: 2, kind: "instrumental", source: instrumental.source, matched: instrumental.matched, fetchedAt: now };
    return { v: 2, kind: "miss", fetchedAt: now };
  }

  // Обычный текст берём из любого источника: пригодится для полноэкранного плеера и как запасной вариант
  const plain = best.plain ?? PRIORITY.map((id) => attempt.results.find((result) => result.source === id && result.plain)?.plain).find(Boolean);

  if (rank(best) >= 2) {
    return { v: 2, kind: "synced", source: best.source, wordLevel: !!best.wordLevel, lrc: best.lrc, plain, matched: best.matched, fetchedAt: now };
  }
  return { v: 2, kind: "plain", source: best.source, plain, matched: best.matched, fetchedAt: now };
}

async function fetchEntry(track: TrackInfo): Promise<{ entry: CacheEntry; cacheable: boolean }> {
  const attempt: Attempt = { results: [], failed: [] };

  await run(track, ["lrclib", "deezer"], attempt);
  let best = pickResult(attempt.results);

  if (!best || rank(best) < 2) {
    const more: SourceId[] = ["netease"];
    if (!best) more.push("genius");
    await run(track, more, attempt);
    best = pickResult(attempt.results);
  }

  const entry = toEntry(attempt);
  if (entry.kind === "miss" && attempt.failed.length > 0) {
    throw new TransientError("Не удалось получить ответ от источников текстов");
  }

  // Если упал LRCLIB или Deezer, а нашёлся только обычный текст, не запоминаем: в следующий раз может найтись синхронизированный
  const cacheable = entry.kind === "synced" || attempt.failed.length === 0;
  return { entry, cacheable };
}

/** Текст для трека. Бросает TransientError, если сеть недоступна: такой результат не кэшируется */
export function resolveLyrics(track: TrackInfo, options: { force?: boolean } = {}): Promise<CacheEntry> {
  const key = track.id;

  const pending = inflight.get(key);
  if (pending) return pending;

  const job = (async () => {
    if (!options.force) {
      const cached = await cacheGet(key);
      if (cached) return cached;

      const blocked = cooldown.get(key);
      if (blocked && blocked.until > Date.now()) throw new TransientError(blocked.message);
    }

    try {
      const { entry, cacheable } = await fetchEntry(track);
      cooldown.delete(key);
      if (cacheable) await cacheSet(key, entry);
      return entry;
    } catch (error) {
      if (error instanceof TransientError) {
        cooldown.set(key, { until: Date.now() + ERROR_COOLDOWN_MS, message: error.message });
      }
      throw error;
    }
  })();

  inflight.set(key, job);
  const cleanup = () => inflight.delete(key);
  job.then(cleanup, cleanup);

  return job;
}
