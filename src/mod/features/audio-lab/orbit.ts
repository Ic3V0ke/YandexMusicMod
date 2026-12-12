import { gainToDb } from "./presets";

export const SPEEDS = {
  slow: { label: "SLOW ORBIT", period: 20 },
  immersive: { label: "IMMERSIVE", period: 12 },
  hyper: { label: "HYPER ORBIT", period: 6 },
} as const;
export type OrbitSpeed = keyof typeof SPEEDS;
export type OrbitDirection = "clockwise" | "counterclockwise";
export type OrbitSettings = { enabled: boolean; depth: number; speed: OrbitSpeed; direction: OrbitDirection; bassLock: boolean };
export const DEFAULT_ORBIT: OrbitSettings = { enabled: false, depth: 55, speed: "immersive", direction: "clockwise", bassLock: true };
export const BASS_LOCK_HZ = 110;
const MAX_PAN = .64;
const REAR_SHELF_DB = 1.05;
export const ORBIT_FADE = .085;
const TURN = 2 * Math.PI;

export const orbitIsActive = (settings: OrbitSettings | undefined) => !!settings?.enabled && settings.depth > 0;
export const orbitRate = (settings: OrbitSettings) => (settings.direction === "clockwise" ? 1 : -1) / SPEEDS[settings.speed].period;
export function orbitPeakDb(settings: OrbitSettings | undefined, hz?: number, sampleRate = 48000) {
  if (!settings || !orbitIsActive(settings)) return 0;
  const maximumGain = Math.sqrt(1 + MAX_PAN * settings.depth / 100);
  if (!settings.bassLock || hz === undefined) return gainToDb(maximumGain);
  const frequency = Math.tan(Math.PI * hz / sampleRate);
  const split = Math.tan(Math.PI * BASS_LOCK_HZ / sampleRate);
  const moving = frequency / Math.hypot(frequency, split);
  return gainToDb(1 + (maximumGain - 1) * moving);
}

export function crossover(sampleRate: number) {
  const k = Math.tan(Math.PI * BASS_LOCK_HZ / sampleRate);
  const low = k / (1 + k);
  const pole = (k - 1) / (k + 1);
  return { low: [low, low], high: [1 - low, pole - low], feedback: [1, pole] };
}

export function setParam(param: AudioParam, value: number, time: number) {
  param.cancelScheduledValues(time);
  param.setValueAtTime(value, time);
}

export function rampParam(param: AudioParam, value: number, context: BaseAudioContext, length = ORBIT_FADE) {
  const time = context.currentTime;
  if (context.state !== "running") {
    setParam(param, value, time);
    return;
  }
  param.cancelAndHoldAtTime(time);
  param.linearRampToValueAtTime(value, time + length);
}

const curve = (apply: (x: number) => number) => Float32Array.from({ length: 1025 }, (_, i) => apply(i / 512 - 1));
const PAN_LEFT = curve((x) => Math.sqrt(1 - x) - 1);
const PAN_RIGHT = curve((x) => Math.sqrt(1 + x) - 1);
const REAR = curve((x) => (x - 1) * REAR_SHELF_DB / 2);
const stereo: GainOptions = { channelCount: 2, channelCountMode: "explicit", channelInterpretation: "speakers" };

function shaper(context: BaseAudioContext, curve: Float32Array<ArrayBuffer>) {
  const node = context.createWaveShaper();
  node.curve = curve;
  return node;
}

type Clock = { startedAt: number; phase: number; time: number; rate: number };
type Controls = { pan: OscillatorNode; foreAft: OscillatorNode };

export class OrbitStage {
  readonly input: GainNode;
  readonly output: GainNode;
  private readonly panDepth: GainNode;
  private readonly rearDepth: GainNode;
  private readonly subtractLow: GainNode;
  private readonly centerLow: GainNode;
  private clock: Clock | undefined;
  private controls: Controls | undefined;
  private stopTimer?: ReturnType<typeof setTimeout>;
  private depth = 0;
  private bassLock = false;

