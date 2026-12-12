import { EASE_OUT, EASE_SPRING, animate, canAnimate, distance, duration, whenImageReady } from "./motion";

const BAR_SELECTOR = 'section[data-test-id="PLAYERBAR_DESKTOP"]';
const INFO_SELECTOR = '[class*="PlayerBarDesktopWithBackgroundProgressBar_info__"]';
const COVER_SELECTOR = '[data-test-id="PLAYERBAR_DESKTOP_COVER_CONTAINER"]';
const DESCRIPTION_SELECTOR = '[class*="PlayerBarDesktopWithBackgroundProgressBar_description__"]';

const FULLSCREEN_SELECTOR = 'div[data-test-id="FULLSCREEN_PLAYER_MODAL"]';
const FULLSCREEN_POSTER_SELECTOR = '[data-test-id="FULLSCREEN_PLAYER_POSTER_CONTENT"]';
const FULLSCREEN_META_SELECTOR = '[class*="FullscreenPlayerDesktopContent_meta__"]';

// Пауза, чтобы объединить смену названия и смену картинки в одно событие
const DEBOUNCE_MS = 60;
// Как часто проверяем, что плеер не пересоздан приложением
const REBIND_INTERVAL_MS = 1500;

/** Анимация смены трека: обложка и название в панели плеера, постер и название в полноэкранном плеере */
export function startTrackChange() {
  let observed: Element | null = null;
  let lastKey: string | null = null;
  let debounceTimer: ReturnType<typeof setTimeout> | undefined;

  const observer = new MutationObserver(schedule);

  function findInfo() {
    const bar = document.querySelector(BAR_SELECTOR);
    if (!bar) return null;

    return bar.querySelector(INFO_SELECTOR) ?? bar.querySelector(COVER_SELECTOR)?.parentElement?.parentElement ?? null;
  }

  // Ключ трека: адрес обложки и текст названия с исполнителями (таймкод сюда не входит)
  function readKey(info: Element) {
    const cover = info.querySelector(`${COVER_SELECTOR} img`)?.getAttribute("src") ?? "";
    const description = info.querySelector(DESCRIPTION_SELECTOR)?.textContent ?? "";
    return `${cover}|${description}`;
  }

  function bind() {
    const info = findInfo();
    if (info === observed && (!info || info.isConnected)) return;

    observer.disconnect();
    observed = info;

    if (!info) {
      lastKey = null;
      return;
    }

    lastKey = readKey(info);
    // Следим только за блоком с обложкой и названием, а не за всей панелью, где каждую секунду меняется таймкод
    observer.observe(info, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["src", "srcset"],
    });
  }

  function schedule() {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(check, DEBOUNCE_MS);
  }

  function check() {
    if (!observed || !observed.isConnected) return;

    const key = readKey(observed);
    if (key === lastKey) return;

    const previous = lastKey;
    lastKey = key;

    // Пустое название — реклама или пустая очередь, анимировать нечего
    if (previous === null || key.endsWith("|") || !canAnimate()) return;

    if (!observed.closest("[data-yavibe-playerbar]")) playBar(observed);
    playFullscreen();
  }

  function playBar(info: Element) {
    const cover = info.querySelector(COVER_SELECTOR);
    const img = cover?.querySelector("img") ?? null;

    whenImageReady(img, () => {
      animate(
        cover,
        [
          { opacity: 0, scale: `${1 - 0.14 * (distance(1))}` },
          { opacity: 1, scale: "1" },
        ],
        { duration: duration(420), easing: EASE_SPRING },
      );
    });

    animate(
      info.querySelector(DESCRIPTION_SELECTOR),
      [
        { opacity: 0, translate: `0 ${distance(8)}px` },
        { opacity: 1, translate: "0 0" },
      ],
      { duration: duration(320), easing: EASE_OUT },
    );
  }

  function playFullscreen() {
    const modal = document.querySelector(FULLSCREEN_SELECTOR);
    if (!modal) return;

    // Анимируем саму картинку, а не контейнер постера: у контейнера есть собственный transform
    const img = modal.querySelector(`${FULLSCREEN_POSTER_SELECTOR} img`) as HTMLImageElement | null;

    whenImageReady(img, () => {
      animate(
        img,
        [
          { opacity: 0, scale: `${1 - 0.1 * distance(1)}` },
          { opacity: 1, scale: "1" },
        ],
        { duration: duration(520), easing: EASE_SPRING },
      );
    });

    animate(
      modal.querySelector(FULLSCREEN_META_SELECTOR),
      [
        { opacity: 0, translate: `0 ${distance(12)}px` },
        { opacity: 1, translate: "0 0" },
      ],
      { duration: duration(380), easing: EASE_OUT },
    );
  }

  bind();
  const rebindTimer = setInterval(() => {
    if (!document.hidden) bind();
  }, REBIND_INTERVAL_MS);

  return () => {
    clearInterval(rebindTimer);
    clearTimeout(debounceTimer);
    observer.disconnect();
  };
}
