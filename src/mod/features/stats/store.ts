import type {
  ArtistMeta,
  ArtistStat,
  Bucket,
  DayEntry,
  HistoryDay,
  Period,
  StatsMeta,
  StatsMonth,
  Summary,
  TrackMeta,
  TrackStat,
} from "./types";

// Хранилище статистики. Лежит в localStorage приложения, а не в mod_settings.json:
// каждая запись в mod_settings.json переписывает весь файл настроек синхронно в main процессе.
// Метаданные и счётчики разложены по небольшим ключам: счётчики по одному ключу на месяц.
const META_KEY = "ymMod.stats.meta.v1";
const DAYS_PREFIX = "ymMod.stats.days.v1.";

const FLUSH_DELAY = 15_000;
const FLUSH_MAX_WAIT = 60_000;
const TOP_LIMIT = 50;
/** Сколько треков дня показывать в истории */
const HISTORY_TRACKS = 8;

let meta: StatsMeta = createEmptyMeta();
const months = new Map<string, StatsMonth>();
let loaded = false;

/** localStorage оказался пустым при запуске (например, его очистили) */
let localWasEmpty = true;
/** Копию ещё не прочитали: писать её до этого нельзя, иначе пустые данные затрут файл */
let backupReady = false;
let backupDirty = false;

let dirtyMeta = false;
const dirtyMonths = new Set<string>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let firstDirtyAt = 0;

const listeners = new Set<() => void>();
let notifyTimer: ReturnType<typeof setTimeout> | null = null;

const WEEKDAY_FORMAT = new Intl.DateTimeFormat("ru-RU", { weekday: "short" });
const DATE_FORMAT = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long" });
const MONTH_LONG_FORMAT = new Intl.DateTimeFormat("ru-RU", { month: "long", year: "numeric" });

function createEmptyMeta(): StatsMeta {
  return { v: 1, since: 0, tracks: {}, artists: {} };
}

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    // квота или заблокированное хранилище: данные остаются в памяти до следующей попытки
    return false;
  }
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Локальная дата в формате YYYY-MM-DD */
export function dayKey(date = new Date()): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Последние n дней, включая сегодняшний. Время ставим на полдень, чтобы не споткнуться о переход на летнее время */
function lastDays(n: number): Date[] {
  const result: Date[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const date = new Date();
    date.setHours(12, 0, 0, 0);
    date.setDate(date.getDate() - i);
    result.push(date);
  }
  return result;
}

export function ensureLoaded() {
  if (loaded) return;
  loaded = true;

  const savedMeta = readJson<StatsMeta>(META_KEY);
  if (savedMeta && savedMeta.v === 1 && savedMeta.tracks && savedMeta.artists) meta = savedMeta;
  localWasEmpty = !savedMeta;

  const monthKeys: string[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(DAYS_PREFIX)) monthKeys.push(key);
    }
  } catch {}

  for (const key of monthKeys) {
    const month = readJson<StatsMonth>(key);
    if (month && typeof month === "object") months.set(key.slice(DAYS_PREFIX.length), month);
  }
  if (monthKeys.length > 0) localWasEmpty = false;

  // Сохраняем несохранённое при закрытии или сворачивании окна
  window.addEventListener("pagehide", flushNow);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushNow();
  });

  restoreFromBackup();
}

function flushNow() {
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = null;
  firstDirtyAt = 0;

  const hadChanges = dirtyMeta || dirtyMonths.size > 0 || backupDirty;

  if (dirtyMeta && writeJson(META_KEY, meta)) dirtyMeta = false;

  for (const monthKey of [...dirtyMonths]) {
    if (writeJson(DAYS_PREFIX + monthKey, months.get(monthKey) ?? {})) dirtyMonths.delete(monthKey);
  }

  // Копия на диске пишется даже если localStorage переполнен: тогда данные не потеряются при закрытии
  if (hadChanges) writeBackup();
}

// ===================== Копия статистики на диске =====================
// localStorage может быть очищен самим приложением, при переполнении или при смене версии приложения.
// Поэтому та же статистика целиком сохраняется в файл mod_stats.json рядом с настройками мода
// и при запуске объединяется с тем, что лежит в localStorage.

type StatsBackup = { v: 1; savedAt: number; meta: StatsMeta; months: Record<string, StatsMonth> };


