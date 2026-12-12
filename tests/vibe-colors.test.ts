import { describe, expect, test } from "bun:test";
import { hslToRgb, rgbToHsl, type Rgb } from "../src/mod/features/immersive-player/color";
import { analyseCoverPixels } from "../src/mod/features/immersive-player/palette";
import { buildVibeColors } from "../src/mod/features/visualizer/colors";

type Pixel = [r: number, g: number, b: number, a: number];

function cover(...regions: Array<[Pixel, number]>) {
  const pixels = regions.flatMap(([pixel, count]) => Array.from({ length: count }, () => pixel).flat());
  return analyseCoverPixels(new Uint8ClampedArray(pixels));
}

function expectGray({ r, g, b }: Rgb) {
  expect(r).toBe(g);
  expect(g).toBe(b);
}

describe("My Wave cover colors", () => {
  const black: Pixel = [0, 0, 0, 255];
  const white: Pixel = [255, 255, 255, 255];
  const red: Pixel = [217, 46, 37, 255];
  const blue: Pixel = [34, 84, 224, 255];

  test("black, white and grayscale covers tint every layer without chroma", () => {
    const covers = [cover([black, 100]), cover([white, 100]), cover([black, 55], [white, 42], [red, 3]), null];
    for (const artwork of covers) {
      const colors = buildVibeColors(artwork, "track");
      expect(colors.monochrome).toBe(true);
      for (const color of [colors.base, colors.glow, colors.glow2]) expectGray(hslToRgb(color));
      for (const color of [colors.animation, ...colors.waves]) expectGray(color);
    }
    expect(buildVibeColors(covers[0]!, "track").waves[0].r).toBeLessThan(buildVibeColors(covers[1]!, "track").waves[0].r);
  });

  test("dark and pastel subjects keep their hue without adding an unrelated accent", () => {
    const darkBlue: Pixel = [8, 24, 50, 255];
    const pastelYellow: Pixel = [254, 247, 225, 255];
    for (const pixel of [darkBlue, pastelYellow]) {
      const artwork = cover([pixel, 100]);
      const colors = buildVibeColors(artwork, "track");
      const hue = rgbToHsl({ r: pixel[0], g: pixel[1], b: pixel[2] }).h;
      expect(colors.monochrome).toBe(false);
      expect(colors.glow.h).toBeCloseTo(hue);
      expect(colors.glow2.h).toBeCloseTo(hue);
      expect(rgbToHsl(colors.animation).h).toBeCloseTo(hue);
      for (const wave of colors.waves) expect(rgbToHsl(wave).h).toBeCloseTo(hue);
    }
  });

  test("two tone artwork provides both colors and manual amber applies only to color artwork", () => {
    const artwork = cover([blue, 68], [red, 32]);
    const colors = buildVibeColors(artwork, "track");
    expect(colors.glow.h).toBeCloseTo(artwork.vibrant.h);
    expect(colors.glow2.h).toBeCloseTo(artwork.secondary.h);
    expect(Math.abs(colors.glow.h - colors.glow2.h)).toBeGreaterThan(40);
    const amber = buildVibeColors(artwork, "amber");
    expect(amber.animation).toEqual(colors.animation);
    expect(amber.waves).not.toEqual(colors.waves);
    for (const color of buildVibeColors(cover([black, 50], [white, 50]), "amber").waves) expectGray(color);
  });
});
