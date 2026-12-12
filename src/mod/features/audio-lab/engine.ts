import { BAND_HZ, FLAT, bandCenter, bandQuality, dbToGain, gainToDb, isFlat, type FilterShape, type Sound } from "./presets";
import { effectivePreamp, referenceLevel } from "./response";
import { MELTDOWN_FADE, MeltdownStage, meltdownIsActive, type MeltdownSettings } from "./meltdown";
import { ORBIT_FADE, OrbitStage, orbitIsActive, setParam, type OrbitSettings } from "./orbit";
import { MediaRateController, type PlaybackRate } from "../time-lab/rate";
import { reverbIsActive, type ReverbSettings } from "../time-lab/profile";
import { REVERB_FADE, ReverbStage } from "../time-lab/reverb";

export type NativePreset = {
  id: string;
  preamp: number;
  frequencies: readonly { key: number; value: number }[];
};

export interface NativeGraph {
  context: BaseAudioContext;
  preamp: GainNode;
  bands: BiquadFilterNode[];
  audioElement?: HTMLMediaElement;
  yavibeEqualizerInput?: AudioNode;
  yavibeEqualizerOutput?: AudioNode;
  connectEqualizer(output?: AudioNode, input?: AudioNode): void;
  disconnectEqualizer(): void;
  setBands(frequencies: NativePreset["frequencies"]): void;
}

export type AudioPolicy = {
  autoHeadroom: boolean;
  guardPeaks: boolean;
  shape?: FilterShape;
  orbit?: OrbitSettings;
  meltdown?: MeltdownSettings;
  clock?: PlaybackRate;
  reverb?: ReverbSettings;
  compareOriginal?: boolean;
};
export const STOCK_POLICY: AudioPolicy = { autoHeadroom: false, guardPeaks: false };

export function toSound(preset: NativePreset): Sound {
  return {
    bands: BAND_HZ.map((key) => preset.frequencies.find((band) => band.key === key)?.value ?? 0),
    preamp: preset.preamp > 0 && Number.isFinite(preset.preamp) ? gainToDb(preset.preamp) : 0,
  };
}

export function toNativePreset(id: string, sound: Sound): NativePreset {
  return { id, preamp: dbToGain(sound.preamp), frequencies: BAND_HZ.map((key, index) => ({ key, value: sound.bands[index] ?? 0 })) };
}

const IDENTITY_BANDS = toNativePreset("", FLAT).frequencies;
export const GUARD_KNEE = .985;
const GUARD_CEILING = .998;
const GUARD_INPUT_SCALE = .5;
let guardCurve: Float32Array<ArrayBuffer> | undefined;
let effectsCurve: Float32Array<ArrayBuffer> | undefined;

function makeGuardCurve(knee: number, ceiling: number) {
  return Float32Array.from({ length: 8193 }, (_, index) => {
    const sample = (index / 4096 - 1) / GUARD_INPUT_SCALE;
    const magnitude = Math.abs(sample);
    if (magnitude <= knee) return sample;
    const transition = ceiling - knee;
    return Math.sign(sample) * (knee + transition * (1 - Math.exp(-(magnitude - knee) / transition)));
  });
}

export function peakGuardCurve() {
  return guardCurve ??= makeGuardCurve(GUARD_KNEE, GUARD_CEILING);
}

function effectsPeakGuardCurve() {
  return effectsCurve ??= makeGuardCurve(.80, .88);
}

function hold(param: AudioParam, time: number) {
  const value = param.value;
  param.cancelAndHoldAtTime(time);
  return value;
}

type Stage = { input: AudioNode; output: AudioNode };

interface GraphBinding {
  key: string;
  protector?: { input: GainNode; output: WaveShaperNode; effects: boolean };
  orbit?: OrbitStage;
  meltdown?: MeltdownStage;
  reverb?: ReverbStage;
  chain?: Stage[];
  timer?: ReturnType<typeof setTimeout>;
  meterTap?: AudioNode;
  meteredNode?: AudioNode;
  meter?: AnalyserNode;
  samples?: Float32Array<ArrayBuffer>;
}

/** Reconfigure the native bank and keep the original gain, analyser and media source. */
export class GraphRouter {
  private readonly bindings = new WeakMap<NativeGraph, GraphBinding>();
  private readonly mediaRates = new MediaRateController();
  private graphs: readonly NativeGraph[] = [];
  private metering = false;

  get sampleRate() {
    return this.graphs.find(({ context }) => context.state === "running")?.context.sampleRate ??
      this.graphs[0]?.context.sampleRate ?? 48000;
  }

  orbitPhase() {
    const audible = this.graphs.find(({ audioElement }) => audioElement && !audioElement.paused);
    const graph = audible ?? this.graphs.find(({ context }) => context.state === "running") ?? this.graphs[0];
    return graph ? this.bindings.get(graph)?.orbit?.phase() ?? 0 : 0;
  }

