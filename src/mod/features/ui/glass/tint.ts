import type { Rgb } from "../../immersive-player/color";

/** Recolor the glass through one pixel, leaving its layout and backdrop filter cached. */
export function attachGlassTint(surface: HTMLElement) {
  const layer = document.createElement("canvas");
  layer.className = "yavibe-glass-tint-layer";
  layer.setAttribute("aria-hidden", "true");
  layer.width = layer.height = 1;
  const context = layer.getContext("2d");
  if (!context) return null;

  let lastColor = "";
  const paint = ({ r, g, b }: Rgb) => {
    const color = `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)})`;
    if (color === lastColor) return;
    lastColor = color;
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
  };

  surface.prepend(layer);
  return { element: layer, paint, dispose: () => layer.remove() };
}