function writeBackup() {
  if (!backupReady) {
    backupDirty = true;
    return;
  }
  const write = window.yandexMusicMod?.writeStatsBackup;
  if (typeof write !== "function") return;

  try {
    const backup: StatsBackup = { v: 1, savedAt: Date.now(), meta, months: Object.fromEntries(months) };
    write(JSON.stringify(backup));
    backupDirty = false;
  } catch (e) {
    backupDirty = true;
    console.warn("[stats] не удалось сохранить копию статистики", e);
  }
}

/**
 * Объединение копии с данными в памяти. Счётчики только растут, поэтому для каждого трека за день
 * берём большее значение. Если localStorage при запуске был пуст, в памяти лежит только то,
 * что накопилось после запуска, и оно прибавляется к копии.
 */
function mergeBackup(backup: StatsBackup): boolean {
  let changed = false;

  if (backup.meta?.tracks) {
    for (const [id, trackMeta] of Object.entries(backup.meta.tracks)) {
      if (!meta.tracks[id] || (meta.tracks[id]!.x && !trackMeta.x)) {
        meta.tracks[id] = trackMeta;
        changed = true;
      }
    }
  }
  if (backup.meta?.artists) {
    for (const [id, artistMeta] of Object.entries(backup.meta.artists)) {
      if (!meta.artists[id]) {
        meta.artists[id] = artistMeta;
        changed = true;
      }
    }
  }
  if (backup.meta?.since && (!meta.since || backup.meta.since < meta.since)) {
    meta.since = backup.meta.since;
    changed = true;
  }
  if (changed) dirtyMeta = true;

  for (const [monthKey, backupMonth] of Object.entries(backup.months ?? {})) {
    if (!backupMonth || typeof backupMonth !== "object") continue;

    let month = months.get(monthKey);
    if (!month) {
      month = {};
      months.set(monthKey, month);
    }

    let monthChanged = false;
    for (const [day, backupEntries] of Object.entries(backupMonth)) {
      const dayEntries = (month[day] ??= {});
      for (const [trackId, entry] of Object.entries(backupEntries ?? {})) {
        if (!Array.isArray(entry)) continue;
        const [backupPlays, backupSec] = [Number(entry[0]) || 0, Number(entry[1]) || 0];
        const current = dayEntries[trackId];

        if (!current) {
          dayEntries[trackId] = [backupPlays, backupSec];
          monthChanged = true;
          continue;
        }

        const plays = localWasEmpty ? current[0] + backupPlays : Math.max(current[0], backupPlays);
        const sec = Math.round((localWasEmpty ? current[1] + backupSec : Math.max(current[1], backupSec)) * 10) / 10;
        if (plays !== current[0] || sec !== current[1]) {
          current[0] = plays;
          current[1] = sec;
          monthChanged = true;
        }
      }
    }

    if (monthChanged) {
      dirtyMonths.add(monthKey);
      changed = true;
    }
  }

  return changed;
}

async function restoreFromBackup() {
  const read = window.yandexMusicMod?.readStatsBackup;
  if (typeof read !== "function") return;

  try {
    const raw = await read();
    if (raw) {
      const backup = JSON.parse(raw) as StatsBackup;
      if (backup && backup.v === 1 && mergeBackup(backup)) {
        console.log("[stats] статистика восстановлена из копии на диске");
        scheduleFlush();
        emitChange();
      }
    }
    backupReady = true;
  } catch (e) {
    // Файл копии не читается: не перезаписываем его, чтобы не потерять данные
    console.warn("[stats] не удалось прочитать копию статистики", e);
    return;
  }

  // Первая запись копии сразу после проверки: так она появится и у тех, кто давно копит статистику
  writeBackup();
}

function scheduleFlush() {
  const now = Date.now();
  if (!firstDirtyAt) firstDirtyAt = now;
  if (flushTimer) clearTimeout(flushTimer);
  // Ждём тишины, но не дольше FLUSH_MAX_WAIT с первого изменения
  const wait = Math.max(0, Math.min(FLUSH_DELAY, firstDirtyAt + FLUSH_MAX_WAIT - now));
  flushTimer = setTimeout(flushNow, wait);
}

