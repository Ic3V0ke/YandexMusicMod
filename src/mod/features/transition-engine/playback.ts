import { PreviewReleases } from "./preview-releases";
import { keepPendingNativeStart } from "./native-start";
import { DJ_MIX_AVAILABLE } from "./profile";
import type { Analysis } from "./analysis";
import { LiveAnalysis, type AnalysisStatus } from "./live-analysis";
import { AudioMix, Monitor, usableDeck, type Deck } from "./mix";
import { beginWhenReady, deckDelay, incomingPerOutgoing, planTransition, type DjStrategy, type Fallback, type Plan } from "./plan";
import { playbackTrace } from "./playback-trace";
import type { Profile } from "./profile";

export type Decoder = {
  media: HTMLMediaElement;
  start: (entity: object) => Promise<void>;
  close: () => void | Promise<void>;
};
type DecodeProbe = { track: Track; deck: Deck; decoder: Decoder; input: AudioNode; mute: GainNode; deadline: number };
type Value<T> = { value: T };
type Pair = { entity: { mediaSourceData?: { canBePreloaded?: boolean } }; lastChangeMethod?: string; positionSec?: number };
type MediaPlayer = {
  currentAudioElement: Value<HTMLMediaElement>;
  state: { status: Value<string> };
  stop: (options: { triggerAfterMediaEndPlaying: boolean }) => Promise<unknown>;
};
type Play = { currentContextEntityPair: Pair; prevContextEntityPair?: Pair; nextContextEntityPair?: Pair };
type Player = {
  currentContextEntityPair?: Pair;
  nextContextEntityPair?: Pair;
  firstMediaPlayer: MediaPlayer;
  secondMediaPlayer: MediaPlayer;
  currentMediaPlayer: MediaPlayer;
  currentAudioElement: Value<HTMLMediaElement>;
  state: { event: Value<string> };
  ticker: { clearInterval(): void };
  isCrossing: Value<boolean>;
  isCrossfadeActive(): boolean;
  stopCrossing(stopEffects?: boolean, keepTransition?: boolean): Promise<unknown> | void;
  startTimeTracking(current: Pair, next?: Pair): void;
};
type Playback = {
  state: {
    queueState: {
      currentEntity: Value<Pair | null>;
      nextEntity: Value<Pair | null>;
      repeat: Value<string>;
    };
  };
};
export type Track = { id: string; title: string; duration: number; wave: boolean; excluded?: Fallback };
type TrackInfo = Track & { analysis: Analysis | null };
type PreviewState = "idle" | "waiting" | "loading" | "capturing" | "ready" | "unavailable";
export type TransitionStatus = {
  current: TrackInfo | null;
  next: TrackInfo | null;
  available: boolean;
  phase: "idle" | "ready" | "preparing" | "mixing";
  plan: Plan | null;
  reason?: Fallback;
  completed: number;
  interruptions: number;
  mixerPaths: number;
  nativeGraphs: number;
  analyserPaths: number;
  analysisMs?: number;
  preparationMs?: number; phaseResidual?: number;
  previewState: PreviewState;
  readiness?: Fallback;
  lastTransition?: { mode: Plan["mode"]; strategy?: DjStrategy; reason?: Fallback; duration: number; outcome: "completed" | "cancelled" };
  analysisStatus: { current: AnalysisStatus; next: AnalysisStatus };
  preparation: "unknown" | "queued" | "preloaded" | "starting" | "decoded";
};
type Binding = { player: Player; playback: Playback; decks: readonly Deck[]; describe: (pair?: Pair | null) => Track | null };
type Rules = { profile: Readonly<Profile>; room: boolean; timeRate: boolean; timeReverb: boolean };
type Active = {
  mix?: AudioMix;
  plan: Plan;
  tracks: [Track, Track];
  from: HTMLMediaElement;
  to: HTMLMediaElement;
  launched: number;
  initialSource: string;
  preserveNativePosition: boolean;
  started: boolean;
  finishing: boolean; alignmentAttempted?: boolean; phasePublished?: number;
  removeListeners: () => void;
  recover: () => void;
};
const EMPTY_ANALYSIS: AnalysisStatus = { state: "off", pcmSeconds: 0, signalSeconds: 0, cached: false };

