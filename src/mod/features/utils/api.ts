import axios from "axios";
import type { AxiosInstance } from "axios";
import { Result, ResultAsync, ok, err, okAsync, errAsync } from "neverthrow";
import { z } from "zod";

const SECRET_KEY = "kzqU4XhfCaY6B6JTHODeq5";

// Токен читается при каждом запросе: после повторного входа в аккаунт старое значение уже недействительно
function getOAuthToken(): string | null {
  try {
    const raw = localStorage.getItem("oauth");
    return raw ? "OAuth " + JSON.parse(raw).value : null;
  } catch {
    return null;
  }
}

const OAuthToken = getOAuthToken();

export enum QualityEnum {
  LOSSLESS = "lossless",
  NQ = "nq",
  LQ = "lq",
}

// Версия клиента для заголовка X-Yandex-Music-Client. window.VERSION в новых сборках приложения нет,
// а с "YandexMusicDesktopAppWindows/undefined" get-file-info отвечает 403 not-allowed на каждый трек
const FALLBACK_APP_VERSION = "5.130.1";

export function getAppVersion(): string {
  if (typeof window === "undefined") return FALLBACK_APP_VERSION;
  const candidates = [
    (window as any).musicDesktop?.runtime?.version,
    (window as any).VERSION,
    navigator.userAgent.match(/YandexMusic\w*\/(\d+(?:\.\d+)+)/)?.[1],
  ];
  for (const value of candidates) {
    if (typeof value === "string" && /^\d+(?:\.\d+)+/.test(value)) return value;
  }
  return FALLBACK_APP_VERSION;
}

export function getYandexClientHeader(): string {
  return "YandexMusicDesktopAppWindows/" + getAppVersion();
}

const headers = {
  "X-Yandex-Music-Client": getYandexClientHeader(),
  "X-Yandex-Music-Frontend": "new",
  "X-Yandex-Music-Without-Invocation-Info": "1",
  Authorization: OAuthToken,
};

function freshHeaders(skipAuth = false): Record<string, string> {
  const result: Record<string, string> = {
    "X-Yandex-Music-Client": getYandexClientHeader(),
    "X-Yandex-Music-Frontend": headers["X-Yandex-Music-Frontend"],
    "X-Yandex-Music-Without-Invocation-Info": headers["X-Yandex-Music-Without-Invocation-Info"],
  };
  const token = skipAuth ? null : getOAuthToken();
  if (token) result.Authorization = token;
  return result;
}

// Create axios client with common headers
const yandexMusicClient: AxiosInstance = axios.create({
  baseURL: "https://api.music.yandex.net",
  headers: headers,
  // Prevent axios from throwing on HTTP error status codes
  validateStatus: () => true,
});

// HMAC sign function
export async function getSign(params: { secretKey: string; data: string }): Promise<Result<string, string>> {
  try {
    const { secretKey, data } = params;
    const encoder = new TextEncoder();
    const keyData = encoder.encode(secretKey);

    const cryptoKey = await crypto.subtle.importKey(
      "raw",
      keyData,
      {
        name: "HMAC",
        hash: {
          name: "SHA-256",
        },
      },
      true,
      ["sign", "verify"],
    );

    const messageData = encoder.encode(data);
    const signature = await crypto.subtle.sign("HMAC", cryptoKey, messageData);
    const base64Signature = btoa(String.fromCharCode(...new Uint8Array(signature))).slice(0, -1);

    return ok(base64Signature);
  } catch (error) {
    return err(`Failed to generate HMAC signature: ${error}`);
  }
}

// Получить прямую ссылку на трек
export async function getTrackUrl(trackId: string, quality: QualityEnum): Promise<Result<any, string>> {
  try {
    const ts = Math.floor(Date.now() / 1000);
    const audioСodecs = ["flac", "aac", "he-aac", "mp3", "flac-mp4", "aac-mp4", "he-aac-mp4"];
    const transports = "encraw";

    const signResult = await getSign({
      data: `${ts}${trackId}${quality}${audioСodecs.join("")}${transports}`,
      secretKey: SECRET_KEY,
    });

    if (signResult.isErr()) {
      return err(signResult.error);
    }

    for (let i = 0; i < 10; i++) {
      const response = await yandexMusicClient.get(
        `/get-file-info?ts=${ts}&trackId=${trackId}&quality=${quality}&codecs=${encodeURIComponent(audioСodecs.join(","))}&transports=${transports}&sign=${encodeURIComponent(signResult.value)}`,
      );

      if (response.status !== 200) {
        return err(`HTTP ${response.status}: ${response.statusText}`);
      }

      if (response.data.downloadInfo.trackId !== trackId) {
        console.warn("[downloader] Track id mismatch :", response.data.downloadInfo.trackId, trackId);
        await new Promise((resolve) => setTimeout(resolve, 150));
        continue;
      }

      return ok(response.data.downloadInfo);
    }

    return err(`Failed to get track URL: too many requests`);
  } catch (error) {
    return err(`Failed to get track URL: ${error}`);
  }
}