function emitChange() {
  if (notifyTimer) return;
  notifyTimer = setTimeout(() => {
    notifyTimer = null;
    listeners.forEach((cb) => {
      try {
        cb();
      } catch (e) {
        console.error("[stats] subscriber error", e);
      }
    });
  }, 300);
}

/** Подписка на изменения статистики (с небольшим сглаживанием). Возвращает функцию отписки */
export function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/** Добавить прослушивание трека за сегодня */
export function recordDelta(trackId: string, plays: number, sec: number) {
  ensureLoaded();
  if (plays <= 0 && sec <= 0) return;

  const day = dayKey();
  const monthKey = day.slice(0, 7);

  let month = months.get(monthKey);
  if (!month) {
    month = {};
    months.set(monthKey, month);
  }

  const dayEntries = (month[day] ??= {});
  const entry: DayEntry = (dayEntries[trackId] ??= [0, 0]);
  entry[0] += plays;
  entry[1] = Math.round((entry[1] + sec) * 10) / 10;

  if (!meta.since) {
    meta.since = Date.now();
    dirtyMeta = true;
  }

  dirtyMonths.add(monthKey);
  scheduleFlush();
  emitChange();
}

export function getTrackMeta(trackId: string): TrackMeta | undefined {
  ensureLoaded();
  return meta.tracks[trackId];
}

export function setTrackMeta(trackId: string, trackMeta: TrackMeta) {
  ensureLoaded();
  meta.tracks[trackId] = trackMeta;
  dirtyMeta = true;
  scheduleFlush();
  emitChange();
}

export function setArtistMeta(artistId: string, artistMeta: ArtistMeta) {
  ensureLoaded();
  const prev = meta.artists[artistId];
  if (prev && prev.n === artistMeta.n && prev.c === artistMeta.c) return;
  meta.artists[artistId] = artistMeta;
  dirtyMeta = true;
}

/** Треки, у которых есть прослушивания, но нет метаданных (например, из-за сбоя сети) */
export function getUnknownTrackIds(limit = 100): string[] {
  ensureLoaded();
  const result = new Set<string>();
  for (const month of months.values()) {
    for (const entries of Object.values(month)) {
      for (const id of Object.keys(entries)) {
        if (!meta.tracks[id]) result.add(id);
        if (result.size >= limit) return [...result];
      }
    }
  }
  return [...result];
}

/** Стереть всю статистику */
export function resetStats() {
  ensureLoaded();

  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = null;
  firstDirtyAt = 0;
  dirtyMeta = false;
  dirtyMonths.clear();

  try {
    const keys: string[] = [META_KEY];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(DAYS_PREFIX)) keys.push(key);
    }
    keys.forEach((key) => localStorage.removeItem(key));
  } catch {}

  meta = createEmptyMeta();
  months.clear();

  // Файл копии не удаляется, а переименовывается: так сброс можно отменить вручную
  backupDirty = false;
  window.yandexMusicMod?.resetStatsBackup?.();

  emitChange();
}

// ===================== Сводка за период =====================

const MONTH_SHORT = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
const MONTH_DATIVE = [
  "январю",
  "февралю",
  "марту",
  "апрелю",
  "маю",
  "июню",
  "июлю",
  "августу",
  "сентябрю",
  "октябрю",
  "ноябрю",
  "декабрю",
];
const MONTH_GENITIVE = [
  "января",
  "февраля",
  "марта",
  "апреля",
  "мая",
  "июня",
  "июля",
  "августа",
  "сентября",
  "октября",
  "ноября",
  "декабря",
];

/** Дни периода включительно, ключи YYYY-MM-DD */
type DayRange = { from: string; to: string };

type PeriodPlan = {
  range: DayRange;
  prev: DayRange | null;
  compareLabel: string;
  compareHint: string;
};

/** Текущий календарный месяц как период */
export function currentMonthPeriod(): Period {
  return `month:${dayKey().slice(0, 7)}`;
}

/** Месяцы, за которые есть музыка, от нового к старому. Текущий месяц есть всегда */
export function getAvailableMonths(): string[] {
  ensureLoaded();
  const result = new Set<string>([dayKey().slice(0, 7)]);
  for (const [monthKey, month] of months) {
    if (Object.values(month).some((entries) => Object.values(entries).some((entry) => entry[1] > 0 || entry[0] > 0))) {
      result.add(monthKey);
    }
  }
  return [...result].sort().reverse();
}

