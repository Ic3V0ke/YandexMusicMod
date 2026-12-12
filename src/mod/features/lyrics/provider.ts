import { CACHE_PREFIX, cacheGeneration, cacheGet, cacheSet, readLegacyLyrics, type CacheEntry } from "./cache";
import { lookup } from "./lrclib";
import { parseLrc, parsePlain, serializeLrc } from "./lrc";
import { normalize, scoreCandidate } from "./match";
import { compareRecordingText, compareRecordingTiming } from "./recording-text";
import { TransientError, type RequestContext } from "./requests";
import { lookupDeezer } from "./sources/deezer";
import { lookupGenius } from "./sources/genius";
import { lookupKugou } from "./sources/kugou";
import { lookupMusixmatch } from "./sources/musixmatch";
import { lookupNetease } from "./sources/netease";
import { lookupQq } from "./sources/qq";
import { lyricsfileToLrc } from "./sources/word-formats";
import { lookupYandex } from "./sources/yandex";
import type { SourceId, SourceResult } from "./sources/types";
import { prepareTimeline, readSourceLines } from "./timeline";
import type { TrackInfo } from "./track";

const ERROR_COOLDOWN_MS = 60 * 1000;
const MAX_SOURCE_TEXT = 160_000;
const PRIORITY: SourceId[] = ["yandex", "lrclib", "deezer", "qq", "kugou", "musixmatch", "netease", "genius"];

type Attempt = { results: SourceResult[]; incomplete: boolean };
type Job = {
  controller: AbortController;
  promise: Promise<CacheEntry>;
  priority: number;
  users: number;
  done: boolean;
  generation: number;
};

const inflight = new Map<string, Job>();
const cooldown = new Map<string, number>();

export function lyricsKey(track: TrackInfo): string {
  return CACHE_PREFIX + JSON.stringify([
    track.id, normalize(track.version), normalize(track.title), track.artists.map(normalize),
    normalize(track.album), Math.round(track.durationSec * 1000), track.language ?? "",
  ]);
}

async function fromLrclib(track: TrackInfo, context: RequestContext): Promise<SourceResult | null> {
  const result = await lookup(track, context);
  if (result.kind === "miss") return null;
  const item = result.item;
  const matched = { title: item.trackName, artist: item.artistName, album: item.albumName, duration: item.duration };
  const words = item.lyricsfile && item.lyricsfile.length <= MAX_SOURCE_TEXT
    ? lyricsfileToLrc(item.lyricsfile, { title: item.trackName, artist: item.artistName })
    : null;
  return {
    source: "lrclib", lrc: words ?? item.syncedLyrics ?? undefined,
    wordLevel: true, plain: item.plainLyrics ?? undefined,
    instrumental: result.kind === "instrumental", matched,
  };
}

const LOOKUPS: Record<SourceId, (track: TrackInfo, context: RequestContext) => Promise<SourceResult | null>> = {
  yandex: lookupYandex, lrclib: fromLrclib, deezer: lookupDeezer, musixmatch: lookupMusixmatch,
  netease: lookupNetease, qq: lookupQq, kugou: lookupKugou, genius: lookupGenius,
};

function untilAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    const cancel = () => reject(signal.reason);
    signal.addEventListener("abort", cancel, { once: true });
    promise.then(
      (value) => { signal.removeEventListener("abort", cancel); resolve(value); },
      (error) => { signal.removeEventListener("abort", cancel); reject(error); },
    );
  });
}

async function run(track: TrackInfo, sources: SourceId[], attempt: Attempt, context: RequestContext, budget: number) {
  const stop = new AbortController();
  const signal = AbortSignal.any([context.signal, stop.signal, AbortSignal.timeout(budget)]);
  const scoped = { signal, priority: context.priority };
  const tasks = sources.map(async (source) => {
    try {
      const result = await LOOKUPS[source](track, scoped);
      if (!result || signal.aborted) return;
      attempt.results.push(result);
      if (source === "yandex" && hasExactWords(result, track)) stop.abort();
    } catch (error) {
      if (!signal.aborted) {
        attempt.incomplete = true;
        if (!(error instanceof TransientError)) console.warn("[lyrics] Ошибка источника", source);
      }
    }
  });
  try {
    await untilAbort(Promise.all(tasks), signal);
  } catch {
    context.signal.throwIfAborted();
    if (!stop.signal.aborted) attempt.incomplete = true;
  }
}

function durationDiff(result: SourceResult, track: TrackInfo) {
  const duration = result.matched.duration;
  return track.durationSec > 0 && duration > 0 ? Math.abs(track.durationSec - duration) : Infinity;
}

