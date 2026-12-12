import { rampParam } from "./orbit";
import { clamp } from "./presets";

export const MELTDOWN_MODES = { dirty: "DIRTY", brutal: "BRUTAL", total: "TOTAL DESTRUCTION" } as const;
export type MeltdownMode = keyof typeof MELTDOWN_MODES;
export type MeltdownSettings = { enabled: boolean; intensity: number; mode: MeltdownMode; mix: number };
export const DEFAULT_MELTDOWN: MeltdownSettings = { enabled: false, intensity: 22, mode: "brutal", mix: 100 };
export const MELTDOWN_FADE = .072;

const BASS_CUTOFF = 180;
const WET_HIGH_PASS = 138;
const WET_LOW_PASS = 4100;
const TEXTURE_INPUT = 1050;
const TEXTURE_HIGH_PASS = 182;
const TEXTURE_LOW_PASS = 3250;
const TEXTURE_FINAL_PASS = 3900;
const ENVELOPE_HZ = 13;
const ENVELOPE_LIMIT = .36;
const BUTTERWORTH_Q_DB = -3.0103;
const DRIVE_DOMAIN = 48;

export const meltdownIsActive = (settings: MeltdownSettings | undefined) =>
  !!settings?.enabled && settings.intensity > 0 && settings.mix > 0;

export function meltdownTier(intensity: number) {
  if (intensity >= 95) return "TOTAL DESTRUCTION";
  if (intensity >= 75) return "MELTDOWN";
  if (intensity >= 50) return "OVERLOAD";
  if (intensity >= 25) return "DIRTY BASS";
  return intensity > 0 ? "SOFT CLIP" : "Чистый сигнал";
}

function smoothstep(fraction: number) {
  const value = clamp(fraction, 0, 1);
  return value * value * (3 - 2 * value);
}

/** Cubic knee with a continuous transition to a hard ceiling. */
export function saturate(sample: number) {
  return Math.abs(sample) >= 1.5 ? Math.sign(sample) : sample - sample ** 3 / 6.75;
}

function roundedClip(sample: number, negative: number, positive: number) {
  const magnitude = Math.abs(sample);
  const ceiling = sample < 0 ? negative : positive;
  const knee = .12;
  if (magnitude <= ceiling - knee) return sample;
  if (magnitude >= ceiling + knee) return Math.sign(sample) * ceiling;
  const t = (magnitude - ceiling + knee) / (2 * knee);
  return Math.sign(sample) * (ceiling - knee + knee * (2 * t - 2 * t ** 3 + t ** 4));
}

export function shapeMeltdown(mode: MeltdownMode, sample: number) {
  if (mode === "dirty") return Math.tanh(sample);
  if (mode === "brutal") return saturate(sample >= 0 ? sample * 1.65 : sample * 2.45) * (sample < 0 ? .7 : 1);
  // Two monotonic clipping knees preserve kick polarity through hard saturation.
  return .86 * roundedClip(3.2 * sample, .49, .96) + .14 * saturate(4.5 * sample);
}

function brutalTexture(sample: number) {
  return .72 * roundedClip(1.8 * sample, .76, .9) + .28 * saturate(1.55 * sample);
}

export function meltdownParameters(intensity: number, mode: MeltdownMode, mix: number) {
  const amount = Number.isFinite(intensity) ? clamp(intensity / 100, 0, 1) : 0;
  const wet = Number.isFinite(mix) ? clamp(mix / 100, 0, 1) : 0;
  if (mode === "dirty") return { drive: 1 + 8 * amount ** .88, wet: .74 * wet * amount ** 1.1, texture: 0, textureDrive: 1 };
  if (mode === "total") return { drive: 1, wet: 0, texture: 5.55 * wet * amount ** .98, textureDrive: 2 + 23 * amount ** .78 };
  const previewAmount = Math.min(amount * 10, 1);
  const edge = Math.max(0, (amount - .1) / .9);
  return {
    drive: 1 + 24 * previewAmount ** .88,
    wet: 1.82 * wet * (previewAmount ** 1.1 - .43 * edge),
    texture: 3.45 * wet * edge ** .82,
    textureDrive: 2 + 13.5 * edge ** .82,
  };
}

function headroom(sample: number, texture = false) {
  return 1 - smoothstep((Math.abs(sample) - (texture ? .61 : .56)) / (texture ? .37 : .42));
}

function textureCeiling(sample: number) {
  const magnitude = Math.abs(sample);
  return magnitude <= .25 ? sample : Math.sign(sample) * (.25 + .22 * Math.tanh((magnitude - .25) / .22));
}

function curve(samples: number, calculate: (x: number) => number) {
  return Float32Array.from({ length: samples }, (_, index) => calculate(2 * index / (samples - 1) - 1));
}

type Voice = MeltdownMode | "brutal-texture";
const shapers = new Map<Voice, Float32Array<ArrayBuffer>>();
const envelopeCurve = curve(1025, (sample) => Math.abs(sample * 2));
const envelopeLimit = curve(1025, (sample) => clamp(sample, 0, ENVELOPE_LIMIT));
const headroomCurve = curve(2049, headroom);
const textureHeadroomCurve = curve(2049, (sample) => headroom(sample, true));
const textureCeilingCurve = curve(4097, (sample) => textureCeiling(sample * 3));