const EMPTY: TransitionStatus = {
  current: null, next: null, available: false, phase: "idle", plan: null, completed: 0, interruptions: 0,
  mixerPaths: 0, nativeGraphs: 0, analyserPaths: 0, preparation: "unknown", previewState: "idle",
  analysisStatus: { current: EMPTY_ANALYSIS, next: EMPTY_ANALYSIS },
};

export class PlaybackController {
  private binding?: Binding;
  private readonly analysis: LiveAnalysis;
  private readonly monitor = new Monitor();
  private readonly warmed = new WeakSet<Pair>();
  private readonly preparedIds = new Set<string>();
  private decoderFactory?: () => Decoder;
  private probe?: DecodeProbe;
  private readonly previewReleases = new PreviewReleases();
  private probeAttempt?: string;
  private previewRetries = 0;
  private retryPreviewAfter = Infinity;
  private previewTrack?: string;
  private previewState: PreviewState = "idle";
  private previewQuietUntil = 0;

  yieldPreview = () => {
    this.previewQuietUntil = performance.now() + 850;
    this.releaseProbe();
  };

  private updatePreview(state: PreviewState) {
    if (this.previewState === state) return;
    this.previewState = state;
    playbackTrace.preview(state);
    this.publish({ previewState: state });
  }

  registerDecoder = (factory: () => Decoder) => {
    this.releaseProbe();
    this.decoderFactory = factory;
  };

  previewDiagnostics = () => ({ status: this.previewState, connected: !!this.probe });

  decoderBarrier = (trackId?: string | number, operation?: number) => {
    if (this.probe?.track.id === String(trackId)) this.releaseProbe();
    return this.previewReleases.forTrack(trackId, ready => {
      playbackTrace.stage(operation, ready ? "preview-released" : "preview-timeout");
    }, () => playbackTrace.stage(operation, "preview-wait"));
  };

  private discardProbe(probe: DecodeProbe) {
    try { probe.input.disconnect(); probe.mute.disconnect(); } catch { /* Already disconnected. */ }
    try { return Promise.resolve(probe.decoder.close()).catch(() => undefined); }
    catch { return Promise.resolve(); }
  }

  private releaseProbe() {
    const probe = this.probe;
    if (!probe) return;
    this.probe = undefined;
    try {
      const current = this.binding?.player.currentAudioElement.value;
      this.analysis.keep(current ? this.deck(current) : undefined);
    } catch { /* Ordinary audio owns a different source. */ }
    this.previewReleases.retire(probe.track.id, this.discardProbe(probe));
  }

