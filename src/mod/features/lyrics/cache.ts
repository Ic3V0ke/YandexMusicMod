import { SOURCE_NAMES, type SourceId, type SourceResult } from "./sources/types";
import { TIMELINE_VERSION, type LyricsTimeline } from "./timeline";

const DB_NAME = "ymmod-lyrics";
const STORE_NAME = "tracks";
export const CACHE_PREFIX = "11:";
const MAX_ENTRIES = 400;
const MEMORY_LIMIT = 40;
const MAX_PAYLOAD_BYTES = 192 * 1024;
const DAY = 24 * 60 * 60 * 1000;

type CacheData = {
  kind: "synced" | "plain" | "instrumental" | "miss";
  source?: SourceId | undefined;
  wordLevel?: boolean | undefined;
  lrc?: string | undefined;
  plain?: string | undefined;
  matched?: SourceResult["matched"] | undefined;
  fetchedAt: number;
};

export type CacheEntry = CacheData & {
  v: 8;
  partial?: boolean;
  timeline?: LyricsTimeline | undefined;
};

export type LegacyEntry = CacheData & { v: 1 | 2 | 3 | 4 | 5 | 6 | 7 };

const TTL: Record<CacheEntry["kind"], number> = {
  synced: 14 * DAY,
  instrumental: 7 * DAY,
  plain: 3 * DAY,
  miss: 20 * 60 * 1000,
};

const memory = new Map<string, CacheEntry>();
let dbPromise: Promise<IDBDatabase | null> | null = null;
let generation = 0;
const clearListeners = new Set<() => void>();

export function cacheGeneration() { return generation; }
export function onLyricsCacheClear(listener: () => void) {
  clearListeners.add(listener);
  return () => { clearListeners.delete(listener); };
}

export function isEntryFresh(entry: CacheEntry) {
  const age = Date.now() - entry.fetchedAt;
  return age >= 0 && age < (entry.partial ? 60 * 60 * 1000 : TTL[entry.kind]);
}

function validData(entry: Partial<CacheData> | undefined): entry is CacheData {
  return !!entry && typeof entry.kind === "string" && Object.hasOwn(TTL, entry.kind) &&
    Number.isFinite(entry.fetchedAt) && (!entry.source || Object.hasOwn(SOURCE_NAMES, entry.source)) &&
    (entry.plain === undefined || typeof entry.plain === "string" && entry.plain.length <= MAX_PAYLOAD_BYTES) &&
    (entry.lrc === undefined || typeof entry.lrc === "string" && entry.lrc.length <= MAX_PAYLOAD_BYTES) &&
    (entry.kind !== "plain" || !!entry.plain) && (entry.kind !== "synced" || !!entry.lrc);
}

function validTimeline(timeline: LyricsTimeline | undefined) {
  if (!timeline || timeline.version !== TIMELINE_VERSION || !Array.isArray(timeline.lines) ||
      !Array.isArray(timeline.timing) || timeline.lines.length !== timeline.timing.length ||
      timeline.lines.length > 650 || !isTimingQuality(timeline.quality)) return false;
  return timeline.lines.every((line, index) => {
    const timing = timeline.timing[index];
    return !!line && Number.isFinite(line.t) && line.t >= 0 && (index === 0 || line.t >= timeline.lines[index - 1]!.t) &&
      typeof line.text === "string" && line.text.length <= 800 && !!timing && isTimingQuality(timing.quality) &&
      Array.isArray(timing.words) && timing.words.length <= 160 &&
      timing.words.every((word, i) => !!word && typeof word.text === "string" &&
        Number.isFinite(word.start) && Number.isFinite(word.end) && word.start >= 0 && word.end >= word.start &&
        (i === 0 || word.start >= timing.words[i - 1]!.start));
  });
}

function isTimingQuality(value: unknown) {
  return value === "word" || value === "audio" || value === "estimated" || value === "line";
}

function isVersioned(entry: CacheEntry | undefined): entry is CacheEntry {
  return entry?.v === 8 && validData(entry) && (entry.kind !== "synced" || validTimeline(entry.timeline));
}

