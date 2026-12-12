import AnalysisWorker from "./analysis-worker?worker&inline";
import processor from "./pcm-worklet.js?raw";
import { FeatureExtractor, INTRO_WINDOW, RHYTHM_WINDOW, type Analysis, type Frame } from "./analysis";
import type { AnalysisResult, PcmRequest, Request } from "./analysis-worker";
import type { Deck } from "./mix";

type Track = { id: string; duration: number };
type Packet = { pcm: Float32Array<ArrayBuffer>; rate: number; clock: number };
type CacheEntry = { analysis: Analysis; pcmSeconds: number; signalSeconds: number };
const MAX_TRACKS = 72;

export type AnalysisStatus = {
  state: "off" | "queued" | "waiting" | "collecting" | "analysed" | "silent" | "unavailable";
  pcmSeconds: number;
  signalSeconds: number;
  cached: boolean;
  backend?: "worklet" | "analyser";
};

type FallbackTap = {
  node: AnalyserNode;
  waveform: Float32Array<ArrayBuffer>;
  spectrum: Float32Array<ArrayBuffer>;
  extractor: FeatureExtractor;
  frames: Frame[];
  intro: Frame[];
  last: number;
  wall: number;
  submitted: number;
};
type Stream = {
  token: number;
  deck: Deck;
  track: Track;
  input: AudioNode;
  worklet?: AudioWorkletNode;
  fallback?: FallbackTap;
  sink?: GainNode;
  connectedAt?: number;
  evidenceOnly?: boolean;
  lastPacket?: number;
  anchor?: { media: number; clock: number; rate: number };
  watchdog?: ReturnType<typeof setTimeout>;
};

function installProcessor(context: AudioContext) {
  const url = URL.createObjectURL(new Blob([processor], { type: "application/javascript" }));
  return context.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
}

function hasCachedAnalysis(value: unknown): value is CacheEntry {
  if (!value || typeof value !== "object") return false;
  const entry = value as Partial<CacheEntry>;
  const analysis = entry.analysis;
  if (!analysis || !Number.isFinite(entry.pcmSeconds) || !Number.isFinite(entry.signalSeconds) ||
      !Number.isFinite(analysis.sampledSeconds) || !Array.isArray(analysis.quiet) || !Array.isArray(analysis.drops) ||
      analysis.quiet.length > 36 || analysis.drops.length > 20) return false;
  if (analysis.grid && ![analysis.grid.bpm, analysis.grid.period, analysis.grid.beat, analysis.grid.downbeat,
    analysis.grid.confidence, analysis.grid.barConfidence].every(Number.isFinite)) return false;
  return !analysis.key || Number.isFinite(analysis.key.tonic) && Number.isFinite(analysis.key.confidence) &&
    (analysis.key.mode === "minor" || analysis.key.mode === "major");
}

export class LiveAnalysis {
  private readonly cache = new Map<string, CacheEntry>();
  private readonly captures = new Map<Deck, Stream>();
  private readonly modules = new WeakMap<AudioContext, Promise<void>>();
  private worker?: Worker;
  private workerFailed = false;
  private serial = 0;
  private lastClock = 0;
  private evidenceUntil = 0;
  private readonly beatEvents: Array<{ track: string; wallMs: number; score: number }> = [];
  private attackTaps = new WeakMap<Deck, { low: number; mean: number; previous: number; last: number }>();
  startEvidence = () => {
    this.beatEvents.length = 0;
    this.attackTaps = new WeakMap();
    this.evidenceUntil = performance.now() + 55_000;
  };
  measuring = () => performance.now() < this.evidenceUntil;
  evidence = () => this.beatEvents.slice();

