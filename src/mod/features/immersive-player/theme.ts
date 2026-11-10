import {
  clamp,
  ensureReadable,
  hslCss,
  hslToRgb,
  mixRgb,
  pickTextColor,
  rgbChannels,
  scrimForReadable,
  type Hsl,
} from "./color";
import type { Palette } from "./palette";

export interface AlbumTheme {
  /** Тёмная основа фона */
  base: Hsl;
  /** Первое световое пятно */
  glow: Hsl;
  /** Второе световое пятно */
  glow2: Hsl;
  /** Яркий акцент для элементов управления */
  accent: Hsl;
  /** Светлый пастельный цвет для светлой темы */
  soft: Hsl;
  /** Цвет текста, который читается на фоне */
  text: "#fff" | "#111";
  /** Непрозрачность размытой обложки на фоне */
  coverOpacity: number;
  /** Сила затемнения поверх обложки */
  coverScrim: number;
}

const VARIABLES = [
  "--ym-mod-album-1",
  "--ym-mod-album-2",
  "--ym-mod-album-3",
  "--ym-mod-album-1-rgb",
  "--ym-mod-album-2-rgb",
  "--ym-mod-album-accent",
  "--ym-mod-album-soft",
  "--ym-mod-album-text",
  "--ym-mod-album-cover",
  "--ym-mod-album-cover-opacity",
  "--ym-mod-album-cover-scrim",
];

/** intensity: 0-1, насколько ярко окрашивать фон */
export function buildTheme(palette: Palette, intensity: number): AlbumTheme {
  const gray = palette.grayscale;
  const satMul = 0.4 + 0.9 * intensity;

  // цвета затемняются, пока белый текст на них не станет читаемым (основной 4.5-7:1, вторичный 3-4.5:1)
  const base = ensureReadable(
    {
      h: palette.dominant.h,
      s: gray ? 0.04 : clamp(palette.dominant.s * satMul, 0.2, 0.75),
      l: 0.12 + 0.05 * intensity,
    },
    7,
    4.5,
  );

  const glow = ensureReadable(
    {
      h: palette.vibrant.h,
      s: gray ? 0.05 : clamp(palette.vibrant.s * satMul, 0.4, 0.9),
      l: 0.28 + 0.1 * intensity,
    },
    4.5,
    3,
  );

  const glow2 = ensureReadable(
    {
      h: palette.secondary.h,
      s: gray ? 0.05 : clamp(palette.secondary.s * satMul, 0.35, 0.85),
      l: 0.2 + 0.08 * intensity,
    },
    4.5,
    3,
  );

  const accent: Hsl = {
    h: palette.vibrant.h,
    s: gray ? 0 : clamp(palette.vibrant.s * 1.1, 0.55, 1),
    l: gray ? 0.85 : 0.68,
  };

  const soft: Hsl = { h: palette.vibrant.h, s: gray ? 0.04 : 0.55, l: 0.93 };

  const baseRgb = hslToRgb(base);
  const text = pickTextColor(mixRgb(baseRgb, hslToRgb(glow), 0.5));

  // размытая обложка накладывается на основу, поэтому худший случай — самые светлые участки обложки
  const coverOpacity = 0.35 + 0.3 * intensity;
  const coverScrim = scrimForReadable(mixRgb(baseRgb, palette.peak, coverOpacity), 7, 4.5);

  return { base, glow, glow2, accent, soft, text, coverOpacity, coverScrim };
}

/** Публикует цвета альбома на корне документа, чтобы ими могли пользоваться другие части мода */
export function applyThemeVariables(theme: AlbumTheme, coverUrl: string | null) {
  const style = document.documentElement.style;

  style.setProperty("--ym-mod-album-1", hslCss(theme.base));
  style.setProperty("--ym-mod-album-2", hslCss(theme.glow));
  style.setProperty("--ym-mod-album-3", hslCss(theme.glow2));
  style.setProperty("--ym-mod-album-1-rgb", rgbChannels(hslToRgb(theme.base)));
  style.setProperty("--ym-mod-album-2-rgb", rgbChannels(hslToRgb(theme.glow)));
  style.setProperty("--ym-mod-album-accent", hslCss(theme.accent));
  style.setProperty("--ym-mod-album-soft", hslCss(theme.soft));
  style.setProperty("--ym-mod-album-text", theme.text);
  style.setProperty("--ym-mod-album-cover-opacity", theme.coverOpacity.toFixed(2));
  style.setProperty("--ym-mod-album-cover-scrim", theme.coverScrim.toFixed(2));

  if (coverUrl) style.setProperty("--ym-mod-album-cover", `url("${coverUrl}")`);
  else style.removeProperty("--ym-mod-album-cover");
}

export function clearThemeVariables() {
  for (const name of VARIABLES) document.documentElement.style.removeProperty(name);
}