  route(graphs: readonly NativeGraph[], preset: NativePreset | undefined, enabled: boolean, policy: AudioPolicy) {
    if (graphs !== this.graphs) {
      for (const graph of this.graphs) {
        if (graphs.includes(graph)) continue;
        const binding = this.bindings.get(graph);
        if (!binding) continue;
        clearTimeout(binding.timer);
        this.syncMeter(graph, false);
        if (graph.yavibeEqualizerOutput) graph.disconnectEqualizer();
        this.linkStages(binding, []);
        binding.orbit?.update(undefined, 0);
        binding.reverb?.dispose();
        this.bindings.delete(graph);
      }
    }
    const phase = this.orbitPhase();
    this.graphs = graphs;
    this.mediaRates.update(graphs.flatMap(({ audioElement }) => audioElement ? [audioElement] : []), policy.clock);
    const sound = enabled && preset ? { ...toSound(preset), shape: policy.shape } : FLAT;
    for (const graph of graphs) this.routeGraph(graph, sound, policy, phase);
  }

  setMetering(enabled: boolean) {
    this.metering = enabled;
    for (const graph of this.graphs) this.syncMeter(graph, enabled);
  }

  samplePeak() {
    let peak = 0;
    for (const graph of this.graphs) {
      const { meter, samples } = this.bindings.get(graph) ?? {};
      if (!meter || !samples) continue;
      meter.getFloatTimeDomainData(samples);
      for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
    }
    return peak;
  }

  private syncMeter(graph: NativeGraph, enabled: boolean) {
    const binding = this.bindings.get(graph);
    const tail = graph.yavibeEqualizerOutput && (binding?.meterTap ?? graph.bands.at(-1));
    if (!binding) return;
    if (enabled && tail) {
      if (binding.meteredNode === tail) return;
      if (binding.meteredNode && binding.meter) binding.meteredNode.disconnect(binding.meter);
      const meter = binding.meter ?? graph.context.createAnalyser();
      meter.fftSize = 1024;
      binding.meter = meter;
      binding.samples ??= new Float32Array(meter.fftSize);
      tail.connect(meter);
      binding.meteredNode = tail;
    } else if (binding.meteredNode && binding.meter) {
      binding.meteredNode.disconnect(binding.meter);
      binding.meteredNode = undefined;
      binding.samples?.fill(0);
    }
  }

  private linkStages(binding: GraphBinding, next: Stage[]) {
    const previous = binding.chain ?? [];
    for (const [index, stage] of previous.entries()) {
      const downstream = previous[index + 1];
      const newIndex = next.indexOf(stage);
      if (downstream && (newIndex < 0 || next[newIndex + 1] !== downstream)) stage.output.disconnect(downstream.input);
    }
    for (const [index, stage] of next.entries()) {
      const downstream = next[index + 1];
      const oldIndex = previous.indexOf(stage);
      if (downstream && (oldIndex < 0 || previous[oldIndex + 1] !== downstream)) stage.output.connect(downstream.input);
    }
    binding.chain = next;
  }