  // Diagnostic only: measure actual pre-mix PCM attacks in each output clock,
  // not the planned tempo or the synthetic gain envelope.
  private measurePacket(stream: Stream, data: Packet) {
    if (!this.measuring()) return;
    const context = stream.deck.context;
    const stamp = context.getOutputTimestamp();
    const frameWall = Number.isFinite(stamp.contextTime) && (stamp.performanceTime ?? 0) > 0
      ? stamp.performanceTime! + (data.clock - stamp.contextTime!) * 1000
      : performance.now() + (data.clock - context.currentTime) * 1000;
    let tap = this.attackTaps.get(stream.deck);
    if (!tap) { tap = { low: 0, mean: 0, previous: 0, last: 0 }; this.attackTaps.set(stream.deck, tap); }
    const hop = Math.round(data.rate * .005), pole = 1 - Math.exp(-2 * Math.PI * 130 / data.rate);
    for (let at = 0; hop > 0 && at + hop <= data.pcm.length; at += hop) {
      let bass = 0;
      for (let i = at; i < at + hop; i++) {
        tap.low += pole * (data.pcm[i]! - tap.low);
        bass += tap.low ** 2;
      }
      const power = Math.sqrt(bass / hop);
      const time = frameWall - (data.pcm.length - at - hop * .5) / data.rate * 1000;
      const floor = Math.max(.002, tap.mean * .6);
      const rise = Math.log((power + floor) / (tap.previous + floor));
      if (rise > .39 && power > Math.max(.01, tap.mean * 1.65) && time - tap.last > 76) {
        this.beatEvents.push({ track: stream.track.id, wallMs: time, score: rise });
        tap.last = time;
      }
      tap.mean = tap.mean * .965 + power * .035;
      tap.previous = tap.previous * .35 + power * .65;
    }
    if (this.beatEvents.length > 2000) this.beatEvents.splice(0, 1000);
  }

  constructor(
    private readonly onChange: (analysisMs?: number) => void,
    private readonly onClock: () => void,
    private readonly onCacheChange: () => void,
  ) {}

  get branches() { return this.captures.size; }
  get(id: string) { return this.cache.get(id)?.analysis ?? null; }
  serialize = () => [...this.cache.entries()].filter(([, entry]) =>
    entry.signalSeconds >= 12 && ((entry.analysis.grid?.confidence ?? 0) >= .61 || (entry.analysis.key?.confidence ?? 0) >= .60));

  restore(stored: unknown) {
    if (!Array.isArray(stored)) return;
    for (const pair of stored.slice(-MAX_TRACKS)) {
      if (Array.isArray(pair) && typeof pair[0] === "string" && hasCachedAnalysis(pair[1]) && !this.cache.has(pair[0])) {
        this.cache.set(pair[0], pair[1]);
      }
    }
    this.onChange();
  }

  status(track: Track | null, enabled: boolean, current: boolean): AnalysisStatus {
    const stream = track && [...this.captures.values()].find(capture => capture.track.id === track.id);
    const entry = track ? this.cache.get(track.id) : undefined;
    const backend = stream?.worklet ? "worklet" : stream?.fallback ? "analyser" : undefined;
    const state = this.workerFailed && enabled && current ? "unavailable" :
      entry?.analysis.grid || entry?.analysis.key ? "analysed" :
      !enabled ? "off" :
      entry && entry.pcmSeconds >= 5 && entry.signalSeconds < .2 ? "silent" :
      stream && backend ? "collecting" : !current && track ? "queued" : "waiting";
    return { state, backend, pcmSeconds: entry?.pcmSeconds ?? 0, signalSeconds: entry?.signalSeconds ?? 0,
      cached: !stream && !!entry };
  }

  private ensureWorker() {
    if (this.workerFailed) return null;
    try {
      if (!this.worker) {
        this.worker = new AnalysisWorker();
        this.worker.onmessage = ({ data }: MessageEvent<AnalysisResult>) => this.receive(data);
        this.worker.onerror = () => {
          this.workerFailed = true;
          this.stop();
          this.onChange();
        };
      }
      return this.worker;
    } catch {
      this.workerFailed = true;
      this.onChange();
      return null;
    }
  }

  private send(request: Request, transfer?: Transferable[]) {
    this.ensureWorker()?.postMessage(request, transfer ?? []);
  }

