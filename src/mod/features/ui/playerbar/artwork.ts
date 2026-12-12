import { EASE_OUT, animate, canAnimate, distance, duration, retargetAnimation } from "../../app-animations/motion";
import { ARTWORK, DESCRIPTION } from "./native";

/** Hold the last decoded artwork while the service loads the next one. */
export function createPlayerArtwork() {
  let shown = "";
  let overlay: HTMLImageElement | null = null;
  let fade: Animation | null = null;
  let title = "";
  let titleMotion: Animation | null = null;

  function clearCover() {
    fade?.cancel();
    overlay?.remove();
    overlay = fade = null;
  }

  function sync(bar: HTMLElement) {
    const description = bar.querySelector<HTMLElement>(DESCRIPTION);
    const nextTitle = description?.textContent?.trim() ?? "";
    if (description && title && nextTitle && title !== nextTitle && canAnimate()) {
      titleMotion = retargetAnimation(description, titleMotion,
        { opacity: .68, translate: `0 ${distance(3)}px` }, { opacity: 1, translate: "0 0" },
        { duration: duration(190), easing: EASE_OUT });
    }
    title = nextTitle;

    const picture = bar.querySelector<HTMLElement>(ARTWORK);
    const image = picture?.querySelector<HTMLImageElement>('img:not([data-yavibe-player-cover-copy])');
    if (!picture || !image) {
      clearCover();
      shown = "";
      return;
    }
    const source = image.getAttribute("src") || image.currentSrc;
    if (!source || shown === source) return;
    if (!canAnimate()) {
      clearCover();
      shown = source;
      return;
    }
    if (shown && (!overlay || overlay.parentElement !== picture || fade)) {
      clearCover();
      overlay = new Image();
      overlay.alt = "";
      overlay.setAttribute("aria-hidden", "true");
      overlay.dataset.yavibePlayerCoverCopy = "";
      overlay.src = shown;
      picture.append(overlay);
    }
    if (!image.complete) return;
    shown = source;
    if (!overlay) return;
    fade = animate(overlay, [{ opacity: 1 }, { opacity: 0 }], {
      duration: duration(240), easing: EASE_OUT,
    });
    if (fade) {
      const started = fade;
      const clear = () => { if (fade === started) clearCover(); };
      fade.onfinish = clear;
      fade.oncancel = clear;
    } else clearCover();
  }

  function dispose() {
    clearCover();
    titleMotion?.cancel();
    titleMotion = null;
    shown = title = "";
  }

  return { sync, dispose };
}
