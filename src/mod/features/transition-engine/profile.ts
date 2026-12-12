export const MODES = ["classic", "dj"] as const;
// Temporary release gate. Keep the saved mode and tuning for a future re-enable.
export const DJ_MIX_AVAILABLE = false;
export const AVAILABLE_MODES = MODES.filter((mode) => mode !== "dj" || DJ_MIX_AVAILABLE);
export type Mode = typeof MODES[number] | "auto" | "smart" | "bass" | "drop" | "reverb";
export type MixMode = Exclude<Mode, "auto">;

export const MODE_LABEL: Record<Mode, string> = {
  auto: "AUTO", classic: "CLASSIC", smart: "SMART", dj: "DJ MIX", bass: "BASS SWAP",
  drop: "DROP SWITCH", reverb: "REVERB FLOW",
};

export type Profile = {
  enabled: boolean;
  mode: Mode;
  seconds: number;
  autoDuration: boolean;
  intensity: number;
  syncBeats: boolean;
  harmonic: boolean;
  maxTempo: number;
  preservePitch: boolean;
  allowBass: boolean;
  bassCut: number;
  allowReverb: boolean;
  reverbWet: number;
  preferred: MixMode[];
  wave: boolean;
  library: boolean;
  manual: boolean;
  automatic: boolean;
};

export const DEFAULT_PROFILE: Readonly<Profile> = {
  enabled: false, mode: "classic", seconds: 6, autoDuration: true, intensity: 75,
  syncBeats: true, harmonic: true, maxTempo: 6, preservePitch: true,
  allowBass: true, bassCut: 14, allowReverb: true, reverbWet: 15,
  preferred: ["dj", "bass", "drop", "reverb"], wave: true, library: true,
  manual: true, automatic: true,
};

export function effectiveProfile(profile: Profile, djAvailable = DJ_MIX_AVAILABLE): Profile {
  return !djAvailable && profile.mode === "dj" ? { ...profile, mode: "classic" } : profile;
}

export function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

export function readProfile(stored: unknown): Profile {
  const data = stored && typeof stored === "object" ? stored as Record<string, unknown> : {};
  const bool = (key: keyof Profile) => typeof data[key] === "boolean" ? data[key] : DEFAULT_PROFILE[key];
  const number = (key: keyof Profile, min: number, max: number) => {
    const value = data[key];
    return typeof value === "number" && Number.isFinite(value)
      ? clamp(Math.round(value), min, max) : Number(DEFAULT_PROFILE[key]);
  };
  const mode = MODES.find((entry) => entry === data.mode) ?? DEFAULT_PROFILE.mode;
  const preferred = Array.isArray(data.preferred)
    ? (["classic", "smart", "dj", "bass", "drop", "reverb"] as const)
      .filter((entry) => Array.isArray(data.preferred) && data.preferred.includes(entry))
    : [...DEFAULT_PROFILE.preferred];
  return {
    enabled: bool("enabled") === true, mode, seconds: number("seconds", 1, 20),
    autoDuration: bool("autoDuration") === true, intensity: number("intensity", 0, 100),
    syncBeats: true, harmonic: bool("harmonic") === true,
    maxTempo: number("maxTempo", 0, 8), preservePitch: bool("preservePitch") === true,
    allowBass: bool("allowBass") === true, bassCut: number("bassCut", 6, 24),
    allowReverb: bool("allowReverb") === true, reverbWet: number("reverbWet", 4, 25),
    preferred, wave: bool("wave") === true, library: bool("library") === true,
    manual: bool("manual") === true, automatic: bool("automatic") === true,
  };
}
