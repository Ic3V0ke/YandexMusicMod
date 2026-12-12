import type { Rgb } from "../immersive-player/color";

type Oklch = { light: number; chroma: number; hue: number };

const TAU = Math.PI * 2;
const NEUTRAL = 0.00005;
const between = (from: number, to: number, amount: number) => from + (to - from) * amount;

function linear(value: number): number {
  const channel = value / 255;
  return channel < 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function rgbChannel(value: number): number {
  const channel = Math.max(0, Math.min(1, value));
  return 255 * (channel < 0.0031308 ? channel * 12.92 : 1.055 * channel ** (1 / 2.4) - 0.055);
}

function toOklch(rgb: Rgb): Oklch {
  const r = linear(rgb.r);
  const g = linear(rgb.g);
  const b = linear(rgb.b);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const axisB = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const light = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const chroma = Math.hypot(a, axisB);
  return chroma < NEUTRAL ? { light, chroma: 0, hue: 0 } : { light, chroma, hue: Math.atan2(axisB, a) };
}

function toLinearRgb(light: number, a: number, b: number): Rgb {
  const l = (light + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (light - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (light - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return {
    r: 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    g: -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    b: -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  };
}

function inGamut({ r, g, b }: Rgb): boolean {
  return Math.min(r, g, b) >= -0.000001 && Math.max(r, g, b) <= 1.000001;
}

function fromOklch(light: number, chroma: number, hue: number): Rgb {
  if (chroma < NEUTRAL) {
    const gray = rgbChannel(light ** 3);
    return { r: gray, g: gray, b: gray };
  }

  const x = Math.cos(hue);
  const y = Math.sin(hue);
  let rgb = toLinearRgb(light, x * chroma, y * chroma);
  if (!inGamut(rgb)) {
    // Find the sRGB boundary at the same lightness and hue instead of clipping channels.
    let low = 0;
    let high = chroma;
    for (let iteration = 0; iteration < 13; iteration += 1) {
      const mid = (low + high) / 2;
      if (inGamut(toLinearRgb(light, x * mid, y * mid))) low = mid;
      else high = mid;
    }
    rgb = toLinearRgb(light, x * low, y * low);
  }
  return { r: rgbChannel(rgb.r), g: rgbChannel(rgb.g), b: rgbChannel(rgb.b) };
}

export function interpolateColor(from: Rgb, to: Rgb): (amount: number) => Rgb {
  if (from.r === to.r && from.g === to.g && from.b === to.b) return () => from;
  const start = toOklch(from);
  const end = toOklch(to);
  const startHue = start.chroma ? start.hue : end.hue;
  const endHue = end.chroma ? end.hue : startHue;
  const hueDelta = ((endHue - startHue + 3 * Math.PI) % TAU) - Math.PI;
  return (amount) => {
    if (amount <= 0) return from;
    if (amount >= 1) return to;
    return fromOklch(
      between(start.light, end.light, amount),
      between(start.chroma, end.chroma, amount),
      startHue + hueDelta * amount,
    );
  };
}

export function withChroma(color: Rgb, amount: number): Rgb {
  if (amount === 1 || (color.r === color.g && color.g === color.b)) return color;
  const { light, chroma, hue } = toOklch(color);
  return fromOklch(light, chroma * amount, hue);
}
