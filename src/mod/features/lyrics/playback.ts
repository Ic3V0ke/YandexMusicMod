// Время воспроизведения. Основной источник: <audio> плеера, он не добавлен в DOM, поэтому
// перехватываем его при первом play(). Запасной источник: состояние таймкода в React fiber.

import { getProgress, isPlaying } from "~/mod/features/utils/player";

export type Playback = {
  /** Позиция в секундах */
  position: number;
  duration: number;
  playing: boolean;
  /** Перемотка доступна только при прямом доступе к <audio> */
  canSeek: boolean;
};

const mediaElements = new Set<HTMLMediaElement>();
const lastPlayedAt = new WeakMap<HTMLMediaElement, number>();
const hintListeners = new Set<() => void>();

let lastActive: HTMLMediaElement | null = null;

function emitHint() {
  for (const listener of hintListeners) listener();
}

function register(element: HTMLMediaElement, played = true) {
  if (played) lastPlayedAt.set(element, performance.now());
  if (mediaElements.has(element)) return;

  mediaElements.add(element);
  for (const eventName of ["loadedmetadata", "emptied", "playing"]) element.addEventListener(eventName, emitHint);

  // Элементов у плеера единицы, но на всякий случай не копим бесконечно
  if (mediaElements.size > 8) {
    const oldest = mediaElements.values().next().value;
    if (oldest && oldest !== element) {
      for (const eventName of ["loadedmetadata", "emptied", "playing"]) oldest.removeEventListener(eventName, emitHint);
      mediaElements.delete(oldest);
    }
  }
}

// Патч ставим сразу при загрузке мода, раньше, чем приложение создаст свой <audio>
(function patchMediaPlay() {
  const proto = HTMLMediaElement.prototype as any;
  if (proto.__yandexMusicModLyricsPatched) return;
  proto.__yandexMusicModLyricsPatched = true;

  const originalPlay = proto.play as () => Promise<void>;
  proto.play = function (this: HTMLMediaElement) {
    try {
      register(this);
    } catch {}
    return originalPlay.apply(this);
  };

  // Плеер создаёт <audio> через document.createElement, ловим и такие элементы
  const originalCreateElement = document.createElement;
  document.createElement = function (this: Document, ...args: Parameters<Document["createElement"]>) {
    const element = originalCreateElement.apply(this, args as any) as HTMLElement;
    try {
      if (element instanceof HTMLAudioElement) register(element, false);
    } catch {}
    return element;
  } as typeof document.createElement;
})();

function isUsable(element: HTMLMediaElement) {
  return element.readyState >= 1 && Number.isFinite(element.duration) && element.duration > 1 && !element.src.startsWith("data:");
}

function findAudio(): HTMLMediaElement | null {
  let playingNow: HTMLMediaElement | null = null;
  let playingAt = -1;

  for (const element of mediaElements) {
    if (!isUsable(element) || element.paused || element.ended) continue;
    const playedAt = lastPlayedAt.get(element) ?? 0;
    if (playedAt > playingAt) {
      playingNow = element;
      playingAt = playedAt;
    }
  }
  if (playingNow) {
    lastActive = playingNow;
    return playingNow;
  }

  // Пауза: остаёмся на элементе, который играл последним
  if (lastActive && mediaElements.has(lastActive) && isUsable(lastActive)) return lastActive;

  let recent: HTMLMediaElement | null = null;
  let recentAt = -1;
  for (const element of mediaElements) {
    if (!isUsable(element)) continue;
    const playedAt = lastPlayedAt.get(element) ?? 0;
    if (playedAt > recentAt) {
      recent = element;
      recentAt = playedAt;
    }
  }
  lastActive = recent;
  return recent;
}

// Запасной вариант: позиция из React fiber раз в полсекунды, между опросами считаем сами
const fiberState = { position: 0, duration: 0, playing: false, receivedAt: 0, polledAt: 0 };

function readFromFiber(): Playback | null {
  const now = performance.now();

  if (now - fiberState.polledAt > 500) {
    fiberState.polledAt = now;
    const progress = getProgress();
    const playing = isPlaying();
    if (progress.isOk()) {
      fiberState.position = progress.value.position;
      fiberState.duration = progress.value.duration;
      fiberState.receivedAt = now;
    }
    if (playing.isOk()) fiberState.playing = playing.value;
  }

  if (fiberState.receivedAt === 0) return null;

  const elapsed = fiberState.playing ? (now - fiberState.receivedAt) / 1000 : 0;
  return {
    position: Math.min(fiberState.position + elapsed, fiberState.duration || Infinity),
    duration: fiberState.duration,
    playing: fiberState.playing,
    canSeek: false,
  };
}

export function getPlayback(): Playback | null {
  const audio = findAudio();
  if (audio) {
    return {
      position: audio.currentTime,
      duration: audio.duration,
      playing: !audio.paused && !audio.ended,
      canSeek: true,
    };
  }
  return readFromFiber();
}

export function seekTo(seconds: number): boolean {
  const audio = findAudio();
  if (!audio) return false;

  const max = Number.isFinite(audio.duration) ? audio.duration - 0.05 : seconds;
  audio.currentTime = Math.max(0, Math.min(seconds, max));
  return true;
}

/** Подсказка о возможной смене трека: загрузились метаданные, элемент сброшен или начал играть */
export function onPlaybackHint(listener: () => void): () => void {
  hintListeners.add(listener);
  return () => hintListeners.delete(listener);
}
