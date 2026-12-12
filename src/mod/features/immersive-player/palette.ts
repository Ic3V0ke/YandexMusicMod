import { clamp, hslToRgb, rgbToHsl, type Hsl, type Rgb } from "./color";

export interface Palette {
  /** Основной цвет обложки: самый крупный цветовой участок или средний цвет */
  dominant: Hsl;
  /** Самый яркий и насыщенный цвет */
  vibrant: Hsl;
  /** Второй по заметности цвет с другим оттенком */
  secondary: Hsl;
  /** Средний цвет самых светлых пикселей — худший случай для читаемости текста */
  peak: Rgb;
  /** Обложка почти без цвета (чёрно-белая) */
  grayscale: boolean;
}

interface Bin {
  n: number;
  r: number;
  g: number;
  b: number;
}

const SAMPLE_SIZE = 32;
const BINS = 24;
const CACHE_LIMIT = 50;

const cache = new Map<string, Palette>();
const inFlight = new Map<string, Promise<Palette | null>>();

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Не удалось загрузить обложку: ${url}`));
    image.src = url;
  });
}

/** Читает пиксели обложки в уменьшенном виде. webSecurity выключен, поэтому fetch работает и без CORS-заголовков */
async function readPixels(url: string): Promise<Uint8ClampedArray> {
  let source: CanvasImageSource;

  try {
    source = await loadImage(url);
  } catch {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Обложка недоступна: ${response.status}`);
    source = await createImageBitmap(await response.blob());
  }

  const canvas = document.createElement("canvas");
  canvas.width = SAMPLE_SIZE;
  canvas.height = SAMPLE_SIZE;

  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Canvas недоступен");

  context.imageSmoothingQuality = "high";
  context.drawImage(source, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);

  return context.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data;
}

/** Сумма соседних корзин по оттенку, чтобы один цвет не делился границей между ними */
function windowAt(bins: Bin[], index: number): Bin {
  const result: Bin = { n: 0, r: 0, g: 0, b: 0 };

  for (const offset of [-1, 0, 1]) {
    const bin = bins[(index + offset + BINS) % BINS]!;
    result.n += bin.n;
    result.r += bin.r;
    result.g += bin.g;
    result.b += bin.b;
  }

  return result;
}

function binToHsl(bin: Bin): Hsl {
  return rgbToHsl({ r: bin.r / bin.n, g: bin.g / bin.n, b: bin.b / bin.n });
}