const parseMonth = (yearMonth: string) => yearMonth.split("-").map(Number) as [number, number];

function planPeriod(period: Period): PeriodPlan {
  const today = dayKey();

  if (period === "week" || period === "month") {
    const n = period === "week" ? 7 : 30;
    const days = lastDays(n * 2);
    return {
      range: { from: dayKey(days[n]), to: today },
      prev: { from: dayKey(days[0]), to: dayKey(days[n - 1]) },
      compareLabel: period === "week" ? "к прошлой неделе" : "к прошлым 30 дням",
      compareHint: period === "week" ? "Предыдущие 7 дней" : "Предыдущие 30 дней",
    };
  }

  if (period.startsWith("month:")) {
    const yearMonth = period.slice(6);
    const [year, month] = parseMonth(yearMonth);
    const prevDate = new Date(year, month - 2, 1, 12);
    const prevMonth = `${prevDate.getFullYear()}-${pad(prevDate.getMonth() + 1)}`;
    const isCurrent = today.startsWith(yearMonth);
    // Идущий месяц сравниваем с тем же числом дней прошлого, иначе неполный месяц всегда «проигрывает»
    const lastDay = isCurrent ? today.slice(8) : "31";
    return {
      range: { from: `${yearMonth}-01`, to: `${yearMonth}-31` },
      prev: { from: `${prevMonth}-01`, to: `${prevMonth}-${lastDay}` },
      compareLabel: `к ${MONTH_DATIVE[prevDate.getMonth()]}`,
      compareHint: isCurrent
        ? `1–${Number(lastDay)} ${MONTH_GENITIVE[prevDate.getMonth()]}`
        : MONTH_LONG_FORMAT.format(prevDate),
    };
  }

  return { range: { from: "", to: "9999" }, prev: null, compareLabel: "", compareHint: "" };
}

const dayLabel = (date: Date) => `${date.getDate()} ${MONTH_SHORT[date.getMonth()]}`;

