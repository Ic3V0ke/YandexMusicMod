import { animate, duration, getLevel } from "./motion";

// Не больше такого числа картинок в секунду, чтобы быстрая прокрутка списков не нагружала страницу
const MAX_PER_SECOND = 40;

/** Плавное появление обложек на страницах (только на уровне «Эффектно») */
export function startImageFade() {
  let windowStart = 0;
  let count = 0;

  function onLoad(event: Event) {
    const img = event.target;
    if (!(img instanceof HTMLImageElement) || getLevel() !== "full") return;
    if (!img.closest("main")) return;

    const now = performance.now();
    if (now - windowStart > 1000) {
      windowStart = now;
      count = 0;
    }
    if (++count > MAX_PER_SECOND) return;

    animate(img, [{ opacity: 0 }, { opacity: 1 }], { duration: duration(260), easing: "ease-out" });
  }

  // Событие load не всплывает, поэтому слушаем в фазе перехвата
  document.addEventListener("load", onLoad, true);

  return () => document.removeEventListener("load", onLoad, true);
}