function shaper(context: BaseAudioContext, curve: Float32Array<ArrayBuffer>) {
  // Avoid resampling delay between paths. The branch input is band-limited before shaping.
  return new WaveShaperNode(context, { curve, oversample: "none" });
}

function modeCurve(mode: Voice) {
  const cached = shapers.get(mode);
  if (cached) return cached;
  const calculated = curve(16385, (sample) => mode === "brutal-texture"
    ? brutalTexture(sample * DRIVE_DOMAIN) : shapeMeltdown(mode, sample * DRIVE_DOMAIN));
  shapers.set(mode, calculated);
  return calculated;
}

function filterNode(context: BaseAudioContext, frequency: number, type: BiquadFilterType) {
  return new BiquadFilterNode(context, { type, frequency, Q: BUTTERWORTH_Q_DB });
}

function envelopeCoefficients(rate: number) {
  const tangent = Math.tan(Math.PI * ENVELOPE_HZ / rate);
  const gain = tangent / (1 + tangent);
  return { feed: [gain, gain], feedback: [1, (tangent - 1) / (1 + tangent)] };
}

type Branch = { voice: Voice; drive: GainNode; level: GainNode; lastWet: number };

export class MeltdownStage {
  readonly input: GainNode;
  readonly output: GainNode;
  private readonly branches: Branch[];
  private readonly textureMix: GainNode;
  private last?: MeltdownSettings;

  constructor(private readonly context: BaseAudioContext) {
    this.input = new GainNode(context, { channelCount: 2, channelCountMode: "explicit", channelInterpretation: "speakers" });
    this.output = context.createGain();
    const bass = filterNode(context, BASS_CUTOFF, "lowpass");
    const body = context.createGain();
    const texture = context.createGain();
    const textureInput = context.createGain();
    const textureMix = context.createGain();
    this.textureMix = textureMix;
    const envelope = envelopeCoefficients(context.sampleRate);

    this.input.connect(this.output);
    this.input.connect(bass);
    bass.connect(new GainNode(context, { gain: .82 })).connect(textureInput);
    this.input.connect(filterNode(context, TEXTURE_INPUT, "lowpass"))
      .connect(filterNode(context, TEXTURE_INPUT, "lowpass"))
      .connect(new GainNode(context, { gain: .40 })).connect(textureInput);
    this.branches = (["dirty", "brutal", "brutal-texture", "total"] as const).map((voice) => {
      const drive = new GainNode(context, { gain: 1 / DRIVE_DOMAIN });
      const level = new GainNode(context, { gain: 0 });
      const high = voice === "total" || voice === "brutal-texture";
      (high ? textureInput : bass).connect(drive).connect(shaper(context, modeCurve(voice))).connect(level).connect(high ? texture : body);
      return { voice, drive, level, lastWet: 0 };
    });

    // The harmonics follow the signal's bass envelope instead of being remapped to a fixed output amplitude.
    const follower = bass.connect(new GainNode(context, { gain: .5 }))
      .connect(shaper(context, envelopeCurve))
      .connect(context.createIIRFilter(envelope.feed, envelope.feedback))
      .connect(shaper(context, envelopeLimit));

    const drySplit = context.createChannelSplitter(2);
    const wetOutput = context.createChannelMerger(2);
    this.input.connect(drySplit);
    for (const [source, high, low, isTexture] of [
      [body, WET_HIGH_PASS, WET_LOW_PASS, false],
      [texture, TEXTURE_HIGH_PASS, TEXTURE_LOW_PASS, true],
    ] as const) {
      const wetSplit = context.createChannelSplitter(2);
      const envelopeGain = new GainNode(context, { gain: 0 });
      follower.connect(envelopeGain.gain);
      const through = source.connect(filterNode(context, high, "highpass"))
        .connect(filterNode(context, high, "highpass")).connect(filterNode(context, low, "lowpass"));
      (isTexture ? through.connect(filterNode(context, low, "lowpass")) : through).connect(envelopeGain);
      if (isTexture) {
        envelopeGain.connect(new GainNode(context, { gain: 1 / 3 }))
          .connect(shaper(context, textureCeilingCurve))
          .connect(filterNode(context, 20, "highpass")).connect(filterNode(context, TEXTURE_FINAL_PASS, "lowpass"))
          .connect(textureMix).connect(wetSplit);
      } else {
        envelopeGain.connect(wetSplit);
      }
      for (let channel = 0; channel < 2; channel++) {
        const spare = shaper(context, isTexture ? textureHeadroomCurve : headroomCurve);
        const addition = new GainNode(context, { gain: 0 });
        drySplit.connect(spare, channel).connect(addition.gain);
        wetSplit.connect(addition, channel).connect(wetOutput, 0, channel);
      }
    }
    wetOutput.connect(this.output);
  }

