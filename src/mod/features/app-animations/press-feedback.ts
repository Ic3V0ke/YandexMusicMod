import { EASE_OUT, canAnimate, duration, getLevel } from "./motion";

// Где работает отклик на нажатие: панель плеера, полноэкранный плеер и страницы
const SCOPE_SELECTOR = 'section[data-test-id="PLAYERBAR_DESKTOP"], div[data-test-id="FULLSCREEN_PLAYER_MODAL"], main';

// Большие кнопки не анимируем: сжатие во всю ширину выглядит тяжело
const MAX_WIDTH = 320;
const MAX_HEIGHT = 140;

type Press = {
  el: HTMLElement;
  animation: Animation;
  scale: number;
  origin: string;
};

/**
 * Отклик на нажатие кнопок: пружинистое сжатие и возврат.
 * Сжимаем через свойство scale и в точке касания, поэтому позиция курсора остаётся над кнопкой и клик не теряется.
 * Анимация только добавляется поверх стилей приложения и не меняет их.
 */
export function startPressFeedback() {
  let current: Press | null = null;

  function release() {
    if (!current) return;

    const { el, animation, scale, origin } = current;
    current = null;

    if (el.isConnected && canAnimate()) {
      try {
        el.animate(
          [
            { scale: String(scale), transformOrigin: origin },
            { scale: String(1 + (1 - scale) * 0.45), transformOrigin: origin, offset: 0.55 },
            { scale: "1", transformOrigin: origin },
          ],
          { duration: duration(380), easing: EASE_OUT },
        );
      } catch {
        // анимация необязательна
      }
    }

    animation.cancel();
  }

  function onPointerDown(event: PointerEvent) {
    release();

    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (!canAnimate() || !(event.target instanceof Element)) return;

    const el = event.target.closest<HTMLElement>('button, [role="button"]');
    if (!el || !el.closest(SCOPE_SELECTOR)) return;
    if ((el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true") return;

    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0 || rect.width > MAX_WIDTH || rect.height > MAX_HEIGHT) return;

    // Чем меньше кнопка, тем сильнее сжатие: примерно 3.5 пикселя по длинной стороне
    const strength = getLevel() === "soft" ? 0.6 : 1;
    const scale = 1 - Math.min(0.12, Math.max(0.03, 3.5 / Math.max(rect.width, rect.height))) * strength;
    const origin = `${(((event.clientX - rect.left) / rect.width) * 100).toFixed(1)}% ${(((event.clientY - rect.top) / rect.height) * 100).toFixed(1)}%`;

    try {
      const animation = el.animate(
        [
          { scale: "1", transformOrigin: origin },
          { scale: String(scale), transformOrigin: origin },
        ],
        { duration: duration(110), easing: "cubic-bezier(.2,.8,.2,1)", fill: "forwards" },
      );

      current = { el, animation, scale, origin };
    } catch {
      current = null;
    }
  }

  const onPointerEnd = () => release();

  document.addEventListener("pointerdown", onPointerDown, true);
  document.addEventListener("pointerup", onPointerEnd, true);
  document.addEventListener("pointercancel", onPointerEnd, true);

  return () => {
    document.removeEventListener("pointerdown", onPointerDown, true);
    document.removeEventListener("pointerup", onPointerEnd, true);
    document.removeEventListener("pointercancel", onPointerEnd, true);
    current?.animation.cancel();
    current = null;
  };
}