// Получить треки из альбома
export async function getAlbumTracks(id: string): Promise<Result<string[], string>> {
  try {
    const response = await yandexMusicClient.get(
      `/albums/${id}/with-tracks?resumeStream=false&richTracks=false&withListeningFinished=false`,
    );

    if (response.status !== 200) {
      return err(`HTTP ${response.status}: ${response.statusText}`);
    }

    if (!response.data?.volumes) {
      return err("Invalid response format: missing volumes");
    }

    const trackIds = response.data.volumes.flatMap((volume: any[]) => volume.map((track: any) => track.id));

    return ok(trackIds);
  } catch (error) {
    return err(`Failed to get album tracks: ${error}`);
  }
}

// Получить треки из плейлиста
export async function getPlaylistTracks(id: string): Promise<Result<string[], string>> {
  try {
    const response = await yandexMusicClient.get(`/playlist/${id}?resumeStream=false&richTracks=false`);

    if (response.status !== 200) {
      return err(`HTTP ${response.status}: ${response.statusText}`);
    }

    if (!response.data?.tracks) {
      return err("Invalid response format: missing tracks");
    }

    const trackIds = response.data.tracks.map((track: any) => track.id);

    return ok(trackIds);
  } catch (error) {
    return err(`Failed to get playlist tracks: ${error}`);
  }
}

// Получить треки артиста
export async function getArtistTracks(id: string): Promise<Result<string[], string>> {
  try {
    const response = await yandexMusicClient.get(`/artists/${id}/track-ids?`);

    if (response.status !== 200) {
      return err(`HTTP ${response.status}: ${response.statusText}`);
    }

    if (!response.data || !Array.isArray(response.data)) {
      return err("Invalid response format: missing tracks");
    }

    const trackIds = response.data;

    return ok(trackIds);
  } catch (error) {
    return err(`Failed to get playlist tracks: ${error}`);
  }
}

// Получить треки по айди
export async function getTracksInfo(trackIds: string[], skipAuth = false): Promise<Result<Array<any>, string>> {
  try {
    const queryTracks = trackIds.join(",");

    const response = await yandexMusicClient.get(
      `/tracks?trackIds=${queryTracks}&removeDuplicates=false&withProgress=true`,
      {
        headers: {
          ...headers,
          Authorization: skipAuth ? undefined : OAuthToken,
        },
      },
    );

    if (response.status !== 200) {
      return err(`HTTP ${response.status}: ${response.statusText}`);
    }

    if (!Array.isArray(response.data)) {
      return err("Invalid response format: expected array");
    }

    return ok(response.data);
  } catch (error) {
    return err(`Failed to get tracks info: ${error}`);
  }
}

// Добавить трек в лайки пользователя
export async function likeTrack(userId: number, trackId: string): Promise<Result<any, string>> {
  try {
    const response = await yandexMusicClient.post(
      `/users/${userId}/likes/tracks/add?trackId=${trackId}`,
      {},
      {
        headers: {
          ...headers,
          "Content-Type": "application/json",
        },
      },
    );

    if (response.status !== 200 && response.status !== 201) {
      return err(`HTTP ${response.status}: ${response.statusText}`);
    }

    return ok(response.data);
  } catch (error) {
    return err(`Failed to add track to likes: ${error}`);
  }
}

// Получить информацию об аккаунте
export async function getAccountInfo(): Promise<Result<{ uid: number }, string>> {
  try {
    const response = await yandexMusicClient.get("/account/about");

    if (response.status !== 200) {
      return err(`HTTP ${response.status}: ${response.statusText}`);
    }

    if (!response.data) {
      return err("Invalid response format: missing data");
    }

    return ok(response.data);
  } catch (error) {
    return err(`Failed to get account info: ${error}`);
  }
}

export async function getLikesAndHistory(): Promise<
  Result<{ favorites: { playlistUuid: string }; count: number }, string>
> {
  try {
    const response = await yandexMusicClient.get("/landing-blocks/likes-and-history");

    if (response.status !== 200) {
      return err(`HTTP ${response.status}: ${response.statusText}`);
    }

    if (!response.data) {
      return err("Invalid response format: missing data");
    }

    return ok(response.data);
  } catch (error) {
    return err(`Failed to get likes and history: ${error}`);
  }
}

// Получить настройки аккаунта
export async function getAccountSettings(): Promise<
  Result<{ adsDisabled: boolean; userMusicVisibility: string }, string>
