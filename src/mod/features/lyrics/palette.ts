// Цвета панели по обложке альбома

export type Palette = {
  /** Основа фона */
  base: string;
  /** Два пятна света на фоне */
  glowA: string;
  glowB: string;
  /** Яркий акцент для проигрышей и подсветки */
  accent: string;
};

export const NEUTRAL_PALETTE: Palette = {
  base: "hsl(240 6% 11%)",
  glowA: "hsl(240 8% 22%)",
  glowB: "hsl(260 8% 17%)",
  accent: "hsl(0 0% 96%)",
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

type Hsl = { h: number; s: number; l: number };

function parseHex(value: string): [number, number, number] | null {
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
  if (!match) return null;
  let hex = match[1]!;
  if (hex.length === 3) hex = hex.replace(/./g, (char) => char + char);
  return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
}

function rgbToHsl(r: number, g: number, b: number): Hsl {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const l = (max + min) / 2;
  if (delta === 0) return { h: 0, s: 0, l };

  const s = delta / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === r) h = ((g - b) / delta) % 6;
  else if (max === g) h = (b - r) / delta + 2;
  else h = (r - g) / delta + 4;
  h *= 60;
  if (h < 0) h += 360;
  return { h, s, l };
}

function paletteFromHsl({ h, s }: Hsl): Palette {
  // Почти серая обложка: оставляем нейтральную палитру с лёгким оттенком
  if (s < 0.1) return NEUTRAL_PALETTE;

  const base = clamp(s, 0.25, 0.65);
  const vivid = clamp(s, 0.4, 0.85);
  const shifted = (h + 35) % 360;
  const pct = (value: number) => `${Math.round(value * 100)}%`;

  return {
    base: `hsl(${Math.round(h)} ${pct(base)} 12%)`,
    glowA: `hsl(${Math.round(h)} ${pct(vivid)} 30%)`,
    glowB: `hsl(${Math.round(shifted)} ${pct(vivid * 0.85)} 22%)`,
    accent: `hsl(${Math.round(h)} ${pct(clamp(s, 0.55, 1))} 78%)`,
  };
}

export function paletteFromHex(color: string): Palette | null {
  const rgb = parseHex(color);
  return rgb ? paletteFromHsl(rgbToHsl(...rgb)) : null;
}

const extractCache = new Map<string, Palette>();

/** Цвет по пикселям обложки. Нужен, только если Яндекс не прислал averageColor */
export async function paletteFromCover(url: string): Promise<Palette | null> {
  if (!url) return null;
  const cached = extractCache.get(url);
  if (cached) return cached;

  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const bitmap = await createImageBitmap(await response.blob());

    const size = 24;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return null;
    context.drawImage(bitmap, 0, 0, size, size);
    bitmap.close();

    const { data } = context.getImageData(0, 0, size, size);

    // Корзины по оттенку: берём самую "весомую" с учётом насыщенности
    const buckets = Array.from({ length: 12 }, () => ({ weight: 0, r: 0, g: 0, b: 0 }));
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3]! < 125) continue;
      const r = data[i]!;
      const g = data[i + 1]!;
      const b = data[i + 2]!;
      const { h, s, l } = rgbToHsl(r, g, b);
      if (l < 0.08 || l > 0.94) continue;

      const weight = s * s + 0.02;
      const bucket = buckets[Math.floor(h / 30) % 12]!;
      bucket.weight += weight;
      bucket.r += r * weight;
      bucket.g += g * weight;
      bucket.b += b * weight;
    }

    const best = buckets.reduce((a, b) => (b.weight > a.weight ? b : a));
    const palette =
      best.weight > 0 ? paletteFromHsl(rgbToHsl(best.r / best.weight, best.g / best.weight, best.b / best.weight)) : NEUTRAL_PALETTE;

    extractCache.set(url, palette);
    if (extractCache.size > 50) extractCache.delete(extractCache.keys().next().value!);
    return palette;
  } catch {
    return null;
  }
}
