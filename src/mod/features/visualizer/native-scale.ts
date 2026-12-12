export const DEFAULT_SHADER_SCALE = 100;
export const MIN_SHADER_SCALE = 50;
export const MAX_SHADER_SCALE = 300;
export const SHADER_SCALE_STEP = 5;

export function readShaderScale(value: unknown) {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_SHADER_SCALE;
  return Math.max(MIN_SHADER_SCALE, Math.min(MAX_SHADER_SCALE, Math.round(value / SHADER_SCALE_STEP) * SHADER_SCALE_STEP));
}