> {
  try {
    const response = await yandexMusicClient.get("/account/settings");

    if (response.status !== 200) {
      return err(`HTTP ${response.status}: ${response.statusText}`);
    }

    if (!response.data) {
      return err("Invalid response format: missing data");
    }

    return ok(response.data);
  } catch (error) {
    return err(`Failed to get likes and history: ${error}`);
  }
}

// Обновить настройки аккаунта (по ключу и значению)
export async function updateAccountSettings(
  key: string,
  value: string | number | boolean,
): Promise<Result<any, string>> {
  try {
    const response = await yandexMusicClient.post(`/account/settings?${key}=${value}`);

    if (response.status !== 200) {
      return err(`HTTP ${response.status}: ${response.statusText}`);
    }

    return ok(response.data);
  } catch (error) {
    return err(`Failed to update account settings: ${error}`);
  }
}

// Получить настройки аккаунта
export async function getAccountExperiments(): Promise<Result<any, string>> {
  try {
    const response = await yandexMusicClient.get("/account/experiments/details");

    if (response.status !== 200) {
      return err(`HTTP ${response.status}: ${response.statusText}`);
    }

    return ok(response.data);
  } catch (error) {
    return err(`Failed to get account experiments: ${error}`);
  }
}

// ===================== Загрузчик: ссылки на файлы и тексты =====================

export type DownloadInfoError = {
  message: string;
  status?: number | undefined;
  /** Имеет смысл повторить позже (сеть, лимит запросов, ошибка сервера) */
  retryable: boolean;
};

function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

async function hmacSha256Base64(secretKey: string, data: string): Promise<string> {
  const encoder = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey("raw", encoder.encode(secretKey), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  const signature = await crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(data));
  return btoa(String.fromCharCode(...new Uint8Array(signature)));
}

function describeHttpError(status: number): string {
  if (status === 429) return "Яндекс ограничил частоту запросов (HTTP 429)";
  if (status === 401) return "нужно заново войти в аккаунт (HTTP 401)";
  if (status === 403) return "нет доступа к треку в этом качестве (HTTP 403)";
  if (status === 404) return "трек не найден (HTTP 404)";
  if (status >= 500) return `сервер Яндекса недоступен (HTTP ${status})`;
  return `HTTP ${status}`;
}

const RETRY_DELAYS_MS = [1500, 4000, 10000];

/**
 * Ссылка на файл трека для загрузчика. В отличие от getTrackUrl повторяет запрос при сетевых ошибках,
 * ответах 429/5xx и путанице trackId, каждый раз с новой подписью. Учитывает заголовок Retry-After.
 */
export async function getTrackDownloadInfo(
  trackId: string,
  quality: QualityEnum,
  isCancelled: () => boolean = () => false,
): Promise<Result<any, DownloadInfoError>> {
  const audioCodecs = ["flac", "aac", "he-aac", "mp3", "flac-mp4", "aac-mp4", "he-aac-mp4"];
  const transports = "encraw";
  let lastError: DownloadInfoError = { message: "не удалось получить ссылку", retryable: true };

  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    if (isCancelled()) return err({ message: "отменено", retryable: false });

    let retryAfterMs: number | undefined;

    try {
      const ts = Math.floor(Date.now() / 1000);
      const signResult = await getSign({
        data: `${ts}${trackId}${quality}${audioCodecs.join("")}${transports}`,
        secretKey: SECRET_KEY,
      });
      if (signResult.isErr()) return err({ message: signResult.error, retryable: false });

      const response = await yandexMusicClient.get(
        `/get-file-info?ts=${ts}&trackId=${trackId}&quality=${quality}&codecs=${encodeURIComponent(audioCodecs.join(","))}&transports=${transports}&sign=${encodeURIComponent(signResult.value)}`,
        { headers: freshHeaders(), timeout: 20000 },
      );

      if (response.status === 200) {
        const info = response.data?.downloadInfo ?? response.data?.result?.downloadInfo;
        if (!info) {
          lastError = { message: "в ответе Яндекса нет downloadInfo", retryable: true };
        } else if (info.trackId != null && String(info.trackId) !== String(trackId)) {
          console.warn("[downloader] Track id mismatch :", info.trackId, trackId);
          lastError = { message: "Яндекс вернул ссылку на другой трек", retryable: true };
        } else if (!info.url && !(Array.isArray(info.urls) && info.urls.length > 0)) {
          lastError = { message: "в ответе Яндекса нет ссылки на файл", retryable: true };
        } else {
          return ok(info);
        }
      } else {
        const status = response.status;
        const retryable = status === 429 || status >= 500 || status === 0;
        lastError = { message: describeHttpError(status), status, retryable };
        const retryAfter = Number(response.headers?.["retry-after"]);
        if (Number.isFinite(retryAfter) && retryAfter > 0) retryAfterMs = Math.min(retryAfter * 1000, 60000);
        if (!retryable) return err(lastError);
      }
    } catch (error: any) {
      lastError = { message: `сеть недоступна: ${error?.message ?? error}`, retryable: true };
    }

    if (attempt < RETRY_DELAYS_MS.length) {
      const delay = retryAfterMs ?? RETRY_DELAYS_MS[attempt]! + Math.random() * 500;
      const until = Date.now() + delay;
      while (Date.now() < until) {
        if (isCancelled()) return err({ message: "отменено", retryable: false });
        await sleep(Math.min(250, until - Date.now()));
      }
    }
  }

  return err(lastError);
}