function hueDistance(a: number, b: number) {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

function neutralPalette(): Palette {
  const gray: Hsl = { h: 0, s: 0, l: 0.3 };
  return { dominant: gray, vibrant: gray, secondary: gray, peak: hslToRgb(gray), grayscale: true };
}

export function analyseCoverPixels(data: Uint8ClampedArray): Palette {
  const bins: Bin[] = Array.from({ length: BINS }, () => ({ n: 0, r: 0, g: 0, b: 0 }));
  const pixels: Array<{ y: number; r: number; g: number; b: number }> = [];

  let total = 0;
  let chroma = 0;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! < 125) continue;

    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;

    total++;
    sumR += r;
    sumG += g;
    sumB += b;
    pixels.push({ y: 0.2126 * r + 0.7152 * g + 0.0722 * b, r, g, b });

    const { h, s } = rgbToHsl({ r, g, b });
    // Учитываем глубокие и пастельные цвета, отсекая небольшой разброс каналов у серых пикселей.
    if (s < 0.12 || Math.max(r, g, b) - Math.min(r, g, b) < 18) continue;

    const bin = bins[Math.floor(h / (360 / BINS)) % BINS]!;
    bin.n++;
    bin.r += r;
    bin.g += g;
    bin.b += b;
    chroma++;
  }

  if (total === 0) return neutralPalette();

  const mean = rgbToHsl({ r: sumR / total, g: sumG / total, b: sumB / total });

  // средний цвет самых светлых 15% пикселей
  pixels.sort((a, b) => b.y - a.y);
  const top = pixels.slice(0, Math.max(1, Math.round(pixels.length * 0.15)));
  const peak: Rgb = {
    r: top.reduce((acc, p) => acc + p.r, 0) / top.length,
    g: top.reduce((acc, p) => acc + p.g, 0) / top.length,
    b: top.reduce((acc, p) => acc + p.b, 0) / top.length,
  };

  const grayscale = chroma < total * 0.06;
  if (grayscale) return { dominant: mean, vibrant: mean, secondary: mean, peak, grayscale: true };

  const windows = bins.map((_, index) => windowAt(bins, index));
  const colors = windows.map((window) => (window.n > 0 ? binToHsl(window) : null));

  const vibrantScore = (index: number) => {
    const color = colors[index];
    if (!color) return 0;
    return windows[index]!.n * color.s * color.s * Math.max(0.15, 1 - Math.abs(color.l - 0.5) * 1.4);
  };

  let vibrantIndex = 0;
  let dominantIndex = 0;
  for (let i = 1; i < BINS; i++) {
    if (vibrantScore(i) > vibrantScore(vibrantIndex)) vibrantIndex = i;

    const color = colors[i];
    const best = colors[dominantIndex];
    if (color && windows[i]!.n * (0.4 + color.s) > (best ? windows[dominantIndex]!.n * (0.4 + best.s) : 0))
      dominantIndex = i;
  }

  const vibrant = colors[vibrantIndex] ?? mean;
  // если цветных пикселей мало, основной цвет — средний по всей обложке
  const dominant = chroma >= total * 0.3 ? (colors[dominantIndex] ?? mean) : mean;

  let secondaryIndex = -1;
  for (let i = 0; i < BINS; i++) {
    const color = colors[i];
    if (!color || hueDistance(color.h, vibrant.h) < 40) continue;
    if (vibrantScore(i) < vibrantScore(vibrantIndex) * 0.2) continue;
    if (secondaryIndex === -1 || vibrantScore(i) > vibrantScore(secondaryIndex)) secondaryIndex = i;
  }

  const secondary = colors[secondaryIndex] ?? vibrant;

  return { dominant, vibrant, secondary, peak, grayscale: false };
}

/** Палитра по ссылке на обложку. Результат кэшируется по key, при ошибке вернёт null */
export function extractPalette(url: string, key: string): Promise<Palette | null> {
  const cached = cache.get(key);
  if (cached) return Promise.resolve(cached);
  const pending = inFlight.get(key);
  if (pending) return pending;

  const request = readPixels(url)
    .then((pixels) => {
      const palette = analyseCoverPixels(pixels);
      cache.set(key, palette);
      if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!);
      return palette;
    })
    .catch((error) => {
      console.warn("[immersive-player] не удалось получить палитру обложки", error);
      return null;
    })
    .finally(() => inFlight.delete(key));
  inFlight.set(key, request);
  return request;
}

/** Запасной вариант: оттенок и насыщенность, которые приложение само посчитало для панели плеера */
export function paletteFromPlayerBar(): Palette | null {
  const bar = document.querySelector<HTMLElement>('section[data-test-id="PLAYERBAR_DESKTOP"]');
  const value = bar?.style.getPropertyValue("--player-average-color-background");
  const match = value ? /hsla?\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%/.exec(value) : null;
  if (!match) return null;

  const h = Number(match[1]);
  const s = clamp(Number(match[2]) / 100, 0, 1);
  const l = clamp(Number(match[3]) / 100, 0, 1);
  if (Number.isNaN(h) || Number.isNaN(s) || Number.isNaN(l)) return null;

  const dominant: Hsl = { h, s, l };
  const vibrant: Hsl = { h, s: clamp(s, 0.4, 0.9), l: 0.5 };

  return {
    dominant,
    vibrant,
    secondary: { ...vibrant, h: (h + 30) % 360 },
    peak: hslToRgb({ h, s, l: 0.6 }),
    grayscale: s < 0.1,
  };
}