  update(settings: MeltdownSettings | undefined) {
    const next = meltdownIsActive(settings) ? settings : undefined;
    if (this.last?.intensity === next?.intensity && this.last?.mode === next?.mode && this.last?.mix === next?.mix) return;
    if (next && this.last?.mix !== next.mix) rampParam(this.textureMix.gain, next.mix / 100, this.context, MELTDOWN_FADE);
    this.last = next;
    const targets = next && meltdownParameters(next.intensity, next.mode, 100);
    for (const branch of this.branches) {
      const texture = branch.voice === "total" || branch.voice === "brutal-texture";
      const mode = branch.voice === "brutal-texture" ? "brutal" : branch.voice;
      const matches = targets && mode === next?.mode;
      const wet = matches ? (texture ? targets.texture : targets.wet * (next!.mix / 100)) : 0;
      if (matches) rampParam(branch.drive.gain, (texture ? targets.textureDrive : targets.drive) / DRIVE_DOMAIN, this.context, MELTDOWN_FADE);
      if (wet !== branch.lastWet) {
        rampParam(branch.level.gain, wet, this.context, MELTDOWN_FADE);
        branch.lastWet = wet;
      }
    }
  }
}

const PREVIEW_RATE = 9600;
const PREVIEW_PERIOD = 160;

function previewFilter(samples: Float64Array, frequency: number, highPass: boolean) {
  const angle = 2 * Math.PI * frequency / PREVIEW_RATE;
  const cosine = Math.cos(angle);
  const alpha = Math.sin(angle) / Math.SQRT2;
  const scale = 1 + alpha;
  const b0 = (1 + (highPass ? cosine : -cosine)) / (2 * scale);
  const b1 = (highPass ? -2 : 2) * b0;
  const a1 = -2 * cosine / scale;
  const a2 = (1 - alpha) / scale;
  let first = 0;
  let second = 0;
  return Float64Array.from(samples, (sample) => {
    const value = b0 * sample + first;
    first = b1 * sample - a1 * value + second;
    second = b0 * sample - a2 * value;
    return value;
  });
}

let previewInput: { dry: Float64Array; bass: Float64Array; texture: Float64Array; envelope: Float64Array } | undefined;

/** Two cycles of a 60 Hz reference tone with the branch filters settled. */
export function meltdownPreview(intensity: number, mode: MeltdownMode, mix: number) {
  if (!previewInput) {
    const dry = Float64Array.from({ length: PREVIEW_PERIOD * 7 }, (_, index) => .27 * Math.sin(2 * Math.PI * index / PREVIEW_PERIOD));
    const bass = previewFilter(dry, BASS_CUTOFF, false);
    const middle = previewFilter(previewFilter(dry, TEXTURE_INPUT, false), TEXTURE_INPUT, false);
    const texture = Float64Array.from(bass, (sample, i) => .82 * sample + .4 * middle[i]!);
    const { feed, feedback } = envelopeCoefficients(PREVIEW_RATE);
    let prior = 0;
    let smoothed = 0;
    const envelope = Float64Array.from(bass, (sample) => {
      const magnitude = Math.abs(sample);
      smoothed = feed[0]! * magnitude + feed[1]! * prior - feedback[1]! * smoothed;
      prior = magnitude;
      return Math.min(smoothed, ENVELOPE_LIMIT);
    });
    previewInput = { dry, bass, texture, envelope };
  }
  const { dry, bass, texture, envelope } = previewInput;
  const { drive, wet, texture: textureWet, textureDrive } = meltdownParameters(intensity, mode, mix);
  const fullTexture = meltdownParameters(intensity, mode, 100).texture;
  const mixGain = fullTexture ? textureWet / fullTexture : 0;
  const shaped = Float64Array.from(bass, (value) => shapeMeltdown(mode, value * drive));
  const cleanHigh = previewFilter(previewFilter(shaped, WET_HIGH_PASS, true), WET_HIGH_PASS, true);
  const filtered = previewFilter(cleanHigh, WET_LOW_PASS, false);
  const textureShape = mode === "total" ? (value: number) => shapeMeltdown("total", value) : brutalTexture;
  const textureShaped = Float64Array.from(texture, (value) => textureShape(value * textureDrive));
  const textureHigh = previewFilter(previewFilter(textureShaped, TEXTURE_HIGH_PASS, true), TEXTURE_HIGH_PASS, true);
  const textureFiltered = previewFilter(previewFilter(textureHigh, TEXTURE_LOW_PASS, false), TEXTURE_LOW_PASS, false);
  const protectedTexture = previewFilter(previewFilter(Float64Array.from(textureFiltered,
    (sample, i) => textureCeiling(fullTexture * sample * envelope[i]!)), 20, true), TEXTURE_FINAL_PASS, false);
  return Float64Array.from({ length: 193 }, (_, position) => {
    const index = PREVIEW_PERIOD * 4 + Math.round(2 * PREVIEW_PERIOD * position / 192);
    const sample = dry[index]!;
    return sample + envelope[index]! * wet * filtered[index]! * headroom(sample) +
      mixGain * protectedTexture[index]! * headroom(sample, true);
  });
}
