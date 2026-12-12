const SVG = "http://www.w3.org/2000/svg";
const FILTER_ID = "yavibe-glass-refraction";
let cachedMap: string | null = null;

/** An edge-normal map leaves the center clear and bends the background only near the perimeter. */
function makeDisplacementMap(): string {
  const canvas = document.createElement("canvas");
  const height = 48;
  const radius = height / 2;
  const width = 168;
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return "";
  const pixels = context.createImageData(width, height);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const nearestX = Math.min(width - radius, Math.max(radius, x + 0.5));
      const dx = x + 0.5 - nearestX;
      const dy = y + 0.5 - radius;
      const distance = Math.hypot(dx, dy);
      const edge = Math.max(0, Math.min(1, (distance - radius + 10) / 10));
      const bend = Math.sin(edge * Math.PI / 2) * 112 / Math.max(distance, 1);
      const index = (y * width + x) * 4;
      pixels.data[index] = 128 - dx * bend;
      pixels.data[index + 1] = 128 - dy * bend;
      pixels.data[index + 2] = 128;
      pixels.data[index + 3] = 255;
    }
  }
  context.putImageData(pixels, 0, 0);
  return canvas.toDataURL();
}

export function createGlassRefraction(): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg");
  svg.classList.add("yavibe-glass-definitions");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");

  const filter = document.createElementNS(SVG, "filter");
  filter.id = FILTER_ID;
  filter.setAttribute("x", "0%");
  filter.setAttribute("y", "0%");
  filter.setAttribute("width", "100%");
  filter.setAttribute("height", "100%");
  filter.setAttribute("primitiveUnits", "objectBoundingBox");
  filter.setAttribute("color-interpolation-filters", "sRGB");

  cachedMap ??= makeDisplacementMap();
  if (cachedMap) {
    const map = document.createElementNS(SVG, "feImage");
    map.setAttribute("href", cachedMap);
    map.setAttribute("x", "0");
    map.setAttribute("y", "0");
    map.setAttribute("width", "1");
    map.setAttribute("height", "1");
    map.setAttribute("preserveAspectRatio", "none");
    map.setAttribute("result", "edgeNormal");

    const bend = document.createElementNS(SVG, "feDisplacementMap");
    bend.setAttribute("in", "SourceGraphic");
    bend.setAttribute("in2", "edgeNormal");
    bend.setAttribute("scale", "0.075");
    bend.setAttribute("xChannelSelector", "R");
    bend.setAttribute("yChannelSelector", "G");
    filter.append(map, bend);
  }

  const definitions = document.createElementNS(SVG, "defs");
  definitions.append(filter);
  svg.append(definitions);
  return svg;
}
