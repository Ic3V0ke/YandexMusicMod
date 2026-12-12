export function createGlassTooltip(id: string) {
  const element = document.createElement("div");
  element.className = "yavibe-glass-tooltip";
  element.id = id;
  element.setAttribute("role", "tooltip");
  element.setAttribute("aria-hidden", "true");
  let target: HTMLElement | null = null;
  let timer = 0;

  function close() {
    window.clearTimeout(timer);
    target = null;
    delete element.dataset.visible;
    element.setAttribute("aria-hidden", "true");
  }

  function show(anchor: HTMLElement, label: string, side: "top" | "right", immediate: boolean) {
    if (target === anchor) return;
    close();
    target = anchor;
    timer = window.setTimeout(() => {
      if (target !== anchor || !anchor.isConnected) return;
      const rect = anchor.getBoundingClientRect();
      element.textContent = label;
      element.dataset.side = side;
      const centered = rect.left + (rect.width - element.offsetWidth) / 2;
      const left = side === "top" ? centered : rect.right + 8;
      element.style.left = `${Math.max(6, Math.min(window.innerWidth - element.offsetWidth - 6, left))}px`;
      element.style.top = `${side === "top" ? rect.top - 8 : rect.top + rect.height / 2}px`;
      element.dataset.visible = "";
      element.removeAttribute("aria-hidden");
    }, immediate ? 0 : 210);
  }

  function dismiss(event: MouseEvent | FocusEvent) {
    if (event.relatedTarget instanceof Node && target?.contains(event.relatedTarget)) return;
    close();
  }

  return { element, show, close, dismiss };
}