function remember(key: string, entry: CacheEntry) {
  memory.delete(key);
  memory.set(key, entry);
  if (memory.size > MEMORY_LIMIT) {
    const oldest = memory.keys().next().value;
    if (oldest !== undefined) memory.delete(oldest);
  }
}

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore(STORE_NAME);
        store.createIndex("fetchedAt", "fetchedAt");
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function read<T>(request: IDBRequest<T>): Promise<T | undefined> {
  return new Promise((resolve) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(undefined);
  });
}

export async function cacheGet(key: string): Promise<CacheEntry | null> {
  const cached = memory.get(key);
  if (cached && isEntryFresh(cached)) {
    remember(key, cached);
    return cached;
  }
  memory.delete(key);
  const started = generation;
  try {
    const db = await openDb();
    if (!db || started !== generation) return null;
    const entry = await read<CacheEntry>(db.transaction(STORE_NAME).objectStore(STORE_NAME).get(key));
    if (started !== generation || !entry) return null;
    if (!isVersioned(entry) || !isEntryFresh(entry)) {
      // Re-read in the write transaction in case another lookup has refreshed this key.
      const store = db.transaction(STORE_NAME, "readwrite").objectStore(STORE_NAME);
      const current = store.get(key);
      current.onsuccess = () => {
        if (current.result && (!isVersioned(current.result) || !isEntryFresh(current.result))) store.delete(key);
      };
      return null;
    }
    remember(key, entry);
    return entry;
  } catch {
    return null;
  }
}

export async function readLegacyLyrics(id: string, key?: string): Promise<LegacyEntry | CacheEntry | null> {
  try {
    const db = await openDb();
    if (!db) return null;
    const store = db.transaction(STORE_NAME).objectStore(STORE_NAME);
    if (key) {
      const suffix = key.slice(CACHE_PREFIX.length);
      const older = await Promise.all(["10:","9:","8:"].map(prefix => read<CacheEntry>(store.get(prefix+suffix))));
      const versioned = older.find(entry => entry?.v === 8 && validData(entry) && entry.kind !== "miss" && isEntryFresh(entry));
      if (versioned) return versioned;
    }
    const entry = await read<LegacyEntry>(db.transaction(STORE_NAME).objectStore(STORE_NAME).get(id));
    if (!entry || !validData(entry) || entry.v !== 7 || entry.kind === "miss" ||
        Date.now() - entry.fetchedAt > 30 * DAY) return null;
    return entry;
  } catch {
    return null;
  }
}

export async function cacheSet(key: string, entry: CacheEntry, started = generation): Promise<void> {
  if (started !== generation) return;
  remember(key, entry);
  // Keep the licensed services' lyrics in the live session. Store LRCLIB results and metadata-only misses locally.
  if (entry.source !== "lrclib" && entry.kind !== "miss" && entry.kind !== "instrumental") return;
  if (JSON.stringify(entry).length * 2 > MAX_PAYLOAD_BYTES) return;
  try {
    const db = await openDb();
    if (!db || started !== generation) return;
    const store = db.transaction(STORE_NAME, "readwrite").objectStore(STORE_NAME);
    store.put(entry, key);
    const count = store.count(IDBKeyRange.bound(CACHE_PREFIX, CACHE_PREFIX + "\uffff"));
    count.onsuccess = () => {
      let surplus = count.result - MAX_ENTRIES;
      if (surplus <= 0) return;
      const cursor = store.index("fetchedAt").openCursor();
      cursor.onsuccess = () => {
        const row = cursor.result;
        if (!row || surplus <= 0) return;
        if (String(row.primaryKey).startsWith(CACHE_PREFIX)) {
          row.delete();
          surplus--;
        }
        row.continue();
      };
    };
  } catch {}
}

export async function cacheClear(): Promise<void> {
  generation++;
  memory.clear();
  try {
    const db = await openDb();
    if (db) await read(db.transaction(STORE_NAME, "readwrite").objectStore(STORE_NAME).clear());
  } catch {}
  for (const listener of clearListeners) listener();
}