function sourceLines(result: SourceResult, track: TrackInfo) {
  if (!result.lrc || result.lrc.length > MAX_SOURCE_TEXT) return [];
  const diff = durationDiff(result, track);
  if (result.source !== "yandex" && diff > 4) return [];
  return readSourceLines(result.lrc, track.durationSec * 1000, result.source === "yandex" || diff <= 2.5);
}

export function hasExactWords(result: SourceResult, track: TrackInfo): boolean {
  const lines = sourceLines(result, track).filter((line) => line.text);
  return lines.length >= 2 && lines.every((line) => !!line.wordTimes?.length);
}

function languageMatches(text: string, language?: string) {
  const code = language?.toLowerCase().split(/[-_]/)[0];
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  if (letters < 32) return true;
  if (code === "ru" || code === "uk" || code === "be")
    return (text.match(/\p{Script=Cyrillic}/gu)?.length ?? 0) >= letters * .45;
  if (code === "en" || code === "fr" || code === "es" || code === "de")
    return (text.match(/\p{Script=Latin}/gu)?.length ?? 0) >= letters * .45;
  return true;
}

function scoreRecording(result: SourceResult, track: TrackInfo) {
  if (result.source === "yandex") return 1;
  const matched = result.matched;
  return scoreCandidate(track, {
    trackName: matched.title, artistName: matched.artist, duration: matched.duration, albumName: matched.album,
  }) ?? 0;
}

type Prepared = { entry: CacheEntry; match: number; precision: number };

function candidate(result: SourceResult, track: TrackInfo, fetchedAt = Date.now()): Prepared | null {
  const match = scoreRecording(result, track);
  if (match < .64) return null;
  let lines = sourceLines(result, track);
  const plain = result.plain && result.plain.length <= MAX_SOURCE_TEXT && parsePlain(result.plain).length
    ? result.plain
    : result.lrc && result.lrc.length <= MAX_SOURCE_TEXT && !lines.length
      ? parseLrc(result.lrc).filter(line => line.text.length <= 800).slice(0, 650).map(line => line.text).join("\n")
      : undefined;
  let text = lines.length ? lines.map((line) => line.text).join("\n") : plain;
  if (result.source !== "yandex" && lines.length && plain && text && compareRecordingText(plain,text) === "conflict") {
    lines = [];
    text = plain;
  }
  if (result.source !== "yandex" && text && !languageMatches(text, track.language)) return null;

  const meta = { v: 8 as const, source: result.source, matched: result.matched, fetchedAt };
  if (lines.length > 0) {
    const timeline = prepareTimeline(lines, track.durationSec * 1000);
    const wordLevel = timeline.quality === "word";
    const lineCount = lines.filter((line) => line.text).length;
    const exactCount = timeline.timing.filter((item) => item.quality === "word").length;
    // Keep source LRC for native lyrics and downloads, stripping tags from a recording with unsafe timing.
    // The exported LRC must not reintroduce word tags rejected by the panel.
    const sourceWords = parseLrc(result.lrc!).filter(line => !!line.wordTimes).length;
    const retainedWords = lines.filter(line => !!line.wordTimes).length;
    const lrc = sourceWords > retainedWords ? serializeLrc(lines) : result.lrc!;
    return {
      entry: { ...meta, kind: "synced", lrc, plain: plain ?? text, wordLevel, timeline },
      match, precision: 2 + exactCount / Math.max(1, lineCount),
    };
  }
  if (plain) return { entry: { ...meta, kind: "plain", plain }, match, precision: 1 };
  if (result.instrumental) return { entry: { ...meta, kind: "instrumental" }, match, precision: 0 };
  return null;
}

function bestCandidate(results: SourceResult[], track: TrackInfo) {
  const candidates = results.map((result) => candidate(result, track)).filter((item) => item !== null);
  const native = candidates.find(item => item.entry.source === "yandex" && item.entry.kind !== "instrumental");
  const actualText = (item: Prepared) => item.entry.timeline?.lines.filter(x => x.text).map(x => x.text).join("\n") ?? item.entry.plain;
  const authority = native && actualText(native);
  const agrees = (item: Prepared) => {
    const actual = actualText(item);
    return authority && actual ? compareRecordingText(authority,actual) : "unknown";
  };
  const nativeTiming = native?.entry.timeline?.lines;
  const eligible = candidates.filter(item => item.entry.source === "yandex" || agrees(item) !== "conflict" &&
    (!nativeTiming || !item.entry.timeline || compareRecordingTiming(nativeTiming, item.entry.timeline.lines) !== "conflict"));
  const bestMatch = Math.max(0, ...eligible.map(item => item.match));
  return eligible.filter(item => item.match >= bestMatch - .055 ||
    item.match >= .88 && item.entry.kind === "synced" && agrees(item) === "agree").sort((a, b) =>
    b.precision - a.precision || b.match - a.match ||
    PRIORITY.indexOf(a.entry.source!) - PRIORITY.indexOf(b.entry.source!),
  )[0];
}