  private preanalyse(input: Deck, next: Track | null, pair: Pair | null) {
    const { profile, timeRate } = this.rules();
    const mode = profile.mode === "dj" || profile.mode === "auto" && profile.preferred.includes("dj");
    if (this.probe && (this.probe.track.id !== next?.id || !mode || !this.isEnabled() || timeRate)) this.releaseProbe();
    if (this.previewTrack !== next?.id) {
      this.previewTrack = next?.id;
      this.probeAttempt = undefined;
      this.previewRetries = 0;
      this.retryPreviewAfter = Infinity;
      this.updatePreview(next && mode ? "waiting" : "idle");
    }
    if (!next || !pair || !mode || !this.isEnabled() || timeRate || !this.decoderFactory || !navigator.onLine ||
        this.previewReleases.busy || performance.now() < this.previewQuietUntil) return;
    const analysis = this.analysis.get(next.id);
    if ((analysis?.grid?.confidence ?? 0) >= .61 && (analysis?.sampledSeconds ?? 0) >= 13 && !analysis?.variableTempo) {
      this.updatePreview("ready");
      this.releaseProbe();
      return;
    }
    const active = this.probe;
    if (active) {
      if (performance.now() > active.deadline || active.deck.audioElement.error || active.deck.audioElement.ended) {
        const media = active.deck.audioElement;
        this.endPreview(media.error?.code === 2 || !media.error && !media.ended && media.readyState === 0);
      } else if (active.deck.audioElement.readyState >= 2 && !active.deck.audioElement.paused) {
        this.updatePreview("capturing");
        try { this.analysis.sample(active.deck, next); }
        catch { this.updatePreview("unavailable"); this.releaseProbe(); }
      }
      return;
    }
    const retry = this.probeAttempt === next.id;
    if (retry && (this.previewRetries || performance.now() < this.retryPreviewAfter ||
        !this.previewHasHeadroom(input.audioElement))) return;
    if (next.excluded ||
        !this.preparedIds.has(next.id) && !pair.entity.mediaSourceData?.canBePreloaded ||
        input.context.state !== "running" || input.audioElement.paused || input.audioElement.currentTime < .45 ||
        input.audioElement.duration - input.audioElement.currentTime < 3 || next.duration < 15) return;
    this.probeAttempt = next.id;
    this.retryPreviewAfter = Infinity;
    if (retry) this.previewRetries++;
    let decoder: Decoder | undefined, source: AudioNode | undefined, mute: GainNode | undefined;
    try {
      decoder = this.decoderFactory();
      const media = decoder.media;
      if (this.binding?.decks.some(d => d.audioElement === media)) throw Error("Probe must own a separate audio element");
      media.muted = true;
      source = input.context.createMediaElementSource(media);
      const gain = new GainNode(input.context);
      const analyser = new AnalyserNode(input.context);
      mute = new GainNode(input.context, { gain: 0 });
      source.connect(gain); gain.connect(analyser); analyser.connect(mute); mute.connect(input.context.destination);
      media.muted = false;
      const deck = { audioElement: media, context: input.context, gainNode: gain, analyserNode: analyser, sourceNode: source,
        config: { useGain: true, useAnalyser: true } };
      const probe = { track: next, decoder, deck, input: source, mute, deadline: performance.now() + (profile.mode === "dj" ? 43500 : 23000) };
      this.probe = probe;
      this.updatePreview("loading");
      void decoder.start(pair.entity).catch(error => {
        if (this.probe !== probe) return;
        this.endPreview(error?.name === "NetworkError" || error?.name === "YavibeStartupMediaError" && error.code === 2);
      });
    } catch {
      this.updatePreview("unavailable");
      if (this.probe) this.releaseProbe();
      else {
        try { void Promise.resolve(decoder?.close()).catch(() => undefined); } catch { /* Already detached. */ }
        try { source?.disconnect(); mute?.disconnect(); } catch { /* Already disconnected. */ }
      }
    }
  }
  private endPreview(transient: boolean) {
    this.retryPreviewAfter = transient && !this.previewRetries ? performance.now() + 1000 : Infinity;
    this.updatePreview("unavailable");
    this.releaseProbe();
  }

  private previewHasHeadroom(media: HTMLMediaElement) {
    if (media.readyState < 3) return false;
    const ranges = media.buffered, position = media.currentTime;
    for (let i = 0; i < ranges.length; i++) {
      if (ranges.start(i) <= position + .03 && ranges.end(i) - position >= 2.8) return true;
    }
    return !ranges.length && media.readyState === 4;
  }

  private listeners = new Set<() => void>();
  private status = EMPTY;
  private timer?: ReturnType<typeof setTimeout>;
  private active?: Active;
  private requested?: { from: string; to: string; plan: Plan; at: number };
  private attempt?: Pair;
  private stockTiming = false;
  private clockListener?: AbortController;
  private inspecting = false;
  private lastTick = 0;
  private lastStatusUpdate = 0;
  private closed = false;
  private preview = false;

  setAnalysisPreview = (preview: boolean) => {
    this.preview = preview;
    if (this.shouldTick() && !this.timer) this.run();
    if (!this.canAnalyze()) this.analysis.stop();
    this.refresh();
  };

  private canAnalyze() {
    const { profile, room } = this.rules();
    return DJ_MIX_AVAILABLE && !this.closed && !room && (profile.enabled || this.preview);
  }

  private shouldTick() {
    return this.isEnabled() || this.canAnalyze();
  }

  constructor(private readonly rules: () => Rules, cacheChanged: () => void) {
    this.analysis = new LiveAnalysis((analysisMs) => {
      if (analysisMs !== undefined) this.publish({ analysisMs });
      this.refresh();
    }, this.tick, cacheChanged);
  }

  restoreAnalysis = (stored: unknown) => this.analysis.restore(stored);
  saveAnalysis = () => this.analysis.serialize();
  signalLevels = () => this.monitor.read(this.binding?.decks ?? []);
  startEvidence = () => this.analysis.startEvidence();
  evidence = () => this.analysis.evidence();
  transport = () => {
    const element = this.binding?.player.currentAudioElement.value;
    return element ? { position: element.currentTime, duration: element.duration,
      paused: element.paused, ready: element.readyState, context: this.deck(element)?.context.state } : null;
  };

  snapshot = () => this.status;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private publish(change: Partial<TransitionStatus>) {
    this.status = { ...this.status, ...change };
    for (const listener of this.listeners) listener();
  }

