// Кэш текстов: память плюс IndexedDB. Отрицательный результат тоже кэшируется, но ненадолго

import type { SourceId } from "./sources/types";

export type CacheEntry = {
  /** 7 - только готовая разметка источников или мгновенный расчёт по слогам */
  v: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  kind: "synced" | "plain" | "instrumental" | "miss";
  /** Откуда текст. У записей v1 не указан, это LRCLIB */
  source?: SourceId | undefined;
  /** В lrc есть время каждого слова */
  wordLevel?: boolean | undefined;
  /** Сырой LRC. Сдвиг по времени применяется при показе, поэтому в кэше его нет */
  lrc?: string | undefined;
  plain?: string | undefined;
  lrclibId?: number | undefined;
  matched?: { title: string; artist: string; duration: number } | undefined;
  fetchedAt: number;
};

const DB_NAME = "ymmod-lyrics";
const STORE_NAME = "tracks";
const MAX_ENTRIES = 1000;
const MEMORY_LIMIT = 100;

const DAY = 24 * 60 * 60 * 1000;
const TTL: Record<CacheEntry["kind"], number> = {
  synced: 30 * DAY,
  instrumental: 30 * DAY,
  plain: 7 * DAY,
  miss: DAY,
};

const memory = new Map<string, CacheEntry>();
let dbPromise: Promise<IDBDatabase | null> | null = null;
let writesSincePrune = 0;

function isFresh(entry: CacheEntry) {
  return Date.now() - entry.fetchedAt < TTL[entry.kind];
}

/** Старые пословные тексты оставляем, а построчные ищем заново: для них может найтись точный ритм */
function isUsable(entry: CacheEntry | undefined): entry is CacheEntry {
  if (!entry) return false;
  if (entry.v === 7) return isFresh(entry);
  if (entry.v === 4 || entry.v === 5 || entry.v === 6) return false;
  return entry.kind === "synced" && !!entry.wordLevel && !!entry.lrc && isFresh(entry);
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

function promisify<T>(request: IDBRequest<T>): Promise<T | undefined> {
  return new Promise((resolve) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(undefined);
  });
}

export async function cacheGet(key: string): Promise<CacheEntry | null> {
  const cached = memory.get(key);
  if (cached) {
    if (isUsable(cached)) {
      remember(key, cached);
      return cached;
    }
    memory.delete(key);
  }

  try {
    const db = await openDb();
    if (!db) return null;

    const stored = (await promisify(db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(key))) as
      | CacheEntry
      | undefined;
    if (!isUsable(stored)) return null;

    remember(key, stored);
    return stored;
  } catch {
    return null;
  }
}

export async function cacheSet(key: string, entry: CacheEntry): Promise<void> {
  remember(key, entry);

  try {
    const db = await openDb();
    if (!db) return;

    await promisify(db.transaction(STORE_NAME, "readwrite").objectStore(STORE_NAME).put(entry, key));

    if (++writesSincePrune >= 25) {
      writesSincePrune = 0;
      await prune(db);
    }
  } catch {}
}

// Оставляем не больше MAX_ENTRIES записей, лишние старые удаляем
async function prune(db: IDBDatabase) {
  const store = db.transaction(STORE_NAME, "readwrite").objectStore(STORE_NAME);
  const count = await promisify(store.count());
  if (!count || count <= MAX_ENTRIES) return;

  let toDelete = count - MAX_ENTRIES;
  await new Promise<void>((resolve) => {
    const cursorRequest = store.index("fetchedAt").openCursor();
    cursorRequest.onsuccess = () => {
      const cursor = cursorRequest.result;
      if (!cursor || toDelete <= 0) return resolve();
      cursor.delete();
      toDelete--;
      cursor.continue();
    };
    cursorRequest.onerror = () => resolve();
  });
}

export async function cacheClear(): Promise<void> {
  memory.clear();

  try {
    const db = await openDb();
    if (!db) return;
    await promisify(db.transaction(STORE_NAME, "readwrite").objectStore(STORE_NAME).clear());
  } catch {}
}