  private routeGraph(graph: NativeGraph, sound: Sound, policy: AudioPolicy, initialPhase: number) {
    const context = graph.context;
    if (context.state === "closed") return;
    const orbit = policy.compareOriginal ? undefined : policy.orbit;
    const meltdown = policy.compareOriginal ? undefined : policy.meltdown;
    const reverb = policy.reverb;
    const spatial = orbitIsActive(orbit);
    const distorting = meltdownIsActive(meltdown);
    const reverberating = reverbIsActive(reverb);
    const key = JSON.stringify([sound, policy.autoHeadroom, policy.guardPeaks, policy.compareOriginal, policy.orbit,
      distorting ? meltdown : null, reverberating ? reverb : null]);
    let binding = this.bindings.get(graph);
    if (!binding) {
      binding = { key: "" };
      this.bindings.set(graph, binding);
    }
    if (binding.key === key) return;
    binding.key = key;
    clearTimeout(binding.timer);
    binding.timer = undefined;

    const rate = context.sampleRate;
    const effectiveDb = effectivePreamp(sound, policy.autoHeadroom, rate, policy.orbit);
    const targetSound = policy.compareOriginal ? FLAT : sound;
    const targetDb = policy.compareOriginal ? Math.min(0, effectiveDb + referenceLevel(sound, rate)) : effectiveDb;
    const active = spatial || distorting || reverberating || !isFlat(targetSound) || targetDb !== 0;
    const effectsGuard = distorting || reverberating;
    const guardActive = effectsGuard || (active && !policy.compareOriginal && (policy.guardPeaks || spatial));
    if (!active && !graph.yavibeEqualizerOutput) return;
    if (graph.bands.length === 0) graph.setBands(IDENTITY_BANDS);
    const tail = graph.bands.at(-1);
    if (!tail) return;
    const time = context.currentTime;
    const preamp = graph.preamp.gain;
    const target = dbToGain(targetDb);
    const targetShape = targetSound.shape;
    if (!graph.yavibeEqualizerOutput) {
      setParam(preamp, 1, time);
      graph.bands.forEach((band, index) => {
        setParam(band.gain, 0, time);
        setParam(band.frequency, bandCenter(index, targetShape), time);
        if (index === 5) setParam(band.Q, bandQuality(index, targetShape), time);
      });
    }
    if (guardActive && !binding.protector) {
      const input = new GainNode(context, { gain: GUARD_INPUT_SCALE });
      const output = new WaveShaperNode(context, { curve: effectsGuard ? effectsPeakGuardCurve() : peakGuardCurve() });
      input.connect(output);
      binding.protector = { input, output, effects: effectsGuard };
    }
    if (spatial && !binding.orbit && binding.protector) {
      binding.orbit = new OrbitStage(context);
    }
    if (distorting && !binding.meltdown) binding.meltdown = new MeltdownStage(context);
    if (reverberating && !binding.reverb) binding.reverb = new ReverbStage(context);
    binding.meltdown?.update(meltdown);
    binding.orbit?.update(orbit, initialPhase);
    binding.reverb?.update(reverb);

    const connectedMeltdown = !!binding.meltdown && binding.chain?.includes(binding.meltdown);
    const connectedOrbit = !!binding.orbit && binding.chain?.includes(binding.orbit);
    const connectedReverb = !!binding.reverb && binding.chain?.includes(binding.reverb);
    const connect = () => {
      const stages = [distorting ? binding.meltdown : undefined, reverberating ? binding.reverb : undefined,
        spatial ? binding.orbit : undefined].filter((stage): stage is MeltdownStage | ReverbStage | OrbitStage => !!stage);
      const meterTap = stages.at(-1)?.output ?? tail;
      const protector = guardActive ? binding.protector : undefined;
      if (protector && protector.effects !== effectsGuard) {
        protector.output.curve = effectsGuard ? effectsPeakGuardCurve() : peakGuardCurve();
        protector.effects = effectsGuard;
      }
      const chain: Stage[] = protector ? [...stages, protector] : stages;
      this.linkStages(binding, chain);
      const input = chain[0]?.input ?? tail;
      const output = chain.at(-1)?.output ?? tail;
      if (input !== graph.yavibeEqualizerInput || output !== graph.yavibeEqualizerOutput || binding.meterTap !== meterTap) {
        this.syncMeter(graph, false);
        graph.connectEqualizer(output, input);
        binding.meterTap = meterTap;
      }
      if (this.metering) this.syncMeter(graph, true);
    };
    const withdrawGuard = binding.protector && graph.yavibeEqualizerOutput === binding.protector.output && !guardActive;
    const needsFinish = !active || (connectedOrbit && !spatial) || (connectedMeltdown && !distorting) ||
      (connectedReverb && !reverberating) || withdrawGuard;
    if (active && !needsFinish) connect();

    const finish = () => {
      if (active) connect();
      else {
        this.syncMeter(graph, false);
        if (graph.yavibeEqualizerOutput) graph.disconnectEqualizer();
        this.linkStages(binding, []);
      }
    };
    if (context.state !== "running") {
      setParam(preamp, target, time);
      graph.bands.forEach((band, index) => {
        setParam(band.gain, targetSound.bands[index] ?? 0, time);
        setParam(band.frequency, bandCenter(index, targetShape), time);
        if (index === 5) setParam(band.Q, bandQuality(index, targetShape), time);
      });
      if (needsFinish) finish();
      return;
    }

    const currentGain = hold(preamp, time);
    const gainDrops = target < currentGain;
    const filterStart = time + (gainDrops ? .014 : 0);
    const filterEnd = filterStart + .064;
    const end = gainDrops ? filterEnd : filterEnd + .025;
    if (!gainDrops) preamp.setValueAtTime(currentGain, filterEnd);
    preamp.linearRampToValueAtTime(target, gainDrops ? filterStart : end);
    graph.bands.forEach((band, index) => {
      const current = hold(band.gain, time);
      if (gainDrops) band.gain.setValueAtTime(current, filterStart);
      band.gain.linearRampToValueAtTime(targetSound.bands[index] ?? 0, filterEnd);
      hold(band.frequency, time);
      band.frequency.linearRampToValueAtTime(bandCenter(index, targetShape), filterEnd);
      if (index === 5) {
        hold(band.Q, time);
        band.Q.linearRampToValueAtTime(bandQuality(index, targetShape), filterEnd);
      }
    });
    if (!needsFinish) return;

    // Let the audio clock reach the neutral output before removing any processing branch.
    const settledAt = Math.max(end, time + (connectedOrbit ? ORBIT_FADE : 0), time + (connectedMeltdown ? MELTDOWN_FADE : 0),
      time + (connectedReverb ? REVERB_FADE : 0));
    const settle = () => {
      if (context.state === "running" && context.currentTime < settledAt) {
        binding.timer = setTimeout(settle, Math.max(5, (settledAt - context.currentTime) * 1000));
      } else {
        binding.timer = undefined;
        if (context.state !== "closed") finish();
      }
    };
    binding.timer = setTimeout(settle, (settledAt - time) * 1000 + 5);
  }
}
