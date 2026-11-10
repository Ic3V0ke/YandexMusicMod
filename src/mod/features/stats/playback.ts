// Управление плеером Яндекс Музыки для статистики: запуск конкретного трека и чтение состояния.
// Контроллер плеера (Sonata) один на всё приложение, его значение лежит в провайдере react контекста.
let sonataCache: any = null;

/** Найти контроллер плеера через дерево react fiber. Результат кешируется, он живёт столько же, сколько страница */
export function getSonata(): any | null {
  if (sonataCache) return sonataCache;

  try {
    // Корень React висит на самом document (__reactContainer$). Нижней панели плеера на странице "Моя волна"
    // и в полноэкранном плеере нет, поэтому искать через неё нельзя - только запасным путём
    const candidates: any[] = [
      document,
      document.querySelector('section[data-test-id="PLAYERBAR_DESKTOP"]'),
      document.querySelector('section[data-test-id="VIBE_PLAYERBAR"]'),
      document.getElementById("__next"),
      document.querySelector("main"),
    ];

    let top: any = null;
    for (const node of candidates) {
      if (!node) continue;
      const key = Object.keys(node).find((k) => k.startsWith("__reactContainer$") || k.startsWith("__reactFiber$"));
      if (!key) continue;
      top = node[key];
      break;
    }
    if (!top) return null;
    while (top?.return) top = top.return;

    // Обход без рекурсии: дерево приложения очень глубокое
    const stack: any[] = [top];
    while (stack.length > 0) {
      const fiber = stack.pop();
      if (!fiber) continue;

      // tag 10 - ContextProvider
      if (fiber.tag === 10 && typeof fiber.memoizedProps?.value?.playContext === "function") {
        sonataCache = fiber.memoizedProps.value;
        return sonataCache;
      }

      if (fiber.sibling) stack.push(fiber.sibling);
      if (fiber.child) stack.push(fiber.child);
    }
  } catch (e) {
    console.warn("[stats] не удалось найти контроллер плеера", e);
  }

  return null;
}

/** Запустить трек по айди. Возвращает false, если плеер ещё не готов */
export function playTrackById(trackId: string, albumId?: number | string): boolean {
  const sonata = getSonata();
  if (!sonata) return false;

  // Тот же вызов, которым приложение запускает одиночный трек. Айди вида "трек:альбом"
  const entityId = albumId ? `${trackId}:${albumId}` : String(trackId);

  try {
    const result = sonata.playContext({
      contextData: { type: "various", meta: { id: entityId }, from: "desktop_win-mod-statistics-main" },
      entitiesData: [{ type: "unloaded", meta: { id: entityId } }],
      queueParams: { index: 0, entityId },
      loadContextMeta: true,
    });
    if (result && typeof result.catch === "function") {
      result.catch((e: unknown) => console.error("[stats] ошибка запуска трека", e));
    }
    return true;
  } catch (e) {
    console.error("[stats] ошибка запуска трека", e);
    return false;
  }
}

export type PlaybackSnapshot = {
  playing: boolean;
  trackId: string | null;
  durationSec: number;
};

/** Текущее состояние плеера из observable контроллера. Дёшево, дерево fiber не обходится */
export function readPlaybackSnapshot(): PlaybackSnapshot | null {
  const sonata = getSonata();
  if (!sonata) return null;

  try {
    const state = sonata.state;
    const status = state?.playerState?.status?.value;
    const meta = state?.queueState?.currentEntity?.value?.entity?.data?.meta;
    if (!meta?.id) return { playing: false, trackId: null, durationSec: 0 };

    return {
      playing: status === "playing",
      trackId: String(meta.id).split(":")[0] ?? null,
      durationSec: Number(meta.durationMs) > 0 ? Number(meta.durationMs) / 1000 : 0,
    };
  } catch {
    return null;
  }
}

/** Ссылка на обложку из шаблона вида "avatars.mds.yandex.net/.../%%" */
export function coverUrl(uri: string | undefined, size: number | "orig" = 200): string | undefined {
  if (!uri) return undefined;
  return "https://" + uri.replace(/^https?:\/\//, "").replace("%%", size === "orig" ? "orig" : `${size}x${size}`);
}

// ---------- Мини-плеер в панели статистики ----------

export type NowPlaying = {
  id: string;
  title: string;
  artists: string;
  /** Шаблон обложки с "%%" */
  cover?: string;
  playing: boolean;
  /** Секунды */
  position: number;
  duration: number;
};

/** Текущий трек и позиция прямо из контроллера плеера: нижней панели плеера на «Моей волне» нет */
export function readNowPlaying(): NowPlaying | null {
  const sonata = getSonata();
  if (!sonata) return null;

  try {
    const state = sonata.state;
    const meta = state?.queueState?.currentEntity?.value?.entity?.data?.meta;
    if (!meta?.id) return null;

    const progress = state?.playerState?.progress?.value;
    const durationFromMeta = Number(meta.durationMs) > 0 ? Number(meta.durationMs) / 1000 : 0;
    const artists = Array.isArray(meta.artists)
      ? meta.artists
          .map((artist: any) => artist?.name)
          .filter(Boolean)
          .join(", ")
      : "";

    return {
      id: String(meta.id),
      title: [meta.title, meta.version].filter(Boolean).join(" · ") || "Без названия",
      artists,
      cover: meta.coverUri ?? meta.ogImage ?? undefined,
      playing: state?.playerState?.status?.value === "playing",
      position: Number(progress?.position) || 0,
      duration: Number(progress?.duration) > 0 ? Number(progress.duration) : durationFromMeta,
    };
  } catch {
    return null;
  }
}

function callSonata(method: "togglePause" | "moveForward" | "moveBackward", ...args: unknown[]): boolean {
  const sonata = getSonata();
  if (typeof sonata?.[method] !== "function") return false;
  try {
    const result = sonata[method](...args);
    if (result && typeof result.catch === "function") {
      result.catch((e: unknown) => console.warn(`[stats] ${method} не сработал`, e));
    }
    return true;
  } catch (e) {
    console.warn(`[stats] ${method} не сработал`, e);
    return false;
  }
}

export const togglePlayback = () => callSonata("togglePause");
export const skipNext = () => callSonata("moveForward");
export const skipPrevious = () => callSonata("moveBackward");

/** Перемотка в секундах, тем же вызовом, что и ползунок в плеере приложения */
export function seekTo(seconds: number): boolean {
  const sonata = getSonata();
  if (typeof sonata?.setProgress !== "function") return false;
  try {
    const result = sonata.setProgress(Math.max(0, seconds));
    if (result && typeof result.catch === "function") result.catch(() => {});
    return true;
  } catch {
    return false;
  }
}
