import { harmonicCompatibility, modulo, type Analysis, type BeatGrid } from "./analysis";
import { clamp, type MixMode, type Profile } from "./profile";

export type Fallback =
  | "no-analysis" | "uncertain-grid" | "tempo-difference" | "harmonic-conflict" | "competing-vocals"
  | "no-drop" | "time-lab" | "disabled-effect" | "late-start" | "short-track" | "no-next" | "together"
  | "native-player" | "playback-error" | "interrupted" | "smart-preview" | "unavailable-track"
  | "offline" | "repeat" | "scope-disabled" | "native-crossfade" | "auto-disabled" | "manual-disabled"
  | "outgoing-ended" | "deck-unavailable" | "requested-position" | "next-analyzing";

export type DjStrategy = "full" | "adaptive" | "phrase" | "safe";
export const DJ_STRATEGY_LABEL: Record<DjStrategy, string> = {
  full: "FULL BEATMATCH", adaptive: "ADAPTIVE BEATMATCH", phrase: "PHRASE MIX", safe: "SAFE MIX · CLASSIC",
};

export type Plan = {
  mode: MixMode;
  start: number;
  duration: number;
  inAt: number;
  rate: number;
  outRate?: number;
  pitch: boolean;
  confidence: number;
  reason?: Fallback;
  intensity: number;
  bassCut: number;
  wet: number;
  avoidVocalOverlap: boolean;
  releaseAt: number;
  peaks: [number, number];
  tempoOffset: number;
  dropAligned?: boolean;
  djProfile?: boolean;
  strategy?: DjStrategy;
  djBars?: number;
  bassHandoff?: number;
};

export type Pair = {
  outDuration: number;
  inDuration: number;
  clockRate: number;
  out: Analysis | null;
  in: Analysis | null;
  timeLabRate: boolean;
  timeLabReverb: boolean;
  manualAt?: number; position?: number;
};

export function nextBeat(position: number, grid: BeatGrid, bar = false) {
  const origin = bar ? grid.downbeat : grid.beat, period = grid.period * (bar ? 4 : 1);
  return position + modulo(origin - position, period);
}

function tempoMatch(a: BeatGrid, b: BeatGrid) {
  return [.5, 1, 2].map(factor => ({ factor, rate: a.bpm / (b.bpm * factor) }))
    .reduce((best, choice) => Math.abs(Math.log(choice.rate)) < Math.abs(Math.log(best.rate)) ? choice : best);
}

export const incomingPerOutgoing = (plan: Pick<Plan, "rate" | "outRate">) => plan.rate / (plan.outRate ?? 1);
export const deckDelay = (plan: Plan, outPosition: number, inPosition: number) =>
  (outPosition - plan.start) - (inPosition - plan.inAt) / incomingPerOutgoing(plan);

function choose(profile: Profile, pair: Pair, rhythm: number, match: number, conflict: boolean,
  vocals: boolean, hasDrop: boolean): MixMode {
  if (profile.mode !== "auto") return profile.mode;
  if (!pair.out?.recent || !pair.in?.intro) return pair.out?.recent ? "smart" : "classic";
  const outgoing = pair.out.outro ?? pair.out.recent, incoming = pair.in.intro;
  const preferred = (mode: MixMode) => profile.preferred.includes(mode);
  if (preferred("drop") && hasDrop && outgoing.energy >= .62 && !vocals && !conflict) return "drop";
  if (preferred("dj") && profile.syncBeats && !pair.timeLabRate && !vocals && !conflict &&
      rhythm >= .64 && Math.abs(match - 1) <= profile.maxTempo / 100) return "dj";
  if (preferred("bass") && profile.allowBass && outgoing.bass > .3 && incoming.bass > .3 && !vocals) return "bass";
  if (preferred("reverb") && profile.allowReverb && !pair.timeLabReverb && outgoing.energy < .38 &&
      incoming.energy < .56 && incoming.vocalRisk < .45) return "reverb";
  if (preferred("classic") && !preferred("smart") && !vocals && Math.abs(outgoing.rms - incoming.rms) < .035) return "classic";
  return "smart";
}