export type YandexLyrics = { text: string; synced: boolean };

/**
 * Без подписки Плюс Яндекс отдаёт вместо текста файл-заглушку из одной строки
 * "[00:01.00] Подключите подписку на Плюс, чтобы видеть тексты песен". Такой текст считаем отсутствующим
 */
export function isPaywallLyrics(text: string | null | undefined): boolean {
  if (!text) return false;
  const lines = text
    .replace(/^﻿/, "")
    .split(/\r?\n/)
    .map((line) => line.replace(/\[[^\]]*\]/g, "").trim())
    .filter(Boolean);
  if (lines.length === 0 || lines.length > 3) return false;
  const joined = lines.join(" ");
  return /подписк\S*\s+(на\s+)?плюс|plus subscription|subscribe to plus/i.test(joined);
}

async function fetchText(url: string, signal?: AbortSignal): Promise<string | null> {
  const timeout = signal ? 5000 : 15000;
  try {
    const deadline = AbortSignal.timeout(timeout);
    const response = await fetch(url, { signal: signal ? AbortSignal.any([signal, deadline]) : deadline });
    if (response.ok) return await response.text();
  } catch {}

  // Запасной путь через main процесс
  signal?.throwIfAborted();
  try {
    const response = await window.yandexMusicMod.axios({ url, method: "GET", responseType: "text", timeout } as any);
    if (response.status === 200 && typeof response.data === "string") return response.data;
  } catch {}

  return null;
}

/**
 * Текст песни из самой Яндекс Музыки (тот же запрос, что делает приложение для кнопки "Текст").
 * Сначала синхронизированный (LRC), затем обычный. null, если текста нет или он недоступен
 */
export async function getYandexLyrics(track: any, signal?: AbortSignal): Promise<YandexLyrics | null> {
  const trackId = String(track?.id ?? "").split(":")[0];
  if (!trackId) return null;

  const info = track?.lyricsInfo;
  const formats: Array<"LRC" | "TEXT"> = [];
  if (!info || info.hasAvailableSyncLyrics) formats.push("LRC");
  if (!info || info.hasAvailableTextLyrics) formats.push("TEXT");

  for (const format of formats) {
    signal?.throwIfAborted();
    try {
      const timeStamp = Math.floor(Date.now() / 1000);
      const sign = await hmacSha256Base64(SECRET_KEY, `${trackId}${timeStamp}`);
      const response = await yandexMusicClient.get(`/tracks/${trackId}/lyrics`, {
        params: { format, timeStamp, sign },
        headers: freshHeaders(),
        timeout: signal ? 5000 : 15000,
        ...(signal ? { signal } : {}),
      });
      if (response.status !== 200) continue;

      const data = response.data?.result ?? response.data;
      const downloadUrl = data?.downloadUrl;
      if (typeof downloadUrl !== "string" || !downloadUrl) continue;

      const sourceUrl = `${downloadUrl.split("#")[0]}#ymmod-native-source`;
      const text = (await fetchText(sourceUrl, signal))?.replace(/^\ufeff/, "").trim();
      if (!text) continue;
      // \u0417\u0430\u0433\u043b\u0443\u0448\u043a\u0430 \u0432\u043c\u0435\u0441\u0442\u043e \u0442\u0435\u043a\u0441\u0442\u0430: \u0431\u0435\u0437 \u041f\u043b\u044e\u0441\u0430 \u043e\u043d\u0430 \u043f\u0440\u0438\u0445\u043e\u0434\u0438\u0442 \u0434\u043b\u044f \u043b\u044e\u0431\u043e\u0433\u043e \u0444\u043e\u0440\u043c\u0430\u0442\u0430, \u0434\u0430\u043b\u044c\u0448\u0435 \u0441\u043f\u0440\u0430\u0448\u0438\u0432\u0430\u0442\u044c \u0431\u0435\u0441\u0441\u043c\u044b\u0441\u043b\u0435\u043d\u043d\u043e
      if (isPaywallLyrics(text)) return null;

      const synced = format === "LRC" && /\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/.test(text);
      return { text, synced };
    } catch (error) {
      signal?.throwIfAborted();
      console.warn("[downloader] не удалось получить текст из Яндекса", format, error);
    }
  }

  return null;
}
