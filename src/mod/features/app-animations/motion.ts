// Общие помощники для анимаций: уровень, prefers-reduced-motion, безопасный запуск WAAPI

export type AnimLevel = "soft" | "full";

export const EASE_OUT = "cubic-bezier(.22,1,.36,1)";
export const EASE_SPRING = "cubic-bezier(.34,1.56,.64,1)";

const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

let currentLevel: AnimLevel | null = null;

export function setLevel(level: AnimLevel | null) {
  currentLevel = level;
}

export function getLevel() {
  return currentLevel;
}

/** Можно ли сейчас запускать анимации: включены в моде, не отключены в системе, окно видно */
export function canAnimate() {
  return currentLevel !== null && !reducedMotionQuery.matches && !document.hidden;
}

/** Длительность с учётом уровня */
export function duration(ms: number) {
  return Math.round(ms * (currentLevel === "soft" ? 0.7 : 1));
}

/** Смещение в пикселях с учётом уровня */
export function distance(px: number) {
  return px * (currentLevel === "soft" ? 0.6 : 1);
}

/** Запуск Web Animations без исключений. Возвращает null, если анимировать нельзя */
export function animate(el: Element | null | undefined, keyframes: Keyframe[], options: KeyframeAnimationOptions) {
  if (!el || !el.isConnected || !canAnimate() || typeof el.animate !== "function") return null;

  try {
    return el.animate(keyframes, options);
  } catch (error) {
    console.warn("[app-animations] animate failed", error);
    return null;
  }
}

/** Запускает callback, когда картинка прогрузилась (или сразу, если уже готова). Таймаут на случай, если событие не придёт */
export function whenImageReady(img: HTMLImageElement | null | undefined, callback: () => void, timeoutMs = 600) {
  if (!img) {
    callback();
    return;
  }

  if (img.complete && img.naturalWidth > 0) {
    callback();
    return;
  }

  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    img.removeEventListener("load", finish);
    img.removeEventListener("error", finish);
    callback();
  };

  const timer = setTimeout(finish, timeoutMs);
  img.addEventListener("load", finish);
  img.addEventListener("error", finish);
}
