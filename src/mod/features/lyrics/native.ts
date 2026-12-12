// Тексты песен в родном интерфейсе Яндекс Музыки без подписки Плюс.
//
// Без Плюса /tracks/{id}/lyrics отвечает нормально, но по ссылке downloadUrl лежит заглушка
// "[00:01.00] Подключите подписку на Плюс, чтобы видеть тексты песен" - её и показывал полноэкранный плеер.
// Здесь ссылка помечается айди трека, а при загрузке файла заглушка заменяется текстом из источников мода
// (LRCLIB, Deezer, Musixmatch, NetEase, QQ Music, Kugou, Genius: тот же поиск и кэш, что у панели текста). Настоящий текст для владельцев
// Плюса не трогается. Текст без таймкодов получает примерное время строк, как в панели мода.

import { onFetchOverride, onYandexApiResponse } from "~/mod/features/utils/utils";
import { getTracksInfo, isPaywallLyrics } from "~/mod/features/utils/api";
import { estimateTimes, loadAnchors } from "./approx";
import { parsePlain } from "./lrc";
import { resolveLyrics } from "./provider";
import { readSonataMeta, trackInfoFromMeta } from "./track";
import type { CacheEntry } from "./cache";

const MARK = "ymmod-lyrics=";
const LOOKUP_TIMEOUT_MS = 15000;

let enabled = true;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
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

function formatLrcTime(seconds: number): string {
  const total = Math.max(0, seconds);
  const minutes = Math.floor(total / 60);
  const rest = total - minutes * 60;
  return `${String(minutes).padStart(2, "0")}:${rest.toFixed(2).padStart(5, "0")}`;
}

async function findTrackMeta(trackId: string): Promise<any | null> {
  const current = readSonataMeta();
  if (current?.id && String(current.id).split(":")[0] === trackId) return current;

  const response = await withTimeout(getTracksInfo([trackId]), LOOKUP_TIMEOUT_MS);
  if (response && response.isOk()) return response.value[0] ?? null;
  return null;
}

/** Текст без таймкодов с примерным временем строк, как в панели мода */
function approximateLrc(trackId: string, plain: string, durationSec: number): string | null {
  const lines = parsePlain(plain);
  const anchors = loadAnchors(trackId);
  if (!anchors.length || durationSec < 30 || lines.filter((line) => line.trim()).length < 4) return null;
  return estimateTimes(lines, durationSec * 1000, anchors)
    .map((line) => `[${formatLrcTime(line.t / 1000)}]${line.text}`)
    .join("\n");
}

async function findLyrics(trackId: string): Promise<{ entry: CacheEntry | null; durationSec: number }> {
  const meta = await findTrackMeta(trackId);
  if (!meta) return { entry: null, durationSec: 0 };

  const info = trackInfoFromMeta(meta);
  if (!info.title || !info.isMusic) return { entry: null, durationSec: info.durationSec };

  const entry = await withTimeout(resolveLyrics(info), LOOKUP_TIMEOUT_MS);
  return { entry, durationSec: info.durationSec };
}

/** LRC в том виде, который ждёт плеер Яндекса: строки с таймкодами и пустая строка в конце трека */
function finishLrc(lrc: string, durationSec: number): string {
  const lines = lrc
    .replace(/^﻿/, "")
    .split(/\r?\n/)
    .filter((line) => /^\s*\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/.test(line));
  const end = durationSec > 0 ? formatLrcTime(durationSec) : "59:59.59";
  return [...lines, `[${end}] `].join("\n");
}

function stripTimestamps(lrc: string): string {
  return lrc
    .split(/\r?\n/)
    .map((line) => line.replace(/\[[^\]]*\]/g, "").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function buildReplacement(trackId: string, format: string): Promise<string> {
  const { entry, durationSec } = await findLyrics(trackId);
  const synced = format.toUpperCase() !== "TEXT";

  if (synced) {
    if (entry?.kind === "synced" && entry.lrc) return finishLrc(entry.lrc, durationSec);
    if (entry?.kind === "instrumental") return finishLrc("[00:00.50] Инструментальная композиция", durationSec);
    if (entry?.plain) {
      const approximate = approximateLrc(trackId, entry.plain, durationSec);
      if (approximate) return finishLrc(approximate, durationSec);
      return finishLrc(
        "[00:00.50] Для этого трека есть только текст без таймкодов\n[00:04.00] Он открывается кнопкой «Текст песни» мода",
        durationSec,
      );
    }
    return finishLrc("[00:00.50] Текст не найден", durationSec);
  }

  if (entry?.plain) return entry.plain;
  if (entry?.kind === "synced" && entry.lrc) return stripTimestamps(entry.lrc);
  if (entry?.kind === "instrumental") return "Инструментальная композиция";
  return "Текст не найден ни в Яндексе, LRCLIB, Deezer, Musixmatch, NetEase, QQ Music, Kugou и Genius.\nЯндекс показывает свои тексты только с подпиской Плюс.";
}

// 1. Пометить ссылку на файл текста айди трека и форматом. Часть после # на сервер не уходит
onYandexApiResponse("/lyrics?", async function (response: any) {
  const data = response.data;
  try {
    const match = String(response.url).match(/\/tracks\/([^/?#]+)\/lyrics\?/);
    const target = data?.result ?? data;
    if (!match || typeof target?.downloadUrl !== "string") return data;

    const trackId = decodeURIComponent(match[1]!).split(":")[0]!;
    const format = new URL(response.url).searchParams.get("format") ?? "LRC";
    target.downloadUrl = `${target.downloadUrl.split("#")[0]}#${MARK}${encodeURIComponent(trackId)}:${format}`;
  } catch (error) {
    console.warn("[lyrics] не удалось пометить ссылку на текст", error);
  }
  return data;
});

// 2. Подменить заглушку при загрузке файла текста
onFetchOverride("music-lyric.", async function (url: string, doFetch: () => Promise<Response>) {
  const hash = url.split("#")[1] ?? "";
  if (hash === "ymmod-native-source") return doFetch();
  const marker = hash.startsWith(MARK) ? decodeURIComponent(hash.slice(MARK.length)) : null;

  let response: Response | null = null;
  try {
    response = await doFetch();
  } catch (error) {
    if (!marker || !enabled) throw error;
  }

  if (!marker || !enabled) return response!;

  if (response?.ok) {
    try {
      const text = await response.clone().text();
      if (!isPaywallLyrics(text)) return response;
    } catch {
      return response;
    }
  }

  const [trackId = "", format = "LRC"] = marker.split(":");
  try {
    const body = await buildReplacement(trackId, format);
    console.log(`[lyrics] Заглушка Яндекса заменена текстом мода для трека ${trackId} (${format})`);
    return new Response(body, { status: 200, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  } catch (error) {
    console.warn("[lyrics] не удалось подменить текст", error);
    return response ?? new Response("", { status: 404 });
  }
});

(async () => {
  try {
    enabled = (await window.yandexMusicMod.getStorageValue("lyrics/enabled")) !== false;
  } catch {}
  window.yandexMusicMod.onStorageChanged((key: string, value: unknown) => {
    if (key === "lyrics/enabled") enabled = value !== false;
  });
})();
