// Получение текста трека: кэш, затем несколько источников.
// Готовые метки слов имеют приоритет над строками. Никакого локального распознавания аудио.

import { cacheGet, cacheSet, type CacheEntry } from "./cache";
import { lookup, TransientError } from "./lrclib";
import { parseLrc, stripWordTags } from "./lrc";
import { lookupDeezer } from "./sources/deezer";
import { lookupGenius } from "./sources/genius";
import { lookupKugou } from "./sources/kugou";
import { lookupMusixmatch } from "./sources/musixmatch";
import { lookupNetease } from "./sources/netease";
import { lookupQq } from "./sources/qq";
import { lyricsfileToLrc } from "./sources/word-formats";
import { lookupYandex } from "./sources/yandex";
import type { SourceId, SourceResult } from "./sources/types";
import type { TrackInfo } from "./track";

// После временной ошибки не ходим в сеть за тем же треком минуту
const ERROR_COOLDOWN_MS = 60 * 1000;
// Один медленный источник не должен задерживать остальные
const SOURCE_TIMEOUT_MS = 9000;

const inflight = new Map<string, Promise<CacheEntry>>();
const cooldown = new Map<string, { until: number; message: string }>();

// При равном качестве предпочитаем прямые источники, Genius используем только для обычного текста
const PRIORITY: SourceId[] = ["yandex", "lrclib", "qq", "kugou", "musixmatch", "netease", "deezer", "genius"];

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
  const wordLrc = item.lyricsfile
    ? lyricsfileToLrc(item.lyricsfile, { title: item.trackName, artist: item.artistName })
    : null;
  const synced = wordLrc ?? (item.syncedLyrics && parseLrc(item.syncedLyrics).length > 0 ? item.syncedLyrics : undefined);
  return {
    source: "lrclib",
    lrc: synced,
    wordLevel: !!wordLrc,
    plain: item.plainLyrics ?? undefined,
    instrumental: result.kind === "instrumental" || (!!item.instrumental && !synced && !item.plainLyrics),
    matched,
  };
}

const LOOKUPS: Record<SourceId, (track: TrackInfo) => Promise<SourceResult | null>> = {
  yandex: lookupYandex,
  lrclib: fromLrclib,
  deezer: lookupDeezer,
  musixmatch: lookupMusixmatch,
  netease: lookupNetease,
  qq: lookupQq,
  kugou: lookupKugou,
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

export function hasExactWords(result: SourceResult, track: TrackInfo): boolean {
  if (!result.wordLevel || !result.lrc) return false;
  if (track.durationSec && result.matched.duration && Math.abs(track.durationSec - result.matched.duration) > 2) {
    return false;
  }
  const lines = parseLrc(result.lrc).filter((line) => line.text);
  return lines.length >= 2 && lines.every((line) => !!line.wordTimes?.length);
}

function rank(result: SourceResult, track: TrackInfo): number {
  if (!result.lrc || parseLrc(result.lrc).length === 0) return result.plain ? 1 : 0;
  return hasExactWords(result, track) ? 3 : 2;
}

function pickResult(results: SourceResult[], track: TrackInfo): SourceResult | null {
  let best: SourceResult | null = null;
  for (const result of results) {
    if (rank(result, track) === 0) continue;
    if (
      !best ||
      rank(result, track) > rank(best, track) ||
      (rank(result, track) === rank(best, track) && PRIORITY.indexOf(result.source) < PRIORITY.indexOf(best.source))
    ) {
      best = result;
    }
  }
  return best;
}

function toEntry(attempt: Attempt, track: TrackInfo): CacheEntry {
  const best = pickResult(attempt.results, track);
  const now = Date.now();

  if (!best) {
    const instrumental = attempt.results.find((result) => result.instrumental);
    if (instrumental)
      return { v: 7, kind: "instrumental", source: instrumental.source, matched: instrumental.matched, fetchedAt: now };
    return { v: 7, kind: "miss", fetchedAt: now };
  }

  // Обычный текст берём из любого источника: пригодится для полноэкранного плеера и как запасной вариант
  const plain =
    best.plain ??
    PRIORITY.map((id) => attempt.results.find((result) => result.source === id && result.plain)?.plain).find(Boolean);

  if (rank(best, track) >= 2) {
    const exact = hasExactWords(best, track);
    return {
      v: 7,
      kind: "synced",
      source: best.source,
      wordLevel: exact,
      lrc: exact ? best.lrc : stripWordTags(best.lrc!),
      plain,
      matched: best.matched,
      fetchedAt: now,
    };
  }
  return { v: 7, kind: "plain", source: best.source, plain, matched: best.matched, fetchedAt: now };
}

async function fetchEntry(track: TrackInfo): Promise<{ entry: CacheEntry; cacheable: boolean }> {
  const attempt: Attempt = { results: [], failed: [] };

  await run(track, ["yandex", "lrclib", "deezer", "musixmatch", "netease", "qq", "kugou"], attempt);
  const best = pickResult(attempt.results, track);

  if (!best || rank(best, track) < 2) await run(track, ["genius"], attempt);

  const entry = toEntry(attempt, track);
  if (entry.kind === "miss" && attempt.failed.length > 0) {
    throw new TransientError("Не удалось получить ответ от источников текстов");
  }

  // Не запоминаем неполный результат после сбоя: при следующем открытии снова ищем готовые слова
  const cacheable = (entry.kind === "synced" && !!entry.wordLevel) || attempt.failed.length === 0;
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
