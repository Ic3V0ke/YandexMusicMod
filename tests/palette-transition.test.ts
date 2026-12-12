import { describe, expect, test } from "bun:test";
import { interpolateColor, withChroma } from "../src/mod/features/color/interpolation";
import { PaletteTransition } from "../src/mod/features/color/palette-transition";

const red = { r: 242, g: 24, b: 72 };
const blue = { r: 30, g: 75, b: 252 };
const black = { r: 0, g: 0, b: 0 };
const white = { r: 255, g: 255, b: 255 };

describe("My Wave palette clock", () => {
  test("moves every role with one timestamp and settles exactly on the requested values", () => {
    const palette = new PaletteTransition({ background: red, glass: black });
    palette.retarget({ background: blue, glass: white }, 100, 1500);
    expect(palette.colors).toEqual({ background: red, glass: black });
    expect(palette.advance(850)).toBe(true);
    expect(palette.colors.background).toEqual(interpolateColor(red, blue)(0.5));
    expect(palette.colors.glass).toEqual(interpolateColor(black, white)(0.5));
    expect(palette.advance(1600)).toBe(true);
    expect(palette.colors).toEqual({ background: blue, glass: white });
    expect(palette.active).toBe(false);
    expect(palette.advance(1700)).toBe(false);
  });

  test("retargets from the actual displayed intermediate palette", () => {
    const palette = new PaletteTransition({ glow: red });
    palette.retarget({ glow: blue }, 100, 1500);
    palette.advance(740);
    const current = palette.colors.glow;
    palette.retarget({ glow: white }, 751, 1500);
    expect(palette.colors.glow).toBe(current);
    palette.advance(752);
    expect(Math.abs(palette.colors.glow.r - current.r)).toBeLessThan(0.01);
    expect(palette.retarget({ glow: white }, 780, 1500)).toBe(false);
    palette.advance(2251);
    expect(palette.colors.glow).toEqual(white);
  });

  test("finishes immediately for zero duration or reduced motion", () => {
    const palette = new PaletteTransition({ glow: red });
    palette.retarget({ glow: blue }, 10);
    palette.retarget({ glow: blue }, 20, 0);
    expect(palette.colors.glow).toEqual(blue);
    expect(palette.active).toBe(false);
  });
});

describe("OKLCH in sRGB", () => {
  test("saturation preserves native colours at 100% and produces a neutral palette at 0%", () => {
    expect(withChroma(red, 1)).toBe(red);
    expect(withChroma(white, 0.3)).toBe(white);
    const neutral = withChroma(red, 0);
    expect(neutral.r).toBe(neutral.g);
    expect(neutral.g).toBe(neutral.b);
    expect(neutral.r).toBeGreaterThan(0);
    expect(neutral.r).toBeLessThan(255);
  });

  test("keeps a neutral ramp neutral and monotonic", () => {
    const blend = interpolateColor(black, white);
    let previous = -1;
    for (let i = 0; i <= 16; i += 1) {
      const { r, g, b } = blend(i / 16);
      expect(r).toBe(g);
      expect(g).toBe(b);
      expect(r).toBeGreaterThan(previous);
      previous = r;
    }
  });

  test("keeps saturated midpoints lively and inside the sRGB gamut", () => {
    const blend = interpolateColor(red, blue);
    for (let i = 0; i <= 16; i += 1) {
      const { r, g, b } = blend(i / 16);
      expect(Math.min(r, g, b)).toBeGreaterThanOrEqual(0);
      expect(Math.max(r, g, b)).toBeLessThanOrEqual(255);
      expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeGreaterThan(120);
    }
  });
});