  private receive(result: AnalysisResult) {
    const capture = [...this.captures.values()].find(({ token }) => token === result.token);
    if (!capture) return;
    const id = capture.track.id, prior = this.cache.get(id), next = result.analysis;
    const analysis = prior ? {
      ...next,
      grid: next.grid && next.grid.confidence >= (prior.analysis.grid?.confidence ?? 0) * .93 ? next.grid : prior.analysis.grid,
      key: next.key && next.key.confidence >= (prior.analysis.key?.confidence ?? 0) * .93 ? next.key : prior.analysis.key,
      intro: next.intro ?? prior.analysis.intro, outro: next.outro ?? prior.analysis.outro,
      entry: next.entry ?? prior.analysis.entry,
      variableTempo: next.variableTempo === true || prior.analysis.variableTempo === true,
      phraseEdges: [...(next.phraseEdges ?? []), ...(prior.analysis.phraseEdges ?? []).filter(({ at }) =>
        !next.phraseEdges?.some(edge => Math.abs(edge.at - at) < .6))].slice(0, 8),
      drops: [...next.drops, ...prior.analysis.drops.filter(({ at }) => !next.drops.some((drop) => Math.abs(drop.at - at) < .6))].slice(0, 20),
      quiet: [...next.quiet, ...prior.analysis.quiet.filter((at) => !next.quiet.some((time) => Math.abs(time - at) < .6))].slice(0, 36),
    } : next;
    this.cache.delete(id);
    this.cache.set(id, { analysis, pcmSeconds: Math.max(result.pcmSeconds, prior?.pcmSeconds ?? 0),
      signalSeconds: Math.max(result.signalSeconds, prior?.signalSeconds ?? 0) });
    if (this.cache.size > MAX_TRACKS) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    this.onChange(result.ms);
    if (result.signalSeconds >= 7) this.onCacheChange();
  }

  sample(deck: Deck, track: Track, evidenceOnly = false) {
    if (this.workerFailed || deck.context.state !== "running" || deck.audioElement.paused) return;
    let stream = this.captures.get(deck);
    if (stream?.track.id !== track.id) {
      if (stream) this.release(stream);
      stream = { token: ++this.serial, deck, track,
        input: deck.sourceNode ?? (deck.config.useGain ? deck.gainNode : deck.analyserNode) };
      this.captures.set(deck, stream);
      this.onChange();
      void this.connect(stream);
    }
    stream.evidenceOnly = evidenceOnly;
    // Recover even if a worklet stops after its first packet.
    if (stream.worklet && performance.now() - (stream.lastPacket ?? stream.connectedAt ?? performance.now()) > 2700) {
      this.connectFallback(stream);
    }
    if (stream.fallback && !evidenceOnly) this.readFallback(stream, stream.fallback);
  }

  keep(...decks: (Deck | undefined)[]) {
    for (const stream of this.captures.values()) if (!decks.includes(stream.deck)) this.release(stream);
  }

