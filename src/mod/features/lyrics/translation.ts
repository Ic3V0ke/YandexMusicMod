// Сначала ищем опубликованный перевод с проверкой связанного оригинала. Если его нет,
// переводим уже показанные строки автоматически и переносим на них время оригинала.
import type { LyricLine } from "./lrc";
import { machineTranslate } from "./machine";
import { normalize, scoreCandidate, type MatchInfo } from "./match";
import { cleanText, flatten, GENIUS_API, GENIUS_HEADERS } from "./sources/genius";
import { checkStatus, http } from "./sources/http";
import { timeLines, timingWeight } from "./words";

export type Translation = {
  v: 1;
  original: string[];
  russian: string[];
  url: string;
  title: string;
  provider?: "Genius" | "Google" | "Bing";
  fetchedAt: number;
};

const memory = new Map<string, Translation>();
const pending = new Map<string, Promise<Translation | null>>();
const TTL = 30 * 86400000;
let database: Promise<IDBDatabase | null> | undefined;
function openDatabase(): Promise<IDBDatabase | null> {
  return (database ??= new Promise((resolve) => {
    try {
      const request = indexedDB.open("ymmod-translations", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("tracks").createIndex("fetchedAt", "fetchedAt");
      request.onsuccess = () => resolve(request.result);
      request.onerror = request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  }));
}
async function readCache(key: string): Promise<unknown> {
  const db = await openDatabase();
  if (!db) return undefined;
  return new Promise((resolve) => {
    try {
      const request = db.transaction("tracks").objectStore("tracks").get(key);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}
async function writeCache(key: string, value: Translation): Promise<void> {
  const db = await openDatabase();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction("tracks", "readwrite");
      const store = tx.objectStore("tracks");
      store.put(value, key);
      const count = store.count();
      count.onsuccess = () => {
        let excess = count.result - 200;
        if (excess <= 0) return;
        const cursor = store.index("fetchedAt").openCursor();
        cursor.onsuccess = () => {
          if (cursor.result && excess-- > 0) {
            cursor.result.delete();
            cursor.result.continue();
          }
        };
      };
      tx.oncomplete = tx.onerror = tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}
export async function clearTranslationCache(): Promise<void> {
  memory.clear();
  const db = await openDatabase();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction("tracks", "readwrite");
      tx.objectStore("tracks").clear();
      tx.oncomplete = tx.onerror = tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}
const textLines = (raw: string) =>
  cleanText(raw)
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
const keyFor = (track: MatchInfo) =>
  `lyrics/translation/v1/${encodeURIComponent(JSON.stringify([track.artists, track.title, track.version]))}`;

export function isEnglish(lines: string[]): boolean {
  const text = lines.join(" ");
  const latin = text.match(/[a-z]/gi)?.length ?? 0;
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  return latin >= 12 && latin / Math.max(1, letters) > 0.8;
}

export function isTranslatable(lines: string[]): boolean {
  const text = lines.join(" ");
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  const cyrillic = text.match(/[а-яёіїє]/gi)?.length ?? 0;
  return letters >= 12 && cyrillic / Math.max(1, letters) < 0.2;
}

async function api(path: string): Promise<any | null> {
  const response = await http({ url: `${GENIUS_API}${path}`, headers: GENIUS_HEADERS, timeoutMs: 8000 });
  if (!checkStatus(response, "Genius: перевод")) return null;
  return response.data?.response;
}

function matchingSong(track: MatchInfo, song: any): boolean {
  if (!song || typeof song.title !== "string") return false;
  const score = scoreCandidate(track, {
    trackName: song.title,
    artistName: song.artist_names ?? song.primary_artist?.name ?? "",
    duration: 0,
  });
  return score !== null && score >= 0.75;
}

function validTranslation(value: any): value is Translation {
  const provider = value?.provider ?? "Genius";
  const validUrl =
    (provider === "Genius" && /^https:\/\/genius\.com\//.test(value?.url)) ||
    (provider === "Google" && value?.url === "https://translate.google.com/") ||
    (provider === "Bing" && value?.url === "https://www.bing.com/translator");
  return (
    value?.v === 1 &&
    Number.isFinite(value.fetchedAt) &&
    Date.now() - value.fetchedAt < TTL &&
    Array.isArray(value.original) &&
    Array.isArray(value.russian) &&
    value.original.length >= 1 &&
    value.russian.length >= value.original.length * 0.8 &&
    value.russian.length <= value.original.length * 1.8 &&
    value.original.length <= 1000 &&
    [...value.original, ...value.russian].every((line) => typeof line === "string" && line.length < 5000) &&
    typeof value.title === "string" &&
    typeof value.url === "string" &&
    validUrl
  );
}

async function lookup(track: MatchInfo): Promise<Translation | null> {
  const title = track.version ? `${track.title} (${track.version})` : track.title;
  const response = await api(
    `/search/multi?q=${encodeURIComponent(`${track.artists.join(" ")} ${title} Русский перевод`)}`,
  );
  const hits: any[] = (response?.sections ?? []).flatMap((section: any) =>
    (section.hits ?? []).map((hit: any) => hit.result),
  );
  const seen = new Set<number>();
  let networkError: unknown;
  let fallback: Translation | null = null;
  for (const hit of hits) {
    if (!Number.isSafeInteger(hit?.id) || seen.has(hit.id)) continue;
    if (!/russian|русск/i.test(`${hit.primary_artist?.name ?? ""} ${hit.title ?? ""}`)) continue;
    seen.add(hit.id);
    if (seen.size > 5) break;
    try {
      const song = (await api(`/songs/${hit.id}?text_format=dom`))?.song;
      if (!song || song.language !== "ru" || song.lyrics_state !== "complete") continue;
      const related: any[] = (song.song_relationships ?? [])
        .filter((relation: any) => relation.relationship_type === "translation_of")
        .flatMap((relation: any) => relation.songs ?? []);
      const originalMeta = related.find((item) => matchingSong(track, item));
      // Проверяем связь с оригиналом, а не сходство названий страницы перевода.
      if (!originalMeta) continue;
      const originalSong = (await api(`/songs/${originalMeta.id}?text_format=dom`))?.song;
      if (!matchingSong(track, originalSong)) continue;
      if (originalSong.language && originalSong.language !== "en") continue;
      const original = textLines(flatten(originalSong?.lyrics?.dom));
      const russian = textLines(flatten(song.lyrics?.dom));
      const russianText = russian.join(" ");
      const cyrillic = russianText.match(/[а-яё]/gi)?.length ?? 0;
      const letters = russianText.match(/\p{L}/gu)?.length ?? 0;
      // Отвергаем обрывки, двуязычные вставки и несовпадающую структуру.
      if (
        original.length < 3 ||
        russian.length < original.length * 0.8 ||
        russian.length > original.length * 1.8 ||
        !isEnglish(original) ||
        cyrillic < 40 ||
        cyrillic / Math.max(1, letters) < 0.6
      )
        continue;
      const result: Translation = { v: 1, original, russian, title: song.title, url: song.url, fetchedAt: Date.now() };
      if (validTranslation(result)) {
        if (original.length === russian.length) return result;
        fallback ??= result;
      }
    } catch (error) {
      networkError = error;
    }
  }
  if (fallback) return fallback;
  if (networkError) throw networkError;
  return null;
}

export async function resolveTranslation(track: MatchInfo): Promise<Translation | null> {
  const key = keyFor(track);
  const cached = memory.get(key);
  if (validTranslation(cached)) return cached;
  const existing = pending.get(key);
  if (existing) return existing;
  const task = (async () => {
    try {
      const stored = await readCache(key);
      if (validTranslation(stored)) {
        memory.set(key, stored);
        return stored;
      }
    } catch {}
    const result = await lookup(track);
    if (result) {
      memory.set(key, result);
      if (memory.size > 100) memory.delete(memory.keys().next().value!);
      try {
        await writeCache(key, result);
      } catch {}
    }
    return result;
  })();
  pending.set(key, task);
  try {
    return await task;
  } finally {
    pending.delete(key);
  }
}

export async function resolveAutomaticTranslation(
  track: MatchInfo,
  sourceLines: string[],
): Promise<Translation | null> {
  const original = sourceLines.map((line) => line.trim()).filter(Boolean);
  if (!original.length || original.length > 500 || original.join("\n").length > 50000) return null;
  const key = `lyrics/translation/v1/auto/${encodeURIComponent(JSON.stringify(original))}`;
  const cached = memory.get(key);
  if (validTranslation(cached)) return cached;
  const existing = pending.get(key);
  if (existing) return existing;

  const task = (async () => {
    try {
      const stored = await readCache(key);
      if (validTranslation(stored)) {
        memory.set(key, stored);
        return stored;
      }
    } catch {}
    const translated = await machineTranslate(original);
    const result: Translation = {
      v: 1,
      original,
      russian: translated.lines,
      title: track.title,
      provider: translated.provider,
      url: translated.provider === "Google" ? "https://translate.google.com/" : "https://www.bing.com/translator",
      fetchedAt: Date.now(),
    };
    if (!validTranslation(result)) throw new Error("Переводчик вернул неполный текст");
    memory.set(key, result);
    if (memory.size > 100) memory.delete(memory.keys().next().value!);
    try {
      await writeCache(key, result);
    } catch {}
    return result;
  })();
  pending.set(key, task);
  try {
    return await task;
  } finally {
    pending.delete(key);
  }
}

export async function resolveBestTranslation(track: MatchInfo, lines: string[]): Promise<Translation | null> {
  if (isEnglish(lines)) {
    try {
      const human = await resolveTranslation(track);
      if (human) return human;
    } catch {}
  }
  return resolveAutomaticTranslation(track, lines);
}

const lyricTokens = (text: string) =>
  normalize(text.replace(/[’']/g, ""))
    .split(" ")
    .filter(Boolean)
    .map((word) => (/^(da|dah|dum|dom)$/.test(word) ? "da" : /^o+h$/.test(word) ? "oh" : word.replace(/ing$/, "in")));

type TargetToken = { token: string; line: number; start: number; end: number };
type TranslationSpan = { t: number; start: number; end: number; text: string; rhythm: TargetToken[] };

function transferRhythm(span: TranslationSpan): NonNullable<LyricLine["wordTimes"]> {
  const words = span.text.split(/\s+/).filter(Boolean);
  const weights = words.map(timingWeight);
  const pauses: number[] = words.map((word, index) =>
    index < words.length - 1 && /[,;:…]$|[-–—]$|\.{2,}$/.test(word) ? 0.6 : 0,
  );
  const total = weights.reduce((sum, weight) => sum + weight, 0) + pauses.reduce((sum, pause) => sum + pause, 0);
  const rhythm = span.rhythm
    .filter((word) => Number.isFinite(word.start) && Number.isFinite(word.end) && word.end > word.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);
  const sourceWeights = rhythm.map((word) => timingWeight(word.token));
  const sourceTotal = sourceWeights.reduce((sum, weight) => sum + weight, 0);

  const timeAt = (weight: number, boundary: "before" | "after"): number => {
    if (weight <= 0 || rhythm.length === 0) return span.start;
    if (weight >= total || sourceTotal <= 0) return span.end;
    const position = (weight / total) * sourceTotal;
    let cursor = 0;
    for (let index = 0; index < rhythm.length; index++) {
      const next = cursor + sourceWeights[index]!;
      // Конец слова остаётся до паузы, а начало следующего переносится уже после неё
      if (position < next || (boundary === "before" && position === next) || index === rhythm.length - 1) {
        const word = rhythm[index]!;
        const k = Math.min(1, Math.max(0, (position - cursor) / sourceWeights[index]!));
        return word.start + (word.end - word.start) * k;
      }
      cursor = next;
    }
    return span.end;
  };

  let cursor = 0;
  return words.map((text, index) => {
    const t = timeAt(cursor, "after");
    cursor += weights[index]!;
    const end = timeAt(cursor, "before");
    cursor += pauses[index]!;
    return { t, end: Math.max(t, end), text };
  });
}

/** Выравниваем английские слова двух источников целиком, поэтому разбиение на
 * строки не сдвигает куплеты. Русский получает ритмическую огибающую найденной фразы. */
export function alignTranslation(lines: LyricLine[], translation: Translation, durationMs: number): LyricLine[] | null {
  if (translation.original.length !== translation.russian.length) return null;
  const source = translation.original.flatMap((text, line) => lyricTokens(text).map((token) => ({ token, line })));
  const timedLines = timeLines(lines, durationMs);
  const target: TargetToken[] = lines.flatMap((line, index) =>
    timedLines[index]!.words.flatMap((word) => {
      const tokens = lyricTokens(word.text);
      const total = tokens.reduce((sum, token) => sum + token.length, 0);
      if (!total) return [];
      let cursor = word.start;
      return tokens.map((token) => {
        const start = cursor;
        cursor += ((word.end - word.start) * token.length) / total;
        return { token, line: index, start, end: cursor };
      });
    }),
  );
  // Ограничение памяти для некорректных или необычно больших текстов.
  if (!source.length || !target.length || source.length * target.length > 16000000) return null;
  const width = target.length + 1;
  const directions = new Uint8Array((source.length + 1) * width);
  let previous = new Uint16Array(width);
  for (let i = 1; i <= source.length; i++) {
    const current = new Uint16Array(width);
    for (let j = 1; j < width; j++) {
      const offset = i * width + j;
      if (source[i - 1]!.token === target[j - 1]!.token) {
        current[j] = previous[j - 1]! + 1;
        directions[offset] = 1;
      } else if (previous[j]! >= current[j - 1]!) {
        current[j] = previous[j]!;
        directions[offset] = 2;
      } else {
        current[j] = current[j - 1]!;
        directions[offset] = 3;
      }
    }
    previous = current;
  }
  const matched = new Map<number, number[]>();
  const usedTarget = new Set<number>();
  let i = source.length,
    j = target.length;
  while (i > 0 && j > 0) {
    const direction = directions[i * width + j];
    if (direction === 1) {
      const list = matched.get(source[i - 1]!.line) ?? [];
      list.unshift(j - 1);
      matched.set(source[i - 1]!.line, list);
      usedTarget.add(j - 1);
      i--;
      j--;
    } else if (direction === 2) i--;
    else j--;
  }
  if (usedTarget.size / source.length < 0.8) return null;
  const spans: TranslationSpan[] = [];
  for (let index = 0; index < translation.original.length; index++) {
    const indices = matched.get(index);
    const sourceCount = lyricTokens(translation.original[index]!).length;
    if (!indices?.length || indices.length / Math.max(1, sourceCount) < 0.45) return null;
    const firstIndex = indices[0]!,
      lastIndex = indices.at(-1)!;
    const first = target[firstIndex]!,
      last = target[lastIndex]!;
    // Начало новой строки плеера сохраняем даже при пропущенном междометии.
    const previousMatch = index > 0 ? matched.get(index - 1)?.at(-1) : undefined;
    const t =
      previousMatch === undefined || target[previousMatch]!.line !== first.line ? lines[first.line]!.t : first.start;
    spans.push({
      t,
      start: first.start,
      end: last.end,
      text: translation.russian[index]!,
      rhythm: target.slice(firstIndex, lastIndex + 1),
    });
  }
  // Источники иногда выписывают припев один раз. Повтор можно восстановить только
  // при точном совпадении всей английской строки, без угадывания по позиции.
  for (let index = 0; index < lines.length; index++) {
    if (!lines[index]!.text) continue;
    const indices = target.flatMap((word, position) => (word.line === index ? [position] : []));
    if (!indices.length || indices.some((position) => usedTarget.has(position))) continue;
    const signature = lyricTokens(lines[index]!.text).join(" ");
    const sourceIndex = translation.original.findIndex((text) => lyricTokens(text).join(" ") === signature);
    if (sourceIndex < 0) continue;
    indices.forEach((position) => usedTarget.add(position));
    spans.push({
      t: lines[index]!.t,
      start: target[indices[0]!]!.start,
      end: target[indices.at(-1)!]!.end,
      text: translation.russian[sourceIndex]!,
      rhythm: indices.map((position) => target[position]!),
    });
  }
  if (usedTarget.size / target.length < 0.8) return null;
  for (let line = 0; line < lines.length; line++) {
    const indices = target.flatMap((word, index) => (word.line === line ? [index] : []));
    if (indices.length >= 4 && indices.filter((index) => usedTarget.has(index)).length < indices.length / 2)
      return null;
  }
  spans.sort((a, b) => a.t - b.t);
  const combined: TranslationSpan[] = [];
  for (const span of spans) {
    const last = combined.at(-1);
    if (last && span.t <= last.t) {
      last.text += " " + span.text;
      last.end = Math.max(last.end, span.end);
      last.rhythm.push(...span.rhythm);
    } else combined.push({ ...span, rhythm: [...span.rhythm] });
  }
  const result: LyricLine[] = combined.map((span) => ({
    t: span.t,
    text: span.text,
    wordTimes: transferRhythm(span),
  }));
  for (const line of lines) {
    if (line.text || combined.some((span) => line.t >= span.t && line.t < span.end)) continue;
    result.push({ t: line.t, text: "" });
  }
  return result.sort((a, b) => a.t - b.t);
}
