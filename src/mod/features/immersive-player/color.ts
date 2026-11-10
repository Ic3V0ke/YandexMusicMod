export interface Rgb {
  /** 0-255 */
  r: number;
  g: number;
  b: number;
}

export interface Hsl {
  /** 0-360 */
  h: number;
  /** 0-1 */
  s: number;
  /** 0-1 */
  l: number;
}

/** Вторичный текст плеера — белый с такой прозрачностью (--ym-controls-color-secondary-text-enabled) */
export const SECONDARY_TEXT_ALPHA = 0.5;

const WHITE: Rgb = { r: 255, g: 255, b: 255 };
const BLACK: Rgb = { r: 0, g: 0, b: 0 };

export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function rgbToHsl({ r, g, b }: Rgb): Hsl {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;

  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  const l = (max + min) / 2;

  if (d === 0) return { h: 0, s: 0, l };

  const s = d / (1 - Math.abs(2 * l - 1));

  let h: number;
  if (max === rn) h = ((gn - bn) / d) % 6;
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;

  h *= 60;
  if (h < 0) h += 360;

  return { h, s, l };
}

export function hslToRgb({ h, s, l }: Hsl): Rgb {
  const hue = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c / 2;

  let r = 0;
  let g = 0;
  let b = 0;

  if (hue < 60) [r, g, b] = [c, x, 0];
  else if (hue < 120) [r, g, b] = [x, c, 0];
  else if (hue < 180) [r, g, b] = [0, c, x];
  else if (hue < 240) [r, g, b] = [0, x, c];
  else if (hue < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];

  return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 };
}

export function hslCss({ h, s, l }: Hsl) {
  return `hsl(${h.toFixed(1)} ${(s * 100).toFixed(1)}% ${(l * 100).toFixed(1)}%)`;
}

/** Три канала через пробел, чтобы можно было писать rgb(var(--x) / .3) */
export function rgbChannels({ r, g, b }: Rgb) {
  return `${Math.round(r)} ${Math.round(g)} ${Math.round(b)}`;
}

export function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return {
    r: a.r + (b.r - a.r) * t,
    g: a.g + (b.g - a.g) * t,
    b: a.b + (b.b - a.b) * t,
  };
}

/** Относительная яркость по WCAG */
export function relativeLuminance({ r, g, b }: Rgb) {
  const channel = (value: number) => {
    const v = clamp(value, 0, 255) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrastRatio(a: Rgb, b: Rgb) {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Контраст белого текста с заданной прозрачностью на фоне bg */
export function whiteTextContrast(bg: Rgb, alpha: number) {
  return contrastRatio(mixRgb(bg, WHITE, alpha), bg);
}

/** Светлый или тёмный текст читается лучше на этом фоне */
export function pickTextColor(bg: Rgb): "#fff" | "#111" {
  return contrastRatio(bg, WHITE) >= contrastRatio(bg, { r: 17, g: 17, b: 17 }) ? "#fff" : "#111";
}

/**
 * Затемняет цвет, пока белый основной и вторичный текст на нём не станет читаемым.
 * minPrimary — контраст обычного белого текста, minSecondary — белого с прозрачностью 50%.
 */
export function ensureReadable(color: Hsl, minPrimary: number, minSecondary: number): Hsl {
  const result = { ...color };

  for (let i = 0; i < 60; i++) {
    const bg = hslToRgb(result);
    if (whiteTextContrast(bg, 1) >= minPrimary && whiteTextContrast(bg, SECONDARY_TEXT_ALPHA) >= minSecondary) break;
    result.l = Math.max(0.02, result.l - 0.01);
  }

  return result;
}

/**
 * Подбирает силу затемнения (0-1) поверх фона bg, чтобы белый текст оставался читаемым.
 * Если и полного затемнения не хватает, вернёт максимум.
 */
export function scrimForReadable(bg: Rgb, minPrimary: number, minSecondary: number, min = 0.2, max = 0.8) {
  for (let alpha = min; alpha < max; alpha += 0.05) {
    const covered = mixRgb(bg, BLACK, alpha);
    if (whiteTextContrast(covered, 1) >= minPrimary && whiteTextContrast(covered, SECONDARY_TEXT_ALPHA) >= minSecondary)
      return alpha;
  }
  return max;
}