function buildBuckets(period: Period, daySec: Map<string, number>): Bucket[] {
  const today = dayKey();
  const dayBucket = (date: Date, label = dayLabel(date)): Bucket => {
    const key = dayKey(date);
    return { key, label, title: DATE_FORMAT.format(date), sec: daySec.get(key) ?? 0, future: key > today };
  };

  if (period === "week") return lastDays(7).map((date) => dayBucket(date, WEEKDAY_FORMAT.format(date)));

  if (period.startsWith("month:")) {
    const [year, month] = parseMonth(period.slice(6));
    const count = new Date(year, month, 0).getDate();
    return Array.from({ length: count }, (_, i) => dayBucket(new Date(year, month - 1, i + 1, 12)));
  }

  const monthKeys = [...months.keys()].sort();
  if (period === "month" || monthKeys.length < 2) return lastDays(30).map((date) => dayBucket(date));

  // Всё время: по месяцам, не больше последних 24
  const now = new Date();
  const [firstYear, firstMonth] = parseMonth(monthKeys[0]!);
  let monthsCount = (now.getFullYear() - firstYear) * 12 + (now.getMonth() + 1 - firstMonth) + 1;
  monthsCount = Math.max(2, Math.min(24, monthsCount));

  const result: Bucket[] = [];
  for (let i = monthsCount - 1; i >= 0; i--) {
    const date = new Date(now.getFullYear(), now.getMonth() - i, 1, 12);
    const prefix = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-`;
    let sec = 0;
    for (const [key, value] of daySec) if (key.startsWith(prefix)) sec += value;
    result.push({ key: prefix, label: MONTH_SHORT[date.getMonth()]!, title: MONTH_LONG_FORMAT.format(date), sec });
  }
  return result;
}

function toTrackStat(id: string, plays: number, sec: number): TrackStat | null {
  const trackMeta = meta.tracks[id];
  // Подкасты, удалённые и ещё не загруженные треки в топы не попадают
  if (!trackMeta || trackMeta.k || trackMeta.x) return null;
  return {
    id,
    title: trackMeta.t,
    artistIds: trackMeta.a,
    artistNames: trackMeta.a.map((artistId) => meta.artists[artistId]?.n).filter((n): n is string => !!n),
    albumId: trackMeta.al,
    cover: trackMeta.c,
    color: trackMeta.col,
    plays,
    sec,
  };
}

const inRange = (day: string, range: DayRange) => day >= range.from && day <= range.to;

export function getSummary(period: Period): Summary {
  ensureLoaded();

  const plan = planPeriod(period);
  const trackAgg = new Map<string, DayEntry>();
  const daySec = new Map<string, number>();
  const history: HistoryDay[] = [];
  let totalSec = 0;
  let totalPlays = 0;
  let activeDays = 0;
  let prevSec = 0;

  for (const month of months.values()) {
    for (const [day, entries] of Object.entries(month)) {
      if (plan.prev && inRange(day, plan.prev)) {
        for (const entry of Object.values(entries)) prevSec += entry[1];
      }
      if (!inRange(day, plan.range)) continue;

      let sec = 0;
      let plays = 0;
      let trackCount = 0;
      const dayTracks: TrackStat[] = [];

      for (const [id, [trackPlays, trackSec]] of Object.entries(entries)) {
        const agg = trackAgg.get(id);
        if (agg) {
          agg[0] += trackPlays;
          agg[1] += trackSec;
        } else {
          trackAgg.set(id, [trackPlays, trackSec]);
        }
        sec += trackSec;
        plays += trackPlays;
        if (trackPlays > 0 || trackSec > 0) trackCount++;
        const stat = trackSec > 0 ? toTrackStat(id, trackPlays, trackSec) : null;
        if (stat) dayTracks.push(stat);
      }

      totalSec += sec;
      totalPlays += plays;
      if (sec > 0) {
        activeDays++;
        dayTracks.sort((a, b) => b.sec - a.sec);
        const [year, monthNumber, date] = day.split("-").map(Number) as [number, number, number];
        history.push({
          key: day,
          date: new Date(year, monthNumber - 1, date, 12).getTime(),
          sec,
          plays,
          tracks: dayTracks.slice(0, HISTORY_TRACKS),
          trackCount,
        });
      }
      daySec.set(day, (daySec.get(day) ?? 0) + sec);
    }
  }

  history.sort((a, b) => b.date - a.date);

  const ranked: TrackStat[] = [];
  const artistAgg = new Map<string, { plays: number; sec: number }>();
  let uniqueTracks = 0;

  for (const [id, [plays, sec]] of trackAgg) {
    if (plays > 0) uniqueTracks++;

    const stat = toTrackStat(id, plays, sec);
    if (!stat) continue;
    if (plays > 0) ranked.push(stat);

    for (const artistId of stat.artistIds) {
      const agg = artistAgg.get(artistId);
      if (agg) {
        agg.plays += plays;
        agg.sec += sec;
      } else {
        artistAgg.set(artistId, { plays, sec });
      }
    }
  }

  ranked.sort((a, b) => b.plays - a.plays || b.sec - a.sec);

  const artists: ArtistStat[] = [];
  for (const [id, agg] of artistAgg) {
    const artistMeta = meta.artists[id];
    if (!artistMeta || agg.sec <= 0) continue;
    artists.push({ id, name: artistMeta.n, cover: artistMeta.c, plays: agg.plays, sec: agg.sec });
  }
  artists.sort((a, b) => b.sec - a.sec || b.plays - a.plays);

  const topTracks = ranked.slice(0, TOP_LIMIT);
  const topArtists = artists.slice(0, TOP_LIMIT);

  // Сравнение честное, только если статистика уже собиралась с начала прошлого периода
  let prevTotalSec: number | null = null;
  if (plan.prev && prevSec > 0 && meta.since) {
    const [year, month, date] = plan.prev.from.split("-").map(Number) as [number, number, number];
    if (meta.since <= new Date(year, month - 1, date, 23, 59).getTime()) prevTotalSec = prevSec;
  }

  return {
    period,
    hasData: totalSec > 0 || totalPlays > 0,
    totalSec,
    totalPlays,
    uniqueTracks,
    uniqueArtists: artists.length,
    activeDays,
    topTracks,
    topArtists,
    favoriteTrack: topTracks[0],
    favoriteArtist: topArtists[0],
    buckets: buildBuckets(period, daySec),
    prevTotalSec,
    compareLabel: plan.compareLabel,
    compareHint: plan.compareHint,
    history,
    since: meta.since,
  };
}
