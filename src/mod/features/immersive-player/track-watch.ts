const COVER_SELECTOR = '[data-test-id="PLAYERBAR_DESKTOP_COVER_CONTAINER"] img';

// размер в конце ссылки на обложку: .../100x100 или .../orig
const SIZE_REGEXP = /\/(?:\d+x\d+|orig)(\?.*)?$/;

export interface CoverRef {
  /** Ссылка на обложку без размера, по ней сравниваются и кэшируются обложки */
  key: string;
  /** Ссылка на обложку нужного размера (30, 50, 80, 100, 200, 300, 400, 600, 800, 1000) */
  at: (size: number) => string;
}

export function parseCover(src: string | null | undefined): CoverRef | null {
  // заглушки без обложки лежат на самом приложении, цвета у них нет
  if (!src || !/^https?:\/\//.test(src) || src.includes("/_next/")) return null;

  const match = SIZE_REGEXP.exec(src);
  if (!match) return { key: src, at: () => src };

  const base = src.slice(0, match.index);
  const query = match[1] ?? "";

  return { key: base, at: (size) => `${base}/${size}x${size}${query}` };
}

/** Ссылка нужного размера на уже загруженную обложку (например, для постера в полноэкранном плеере) */
export function resizeCoverUrl(src: string, size: number): string | null {
  return SIZE_REGEXP.test(src) ? src.replace(SIZE_REGEXP, (_, query = "") => `/${size}x${size}${query}`) : null;
}

/**
 * Следит за обложкой текущего трека в панели плеера. Колбэк вызывается сразу и затем при каждой смене обложки.
 * При отсутствии обложки (реклама, пустой плеер) приходит null.
 */
export function onCoverChange(cb: (cover: CoverRef | null) => void): () => void {
  let image: HTMLImageElement | null = null;
  // undefined — ещё ничего не сообщали
  let lastKey: string | null | undefined;

  const imageObserver = new MutationObserver(() => check());

  function check() {
    const element = document.querySelector<HTMLImageElement>(COVER_SELECTOR);

    // при смене трека картинка может пересоздаться, поэтому наблюдатель перепривязывается
    if (element !== image) {
      imageObserver.disconnect();
      image = element;
      if (element) imageObserver.observe(element, { attributes: true, attributeFilter: ["src", "srcset"] });
    }

    const cover = parseCover(element?.src || element?.currentSrc);
    const key = cover?.key ?? null;
    if (key === lastKey) return;

    lastKey = key;
    cb(cover);
  }

  const timer = window.setInterval(() => {
    if (!document.hidden) check();
  }, 500);

  const onVisibilityChange = () => {
    if (!document.hidden) check();
  };
  document.addEventListener("visibilitychange", onVisibilityChange);

  check();

  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    imageObserver.disconnect();
  };
}
