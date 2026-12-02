import { EASE_OUT, animate, canAnimate, distance, duration } from "./motion";

const CONTENT_SELECTOR = '[class*="CommonLayout_content__"]';
const VIBE_PAGE = '[class*="VibePage_root__"]';

// Окно после перехода, в течение которого новые узлы страницы считаются её содержимым
const ARM_MS = 1200;
// Если страница появилась позже, это уже смена заглушки на контент: показываем только мягкое появление
const FULL_MS = 500;

/** Анимация смены страницы: новый контент плавно выезжает снизу */
export function startPageTransitions() {
  let observer: MutationObserver | null = null;
  let disarmTimer: ReturnType<typeof setTimeout> | undefined;
  let armedAt = 0;
  let lastPath = location.pathname + location.search;
  const animated = new WeakSet<Element>();

  function disarm() {
    clearTimeout(disarmTimer);
    observer?.disconnect();
    observer = null;
  }

  // Корень страницы: прямой потомок main или единственная обёртка внутри main
  function isPageRoot(node: Element) {
    const parent = node.parentElement;
    if (!parent) return false;
    if (parent.tagName === "MAIN") return true;

    const grandParent = parent.parentElement;
    return grandParent?.tagName === "MAIN" && grandParent.childElementCount === 1;
  }

  function playIn(node: Element) {
    if (animated.has(node)) return;
    animated.add(node);

    const late = performance.now() - armedAt > FULL_MS;

    if (late || node.matches(VIBE_PAGE) || node.querySelector(VIBE_PAGE)) {
      animate(node, [{ opacity: 0 }, { opacity: 1 }], { duration: duration(late ? 180 : 300), easing: EASE_OUT });
      return;
    }

    animate(
      node,
      [
        { opacity: 0, translate: `0 ${distance(14)}px` },
        { opacity: 1, translate: "0 0" },
      ],
      { duration: duration(360), easing: EASE_OUT },
    );
  }

  function handleAdded(node: Node) {
    if (!(node instanceof Element)) return;

    if (node.tagName === "MAIN" || node.querySelector("main")) {
      // main пересоздан целиком: анимируем его содержимое, а не саму рамку
      const main = node.tagName === "MAIN" ? node : node.querySelector("main");
      if (main) for (const child of Array.from(main.children)) playIn(child);
      return;
    }

    if (isPageRoot(node)) playIn(node);
  }

  function arm() {
    disarm();
    if (!canAnimate()) return;

    const root = document.querySelector(CONTENT_SELECTOR) ?? document.querySelector("main");
    if (!root) return;

    armedAt = performance.now();

    observer = new MutationObserver((records) => {
      for (const record of records) for (const node of Array.from(record.addedNodes)) handleAdded(node);
    });
    observer.observe(root, { childList: true, subtree: true });

    disarmTimer = setTimeout(disarm, ARM_MS);
  }

  function onNavigate() {
    const path = location.pathname + location.search;
    if (path === lastPath) return;

    lastPath = path;
    arm();
  }

  // Navigation API (есть в Chromium из Electron 37), иначе патчим history
  const navigation = (window as any).navigation;
  let restoreHistory: (() => void) | null = null;

  if (navigation?.addEventListener) {
    navigation.addEventListener("currententrychange", onNavigate);
  } else {
    const originalPush = history.pushState;
    const originalReplace = history.replaceState;

    const pushPatched = function (this: History, ...args: Parameters<History["pushState"]>) {
      const result = originalPush.apply(this, args);
      onNavigate();
      return result;
    };
    const replacePatched = function (this: History, ...args: Parameters<History["replaceState"]>) {
      const result = originalReplace.apply(this, args);
      onNavigate();
      return result;
    };

    history.pushState = pushPatched;
    history.replaceState = replacePatched;
    window.addEventListener("popstate", onNavigate);

    restoreHistory = () => {
      if (history.pushState === pushPatched) history.pushState = originalPush;
      if (history.replaceState === replacePatched) history.replaceState = originalReplace;
      window.removeEventListener("popstate", onNavigate);
    };
  }

  return () => {
    disarm();
    navigation?.removeEventListener?.("currententrychange", onNavigate);
    restoreHistory?.();
  };
}
