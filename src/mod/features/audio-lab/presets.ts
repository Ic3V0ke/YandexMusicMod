export const BAND_HZ = [60, 170, 310, 600, 1000, 3000, 6000, 12000, 14000, 16000] as const;
export const BAND_LIMIT = 12;
export const PREAMP_MIN = -12;
export const PREAMP_MAX = 6;

export type FilterShape = { lowHz?: number; highHz?: number; presenceHz?: number; presenceQ?: number };
export type Sound = { bands: readonly number[]; preamp: number; shape?: FilterShape };
export const FLAT: Sound = { bands: BAND_HZ.map(() => 0), preamp: 0 };
export const DEFAULT_BASS_INTENSITY = 70;

export const FACTORY = [
  { id: "pure", name: "PURE", description: "Исходный баланс частот.", sound: FLAT },
  { id: "bass-boost", name: "BASS BOOST", description: "Глубже бас, с естественной серединой и ясным вокалом.",
    sound: { bands: [5, 0, 0, 0, 0, 0, 0, 0, 0, 0], preamp: 0, shape: { lowHz: 85 } } },
  { id: "subzero", name: "SUBZERO", description: "Выраженный саб-бас для фонка и электронной музыки.",
    sound: { bands: [5.5, 0, 0, 0, 0, 0, 0, 0, 0, 0], preamp: 0, shape: { lowHz: 45 } } },
  { id: "signature", name: "SIGNATURE", description: "Мягкий акцент на басе и верхах для повседневного прослушивания.",
    sound: { bands: [2.5, 0, 0, 0, 0, 0, 0, 0, 0, 1.5], preamp: 0, shape: { lowHz: 90, highHz: 6000 } } },
  { id: "crystal-hd", name: "CRYSTAL HD", description: "Лёгкий подъём верхних частот сохраняет естественный бас.",
    sound: { bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 1.5], preamp: 0, shape: { highHz: 8500 } } },
  { id: "vocal-hd", name: "VOCAL HD", description: "Широкий акцент разборчивости сохраняет баланс инструментов.",
    sound: { bands: [0, 0, -.5, 0, 0, 1.5, 0, 0, 0, 0], preamp: 0, shape: { presenceHz: 2550, presenceQ: .74 } } },
] satisfies readonly { id: string; name: string; description: string; sound: Sound }[];

export const dbToGain = (db: number) => 10 ** (db / 20);
export const gainToDb = (gain: number) => 20 * Math.log10(gain);
export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
export const halfDb = (value: number, min: number, max: number) => clamp(Math.round(value * 2) / 2, min, max);
export const isFlat = (sound: Sound) => sound.preamp === 0 && sound.bands.every((value) => value === 0);

export function factorySound(id: string, bassIntensity: number): Sound | undefined {
  const preset = FACTORY.find((preset) => preset.id === id);
  if (!preset || id !== "bass-boost") return preset?.sound;
  const boost = halfDb(clamp(bassIntensity, 0, 100) * .07, 0, 7);
  return { ...preset.sound, bands: preset.sound.bands.map((db, index) => index === 0 ? boost : db) };
}

export function bandCenter(index: number, shape?: FilterShape) {
  if (index === 0 && shape?.lowHz !== undefined) return shape.lowHz;
  if (index === 5 && shape?.presenceHz !== undefined) return shape.presenceHz;
  if (index === BAND_HZ.length - 1 && shape?.highHz !== undefined) return shape.highHz;
  return BAND_HZ[index]!;
}

export function bandQuality(index: number, shape?: FilterShape) {
  return index === 5 ? shape?.presenceQ ?? 1 : 1;
}

export function frequencyLabel(hz: number) {
  return hz < 1000 ? `${hz} Гц` : `${(hz / 1000).toLocaleString("ru-RU")} кГц`;
}

export function dbLabel(db: number, digits = 1) {
  return `${db > 0 ? "+" : ""}${db.toLocaleString("ru-RU", { maximumFractionDigits: digits })} дБ`;
}
