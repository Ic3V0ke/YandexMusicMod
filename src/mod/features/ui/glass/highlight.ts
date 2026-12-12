/** One queued paint for the currently hovered glass surface. */
export function createGlassHighlight() {
  let surface: HTMLElement | null = null;
  let frame = 0;
  let cursorX = 0;
  let cursorY = 0;

  function clear() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    surface?.removeAttribute("data-glass-hover");
    surface = null;
  }

  function move(next: HTMLElement | null, event: PointerEvent) {
    if (event.pointerType === "touch") return;
    if (next !== surface) clear();
    if (!next) return;
    surface = next;
    cursorX = event.clientX;
    cursorY = event.clientY;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (!surface?.isConnected) return;
      const rect = surface.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const x = Math.max(0, Math.min(100, (cursorX - rect.left) / rect.width * 100));
      const y = Math.max(0, Math.min(100, (cursorY - rect.top) / rect.height * 100));
      surface.style.setProperty("--glass-pointer-x", `${x.toFixed(1)}%`);
      surface.style.setProperty("--glass-pointer-y", `${y.toFixed(1)}%`);
      surface.dataset.glassHover = "";
    });
  }

  return { move, clear };
}