async function fetchEntry(track: TrackInfo, context: RequestContext): Promise<CacheEntry> {
  const attempt: Attempt = { results: [], incomplete: false };
  await run(track, track.artists.length ? ["yandex", "lrclib"] : ["yandex"], attempt, context, 7200);
  let best = bestCandidate(attempt.results, track);
  if (track.artists.length && (!best || best.precision < 3 || best.match < .94)) {
    await run(track, ["deezer", "musixmatch", "netease", "qq", "kugou"], attempt, context, 8300);
    best = bestCandidate(attempt.results, track);
  }
  if (track.artists.length && (!best || best.precision <= 0)) {
    await run(track, ["genius"], attempt, context, 6500);
    best = bestCandidate(attempt.results, track);
  }
  if (best) return attempt.incomplete && best.precision < 3 ? { ...best.entry, partial: true } : best.entry;
  if (attempt.incomplete) throw new TransientError("Не удалось получить ответ от источников текстов");
  return { v: 8, kind: "miss", fetchedAt: Date.now() };
}

async function fromLegacy(track: TrackInfo, key: string) {
  const stored = await readLegacyLyrics(track.id, key);
  if (!stored?.matched) return null;
  const { title, artist, duration, album } = stored.matched;
  const valid = scoreCandidate(track, { trackName: title, artistName: artist, duration, albumName: album });
  if (valid === null || valid < .87 || !duration || Math.abs(track.durationSec - duration) > 2.5) return null;
  const result = candidate({
    source: stored.source ?? "lrclib", matched: stored.matched, lrc: stored.lrc, plain: stored.plain,
    instrumental: stored.kind === "instrumental",
  }, track);
  return result ? {
    ...result.entry, fetchedAt: stored.fetchedAt,
    // Re-check prior third-party timelines against the current recording on the network.
    partial: stored.source !== "yandex" || stored.v !== 8 || stored.partial || result.entry.kind !== stored.kind,
  } : null;
}

async function load(track: TrackInfo, key: string, force: boolean, job: Job): Promise<CacheEntry> {
  const signal = job.controller.signal;
  if (!force) {
    const cached = await cacheGet(key);
    signal.throwIfAborted();
    if (cached) return cached;
    if ((cooldown.get(key) ?? 0) > Date.now()) throw new TransientError("Источники временно недоступны");
  }

  try {
    if (!force) {
      const previous = await fromLegacy(track, key);
      signal.throwIfAborted();
      if (previous?.kind === "synced" && !previous.partial) {
        void cacheSet(key, previous, job.generation);
        return previous;
      }
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) throw new TransientError("Нет подключения");
    const entry = await fetchEntry(track, { signal, priority: () => job.priority });
    signal.throwIfAborted();
    cooldown.delete(key);
    if (entry.kind === "miss") {
      const legacy = await fromLegacy(track, key);
      signal.throwIfAborted();
      if (legacy) {
        void cacheSet(key, legacy, job.generation);
        return legacy;
      }
    }
    void cacheSet(key, entry, job.generation);
    return entry;
  } catch (error) {
    signal.throwIfAborted();
    if (!(error instanceof TransientError)) throw error;
    const legacy = await fromLegacy(track, key);
    signal.throwIfAborted();
    if (legacy) {
      void cacheSet(key, legacy, job.generation);
      return legacy;
    }
    if (cooldown.size >= 100) cooldown.delete(cooldown.keys().next().value!);
    cooldown.set(key, Date.now() + ERROR_COOLDOWN_MS);
    throw error;
  }
}

/** Panel, native UI and downloads share the same search. Cancelling one caller leaves the others attached. */
export function resolveLyrics(
  track: TrackInfo,
  options: { force?: boolean; signal?: AbortSignal; next?: boolean } = {},
): Promise<CacheEntry> {
  if (options.signal?.aborted) return Promise.reject(options.signal.reason);
  const key = lyricsKey(track);
  const generation = cacheGeneration();
  let active = inflight.get(key);
  if (!active || active.controller.signal.aborted || active.generation !== generation) {
    const controller = new AbortController();
    const job: Job = {
      controller, generation, priority: options.next ? 0 : 1, users: 0, done: false,
      promise: Promise.resolve().then(() => load(track, key, !!options.force, job)),
    };
    active = job;
    inflight.set(key, job);
    const finish = () => {
      job.done = true;
      if (inflight.get(key) === job) inflight.delete(key);
    };
    job.promise.then(finish, finish);
  }
  const job = active;
  if (!options.next) job.priority = 1;
  job.users++;
  const result = options.signal ? untilAbort(job.promise, options.signal) : job.promise;
  return result.finally(() => {
    if (--job.users === 0 && !job.done) job.controller.abort();
  });
}
