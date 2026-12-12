import { deckDelay, mixFrame, type Plan } from "./plan";

export type Deck = {
  audioElement: HTMLMediaElement;
  context: AudioContext;
  gainNode: GainNode;
  sourceNode?: AudioNode;
  analyserNode: AnalyserNode;
  config: { useGain: boolean; useAnalyser: boolean };
};

const STEPS = 129;

function automate(param: AudioParam, values: Float32Array<ArrayBuffer>, start: number, duration: number, lead: number) {
  param.cancelScheduledValues(0);
  param.setValueAtTime(values[0]!, start - lead);
  param.setValueCurveAtTime(values, start, duration);
  param.setValueAtTime(values.at(-1)!, start + duration);
}

function impulse(context: BaseAudioContext) {
  const buffer = context.createBuffer(2, Math.ceil(context.sampleRate * 1.55), context.sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    let seed = 140918 + channel * 15379, sum = 0, prior = 0;
    for (let i = 0; i < data.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const current = seed / 0x80000000 - 1;
      const time = i / context.sampleRate;
      prior += .34 * (current - prior);
      data[i] = prior * Math.min(1, time / .027) * (1 - i / data.length) ** 4;
      sum += Math.abs(data[i]!);
    }
    for (let i = 0; i < data.length; i++) data[i] = data[i]! * .15 / Math.max(1, sum);
    // Give the diffuse tail audible early reflections within the same unit-sum bound.
    const taps = [[.025, .24], [.046, .17], [.071, -.13], [.115, .09], [.176, .075], [.262, .05], [.394, -.035], [.57, .025]] as const;
    for (const [seconds, level] of taps) {
      const index = Math.round((seconds + channel * .009) * context.sampleRate);
      data[index] = data[index]! + level;
    }
  }
  return buffer;
}

const reflections = new WeakMap<BaseAudioContext, AudioBuffer>();

type MixGraph = Pick<Deck, "gainNode" | "analyserNode"> & { context: BaseAudioContext };

export class DeckMix {
  private readonly gain: GainNode;
  private readonly filter?: BiquadFilterNode;
  private readonly send?: GainNode;
  private readonly nodes: AudioNode[];
  private disposed = false;

  constructor(private readonly deck: MixGraph, incoming: boolean, plan: Plan) {
    const { context, gainNode, analyserNode } = deck;
    this.gain = new GainNode(context, { gain: incoming ? 0 : 1 });
    this.nodes = [this.gain];
    if (plan.mode === "bass" || plan.mode === "dj" && plan.djProfile || plan.strategy === "phrase") {
      const depth = plan.strategy === "phrase" ? plan.bassCut * .62 : plan.bassCut;
      this.filter = new BiquadFilterNode(context, { type: "lowshelf", frequency: 165, gain: incoming ? -depth : 0 });
      this.filter.connect(this.gain);
      this.nodes.push(this.filter);
    }
    if (!incoming && plan.mode === "reverb") {
      this.send = new GainNode(context, { gain: 0 });
      const wet = new ConvolverNode(context, { disableNormalization: true });
      const response = reflections.get(context) ?? impulse(context);
      reflections.set(context, response);
      wet.buffer = response;
      this.send.connect(wet);
      wet.connect(analyserNode);
      this.nodes.push(this.send, wet);
    }
    try {
      this.gain.connect(analyserNode);
      gainNode.connect(this.filter ?? this.gain);
      if (this.send) gainNode.connect(this.send);
      gainNode.disconnect(analyserNode);
    } catch (error) {
      this.detachInputs();
      this.nodes.forEach((node) => node.disconnect());
      throw error;
    }
  }

  schedule(plan: Plan, incoming: boolean) {
    const lead = .024, start = this.deck.context.currentTime + lead;
    const curve = new Float32Array(STEPS), bass = new Float32Array(STEPS), reverb = new Float32Array(STEPS);
    for (let index = 0; index < STEPS; index++) {
      const frame = mixFrame(plan, index / (STEPS - 1));
      curve[index] = incoming ? frame.in : frame.out;
      bass[index] = incoming ? frame.inBass : frame.outBass;
      reverb[index] = frame.send;
    }
    automate(this.gain.gain, curve, start, plan.duration, lead);
    if (this.filter) automate(this.filter.gain, bass, start, plan.duration, lead);
    if (this.send) automate(this.send.gain, reverb, start, plan.duration, lead);
    return start + plan.duration;
  }