export function planTransition(profile: Profile, pair: Pair): Plan | null {
  const { outDuration, inDuration, clockRate, manualAt } = pair;
  const minimum = profile.mode === "classic" || profile.mode === "auto" ? 4 : 9;
  if (![outDuration, inDuration, clockRate].every(Number.isFinite) || Math.min(outDuration, inDuration) < minimum ||
      clockRate < .45 || clockRate > 2.6 || (manualAt !== undefined && outDuration - manualAt < .95 * clockRate)) return null;
  const a = pair.out?.grid, b = pair.in?.grid, out = pair.out?.outro ?? pair.out?.recent;
  const incoming = pair.in?.intro;
  const tempo = a && b ? tempoMatch(a, b) : { factor: 1, rate: 1 };
  const match = tempo.rate;
  const rhythm = a && b ? Math.min(a.confidence, b.confidence) : 0;
  const harmony = harmonicCompatibility(pair.out?.key, pair.in?.key);
  const conflict = profile.harmonic && harmony === "conflict";
  const vocals = (out?.vocalRisk ?? 0) >= .53 && (incoming?.vocalRisk ?? 0) >= .52 &&
    (out?.rms ?? 0) > .027 && (incoming?.rms ?? 0) > .027;
  const intensity = profile.intensity / 100;
  const outDrop = pair.out?.drops.find(({ at, confidence }) => confidence >= .67 &&
    at >= outDuration - Math.min(7, profile.seconds + 2) && at <= outDuration - 1);
  const inDrop = pair.in?.drops.find(({ at, confidence }) => confidence >= .67 && at >= .5 && at <= 1.7);
  const markedDrop = !!outDrop && !!inDrop && manualAt === undefined;
  const phraseGrid = a && a.confidence >= .66 && a.barConfidence >= .53 && (out?.energy ?? 0) >= .53 ? a : null;
  const edge = pair.out?.phraseEdges?.find(e => outDuration - e.at >= 1.15 &&
    outDuration - e.at <= 13 && (!Number.isFinite(pair.position) || e.at > pair.position! + .15));
  const dropBoundary = edge ? edge.at - .50 * clockRate : outDuration - 3.6 * clockRate;
  const beforeQuiet = edge?.at ?? outDuration - 2.1 * clockRate;
  const nextPhrase = phraseGrid ? nextBeat(dropBoundary - 1.15 * clockRate, phraseGrid, true) : null;
  const phrase = manualAt === undefined && nextPhrase !== null && nextPhrase <= beforeQuiet - .30 * clockRate;
  const hasDrop = markedDrop || phrase;
  let mode = choose(profile, pair, rhythm, match, conflict, vocals, hasDrop);
  let strategy: DjStrategy | undefined;
  let reason: Fallback | undefined = profile.mode === "auto" && (!out || !incoming) ? "no-analysis" : undefined;
  const tempoLimit = profile.maxTempo / 100;
  const commonRate = Math.sqrt(match);
  const outRate = 1 / commonRate;
  const canSplitTempo = Math.max(Math.abs(commonRate - 1), Math.abs(outRate - 1)) <= tempoLimit + .0005;
  const hasPhrase = !!(out && incoming && pair.out && pair.in && pair.out.sampledSeconds >= 1.5 &&
    pair.in.sampledSeconds >= 1.5 && (out.rms >= .014 || (pair.out.recent?.rms ?? 0) >= .02) &&
    (incoming.rms >= .012 || (pair.in.entry?.rms ?? 0) >= .02));
  const fallback = (why: Fallback) => {
    reason = why;
    if (profile.mode !== "dj") {
      mode = "smart";
      return;
    }
    const phraseMix = hasPhrase && why !== "time-lab";
    mode = phraseMix ? "smart" : "classic";
    strategy = phraseMix ? "phrase" : "safe";
  };
  if (mode === "dj") {
    const full = tempo.factor === 1 && Math.abs(match - 1) <= Math.min(.035, tempoLimit + .0005);
    if (pair.timeLabRate) fallback("time-lab");
    else if (profile.mode === "dj" && !pair.in && !b) fallback("next-analyzing");
    else if (!profile.syncBeats || rhythm < .61 || !a || !b || pair.out?.variableTempo || pair.in?.variableTempo) fallback("uncertain-grid");
    else if (profile.mode === "dj" ? !full && !canSplitTempo : Math.abs(match - 1) > tempoLimit + .0005) fallback("tempo-difference");
    else if (conflict) fallback("harmonic-conflict");
    else if (vocals) fallback("competing-vocals");
    else if (profile.mode === "dj") strategy = full ? "full" : "adaptive";
  }
  if (mode === "bass" && !profile.allowBass) fallback("disabled-effect");
  if (mode === "drop" && vocals) fallback("competing-vocals");
  if (mode === "drop" && !hasDrop) {
    // An explicit switch is an audible cut at the user's boundary, not a claimed cue match.
    if (profile.mode === "drop") reason = "no-drop";
    else fallback("no-drop");
  }
  if (mode === "reverb" && (!profile.allowReverb || pair.timeLabReverb)) fallback(pair.timeLabReverb ? "time-lab" : "disabled-effect");

  const beatSync = mode === "dj" && profile.mode === "dj";
  const needsForegroundSpace = vocals || conflict;
  const autoSeconds = mode === "dj" ? (strategy === "adaptive" ? manualAt === undefined ? 12 : 8
    : beatSync ? manualAt === undefined ? 25 : 15 : 7.5)
    : strategy === "phrase" ? needsForegroundSpace ? 3.2 : 5.2
    : mode === "bass" ? 6 : mode === "reverb" ? 5 : vocals ? 2 : 4.5;
  const requested = profile.autoDuration ? autoSeconds : profile.seconds;
  let duration = Math.min(requested, outDuration / (4 * clockRate), inDuration / (4 * clockRate));
  if (mode === "smart" && strategy !== "phrase" && (!incoming || conflict || vocals)) duration = Math.min(duration, needsForegroundSpace ? 2.2 : 3.4);
  if (mode === "drop") duration = clamp(.28 + (1 - intensity) * .27, .28, .55);
  if (manualAt !== undefined) duration = Math.min(duration, (outDuration - manualAt) / clockRate - .17, beatSync ? 16 : strategy === "phrase" ? 6 : 4);
  if (mode !== "drop" && duration < .9) return null;
  const releaseAt = .82;
  // Trigger short switches before decoder setup can consume the whole overlap,
  // and feed the reverb from music rather than the very last samples of a fade-out.
  const tail = mode === "reverb" ? 1.85 : mode === "drop" && !hasDrop ? 3.35 : .18;
  let start = manualAt ?? outDuration - (duration + tail) * clockRate;
  let inAt = 0, rate = 1, tempoOffset = 0;
  const outgoingRate = strategy === "adaptive" ? outRate : 1;
  let djBars: number | undefined, bassHandoff: number | undefined;
  const barConfidence = a && b ? Math.min(a.barConfidence, b.barConfidence) : 0;
  if (mode === "dj" && a && b) {
    rate = strategy === "adaptive" ? commonRate : match;
    const alignBars = barConfidence >= .53 && tempo.factor === 1;
    const beatsOut = a.period / (clockRate * outgoingRate);
    if (beatSync) {
      const sectionSeconds = beatsOut * 4;
      djBars = (strategy === "adaptive" ? [8, 4, 2] : [16, 8, 4]).find(n => n * sectionSeconds <= duration + .005);
      if (djBars) duration = djBars * sectionSeconds;
      if (manualAt === undefined) {
        const lastAudible = Math.min(outDuration - .23, edge ? edge.at - .17 : outDuration);
        const desired = lastAudible - duration * clockRate * outgoingRate;
        const period = a.period * (alignBars ? 4 : 1);
        const origin = alignBars ? a.downbeat : a.beat;
        start = desired - modulo(desired - origin, period);
        if (pair.position !== undefined && start + period < pair.position && pair.position < desired) {
          start = nextBeat(pair.position, a, alignBars);
        }
      }
      const beatProgress = nextBeat(start + duration * clockRate * outgoingRate * .5, a, alignBars) - start;
      bassHandoff = clamp(beatProgress / (duration * clockRate * outgoingRate), .42, .65);
    } else if (manualAt === undefined) {
      const snapped = nextBeat(start - (alignBars ? Math.min(.95, a.period * 1.5) : a.period * .6), a, alignBars);
      if (Math.abs(snapped - start) <= (alignBars ? .95 : .45)) start = snapped;
    }
    // At the chosen offset, the next beat of each deck should arrive together.
    let wait = modulo((alignBars ? a.downbeat : a.beat) - start, a.period * (alignBars ? 4 : 1));
    if (wait > a.period * 1.45) wait = modulo(a.beat - start, a.period);
    const periodIn = b.period / tempo.factor;
    const barCue = alignBars && b.downbeat < 1.6;
    const target = barCue ? b.downbeat : b.beat;
    inAt = modulo(target - wait * rate / (clockRate * outgoingRate), periodIn * (barCue ? 4 : 1));
    if (inAt > 1.45) inAt = modulo(inAt, periodIn);
    if (beatSync && incoming && incoming.rms < .013 && pair.in?.recent && pair.in.recent.rms > .027) {
      const audible = pair.in.entry?.start ?? pair.in.recent.start;
      if (audible >= 1 && audible <= 13) {
        const step = periodIn * (alignBars ? 4 : 1);
        inAt += Math.max(0, Math.ceil((audible - inAt) / step)) * step;
      }
    }
    tempoOffset = a.period;
  } else if (strategy === "phrase") {
    // Keep an immediate Next. For a natural handoff, prefer a measured change
    // in the ending over cutting a phrase selected only by remaining time.
    const cue = pair.in?.entry?.start ?? 0;
    if ((incoming?.rms ?? 1) < .012 && cue >= .5 && cue <= 8) inAt = Math.max(0, cue - .18);
    const introIsGentle = (incoming?.vocalRisk ?? 1) < .46 && (incoming?.energy ?? 1) < .62;
    bassHandoff = needsForegroundSpace ? .48 : introIsGentle ? .60 : .55;
    if (manualAt === undefined && edge) {
      const desired = edge.at - duration * clockRate * (needsForegroundSpace ? .57 : .76);
      if (pair.position === undefined || desired > pair.position + .12) start = desired;
    }
  } else if (mode === "drop" && markedDrop && outDrop && inDrop) {
    const lead = .16;
    start = outDrop.at - lead * clockRate;
    inAt = Math.max(0, inDrop.at - lead * clockRate);
  } else if (mode === "drop" && phrase && nextPhrase !== null) {
    start = nextPhrase - .15 * clockRate;
  } else if (mode === "drop" && manualAt === undefined) {
    // The setup margin and the short audible envelope must both precede the measured quiet tail.
    if (edge) start = Math.min(start, edge.at - (duration + .60) * clockRate);
  } else if (manualAt === undefined && mode !== "classic") {
    const quiet = pair.out?.quiet.filter((at) => Math.abs(at - start) <= .8).sort((a, b) => Math.abs(a - start) - Math.abs(b - start));
    if (quiet?.[0] !== undefined) start = quiet[0];
    if (mode === "bass" && profile.syncBeats && (a?.confidence ?? 0) >= .62 && a) {
      const takeover = nextBeat(start + duration * clockRate * .5 - a.period * .5, a);
      start = takeover - duration * clockRate * .5;
    }
  }
  start = Math.max(0, start);
  const maximum = (outDuration - start) / (clockRate * outgoingRate) - .05;
  duration = Math.min(duration, maximum);
  if (duration < (mode === "drop" ? .23 : .78)) return null;
  return {
    mode, reason, strategy, start, duration, inAt, rate, outRate: outgoingRate, pitch: profile.preservePitch, intensity,
    confidence: mode === "dj" ? rhythm : mode === "drop"
      ? markedDrop && outDrop && inDrop ? Math.min(outDrop.confidence, inDrop.confidence) : phraseGrid?.barConfidence ?? 0
      : Math.min(pair.out?.sampledSeconds ?? 0, pair.in?.sampledSeconds ?? 0, 25) / 25 * .7,
    bassCut: profile.bassCut * intensity, wet: profile.reverbWet / 100 * intensity,
    avoidVocalOverlap: needsForegroundSpace || !incoming,
    releaseAt, peaks: [out?.peak ?? 1, incoming?.peak ?? 1], tempoOffset, dropAligned: mode === "drop" && hasDrop,
    djProfile: profile.mode === "dj", djBars, bassHandoff,
  };
}

