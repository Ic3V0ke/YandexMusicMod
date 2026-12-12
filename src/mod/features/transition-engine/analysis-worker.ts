import { FeatureExtractor, INTRO_WINDOW, RHYTHM_WINDOW, summarize, type Analysis, type Frame } from "./analysis";

export type PcmRequest = { type: "pcm"; token: number; at: number; rate: number; duration: number; pcm: Float32Array<ArrayBuffer> };
export type AnalysisRequest = { type: "frames"; token: number; frames: Frame[]; intro: Frame[]; duration: number };
export type Request = PcmRequest | AnalysisRequest | { type: "forget"; token: number };
export type AnalysisResult = { token: number; analysis: Analysis; ms: number; pcmSeconds: number; signalSeconds: number };

const SIZE = 2048;
const HALF = SIZE / 2;
const WINDOW = Float32Array.from({ length: SIZE }, (_, index) => .5 - .5 * Math.cos(2 * Math.PI * index / SIZE));
const COS = Float32Array.from({ length: HALF }, (_, index) => Math.cos(2 * Math.PI * index / SIZE));
const SIN = Float32Array.from({ length: HALF }, (_, index) => -Math.sin(2 * Math.PI * index / SIZE));
const REVERSED = Uint16Array.from({ length: SIZE }, (_, index) => {
  let value = 0;
  for (let bit = 0; bit < 11; bit++) value = (value << 1) | ((index >> bit) & 1);
  return value;
});

class AnalysisStream {
  private readonly samples = new Float32Array(SIZE);
  private readonly re = new Float32Array(SIZE);
  private readonly im = new Float32Array(SIZE);
  private readonly spectrum = new Float32Array(HALF);
  private readonly intro: Frame[] = [];
  private readonly frames: Frame[] = [];
  private extractor = new FeatureExtractor();
  private writeIndex = 0;
  private frameIndex = 0;
  private last = -Infinity;
  private submitted = -Infinity;
  private pcmSeconds = 0;
  private signalSeconds = 0;
  private priorRms = 0;
  private priorSlice = 0;
  private lowpass = 0;
  private transientHistory = 0;
  private lastAttack = -Infinity;

  // Locate the attack inside a 40-ms block instead of treating its end as
  // the beat. Two bands discriminate drum attacks from a slowly rising vowel.
  private attack(pcm: Float32Array<ArrayBuffer>, rate: number, at: number) {
    const hop = Math.max(12, Math.round(rate * .005));
    const smoothing = 1 - Math.exp(-2 * Math.PI * 135 / rate);
    let winner: number | undefined, strongest = 0;
    for (let i = 0; i + hop <= pcm.length; i += hop) {
      let lowPower = 0;
      for (let j = i; j < i + hop; j++) {
        const sample = pcm[j]!;
        this.lowpass += smoothing * (sample - this.lowpass);
        lowPower += this.lowpass ** 2;

      }
      const envelope = Math.sqrt(lowPower / hop);
      const floor = Math.max(.002, this.transientHistory * .6);
      const change = Math.log((envelope + floor) / (this.priorSlice + floor));
      const time = at - (pcm.length - i - hop * .5) / rate;
      if (change > Math.max(.39, strongest) && envelope > Math.max(.01, this.transientHistory * 1.65) && time - this.lastAttack > .076) {
        strongest = change;
        winner = time;
      }
      this.priorSlice = this.priorSlice * .35 + envelope * .65;
      this.transientHistory = this.transientHistory * .965 + envelope * .035;
    }
    if (winner === undefined) return;
    this.lastAttack = winner;
    return { attackAt: Math.max(0, winner), attackStrength: strongest };
  }

  read(message: PcmRequest): AnalysisResult | undefined {
    const { pcm, rate, at, duration, token } = message;
    if (at <= this.last && at > this.last - .18) return;
    if (at < this.last || at - this.last > .6) {
      this.samples.fill(0);
      this.frames.length = 0;
      this.frameIndex = 0;
      this.submitted = at;
      this.extractor = new FeatureExtractor();
      this.priorRms = this.priorSlice = this.lowpass = this.transientHistory = 0;
      this.lastAttack = -Infinity;
    }
    this.last = at;
    this.pcmSeconds += pcm.length / rate;
    for (const sample of pcm) {
      this.samples[this.writeIndex] = sample;
      this.writeIndex = (this.writeIndex + 1) % SIZE;
    }
    this.fft();
    const frame = this.extractor.read(at, this.spectrum, pcm, rate / SIZE);
    Object.assign(frame, this.attack(pcm, rate, at));
    if (frame.rms > .0008) this.signalSeconds += pcm.length / rate;
    frame.onset += Math.min(1.7, Math.max(0, Math.log((frame.rms + .003) / (this.priorRms + .003)))) * .75;
    this.priorRms = frame.rms;
    this.frames[this.frameIndex] = frame;
    this.frameIndex = (this.frameIndex + 1) % RHYTHM_WINDOW;
    if (at <= 16 && this.intro.length < INTRO_WINDOW && at > (this.intro.at(-1)?.at ?? -1)) this.intro.push(frame);
    const analysisInterval = this.frames.length < 90 ? 1.8 : this.frames.length < 460 ? 2.4 : 4.5;
    if (at - this.submitted < analysisInterval && !(duration - at < 4 && duration - this.submitted > 5)) return;
    this.submitted = at;
    const frames = this.frames.length === RHYTHM_WINDOW
      ? [...this.frames.slice(this.frameIndex), ...this.frames.slice(0, this.frameIndex)] : this.frames;
    const before = performance.now();
    const analysis = summarize(frames, this.intro, duration);
    return { token, analysis, ms: performance.now() - before, pcmSeconds: this.pcmSeconds, signalSeconds: this.signalSeconds };
  }

  private fft() {
    this.im.fill(0);
    for (let index = 0; index < SIZE; index++) this.re[REVERSED[index]!] = this.samples[(this.writeIndex + index) % SIZE]! * WINDOW[index]!;
    for (let size = 2; size <= SIZE; size *= 2) {
      const half = size / 2, step = SIZE / size;
      for (let first = 0; first < SIZE; first += size) {
        for (let index = 0; index < half; index++) {
          const a = first + index, b = a + half, angle = index * step;
          const x = this.re[b]! * COS[angle]! - this.im[b]! * SIN[angle]!;
          const y = this.re[b]! * SIN[angle]! + this.im[b]! * COS[angle]!;
          this.re[b] = this.re[a]! - x;
          this.im[b] = this.im[a]! - y;
          this.re[a] = this.re[a]! + x;
          this.im[a] = this.im[a]! + y;
        }
      }
    }
    for (let index = 0; index < HALF; index++) {
      this.spectrum[index] = 20 * Math.log10(Math.max(1e-8, Math.hypot(this.re[index]!, this.im[index]!) / SIZE));
    }
  }
}

const streams = new Map<number, AnalysisStream>();

self.addEventListener("message", (event: MessageEvent<Request>) => {
  const data = event.data;
  if (data.type === "forget") { streams.delete(data.token); return; }
  if (data.type === "frames") {
    const started = performance.now();
    const analysis = summarize(data.frames, data.intro, data.duration);
    self.postMessage({ token: data.token, analysis, ms: performance.now() - started, pcmSeconds: data.frames.length * .04,
      signalSeconds: data.frames.filter(frame => frame.rms > .0008).length * .04 } satisfies AnalysisResult);
    return;
  }
  let stream = streams.get(data.token);
  if (!stream) { stream = new AnalysisStream(); streams.set(data.token, stream); }
  const result = stream.read(data);
  if (result) self.postMessage(result);
});
