// Запросы источников текстов. Идут через main процесс: там нет CORS и можно задать User-Agent и Referer,
// которых требуют Deezer, Musixmatch, NetEase и Genius. Если мост недоступен, пробуем обычный fetch.

import { TransientError } from "../lrclib";

type IpcAxios = (config: Record<string, unknown>) => Promise<{ status?: number; data?: unknown }>;

export type HttpRequest = {
  url: string;
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  data?: unknown;
  timeoutMs?: number;
};

export type HttpResponse = { status: number; data: any };

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new TransientError("Время ожидания истекло")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function parseBody(data: unknown): any {
  if (typeof data !== "string") return data;
  try {
    return JSON.parse(data);
  } catch {
    return data;
  }
}

export async function http(request: HttpRequest): Promise<HttpResponse> {
  const timeoutMs = request.timeoutMs ?? 5000;
  const ipcAxios = window.yandexMusicMod?.axios as unknown as IpcAxios | undefined;

  if (typeof ipcAxios === "function") {
    try {
      const response = await withTimeout(
        ipcAxios({
          url: request.url,
          method: request.method ?? "GET",
          headers: request.headers ?? {},
          data: request.data,
          timeout: timeoutMs,
        }),
        timeoutMs + 500,
      );
      return { status: response.status ?? 0, data: parseBody(response.data) };
    } catch (error) {
      if (error instanceof TransientError) throw error;
      console.warn("[lyrics] Запрос через main процесс не удался, пробуем fetch:", error);
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(request.url, {
      method: request.method ?? "GET",
      headers: request.headers,
      body: request.data === undefined ? undefined : typeof request.data === "string" ? request.data : JSON.stringify(request.data),
      signal: controller.signal,
    });
    return { status: response.status, data: parseBody(await response.text()) };
  } catch (error) {
    throw new TransientError(`Сеть недоступна: ${error}`);
  } finally {
    clearTimeout(timer);
  }
}

/** Ответ 5xx или 429 - временная ошибка, её нельзя считать отсутствием текста */
export function checkStatus(response: HttpResponse, source: string): boolean {
  if (response.status >= 200 && response.status < 300) return true;
  if (response.status === 429 || response.status >= 500 || response.status === 0) {
    throw new TransientError(`${source} ответил ${response.status}`);
  }
  return false;
}