  private detachInputs() {
    const { gainNode } = this.deck;
    for (const target of [this.filter ?? this.gain, this.send]) {
      if (!target) continue;
      try { gainNode.disconnect(target); } catch { /* The native graph can close first. */ }
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (this.deck.context.state !== "closed") this.deck.gainNode.connect(this.deck.analyserNode);
    this.detachInputs();
    this.nodes.forEach((node) => node.disconnect());
  }
}

export function usableDeck(deck: Deck | undefined): deck is Deck {
  return !!deck && deck.config.useGain && deck.config.useAnalyser && deck.context.state === "running";
}

type MeterTap = { source: AudioNode; node: AnalyserNode; waveform: Float32Array<ArrayBuffer>; spectrum: Float32Array<ArrayBuffer> };

function meterTap(source: AudioNode, context: AudioContext): MeterTap {
  const node = new AnalyserNode(context, { fftSize: 2048, smoothingTimeConstant: 0 });
  source.connect(node);
  return { source, node, waveform: new Float32Array(node.fftSize), spectrum: new Float32Array(node.frequencyBinCount) };
}

function readMeter(tap: MeterTap) {
  tap.node.getFloatTimeDomainData(tap.waveform);
  tap.node.getFloatFrequencyData(tap.spectrum);
  let power = 0, bass = 0;
  for (const sample of tap.waveform) power += sample * sample;
  const hz = tap.node.context.sampleRate / tap.node.fftSize;
  for (let bin = 1; bin * hz < 165 && bin < tap.spectrum.length; bin++) {
    bass += Math.pow(10, tap.spectrum[bin]! / 10);
  }
  return { rms: Math.sqrt(power / tap.waveform.length), bass: Math.sqrt(bass) };
}

/** Passive digital measurements. No meters remain attached after the caller stops sampling. */
export class Monitor {
  private readonly taps = new Map<Deck, { before: MeterTap; after: MeterTap }>();
  private timeout?: ReturnType<typeof setTimeout>;

  read(decks: readonly Deck[]) {
    clearTimeout(this.timeout);
    this.timeout = setTimeout(() => this.dispose(), 2400);
    return decks.map((deck, index) => {
      let taps = this.taps.get(deck);
      if (!taps && usableDeck(deck)) {
        taps = { before: meterTap(deck.gainNode, deck.context), after: meterTap(deck.analyserNode, deck.context) };
        this.taps.set(deck, taps);
      }
      const media = deck.audioElement;
      return { index, paused: media.paused, position: media.currentTime, duration: media.duration,
        ready: media.readyState, rate: media.playbackRate, context: deck.context.state,
        before: taps ? readMeter(taps.before) : null, after: taps ? readMeter(taps.after) : null };
    });
  }

  dispose() {
    clearTimeout(this.timeout);
    for (const { before, after } of this.taps.values()) {
      for (const tap of [before, after]) {
        try { tap.source.disconnect(tap.node); } catch { /* The owning native context ended. */ }
        tap.node.disconnect();
      }
    }
    this.taps.clear();
  }
}

const tempoReturns = new WeakMap<HTMLMediaElement, () => void>();

export class AudioMix {
  static cancelTempoReturn(element: HTMLMediaElement) {
    tempoReturns.get(element)?.();
  }
  private readonly outgoing: DeckMix;
  private readonly incoming: DeckMix;
  private clock?: { rate: number; pitch: boolean; expected: number };
  private outgoingClock?: { rate: number; pitch: boolean; expected: number };
  private returnRate?: number;
  private rateReturnStarted?: number;
  private nominalRate?: number;
  private rateReturnFrom?: number;
  private syncPlan?: Plan;
  private nextCorrection = 0;
  phaseError?: number;
  private end?: { out: number; in: number };
  private release?: ReturnType<typeof setTimeout>;
  private disposeTimer?: ReturnType<typeof setTimeout>;
  private disposed = false;

  constructor(private readonly from: Deck, private readonly to: Deck, plan: Plan) {
    this.outgoing = new DeckMix(from, false, plan);
    try {
      this.incoming = new DeckMix(to, true, plan);
    } catch (error) {
      this.outgoing.dispose();
      throw error;
    }
  }

  start(plan: Plan) {
    this.end = { out: this.outgoing.schedule(plan, false), in: this.incoming.schedule(plan, true) };
    if (plan.mode !== "dj" || !plan.djProfile && Math.abs(plan.rate - 1) < .001) return;
    const element = this.to.audioElement;
    this.clock = { rate: element.playbackRate, pitch: element.preservesPitch, expected: element.playbackRate };
    if (Math.abs(this.clock.rate - 1) > .005) {
      this.clock = undefined;
      return;
    }
    element.preservesPitch = plan.pitch;
    this.writeRate(plan.rate);
    const outgoing = this.from.audioElement;
    if (plan.outRate !== undefined && Math.abs(plan.outRate - 1) >= .001 && Math.abs(outgoing.playbackRate - 1) < .005) {
      this.outgoingClock = { rate: outgoing.playbackRate, pitch: outgoing.preservesPitch, expected: plan.outRate };
      outgoing.preservesPitch = plan.pitch;
      outgoing.playbackRate = plan.outRate;
    }
    this.nominalRate = plan.rate;
    this.syncPlan = plan.djProfile ? plan : undefined;
    this.returnRate = this.to.context.currentTime + (plan.duration + .024) * plan.releaseAt;
  }