  bind(player: Player, playback: Playback, decks: readonly Deck[], describe: Binding["describe"]) {
    if (this.binding?.player === player || this.closed) return false;
    this.cancel();
    this.releaseProbe(); this.analysis.stop();
    this.clockListener?.abort();
    this.binding = { player, playback, decks, describe };
    playbackTrace.bind(decks, () => {
      const track = describe(player.currentContextEntityPair)?.id;
      return { media: player.currentAudioElement.value, track: /^\d{1,20}$/.test(track ?? "") ? track : undefined };
    });
    const clockListener = new AbortController();
    this.clockListener = clockListener;
    for (const { audioElement } of decks) {
      for (const event of ["playing", "timeupdate", "canplay", "durationchange"]) {
        audioElement.addEventListener(event, this.tick, { signal: clockListener.signal });
      }
    }
    this.publish({ available: decks.filter(({ config }) => config.useGain && config.useAnalyser).length === 2, nativeGraphs: decks.length });
    this.refresh();
    return true;
  }

  private tracks() {
    if (this.active) return { current: this.active.tracks[0], next: this.active.tracks[1] };
    const binding = this.binding;
    if (!binding) return { current: null, next: null };
    const queue = binding.playback.state.queueState;
    const current = binding.describe(binding.player.currentContextEntityPair);
    // Do not infer the upcoming track from DOM order, recommendation history or a cached URL.
    const next = binding.describe(queue.nextEntity.value);
    return { current, next };
  }

  refresh = () => {
    const { current, next } = this.tracks();
    const info = (track: Track | null) => track ? { ...track, analysis: this.analysis.get(track.id) } : null;
    const state = this.status;
    const a = info(current), b = info(next);
    const enabled = this.canAnalyze();
    const source = this.binding?.player.currentAudioElement.value;
    const wantsDJ = this.isEnabled() && this.rules().profile.mode === "dj";
    const readiness = !wantsDJ ? undefined : !current || !next ? "no-next" :
      this.unavailable(current, next) ?? (!source || !Number.isFinite(source.duration) || source.readyState < 2 ? "deck-unavailable" :
        this.plan(current, next, source, true)?.reason ?? (source.duration - source.currentTime < .95 ? "outgoing-ended" : undefined));
    const analysisStatus = { current: this.analysis.status(current, enabled, true), next: this.analysis.status(next, enabled, false) };
    const nextPair = this.binding?.playback.state.queueState.nextEntity.value;
    const preparation = this.active ? this.active.started ? "decoded" : "starting" :
      next ? nextPair && this.warmed.has(nextPair) ? "preloaded" : "queued" : "unknown";
    const sameAnalysis = (previous: AnalysisStatus, latest: AnalysisStatus) => previous.state === latest.state &&
      previous.pcmSeconds === latest.pcmSeconds && previous.signalSeconds === latest.signalSeconds &&
      previous.cached === latest.cached && previous.backend === latest.backend;
    if (state.current?.id !== a?.id || state.next?.id !== b?.id ||
        state.current?.analysis !== a?.analysis || state.next?.analysis !== b?.analysis ||
        state.preparation !== preparation || state.readiness !== readiness || state.analyserPaths !== this.analysis.branches ||
        !sameAnalysis(state.analysisStatus.current, analysisStatus.current) || !sameAnalysis(state.analysisStatus.next, analysisStatus.next)) {
      this.publish({ current: a, next: b, preparation, readiness, analysisStatus, analyserPaths: this.analysis.branches });
    }
  };

  private isEnabled() {
    const { profile, room } = this.rules();
    return !this.closed && profile.enabled && !room;
  }

  private unavailable(track: Track | null, next: Track | null): Fallback | undefined {
    const { profile } = this.rules();
    if (!this.status.available) return "native-player";
    if (!navigator.onLine) return "offline";
    if (this.binding?.playback.state.queueState.repeat.value === "one" || track && next?.id === track.id) return "repeat";
    if (!track || !next) return "no-next";
    if (track.excluded || next.excluded) return track.excluded ?? next.excluded;
    if (profile.intensity === 0 || !(track.wave ? profile.wave : profile.library)) return "scope-disabled";
  }