  private async connect(stream: Stream) {
    const { deck } = stream;
    try {
      let installed = this.modules.get(deck.context);
      if (!installed) {
        installed = installProcessor(deck.context);
        this.modules.set(deck.context, installed);
      }
      await installed;
      if (this.captures.get(deck) !== stream) return;
      const node = new AudioWorkletNode(deck.context, "yavibe-transition-pcm", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
      stream.worklet = node;
      stream.connectedAt = performance.now();
      const sink = new GainNode(deck.context, { gain: 0 });
      stream.sink = sink;
      node.connect(sink);
      sink.connect(deck.context.destination);
      node.port.onmessage = ({ data }: MessageEvent<Packet>) => {
        if (this.captures.get(deck) !== stream || deck.audioElement.paused || deck.audioElement.seeking ||
            !(data.pcm instanceof Float32Array) || !data.pcm.length || !(data.rate > 0) || !Number.isFinite(data.clock)) return;
        const now = performance.now(), lag = deck.context.currentTime - data.clock;
        if (!Number.isFinite(lag) || lag > .8) return;
        const element = deck.audioElement, clock = deck.context.currentTime;
        if (!stream.anchor || stream.anchor.rate !== element.playbackRate ||
            Math.abs(stream.anchor.media + (clock - stream.anchor.clock) * stream.anchor.rate - element.currentTime) > .42) {
          stream.anchor = { media: element.currentTime, clock, rate: element.playbackRate };
        }
        const at = Math.max(0, stream.anchor.media + (data.clock - stream.anchor.clock) * stream.anchor.rate);
        stream.lastPacket = now;
          this.measurePacket(stream, data);
          if (!stream.evidenceOnly) {
            this.send({ type: "pcm", token: stream.token, at, duration: stream.track.duration, rate: data.rate, pcm: data.pcm },
              [data.pcm.buffer]);
          }
        if (now - this.lastClock > 30) {
          this.lastClock = now;
          this.onClock();
        }
      };
      node.onprocessorerror = () => this.connectFallback(stream);
      stream.input.connect(node);
      stream.watchdog = setTimeout(() => {
        if (stream.lastPacket === undefined && !deck.audioElement.paused) this.connectFallback(stream);
      }, 2700);
      this.onChange();
    } catch {
      this.connectFallback(stream);
    }
  }

  private connectFallback(stream: Stream) {
    if (this.captures.get(stream.deck) !== stream || stream.fallback) return;
    this.disconnectWorklet(stream);
    const node = new AnalyserNode(stream.deck.context, { fftSize: 8192, smoothingTimeConstant: 0 });
    const sink = new GainNode(stream.deck.context, { gain: 0 });
    stream.sink = sink;
    node.connect(sink);
    sink.connect(stream.deck.context.destination);
    stream.input.connect(node);
    stream.fallback = { node, waveform: new Float32Array(2048), spectrum: new Float32Array(node.frequencyBinCount),
      extractor: new FeatureExtractor(), frames: [], intro: [], last: -1, wall: 0, submitted: 0 };
    this.onChange();
  }

  private readFallback(stream: Stream, tap: FallbackTap) {
    const element = stream.deck.audioElement, at = element.currentTime, wall = performance.now();
    if (at < tap.last - .04 || tap.last > 0 && Math.abs(at - tap.last - (wall - tap.wall) / 1000 * element.playbackRate) > .45) {
      tap.frames = [];
      tap.extractor = new FeatureExtractor();
      tap.last = -1;
    }
    if (at - tap.last < .029) return;
    tap.node.getFloatFrequencyData(tap.spectrum);
    tap.node.getFloatTimeDomainData(tap.waveform);
    const frame = tap.extractor.read(at, tap.spectrum, tap.waveform, stream.deck.context.sampleRate / tap.node.fftSize);
    tap.frames.push(frame);
    if (tap.frames.length > RHYTHM_WINDOW) tap.frames.shift();
    if (at <= 16 && tap.intro.length < INTRO_WINDOW && at > (tap.intro.at(-1)?.at ?? -1)) tap.intro.push(frame);
    tap.last = at;
    tap.wall = wall;
    if (tap.frames.length >= 16 && wall - tap.submitted > 4200) {
      tap.submitted = wall;
      this.send({ type: "frames", token: stream.token, frames: tap.frames.filter(({ at: time }) => time >= at - 39),
        intro: tap.intro, duration: stream.track.duration });
    }
  }

  private disconnectWorklet(stream: Stream) {
    const node = stream.worklet;
    clearTimeout(stream.watchdog);
    stream.sink?.disconnect();
    stream.sink = undefined;
    if (!node) return;
    stream.worklet = undefined;
    node.port.onmessage = null;
    node.port.close();
    try { stream.input.disconnect(node); } catch { /* The native graph can close first. */ }
    node.disconnect();
  }

  private release(stream: Stream) {
    this.captures.delete(stream.deck);
    this.disconnectWorklet(stream);
    if (stream.fallback) {
      try { stream.input.disconnect(stream.fallback.node); } catch { /* Native graph closed. */ }
      stream.fallback.node.disconnect();
    }
    this.worker?.postMessage({ type: "forget", token: stream.token } satisfies Request);
    this.onChange();
  }

  stop() {
    this.keep();
    this.worker?.terminate();
    this.worker = undefined;
  }
}
