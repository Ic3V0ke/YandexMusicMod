import { createMotionSpring } from "../app-animations/motion";
import "./vibes-panel.css";

type Direction = "horizontal" | "vertical";
type ListParams = { direction: Direction; slidesPerView: number | "auto"; virtualTranslate: boolean };
type Wheel = HTMLElement & {
  swiper?: {
    params: ListParams;
    activeIndex: number;
    wrapperEl: HTMLElement;
    changeDirection(direction: Direction, update?: boolean): void;
    slideTo(index: number, speed: number, runCallbacks: boolean): void;
    slidePrev(): void;
    slideNext(): void;
    update(): void;
  };
};

/** Present the existing Swiper in its anchored panel. Swiper still owns the slides and playback. */
export function createVibesPanel(root: HTMLElement, anchor: HTMLButtonElement, close: () => void) {
  const heading = document.createElement("div");
  heading.className = "yavibe-vibes-head yavibe-section-head";
  const title = document.createElement("strong");
  title.className = "yavibe-section-title";
  title.textContent = "Вайбы";
  const dismiss = document.createElement("button");
  dismiss.className = "yavibe-vibes-close yavibe-control";
  dismiss.type = "button";
  dismiss.setAttribute("aria-label", "Закрыть вайбы");
  dismiss.textContent = "×";
  dismiss.addEventListener("click", close);
  heading.append(title, dismiss);

  let wheel: Wheel | null = null;
  let layoutBefore: { engine: NonNullable<Wheel["swiper"]>; params: ListParams } | null = null;
  let target = 0;
  let lastWheelStep = -Infinity;
  let panelBottom = -1;
  let panelRoom = -1;
  let placement = 0;
  let listFrame = 0;
  const resize = new ResizeObserver(position);
  const spring = createMotionSpring([0], "panel", draw, .002, .04);

  function position() {
    if (!wheel || !anchor.offsetWidth) return;
    const bounds = root.getBoundingClientRect();
    const buttonBounds = anchor.getBoundingClientRect();
    const height = root.clientHeight;
    const scale = height ? bounds.height / height : 1;
    if (!scale) return;
    const roomAbove = (buttonBounds.top - bounds.top) / scale;
    const bottom = Math.round(height - roomAbove + 10);
    const room = Math.max(122, Math.round(roomAbove - 22));
    if (bottom !== panelBottom) {
      panelBottom = bottom;
      wheel.style.setProperty("--yavibe-vibes-bottom", `${bottom}px`);
    }
    if (room !== panelRoom) {
      panelRoom = room;
      wheel.style.setProperty("--yavibe-vibes-room", `${room}px`);
    }
  }

  function preparePosition() {
    if (panelRoom < 0) position();
  }

  function draw([progress = 0]: number[], resting: boolean) {
    if (!wheel) return;
    wheel.style.transform = `translate3d(-50%, ${((1 - progress) * 13).toFixed(2)}px, 0) scale(${(.978 + .022 * progress).toFixed(5)})`;
    wheel.style.opacity = String(Math.max(0, Math.min(1, progress * 1.22)));
    wheel.toggleAttribute("data-yavibe-vibes-moving", !resting);
    if (resting) wheel.toggleAttribute("data-yavibe-vibes-visible", target === 1);
  }

  function updateList() {
    const engine = wheel?.swiper;
    if (!engine || !wheel?.matches('[data-test-id="WHEEL_MOBILE"]') || layoutBefore?.engine === engine) return;
    const { direction, slidesPerView, virtualTranslate } = engine.params;
    const index = engine.activeIndex;
    layoutBefore = { engine, params: { direction, slidesPerView, virtualTranslate } };
    engine.params.slidesPerView = 3;
    engine.params.virtualTranslate = false;
    engine.changeDirection("vertical", false);
    engine.update();
    engine.slideTo(index, 0, false);
  }

  function onKey(event: KeyboardEvent) {
    if (!wheel?.swiper || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "ArrowUp") wheel.swiper.slidePrev();
    else wheel.swiper.slideNext();
  }

  function onWheel(event: WheelEvent) {
    const engine = layoutBefore?.engine;
    if (!engine || event.ctrlKey || !event.deltaY || Math.abs(event.deltaY) < Math.abs(event.deltaX)) return;
    event.preventDefault();
    if (event.timeStamp - lastWheelStep < 85) return;
    lastWheelStep = event.timeStamp;
    if (event.deltaY < 0) engine.slidePrev();
    else engine.slideNext();
  }

  function show(open: boolean, immediate = false) {
    target = open ? 1 : 0;
    if (!wheel) return;
    if (open) {
      wheel.setAttribute("data-yavibe-vibes-visible", "");
      if (wheel.matches('[data-test-id="WHEEL_MOBILE"]') && !layoutBefore && !listFrame) {
        listFrame = requestAnimationFrame(() => {
          listFrame = requestAnimationFrame(() => {
            listFrame = 0;
            if (target === 1) updateList();
          });
        });
      }
    }
    spring.to([target], immediate);
  }

  function bind(next: HTMLElement | null, open = false) {
    spring.stop();
    if (placement) cancelAnimationFrame(placement);
    if (listFrame) cancelAnimationFrame(listFrame);
    placement = listFrame = 0;
    resize.disconnect();
    lastWheelStep = -Infinity;
    panelRoom = panelBottom = -1;
    if (wheel) {
      wheel.removeEventListener("keydown", onKey);
      wheel.removeEventListener("wheel", onWheel);
      wheel.removeAttribute("data-yavibe-vibes-visible");
      wheel.removeAttribute("data-yavibe-vibes-moving");
      wheel.style.removeProperty("--yavibe-vibes-bottom");
      wheel.style.removeProperty("--yavibe-vibes-room");
      wheel.style.removeProperty("transform");
      wheel.style.removeProperty("opacity");
    }
    if (layoutBefore && wheel?.isConnected) {
      const { engine, params: { direction, slidesPerView, virtualTranslate } } = layoutBefore;
      engine.params.slidesPerView = slidesPerView;
      engine.params.virtualTranslate = virtualTranslate;
      if (virtualTranslate) engine.wrapperEl.style.removeProperty("transform");
      engine.changeDirection(direction, false);
      engine.update();
    }
    layoutBefore = null;
    heading.remove();
    wheel = next as Wheel | null;
    if (!wheel) return;
    wheel.addEventListener("keydown", onKey);
    if (wheel.matches('[data-test-id="WHEEL_MOBILE"]')) wheel.addEventListener("wheel", onWheel, { passive: false });
    wheel.prepend(heading);
    resize.observe(root);
    resize.observe(anchor);
    placement = requestAnimationFrame(() => { placement = 0; position(); });
    show(open, true);
  }

  return { bind, show, preparePosition };
}
