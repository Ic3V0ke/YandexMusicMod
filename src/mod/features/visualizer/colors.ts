import { clamp, hslToRgb, rgbToHsl, type Hsl, type Rgb } from "~/mod/features/immersive-player/color";
import type { Palette } from "~/mod/features/immersive-player/palette";

export type VibeColorMode = "track" | "amber";

export interface VibeColors {
  base: Hsl;
  glow: Hsl;
  glow2: Hsl;
  animation: Rgb;
  waves: [Rgb, Rgb];
  monochrome: boolean;
}

export function renderVibeColors(colors: VibeColors) {
  return {
    base: hslToRgb(colors.base),
    glow: hslToRgb(colors.glow),
    glow2: hslToRgb(colors.glow2),
    animation: colors.animation,
    wavePrimary: colors.waves[0],
    waveSecondary: colors.waves[1],
  };
}

export type VibeColorFrame = ReturnType<typeof renderVibeColors>;

const AMBER: [Rgb, Rgb] = [
  { r: 243, g: 164, b: 59 },
  { r: 255, g: 112, b: 82 },
];

function gray(l: number): Hsl {
  return { h: 0, s: 0, l };
}

export function buildVibeColors(palette: Palette | null, mode: VibeColorMode): VibeColors {
  if (!palette || palette.grayscale) {
    const light = palette?.dominant.l ?? 0.25;
    const peak = palette ? rgbToHsl(palette.peak).l : 0.55;
    return {
      base: gray(0.045 + light * 0.045),
      glow: gray(0.12 + peak * 0.22),
      glow2: gray(0.08 + light * 0.14),
      animation: hslToRgb(gray(0.52 + peak * 0.48)),
      waves: [hslToRgb(gray(0.53 + peak * 0.43)), hslToRgb(gray(0.3 + peak * 0.37))],
      monochrome: true,
    };
  }

  const primary = palette.vibrant;
  const secondary = palette.secondary;
  return {
    base: { ...palette.dominant, s: clamp(palette.dominant.s, 0, 0.6), l: 0.09 },
    glow: { ...primary, s: clamp(primary.s, 0, 0.8), l: 0.28 + primary.l * 0.1 },
    glow2: { ...secondary, s: clamp(secondary.s, 0, 0.75), l: 0.16 + secondary.l * 0.1 },
    animation: hslToRgb({ ...primary, s: clamp(primary.s, 0, 0.82), l: 0.67 }),
    waves:
      mode === "amber"
        ? AMBER
        : [
            hslToRgb({ ...primary, s: clamp(primary.s * 1.15, 0, 0.95), l: 0.66 }),
            hslToRgb({ ...secondary, s: clamp(secondary.s * 1.1, 0, 0.9), l: 0.54 }),
          ],
    monochrome: false,
  };
}