  ownsTiming = (player: Player, current: Pair, next?: Pair) => {
    const binding = this.binding;
    if (!binding || player !== binding.player || !this.rules().profile.automatic) return false;
    const out = binding.describe(current), incoming = binding.describe(next);
    const owns = this.isEnabled() && !this.unavailable(out, incoming) &&
      (out?.duration ?? 0) >= 4 && (incoming?.duration ?? 0) >= 4;
    this.stockTiming = !owns;
    return owns;
  };

  settingsChanged = () => {
    const binding = this.binding;
    if (!binding || this.closed) return;
    if (this.active) binding.player.stopCrossing();
    this.requested = undefined;
    this.attempt = undefined;
    this.publish({ phase: "idle", plan: null, reason: undefined, phaseResidual: undefined });
    const enabled = this.isEnabled();
    const { room, profile } = this.rules();
    if (!enabled) {
      this.releaseProbe();
      clearTimeout(this.timer);
      this.timer = undefined;
      this.publish({ phase: "idle", plan: null, reason: room && profile.enabled ? "together" : undefined });
    }
    if (!this.canAnalyze()) {
      this.releaseProbe();
      this.updatePreview("idle");
      this.analysis.stop();
    }
    const current = binding.player.currentContextEntityPair;
    if (current && !binding.player.isCrossfadeActive()) {
      binding.player.startTimeTracking(current, binding.playback.state.queueState.nextEntity.value ?? undefined);
    }
    if (this.shouldTick() && !this.timer) this.run();
    this.refresh();
  };

  effectsChanged = () => {
    const binding = this.binding;
    if (this.active && binding) binding.player.stopCrossing();
    this.requested = undefined;
  };

  preloaded = (playback: Playback, pair: Pair) => {
    if (playback !== this.binding?.playback) return;
    this.warmed.add(pair);
    const track = this.binding?.describe(pair);
    if (track && !track.excluded) {
      this.preparedIds.add(track.id);
      if (this.preparedIds.size > 12) {
        const first = this.preparedIds.values().next().value;
        if (first) this.preparedIds.delete(first);
      }
    }
    this.refresh();
  };

  invalidate = (player: Player) => {
    if (player !== this.binding?.player) return;
    this.requested = undefined;
    this.attempt = undefined;
  };

  ownsOutgoing = (player: Player, media: HTMLMediaElement) =>
    this.binding?.player === player && this.active?.from === media;

  private deck(element: HTMLMediaElement) {
    return this.binding?.decks.find(({ audioElement }) => audioElement === element);
  }

  private plan(out: Track, next: Track, source: HTMLMediaElement, manual = false) {
    const { profile, timeRate, timeReverb } = this.rules();
    return planTransition(profile, {
      out: this.analysis.get(out.id), in: this.analysis.get(next.id),
      outDuration: Number.isFinite(source.duration) ? source.duration : out.duration,
      inDuration: next.duration, clockRate: source.playbackRate, position: source.currentTime,
      timeLabRate: timeRate || Math.abs(source.playbackRate - 1) > .005, timeLabReverb: timeReverb,
      ...(manual ? { manualAt: source.currentTime } : {}),
    });
  }