export function beginWhenReady(plan: Plan, remaining: number, delay: number, inPosition = plan.inAt, outPosition = plan.start): Plan | null {
  if (!Number.isFinite(remaining) || remaining < .22) return null;
  const duration = Math.min(plan.duration, remaining / (plan.outRate ?? 1) - .055);
  const timingError = Math.abs(deckDelay(plan, outPosition, inPosition));
  const beatResidual = plan.tempoOffset > 0 ? Math.abs(timingError - Math.round(timingError / plan.tempoOffset) * plan.tempoOffset) : timingError;
  const missedBeat = plan.mode === "dj" && (plan.djProfile
    ? beatResidual > Math.min(.065, plan.tempoOffset / 6) : timingError > .22 || beatResidual > Math.min(.11, plan.tempoOffset / 5));
  const missedDrop = plan.mode === "drop" && ((plan.dropAligned && timingError > .11) || duration < .24);
  if (missedBeat || missedDrop || duration < .68 && plan.mode !== "drop") {
    return { ...plan, mode: plan.djProfile ? "classic" : "smart", strategy: plan.djProfile ? "safe" : undefined,
      duration, rate: 1, outRate: 1, confidence: 0, reason: "late-start", avoidVocalOverlap: true };
  }
  if (delay > .95 && (plan.mode === "dj" || plan.mode === "drop" && plan.dropAligned)) {
    return { ...plan, mode: plan.djProfile ? "classic" : "smart", strategy: plan.djProfile ? "safe" : undefined,
      duration: Math.min(duration, 2), rate: 1, outRate: 1, reason: "late-start", avoidVocalOverlap: true };
  }
  return { ...plan, duration };
}

