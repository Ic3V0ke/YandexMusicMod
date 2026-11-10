import { onYandexApiRequest } from "~/mod/features/utils/utils";
import { queueHydrate } from "./hydrate";
import { readPlaybackSnapshot } from "./playback";
import { isStatsEnabled } from "./settings";
import { ensureLoaded, getTrackMeta, getUnknownTrackIds, recordDelta } from "./store";
import type { PlayObject } from "./types";

// Сбор статистики. Само приложение уже измеряет время прослушивания и отправляет его в POST /plays
// (старт трека, пульс каждые 30 секунд, конец трека). Мы только читаем эти запросы.
// totalPlayedSeconds - реальное время звучания: паузы не считаются, перемотка его не раздувает.
// Если запросы /plays перехватить не удалось, включается запасной счётчик по состоянию плеера.

/** Причины, по которым прослушивание закончилось. После них запись о playId больше не нужна */
const END_REASONS = new Set(["finish", "skip", "back_skip", "other_track", "dislike"]);
/** Сколько ждать запросов /plays, прежде чем включить запасной счётчик */
const FALLBACK_AFTER_SEC = 45;
const MAX_LIVE_ENTRIES = 200;
const MAX_DELTA_SEC = 6 * 3600;

type LivePlay = { sec: number; plays: number; seen: number };

const live = new Map<string, LivePlay>();
let tapSeen = false;

/** Порог засчитанного прослушивания: 30 секунд, а для коротких треков половина длины */
function countPlays(sec: number, len: number): number {
  const threshold = len > 0 ? Math.min(30, 0.5 * len) : 30;
  if (sec < threshold) return 0;
  // Повтор одного трека: за каждый дополнительный полный круг прибавляем ещё одно прослушивание
  return 1 + Math.floor((sec - threshold) / Math.max(len, 1));
}

function pruneLive() {
  if (live.size <= MAX_LIVE_ENTRIES) return;
  const sorted = [...live.entries()].sort((a, b) => a[1].seen - b[1].seen);
  for (const [key] of sorted.slice(0, live.size - MAX_LIVE_ENTRIES)) live.delete(key);
}

function register(trackId: string, plays: number, sec: number) {
  recordDelta(trackId, plays, sec);
  if (!getTrackMeta(trackId)) queueHydrate(trackId);
}

function handlePlay(play: PlayObject, record: boolean) {
  // Потоки без trackId (генеративные) не учитываем
  if (play.trackId == null || play.trackId === "") return;

  const trackId = String(play.trackId).split(":")[0]!;
  const total = Number(play.totalPlayedSeconds);
  if (!Number.isFinite(total) || total < 0) return;

  const len = Number(play.trackLengthSeconds) || getTrackMeta(trackId)?.d || 0;
  const sec = Math.min(total, len > 0 ? len * 50 : 12 * 3600);
  const liveKey = play.playId ? String(play.playId) : `${trackId}`;

  let prev = live.get(liveKey);
  // Счётчик пошёл назад: это новое прослушивание с тем же playId
  if (!prev || sec < prev.sec - 1) prev = { sec: 0, plays: 0, seen: 0 };

  const deltaSec = sec - prev.sec;
  if (deltaSec <= MAX_DELTA_SEC) {
    const plays = countPlays(sec, len);
    const deltaPlays = plays - prev.plays;
    // Повторная отправка того же пульса даёт нулевую разницу и ничего не меняет
    if (deltaSec > 0 || deltaPlays > 0) {
      // При выключенном сборе только запоминаем базу, чтобы после включения не добавить всё время разом
      if (record) register(trackId, Math.max(0, deltaPlays), Math.max(0, deltaSec));
      live.set(liveKey, { sec, plays, seen: Date.now() });
    }
  }

  if (play.changeReason && END_REASONS.has(play.changeReason)) live.delete(liveKey);
  pruneLive();
}

// Читаем тело запроса /plays и пропускаем сам запрос дальше без изменений
onYandexApiRequest("api.music.yandex.net/plays", async (request: Request) => {
  try {
    if (request.method !== "POST") return;
    const body = await request.clone().json();
    const plays: PlayObject[] = Array.isArray(body?.plays) ? body.plays : [];
    if (plays.length === 0) return;

    tapSeen = true;
    fallbackBuffer.clear();
    const record = isStatsEnabled();
    if (record) ensureLoaded();
    plays.forEach((play) => handlePlay(play, record));
  } catch (e) {
    // Любая ошибка здесь не должна ломать отправку статистики самим приложением
    console.warn("[stats] не удалось разобрать /plays", e);
  }

  return undefined;
});

// Запасной счётчик по состоянию плеера. Работает, только пока не пришло ни одного запроса /plays
type FallbackTrack = { id: string; len: number; sec: number; plays: number };

let fallbackTrack: FallbackTrack | null = null;
let fallbackActive = false;
let fallbackUnconfirmedSec = 0;
let fallbackLastTick = 0;
/** Накопленное до включения запасного режима: trackId -> [секунды, прослушивания] */
const fallbackBuffer = new Map<string, [number, number]>();

function fallbackTick() {
  const now = Date.now();
  const dt = Math.min((now - fallbackLastTick) / 1000, 2.5);
  fallbackLastTick = now;

  if (tapSeen || !isStatsEnabled()) {
    fallbackTrack = null;
    return;
  }

  const snapshot = readPlaybackSnapshot();
  if (!snapshot || !snapshot.playing || !snapshot.trackId) return;

  if (!fallbackTrack || fallbackTrack.id !== snapshot.trackId) {
    fallbackTrack = { id: snapshot.trackId, len: snapshot.durationSec, sec: 0, plays: 0 };
  }

  fallbackTrack.sec += dt;
  const plays = countPlays(fallbackTrack.sec, fallbackTrack.len);
  const deltaPlays = plays - fallbackTrack.plays;
  fallbackTrack.plays = plays;

  if (fallbackActive) {
    register(fallbackTrack.id, deltaPlays, dt);
    return;
  }

  const buffered = fallbackBuffer.get(fallbackTrack.id) ?? [0, 0];
  buffered[0] += dt;
  buffered[1] += deltaPlays;
  fallbackBuffer.set(fallbackTrack.id, buffered);

  fallbackUnconfirmedSec += dt;
  if (fallbackUnconfirmedSec >= FALLBACK_AFTER_SEC) {
    fallbackActive = true;
    console.warn("[stats] запросы /plays не перехвачены, используется счётчик по состоянию плеера");
    ensureLoaded();
    for (const [id, [sec, bufferedPlays]] of fallbackBuffer) register(id, bufferedPlays, sec);
    fallbackBuffer.clear();
  }
}

fallbackLastTick = Date.now();
setInterval(fallbackTick, 1000);

// Догружаем информацию о треках, которую не удалось получить раньше
setTimeout(() => {
  try {
    getUnknownTrackIds().forEach(queueHydrate);
  } catch {}
}, 8000);