  private inspect() {
    const binding = this.binding;
    if (!binding) return;
    const { player } = binding;
    const now = performance.now();
    if (now - this.lastStatusUpdate >= 180) {
      this.lastStatusUpdate = now;
      this.refresh();
    }
    if (this.active) {
      const active = this.active;
      const nativeClassicStartup = !active.started && active.plan.mode === "classic" && !active.plan.djProfile;
      if (this.rules().room || active.to.error && !nativeClassicStartup || active.to.ended ||
          active.started && !active.finishing && (active.to.seeking || active.to.paused || active.to.readyState < 2)) {
        player.stopCrossing();
      } else if (!active.started && !nativeClassicStartup && performance.now() - active.launched > 3200 && !(active.to.readyState >= 1 && this.canKeepNativeStart(active))) {
        this.recoverTransport(active, "late-start");
      } else if (!active.started) {
        this.maybeStart(active);
      } else if (active.started && !active.finishing) {
        const from = this.deck(active.from), to = this.deck(active.to);
        if (this.canAnalyze()) try {
          if (from && !active.from.paused && active.from.readyState >= 2) this.analysis.sample(from, active.tracks[0]);
          if (to && active.to.readyState >= 2 && (active.plan.mode !== "dj" || this.analysis.measuring())) {
            this.analysis.sample(to, active.tracks[1], active.plan.mode === "dj");
          }
        } catch { /* Analysis is optional and cannot interrupt the mix or the native deck. */ }
        const finished = active.mix?.tick();
        const phase = active.mix?.phaseError;
        if (phase !== undefined && performance.now() - (active.phasePublished ?? 0) >= 210) {
          active.phasePublished = performance.now();
          this.publish({phaseResidual: Math.abs(phase)});
        }
        if (finished) this.complete(active);
      }
      return;
    }
    const { current, next } = this.tracks(), profile = this.rules().profile;
    const source = player.currentAudioElement.value;
    if (!current || source.paused || source.seeking || source.ended || source.readyState < 2) {
      if (source.paused || source.ended) { this.releaseProbe(); this.analysis.keep(); }
      else if (this.probe && source.readyState < 2) this.endPreview(true);
      return;
    }
    const deck = this.deck(source);
    if (deck && this.canAnalyze()) {
      try {
        this.analysis.keep(deck, this.probe?.deck);
        this.analysis.sample(deck, current);
      } catch {
        // Analysis owns only its tap; a failed analyser never stops playback or a mix.
        try { this.analysis.keep(); } catch { /* Context ended. */ }
      }
    }
    if (!this.isEnabled()) return;
    if (deck && DJ_MIX_AVAILABLE) this.preanalyse(deck, next, binding.playback.state.queueState.nextEntity.value);
    const reason = this.unavailable(current, next);
    if (!next || reason || !profile.automatic || player.isCrossing.value) {
      const why = reason ?? (!profile.automatic ? "auto-disabled" : "native-crossfade");
      if (this.status.phase === "ready" || (!this.status.plan && this.status.reason !== why)) {
        this.publish({ phase: "idle", plan: null, reason: why });
      }
      return;
    }
    if (this.stockTiming) {
      const queueNext = binding.playback.state.queueState.nextEntity.value;
      if (player.currentContextEntityPair && queueNext) player.startTimeTracking(player.currentContextEntityPair, queueNext);
    }
    // The longest mix and the farthest eligible phrase edge together fit inside this window.
    if (source.duration - source.currentTime > 43 * source.playbackRate) {
      if (this.status.phase === "ready") this.publish({ phase: "idle", plan: null, reason: undefined });
      this.attempt = undefined;
      return;
    }
    const plan = this.plan(current, next, source);
    if (!plan) {
      if (!this.status.plan && this.status.reason !== "short-track") this.publish({ reason: "short-track" });
      return;
    }
    const remaining = plan.start - source.currentTime;
    if (remaining > .95) {
      this.attempt = undefined;
      if (this.status.phase === "ready" || this.status.reason === "no-next" || this.status.reason === "native-crossfade") {
        this.publish({ phase: "idle", plan: null, reason: undefined });
      }
      return;
    }
    if (this.status.phase === "idle") this.publish({ phase: "ready", plan, reason: plan.reason });
    if (remaining > .012 || source.duration - source.currentTime < .38 ||
        this.attempt === player.currentContextEntityPair || !usableDeck(deck)) return;
    this.attempt = player.currentContextEntityPair;
    this.requested = { from: current.id, to: next.id, plan, at: performance.now() };
    player.ticker.clearInterval();
    player.state.event.value = "ShouldAutomoveForward";
  }

  private tick = () => {
    const time = performance.now();
    if (!this.shouldTick() || this.inspecting || time - this.lastTick < 24) return;
    this.lastTick = time;
    this.inspecting = true;
    try {
      this.inspect();
    } catch {
      if (this.active) this.binding?.player.stopCrossing();
      this.analysis.keep();
      this.publish({ phase: "idle", plan: null, reason: "playback-error" });
    } finally {
      this.inspecting = false;
    }
  };

  private run = () => {
    this.timer = undefined;
    if (!this.shouldTick()) return;
    this.tick();
    const source = this.binding?.player.currentAudioElement.value;
    this.timer = setTimeout(this.run, source?.paused ? 220 : 70);
  };