  private writeRate(value: number) {
    if (!this.clock) return;
    this.to.audioElement.playbackRate = value;
    this.clock.expected = value;
  }

  tick() {
    if (!this.end) return false;
    const time = this.to.context.currentTime;
    if (this.syncPlan && this.clock && this.nominalRate && time >= this.nextCorrection) {
      this.nextCorrection = time + .125;
      const plan = this.syncPlan;
      const elapsedError = deckDelay(plan, this.from.audioElement.currentTime, this.to.audioElement.currentTime);
      const phase = elapsedError - Math.round(elapsedError / plan.tempoOffset) * plan.tempoOffset;
      this.phaseError = phase;
      if (time < this.end.in - .08 && Math.abs(this.to.audioElement.playbackRate - this.clock.expected) < .001) {
        // Keep beat correction subtle and slew-limited; never fight a user effect.
        const correction = Math.max(-.006, Math.min(.006, phase * .16));
        const expected = this.clock.expected;
        const target = this.nominalRate * (1 + correction);
        this.writeRate(expected + Math.max(-.0012, Math.min(.0012, target - expected)));
      }
    } else if (this.clock && !this.syncPlan && this.returnRate !== undefined && time > this.returnRate) {
      const duration = this.end.in - this.returnRate;
      const phase = Math.max(0, Math.min(1, (this.end.in - time) / duration));
      const current = this.clock.expected, target = this.clock.rate;
      const fraction = Math.min(1, .05 / Math.max(.05, duration * phase));
      this.writeRate(current + (target - current) * fraction);
    }
    return this.from.context.currentTime >= this.end.out && time >= this.end.in;
  }

  private restoreRate() {
    const clock = this.clock;
    this.clock = undefined;
    if (!clock) return;
    const element = this.to.audioElement;
    if (Math.abs(element.playbackRate - clock.expected) < .001) {
      element.playbackRate = clock.rate;
      element.preservesPitch = clock.pitch;
    }
  }

  private restoreOutgoing() {
    const clock = this.outgoingClock;
    this.outgoingClock = undefined;
    const element = this.from.audioElement;
    if (clock && Math.abs(element.playbackRate - clock.expected) < .001) {
      element.playbackRate = clock.rate;
      element.preservesPitch = clock.pitch;
    }
  }

  cancel() {
    this.restoreRate();
    this.restoreOutgoing();
    this.dispose();
  }

  finish(reverbTail: boolean, stopOutgoing: () => Promise<unknown> | void, complete: () => void) {
    this.incoming.dispose();
    const finish = () => {
      if (this.disposed) return;
      this.dispose();
      try { this.fadeRateBack(); }
      catch { this.restoreRate(); }
      finally { complete(); }
    };
    const stop = () => {
      let stopped: unknown;
      try { stopped = stopOutgoing(); }
      catch { /* The mix is already finished, even if the native deck has retired. */ }
      this.restoreOutgoing();
      this.disposeTimer = setTimeout(finish, 300);
      void Promise.resolve(stopped).then(finish, finish);
    };
    if (reverbTail) this.release = setTimeout(stop, 950);
    else stop();
  }

  private fadeRateBack() {
    if (!this.syncPlan || !this.clock) { this.restoreRate(); return; }
    AudioMix.cancelTempoReturn(this.to.audioElement);
    this.rateReturnFrom = this.clock.expected;
    this.rateReturnStarted = performance.now();
    const element = this.to.audioElement;
    const end = () => {
      if (tempoReturns.get(element) !== end) return;
      tempoReturns.delete(element);
      this.restoreRate();
    };
    tempoReturns.set(element, end);
    const draw = () => {
      if (tempoReturns.get(element) !== end) return;
      const clock = this.clock;
      if (!clock || element.paused || element.seeking || Math.abs(element.playbackRate - clock.expected) >= .001) {
        end();
        return;
      }
      const t = Math.min(1, (performance.now() - this.rateReturnStarted!) / 1500);
      this.writeRate(this.rateReturnFrom! + (clock.rate - this.rateReturnFrom!) * t * t * (3 - 2 * t));
      if (t < 1) setTimeout(draw, 45);
      else end();
    };
    draw();
  }

  private dispose() {
    if (this.disposed) return;
    this.disposed = true;
    clearTimeout(this.release);
    clearTimeout(this.disposeTimer);
    this.outgoing.dispose();
    this.incoming.dispose();
  }
}
