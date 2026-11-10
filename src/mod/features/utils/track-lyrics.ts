// Текст песни для скачанного файла: сначала из Яндекс Музыки, если там нет - из LRCLIB
// (тот же поиск и кэш, что у панели текста в плеере)

import { getYandexLyrics } from "./api";
import { resolveLyrics } from "~/mod/features/lyrics/provider";
import { trackInfoFromMeta } from "~/mod/features/lyrics/track";

export type DownloadLyrics = {
  text: string;
  /** Текст в формате LRC с таймкодами */
  synced: boolean;
  source: "yandex" | "lrclib";
};

export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      },
    );
  });
}

async function fromLrclib(track: any): Promise<DownloadLyrics | null> {
  const info = trackInfoFromMeta(track);
  if (!info.id || !info.title || !info.isMusic) return null;

  const entry = await resolveLyrics(info);
  if (entry.kind === "synced" && entry.lrc) return { text: entry.lrc, synced: true, source: "lrclib" };
  if ((entry.kind === "plain" || entry.kind === "synced") && entry.plain) {
    return { text: entry.plain, synced: false, source: "lrclib" };
  }
  return null;
}

/** Никогда не бросает исключений: если текста нет или сервисы недоступны, возвращает null */
export async function getLyricsForDownload(track: any, timeoutMs = 20000): Promise<DownloadLyrics | null> {
  const deadline = Date.now() + timeoutMs;

  const yandex = await withTimeout(getYandexLyrics(track), Math.max(1000, deadline - Date.now()));
  // Синхронизированный текст из Яндекса - лучший вариант
  if (yandex?.synced) return { ...yandex, source: "yandex" };

  const lrclib = await withTimeout(fromLrclib(track), Math.max(1000, deadline - Date.now()));
  if (lrclib?.synced) return lrclib;

  if (yandex) return { ...yandex, source: "yandex" };
  return lrclib;
}