  prepare = (player: Player, args: Play, recover: () => void) => {
    const binding = this.binding;
    if (!binding || binding.player !== player) return null;
    const currentAudio = player.currentAudioElement.value;
    AudioMix.cancelTempoReturn(currentAudio);
    if (!this.isEnabled()) return null;
    const nextTrack = binding.describe(args.currentContextEntityPair);
    this.releaseProbe();
    const method = args.currentContextEntityPair.lastChangeMethod;
    if (method !== "moveForward" && method !== "autoMoveForward") return null;
    const reject = (reason: Fallback) => {
      this.publish({ phase: "idle", plan: null, reason });
      return null;
    };
    if (this.active) return null;
    if (player.isCrossing.value) return reject("native-crossfade");
    const current = binding.describe(player.currentContextEntityPair);
    const next = nextTrack;
    const unavailable = this.unavailable(current, next);
    if (unavailable || !current || !next) return reject(unavailable ?? "no-next");
    const out = player.currentAudioElement.value;
    if (out.paused || out.seeking || out.readyState < 2 || out.ended) return reject("outgoing-ended");
    const profile = this.rules().profile;
    const request = this.requested;
    const matched = method === "autoMoveForward" && request?.from === current.id &&
      request.to === next.id && performance.now() - request.at < 4600;
    if (method === "moveForward" && !profile.manual) return reject("manual-disabled");
    if (method === "autoMoveForward" && !profile.automatic) return reject("auto-disabled");
    const plan = matched ? request.plan : this.plan(current, next, out, true);
    this.requested = undefined;
    if (!plan || out.duration - out.currentTime < .30) return reject("outgoing-ended");
    const incoming = player.currentMediaPlayer === player.firstMediaPlayer ? player.secondMediaPlayer : player.firstMediaPlayer;
    AudioMix.cancelTempoReturn(incoming.currentAudioElement.value);
    const source = this.deck(out), target = this.deck(incoming.currentAudioElement.value);
    if (!usableDeck(source) || !usableDeck(target) || !target.audioElement.paused) return reject("deck-unavailable");
    try {
      const launched = performance.now();
      const requestedPosition = args.currentContextEntityPair.positionSec ?? 0;
      const startingPlan: Plan = requestedPosition > .015 && (plan.mode === "dj" || plan.mode === "drop" || plan.strategy === "phrase")
        ? { ...plan, mode: plan.djProfile ? "classic" : "smart", strategy: plan.djProfile ? "safe" : undefined,
          inAt: requestedPosition, rate: 1, outRate: 1, reason: "requested-position" }
        : { ...plan, inAt: Math.max(requestedPosition, plan.inAt) };

      const to = target.audioElement;

      const position = startingPlan.mode === "dj" ? startingPlan.inAt + Math.max(0, Math.min(.25,
        (out.currentTime - startingPlan.start) + .075)) * incomingPerOutgoing(startingPlan) : startingPlan.inAt;
      const active: Active = {
        recover, plan: startingPlan, tracks: [current, next], from: out, to, launched, started: false, finishing: false,
        initialSource: to.src, preserveNativePosition: startingPlan.mode === "classic" && !startingPlan.djProfile || !!startingPlan.djProfile && position <= .015,
        removeListeners: () => {
          to.removeEventListener("playing", onPlaying);
          to.removeEventListener("error", onError);
        },
      };
      const onPlaying = () => this.maybeStart(active);
      const onError = () => {
        if (this.active !== active) return;
        // During CLASSIC startup the native owner can retry terminal network errors.
        // Recover only if the resulting native play promise rejects (failed below).
        if (!active.started && active.plan.mode === "classic" && !active.plan.djProfile) return;
        this.recoverTransport(active, "playback-error");
      };
      if (startingPlan.mode === "dj" && startingPlan.djProfile) active.mix = new AudioMix(source, target, startingPlan);
      this.active = active;
      to.addEventListener("playing", onPlaying);
      to.addEventListener("error", onError);
      this.publish({ phase: "preparing", plan: startingPlan, reason: startingPlan.reason, mixerPaths: 0, preparation: "starting" });
      return { position, token: active };
    } catch {
      this.cancel();
      this.publish({ reason: "playback-error" });
      return null;
    }
  };

