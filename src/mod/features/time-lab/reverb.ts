import { rampParam } from "../audio-lab/orbit";
import { reverbIsActive, type ReverbSettings } from "./profile";

export const REVERB_FADE = .095;
const MAX_RETURN = .68;
const IMPULSE_CACHE = 4;
const impulses = new Map<string, AudioBuffer>();

function impulseResponse(context: BaseAudioContext, size: number, decay: number) {
  const rate = context.sampleRate;
  const key = [rate, size, decay].join("/");
  const cached = impulses.get(key);
  if (cached) return cached;

  const space = size / 100;
  const preDelay = .008 + space * .023;
  const length = Math.ceil((preDelay + decay) * rate);
  const buffer = context.createBuffer(2, length, rate);
  for (let channel = 0; channel < 2; channel++) {
    let seed = 5390493 + channel * 8191;
    let damping = 0;
    let energy = 0;
    const data = buffer.getChannelData(channel);
    const first = Math.round((preDelay + channel * .0035 * space) * rate);
    for (let i = first; i < length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const noise = seed / 2147483648 - 1;
      const time = (i - first) / rate;
      const envelope = Math.min(1, time / (.025 + .04 * space)) * Math.exp(-6.91 * time / decay);
      damping += (.39 - .22 * space - .075 * time / decay) * (noise - damping);
      const sample = damping * envelope;
      data[i] = sample;
      energy += sample * sample;
    }
    const scale = .65 / Math.sqrt(energy);
    for (let i = first; i < length; i++) data[i] = data[i]! * scale;
    // Irregular, stereo early reflections merge into the decaying diffusion.
    for (const [index, time] of [.003, .009, .016, .029, .042].entries()) {
      const sample = first + Math.round((time * (.7 + space) + channel * index * .0011) * rate);
      data[sample] = (data[sample] ?? 0) + (index % 2 ? -.06 : .085) / (1 + index * .21);
    }
  }
  if (impulses.size >= IMPULSE_CACHE) {
    const first = impulses.keys().next().value;
    if (first) impulses.delete(first);
  }
  impulses.set(key, buffer);
  return buffer;
}

type Bank = { convolver: ConvolverNode; volume: GainNode };

export class ReverbStage {
  readonly input: GainNode;
  readonly output: GainNode;
  private readonly banks: [Bank, Bank];
  private active = 0;
  private shape = "";
  private releaseAt = 0;
  private cleanup: ReturnType<typeof setTimeout> | undefined;
  private settings: ReverbSettings | undefined;

  constructor(private readonly context: BaseAudioContext) {
    this.input = context.createGain();
    this.output = context.createGain();
    this.input.connect(this.output);
    const wet = context.createGain();
    this.input.connect(new BiquadFilterNode(context, { type: "highpass", frequency: 190, Q: -3.01 }))
      .connect(new BiquadFilterNode(context, { type: "lowpass", frequency: 6600, Q: -3.01 })).connect(wet);
    const bank = () => {
      const convolver = new ConvolverNode(context, { disableNormalization: true });
      const volume = new GainNode(context, { gain: 0 });
      wet.connect(convolver).connect(volume).connect(this.output);
      return { convolver, volume };
    };
    this.banks = [bank(), bank()];
  }

  update(settings: ReverbSettings | undefined) {
    this.settings = reverbIsActive(settings) ? settings : undefined;
    this.apply();
  }

  dispose() {
    clearTimeout(this.cleanup);
    this.settings = undefined;
    this.input.disconnect();
    for (const bank of this.banks) {
      bank.convolver.disconnect();
      bank.convolver.buffer = null;
      bank.volume.disconnect();
    }
  }

  private apply = () => {
    const { context, settings } = this;
    clearTimeout(this.cleanup);
    this.cleanup = undefined;
    if (context.state === "closed") return;
    const current = this.banks[this.active]!;
    const peer = this.banks[1 - this.active]!;
    const running = context.state === "running";
    const remaining = running ? this.releaseAt - context.currentTime : 0;
    if (!settings) {
      rampParam(current.volume.gain, 0, context, REVERB_FADE);
      rampParam(peer.volume.gain, 0, context, REVERB_FADE);
      this.shape = "";
      this.releaseAt = running ? context.currentTime + REVERB_FADE : 0;
      this.settle();
      return;
    }

    const level = MAX_RETURN * settings.level * settings.mix / 10000;
    const shape = [settings.size, settings.decay].join("/");
    if (shape === this.shape) {
      rampParam(current.volume.gain, level, context, REVERB_FADE);
      this.settle();
      return;
    }
    if (remaining > 0) {
      this.cleanup = setTimeout(this.apply, remaining * 1000 + 5);
      return;
    }

    peer.convolver.buffer = impulseResponse(context, settings.size, settings.decay);
    rampParam(current.volume.gain, 0, context, REVERB_FADE);
    rampParam(peer.volume.gain, level, context, REVERB_FADE);
    this.active = 1 - this.active;
    this.shape = shape;
    this.releaseAt = running ? context.currentTime + REVERB_FADE : 0;
    this.settle();
  };

  private settle = () => {
    const remaining = this.context.state === "running" ? this.releaseAt - this.context.currentTime : 0;
    if (remaining > 0) {
      this.cleanup = setTimeout(this.settle, remaining * 1000 + 5);
      return;
    }
    this.cleanup = undefined;
    this.banks[1 - this.active]!.convolver.buffer = null;
    if (!this.settings) this.banks[this.active]!.convolver.buffer = null;
  };
}