const smooth = (value: number) => value * value * (3 - 2 * value);

export function mixFrame(plan: Plan, progress: number) {
  const t = clamp(progress, 0, 1);
  const risk = plan.intensity * (plan.avoidVocalOverlap ? 1 : .45);
  let outX = t, inX = t;
  if (plan.strategy === "phrase") {
    const gap = plan.avoidVocalOverlap ? .15 * plan.intensity : .035;
    outX = smooth(clamp(t / (1 - gap), 0, 1));
    inX = smooth(clamp((t - gap) / (1 - gap), 0, 1));
  } else if (plan.mode === "smart") {
    outX = smooth(clamp(t * (1 + risk * .43), 0, 1));
    inX = smooth(clamp((t - risk * .20) / (1 - risk * .20), 0, 1));
  } else if (plan.mode === "dj" && plan.djProfile) {
    // Let the incoming upper spectrum establish itself before the bass changes.
    outX = smooth(clamp((t - .12) / .86, 0, 1));
    inX = smooth(clamp(t / .88, 0, 1));
  } else if (plan.mode === "drop") {
    outX = smooth(clamp((t - .12) / .64, 0, 1));
    inX = smooth(clamp((t - .26) / .54, 0, 1));
  } else if (plan.mode === "reverb") {
    outX = smooth(clamp(t * 1.18, 0, 1));
    inX = smooth(t);
  }
  const out = Math.cos(outX * Math.PI / 2), incoming = Math.sin(inX * Math.PI / 2);
  // Feed the convolver until shortly before the dry source ends so the documented tail survives.
  const wet = plan.mode === "reverb" && t > 0 && t < 1
    ? plan.wet * smooth(clamp(t / .35, 0, 1)) * clamp((1 - t) / .08, 0, 1) : 0;
  // Decks have separate destinations. Use a conservative coherent peak budget with a floor on measured peaks.
  const level = Math.max(.84, plan.peaks[0]) * out + Math.max(.84, plan.peaks[1]) * incoming + wet;
  const gain = Math.min(1, (1 - .04 * Math.sin(Math.PI * t)) / Math.max(.001, level));
  const handoff = plan.bassHandoff ?? .55;
  const dj = plan.mode === "dj" && plan.djProfile;
  const phrase = plan.strategy === "phrase";
  const cut = phrase ? plan.bassCut * .62 : plan.mode === "bass" || dj ? plan.bassCut : 0;
  const outBass = dj || phrase ? -cut * smooth(clamp((t - handoff + .12) / .22, 0, 1))
    : -cut * smooth(clamp((t - .13) / .35, 0, 1));
  const inBass = dj || phrase ? -cut * (1 - smooth(clamp((t - handoff + .035) / .17, 0, 1)))
    : -cut * (1 - smooth(clamp((t - .53) / .42, 0, 1)));
  return {
    out: t === 1 ? 0 : t === 0 ? 1 : out * gain,
    in: t === 0 ? 0 : t === 1 ? 1 : incoming * gain,
    outBass: outBass || 0,
    inBass: inBass || 0,
    send: wet,
  };
}
