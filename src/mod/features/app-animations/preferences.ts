export type AnimLevel = "soft" | "full" | "strong";

export type MotionPreferences = {
  enabled: boolean;
  level: AnimLevel | "off";
  speed: number;
  reduced: boolean;
};

export const DEFAULT_MOTION: MotionPreferences = { enabled: true, level: "full", speed: 1, reduced: false };

export const MOTION_KEYS = {
  enabled: "animations/enabled",
  level: "animations/level",
  speed: "animations/speed",
  reduced: "animations/reducedMotion",
} as const;

export function parseMotionPreferences(input: Partial<Record<keyof MotionPreferences, unknown>>): MotionPreferences {
  const { level, speed } = input;
  return {
    enabled: input.enabled !== false,
    level: level === "off" || level === "soft" || level === "strong" ? level : "full",
    speed: typeof speed === "number" && Number.isFinite(speed) ? Math.min(1.5, Math.max(.75, speed)) : 1,
    reduced: input.reduced === true,
  };
}

export function motionMode(settings: MotionPreferences, systemReduced: boolean) {
  if (!settings.enabled || settings.level === "off") return "off";
  return settings.reduced || systemReduced ? "reduced" : "full";
}