  constructor(private readonly context: BaseAudioContext) {
    this.input = new GainNode(context, stereo);
    this.output = new GainNode(context, stereo);
    const split = context.createChannelSplitter(2);
    const merge = context.createChannelMerger(2);
    const left = context.createGain();
    const right = context.createGain();
    const { low, feedback } = crossover(context.sampleRate);
    const bass = context.createIIRFilter(low, feedback);
    const moving = new GainNode(context, stereo);
    this.subtractLow = new GainNode(context, { gain: 0 });
    const mono = new GainNode(context, { channelCount: 1, channelCountMode: "explicit", channelInterpretation: "speakers" });
    this.centerLow = new GainNode(context, { gain: 0 });
    const rear = new BiquadFilterNode(context, { type: "highshelf", frequency: 4200, gain: 0 });
    const panLeft = shaper(context, PAN_LEFT);
    const panRight = shaper(context, PAN_RIGHT);
    this.panDepth = new GainNode(context, { gain: 0 });
    this.rearDepth = new GainNode(context, { gain: 0 });

    // The moving signal is dry minus the exact low branch. At zero steering the two sum to unity.
    this.input.connect(moving);
    this.input.connect(bass);
    bass.connect(this.subtractLow).connect(moving);
    bass.connect(mono).connect(this.centerLow).connect(this.output);
    moving.connect(rear).connect(split);
    split.connect(left, 0).connect(merge, 0, 0);
    split.connect(right, 1).connect(merge, 0, 1);
    merge.connect(this.output);
    this.panDepth.connect(panLeft).connect(left.gain);
    this.panDepth.connect(panRight).connect(right.gain);
    this.rearDepth.connect(shaper(context, REAR)).connect(rear.gain);
  }

  phase(time = this.context.currentTime) {
    const clock = this.clock;
    return clock ? clock.phase + Math.max(0, time - clock.time) * clock.rate * TURN : 0;
  }

  private start(rate: number, phase: number) {
    const now = this.context.currentTime;
    const at = now + (this.context.state === "running" ? 128 / this.context.sampleRate : 0);
    const pan = new OscillatorNode(this.context, {
      frequency: rate,
      periodicWave: this.context.createPeriodicWave([0, Math.sin(phase)], [0, Math.cos(phase)], { disableNormalization: true }),
    });
    const foreAft = new OscillatorNode(this.context, {
      frequency: rate,
      periodicWave: this.context.createPeriodicWave([0, Math.cos(phase)], [0, -Math.sin(phase)], { disableNormalization: true }),
    });
    pan.connect(this.panDepth);
    foreAft.connect(this.rearDepth);
    pan.start(at);
    foreAft.start(at);
    this.clock = { startedAt: at, phase, time: at, rate };
    this.controls = { pan, foreAft };
  }

  private stop() {
    for (const oscillator of Object.values(this.controls ?? {})) {
      oscillator.stop();
      oscillator.disconnect();
    }
    this.controls = undefined;
    this.clock = undefined;
    this.stopTimer = undefined;
  }

  update(settings: OrbitSettings | undefined, initialPhase = 0) {
    const time = this.context.currentTime;
    const active = orbitIsActive(settings);
    const depth = active && settings ? settings.depth / 100 : 0;
    const locked = active && !!settings?.bassLock;
    if (active && settings) {
      clearTimeout(this.stopTimer);
      this.stopTimer = undefined;
      const rate = orbitRate(settings);
      if (!this.controls) this.start(rate, initialPhase);
      else if (this.clock && this.clock.rate !== rate) {
        const at = Math.max(time, this.clock.startedAt);
        const phase = this.phase(at);
        this.controls.pan.frequency.setValueAtTime(rate, at);
        this.controls.foreAft.frequency.setValueAtTime(rate, at);
        this.clock = { ...this.clock, time: at, phase, rate };
      }
    }
    if (this.depth !== depth) {
      this.depth = depth;
      rampParam(this.panDepth.gain, depth * MAX_PAN, this.context);
      rampParam(this.rearDepth.gain, depth, this.context);
    }
    if (this.bassLock !== locked) {
      this.bassLock = locked;
      rampParam(this.subtractLow.gain, locked ? -1 : 0, this.context);
      rampParam(this.centerLow.gain, locked ? 1 : 0, this.context);
    }
    if (!active && this.controls && this.stopTimer === undefined) {
      if (this.context.state !== "running") this.stop();
      else {
        const end = time + ORBIT_FADE;
        const finish = () => {
          if (this.context.state === "running" && this.context.currentTime < end) {
            this.stopTimer = setTimeout(finish, Math.max(5, (end - this.context.currentTime) * 1000));
          } else this.stop();
        };
        this.stopTimer = setTimeout(finish, ORBIT_FADE * 1000 + 5);
      }
    }
  }

}