  private maybeStart(active: Active) {
    if (this.active !== active || active.started || active.to.paused || active.to.seeking || active.to.readyState < 2) return;
    const preparationMs = performance.now() - active.launched;
    const remaining = (active.from.duration - active.from.currentTime) / active.from.playbackRate;
    const draft = active.plan;
    // The transport can start the second decoder a fraction of a beat late.
    // Re-anchor once, before the gain envelopes, against the actual outgoing clock.
    if (draft.mode === "dj" && !active.alignmentAttempted && preparationMs < 1050 && remaining > 1.20) {
      const goal = draft.inAt + Math.max(0, active.from.currentTime - draft.start + (draft.djProfile ? .018 : .055)) * incomingPerOutgoing(draft);
      if (goal > .02 && goal < (draft.djProfile ? draft.inAt + 1.2 : 2.1) &&
          Math.abs(goal - active.to.currentTime) > (draft.djProfile ? .024 : .085)) {
        active.alignmentAttempted = true;
        try {
          const from = this.deck(active.from), to = this.deck(active.to);
          if (!usableDeck(from) || !usableDeck(to)) throw Error("Phase setup requires both native decks");
          active.mix ??= new AudioMix(from, to, draft);
          active.to.currentTime = goal;
          return;
        } catch {
          this.recoverTransport(active, "playback-error");
          return;
        }
      }
    }
    const plan = beginWhenReady(draft, remaining, preparationMs / 1000, active.to.currentTime, active.from.currentTime);
    if (!plan) {
      // The next deck has already decoded and started. Losing the mix window is
      // not a reason to cancel valid playback and request that recording again.
      if (this.canKeepNativeStart(active)) {
        const player = this.binding?.player;
        this.cancel(player);
        this.publish({ reason: "late-start", lastTransition: {
          mode: draft.mode, strategy: draft.strategy, duration: 0, reason: "late-start", outcome: "cancelled",
        } });
        player?.stopCrossing(true, true);
      } else this.recoverTransport(active, "late-start");
      return;
    }
    try {
      const from = this.deck(active.from), to = this.deck(active.to);
      if (!usableDeck(from) || !usableDeck(to)) throw new Error("Audio graph is no longer available");
      if (active.mix && plan.mode !== draft.mode) { active.mix.cancel(); active.mix = undefined; }
      active.mix ??= new AudioMix(from, to, plan);
      active.mix.start(plan);
      active.plan = plan;
      active.started = true;
      const error = Math.abs(deckDelay(plan, active.from.currentTime, active.to.currentTime));
      const phaseResidual = plan.mode === "dj" && plan.tempoOffset > 0
        ? Math.abs(error - Math.round(error / plan.tempoOffset) * plan.tempoOffset) : undefined;
      this.publish({ phase: "mixing", plan, reason: plan.reason, preparationMs, phaseResidual, mixerPaths: 2, preparation: "decoded" });
    } catch {
      this.recoverTransport(active, "playback-error");
    }
  }

  private canKeepNativeStart(active: Active) {
    return keepPendingNativeStart(active.preserveNativePosition, active.initialSource, active.to.src,
      !!active.to.error, active.to.ended);
  }

  private recoverTransport(active: Active, reason: Fallback) {
    if (this.active !== active) return;
    this.cancel();
    this.publish({ reason, lastTransition: { mode: active.plan.mode, strategy: active.plan.strategy, duration: active.plan.duration, reason, outcome: "cancelled" } });

    active.recover();
  }

  started = (token: Active) => {
    this.maybeStart(token);
    return this.active === token;
  };

  failed = (token: Active) => {
    this.recoverTransport(token, "playback-error");
  };

  private complete(active: Active) {
    active.finishing = true;
    const tail = active.plan.mode === "reverb";
    this.publish({ mixerPaths: 1 });
    active.mix?.finish(tail, () => this.binding?.player.stopCrossing(true, true), () => {
      if (this.active !== active) return;
      this.active = undefined;
      active.removeListeners();
      this.publish({ phase: "idle", mixerPaths: 0, plan: null, reason: undefined, completed: this.status.completed + 1,
        lastTransition: { mode: active.plan.mode, strategy: active.plan.strategy, reason: active.plan.reason, duration: active.plan.duration, outcome: "completed" } });
    });
  }

  cancel = (player?: Player) => {
    if (player && this.binding?.player !== player) return false;
    const active = this.active;
    if (!active) return false;
    this.requested = undefined;
    this.active = undefined;
    active.removeListeners();
    active.mix?.cancel();
    this.publish({ phase: "idle", mixerPaths: 0, plan: null, interruptions: this.status.interruptions + 1, reason: "interrupted",
      lastTransition: { mode: active.plan.mode, strategy: active.plan.strategy, reason: "interrupted", duration: active.plan.duration, outcome: "cancelled" } });
    return true;
  };

  close = () => {
    this.closed = true;
    clearTimeout(this.timer);
    this.clockListener?.abort();
    this.monitor.dispose();
    this.releaseProbe(); this.analysis.stop();
    this.cancel();
  };
}
