import { SEEK, TIMELINE, timeLabel } from "./native";

/** Present the native range's current value and maximum alongside the same range. */
export function createPlayerTimeline() {
  const elapsed = document.createElement("span");
  const end = document.createElement("span");
  elapsed.dataset.yavibePlayerTime = "elapsed";
  end.dataset.yavibePlayerTime = "end";
  elapsed.setAttribute("aria-hidden", "true");
  end.setAttribute("aria-hidden", "true");
  let lane: HTMLElement | null = null;
  let slider: HTMLInputElement | null = null;
  let frame = 0;
  const observer = new MutationObserver(schedule);

  function schedule() {
    if (!frame) frame = requestAnimationFrame(paint);
  }

  function paint() {
    frame = 0;
    if (!slider || !lane) return;
    const position = Number(slider.value);
    const limit = Number(slider.max);
    const valid = Number.isFinite(limit) && limit > 0;
    const currentText = valid && Number.isFinite(position) ? timeLabel(Math.min(limit, position)) : "–:––";
    const endText = valid ? timeLabel(limit) : "–:––";
    if (elapsed.textContent !== currentText) elapsed.textContent = currentText;
    if (end.textContent !== endText) end.textContent = endText;
  }

  function holdClick(event: Event) {
    // The mini player opens fullscreen when its body is clicked. A seek is its own action.
    event.stopPropagation();
  }

  function dispose() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    observer.disconnect();
    slider?.removeEventListener("input", schedule);
    slider?.removeEventListener("change", schedule);
    slider?.removeEventListener("click", holdClick);
    lane?.removeAttribute("data-yavibe-player-timeline");
    elapsed.remove();
    end.remove();
    slider = lane = null;
  }

  function sync(bar: HTMLElement) {
    const next = bar.querySelector<HTMLInputElement>(SEEK);
    const nextLane = next?.closest<HTMLElement>(TIMELINE);
    if (next === slider && nextLane === lane && elapsed.parentElement === lane) return;
    dispose();
    if (!next || !nextLane) return;
    slider = next;
    lane = nextLane;
    lane.dataset.yavibePlayerTimeline = "";
    lane.append(elapsed, end);
    observer.observe(slider, { attributes: true, attributeFilter: ["value", "max"] });
    slider.addEventListener("input", schedule);
    slider.addEventListener("change", schedule);
    if (bar.dataset.yavibePlayerbar === "compact") slider.addEventListener("click", holdClick);
    paint();
  }

  return { sync, dispose };
}
