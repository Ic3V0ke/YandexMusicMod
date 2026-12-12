import type { Deck } from "./mix";

type Command = "play" | "next" | "previous" | "auto" | "native";
type Stage = "command" | "selected" | "descriptor-start" | "descriptor-ready" | "descriptor-error" |
  "hook-start" | "hook-end" | "core-play" | "core-ready" | "core-error" |
  "release-start" | "release-end" | "release-error" | "descriptor-refresh" | "startup-retry" | "canplay-wait" | "canplay-end" | "element-play" |
  "loadstart" | "canplay" | "playing" | "waiting" | "stalled" | "error" | "emptied" |
  "mirror-preload" | "mirror-promote" | "mirror-release" | "mirror-failed" |
  "seeked" | "decoder-network" | "renderer-network" | "preview" | "preview-wait" |
  "preview-released" | "preview-timeout" | "transition-recovery" | "clock" | "pcm" | "output" | "timeout";
type TraceEvent = { ms: number; stage: Stage; op: number; a?: number; b?: number; c?: number };
type Result = "waiting" | "started" | "superseded" | "cancelled" | "timeout" | "error";
type Report = { session: number; origin: number; op: number; action: Command; from?: string; to?: string;
  elapsed: number; result: Result; events: TraceEvent[] };
type Operation = { id: number; action: Command; at: number; from?: string; to?: string;
  media?: HTMLMediaElement; elementPlay: boolean; initialTime?: number; moved: boolean;
  pcm: boolean; output: boolean; saved: boolean; lastSample: number };

const CAPACITY = 384;
const SLOW_MS = 2500;
const MAX_MS = 45000;
const session = Date.now();
const events = new Array<TraceEvent>(CAPACITY);
const watched = new WeakSet<HTMLMediaElement>();
const mediaSlots = new WeakMap<HTMLMediaElement, number>();
const previewCodes = ["idle", "waiting", "loading", "capturing", "ready", "unavailable"];
let head = 0;
let sequence = 0;
let mediaCount = 0;
let current: Operation | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let decks: readonly Deck[] = [];
let currentTrack: string | undefined;
let readCurrent: (() => { media: HTMLMediaElement; track?: string }) | undefined;
let probe: { input: AudioNode; node: AnalyserNode; deck: Deck } | undefined;
const samples = new Float32Array(512);

function trackId(value: unknown) {
  const id = typeof value === "number" || typeof value === "string" ? String(value) : "";
  return /^\d{1,20}$/.test(id) ? id : undefined;
}

function mark(stage: Stage, a?: number, b?: number, c?: number, op = current?.id ?? 0) {
  events[head++ % CAPACITY] = { ms: Math.round(performance.now()), stage, op, a, b, c };
}

function snapshot() {
  return Array.from({ length: Math.min(CAPACITY, head) },
    (_, i) => events[(Math.max(0, head - CAPACITY) + i) % CAPACITY]!);
}

function save(operation: Operation, result: Result) {
  const elapsed = Math.round(performance.now() - operation.at);
  if (elapsed < SLOW_MS) return;
  const report: Report = { session, origin: Math.round(performance.timeOrigin), op: operation.id, action: operation.action,
    from: operation.from, to: operation.to, elapsed, result,
    events: snapshot().filter(event => event.ms >= operation.at - 1600 && (!event.op || event.op === operation.id)) };
  try { window.yavibePlaybackDiagnostics?.save(report); } catch { /* Local tracing is optional. */ }
}

function disconnectProbe() {
  if (!probe) return;
  try { probe.input.disconnect(probe.node); } catch { /* The owning context can close first. */ }
  probe = undefined;
}

function finish(result: Result) {
  if (!current) return;
  save(current, result);
  clearTimeout(timer);
  timer = undefined;
  current = undefined;
  disconnectProbe();
}

function rms(analyser: AnalyserNode) {
  analyser.getFloatTimeDomainData(samples);
  let power = 0;
  for (const sample of samples) power += sample * sample;
  return Math.sqrt(power / samples.length);
}

function sampleStart(operation: Operation) {
  const { media } = operation;
  if (!media || !operation.elementPlay || media.paused || media.seeking || media.readyState < 2) return;
  const now = performance.now();
  const position = media.currentTime;
  operation.initialTime ??= position;
  if (!operation.moved && Math.abs(position - operation.initialTime) >= .025) {
    operation.moved = true;
    mark("clock", mediaSlots.get(media), Math.round(position * 1000));
  }
  if (now - operation.lastSample < 35) return;
  operation.lastSample = now;
  const deck = decks.find(deck => deck.audioElement === media);
  if (deck?.context.state !== "running" || !deck.config.useAnalyser) return;
  try {
    if (!operation.pcm && deck.sourceNode) {
      if (probe?.deck !== deck) {
        disconnectProbe();
        const node = new AnalyserNode(deck.context, { fftSize: 512 });
        deck.sourceNode.connect(node);
        probe = { node, input: deck.sourceNode, deck };
      }
      const level = rms(probe.node);
      if (level > .00055) {
        operation.pcm = true;
        mark("pcm", mediaSlots.get(media), Math.round(level * 1e6));
        disconnectProbe();
      }
    }
    if (!operation.output && !media.muted && media.volume > 0) {
      const level = rms(deck.analyserNode);
      if (level > .00055) {
        operation.output = true;
        mark("output", mediaSlots.get(media), Math.round(level * 1e6));
      }
    }
  } catch { disconnectProbe(); }
}

function poll() {
  timer = undefined;
  const operation = current;
  if (!operation) return;
  sampleStart(operation);
  const elapsed = performance.now() - operation.at;
  if (operation.moved && operation.output) return finish("started");
  if (elapsed >= MAX_MS) {
    mark("timeout");
    return finish("timeout");
  }
  if (elapsed >= SLOW_MS && !operation.saved) {
    operation.saved = true;
    save(operation, "waiting");
  }
  timer = setTimeout(poll, operation.elementPlay ? 55 : 200);
}

function begin(action: Command) {
  if (action === "play" && current?.action === "play" && performance.now() - current.at < 125) return current;
  finish("superseded");
  const from = readCurrent?.()?.track ?? currentTrack;
  current = { id: ++sequence, action, at: performance.now(), from, elementPlay: false, moved: false,
    pcm: false, output: false, saved: false, lastSample: 0 };
  mark("command", ["play", "next", "previous", "auto", "native"].indexOf(action));
  timer = setTimeout(poll, 200);
  return current;
}

function watch(media: HTMLMediaElement) {
  if (watched.has(media)) return;
  watched.add(media);
  mediaSlots.set(media, ++mediaCount);
  const stages = ["loadstart", "canplay", "playing", "waiting", "stalled", "error", "emptied", "seeked"] as const;
  for (const stage of stages) media.addEventListener(stage, () => {
    if (current?.media !== media && !["waiting", "stalled", "emptied"].includes(stage)) return;
    mark(stage, mediaSlots.get(media), media.readyState, media.networkState, current?.media === media ? current.id : 0);
    if (current?.media !== media) return;
    if (stage === "error" && media.error?.code !== 2) finish("error");
    else if (stage === "seeked") current.initialTime = undefined;
    else if (stage === "playing") sampleStart(current);
  });
  media.addEventListener("yasp-event", event => {
    if (current?.media !== media) return;
    const name = (event as CustomEvent<{ name?: unknown }>).detail?.name;
    if (typeof name !== "string") return;
    const network = /network|download|fetch|request|retry|buffer|stream|load/i.test(name);
    if (network) mark("decoder-network", mediaSlots.get(media), media.readyState, media.networkState);
  });
}

export const playbackTrace = {
  command(action: Command) { begin(action); },
  pause() { finish("cancelled"); },
  resume() {
    const active = readCurrent?.();
    if (!active) return;
    const operation = begin("play");
    operation.media = active.media;
    operation.to = active.track;
    operation.elementPlay = true;
    watch(active.media);
  },
  restart() {
    const active = readCurrent?.();
    if (current?.action !== "previous" || !active) return;
    current.media = active.media;
    current.to = active.track;
    current.elementPlay = true;
    watch(active.media);
  },
  select(id: unknown) {
    const track = trackId(id);
    if (current?.to && current.to !== track) finish("superseded");
    const operation = current ?? begin("native");
    operation.to = track;
    if (track) currentTrack = track;
    mark("selected");
    return operation.id;
  },
  attach(op: number, media: HTMLMediaElement) {
    if (current?.id !== op) return;
    if (current.media !== media) {
      disconnectProbe();
      current.media = media;
      current.elementPlay = current.moved = current.pcm = current.output = false;
      current.initialTime = undefined;
    }
    watch(media);
    mark("core-play", mediaSlots.get(media), media.readyState, media.networkState);
  },
  stage(op: number | undefined, stage: Stage) {
    if (op !== undefined) mark(stage, undefined, undefined, undefined, op);
  },
  media(media: HTMLMediaElement | undefined, stage: Stage) {
    if (!media || current?.media !== media) return;
    if (stage === "element-play") current.elementPlay = true;
    mark(stage, mediaSlots.get(media), media.readyState, media.networkState);
  },
  preview(state: string) { mark("preview", previewCodes.indexOf(state)); },
  bind(nativeDecks: readonly Deck[], getCurrent: typeof readCurrent) {
    if (decks !== nativeDecks) disconnectProbe();
    decks = nativeDecks;
    readCurrent = getCurrent;
  },
  snapshot,
};

declare global {
  interface Window {
    __yavibePlaybackTrace?: typeof playbackTrace;
    yavibePlaybackDiagnostics?: { save: (report: Report) => void };
  }
}

window.__yavibePlaybackTrace = playbackTrace;
window.addEventListener("pagehide", () => finish("cancelled"));
try {
  new PerformanceObserver(list => {
    if (!current) return;
    for (const row of list.getEntries() as PerformanceResourceTiming[]) {
      let host: string;
      try { host = new URL(row.name).hostname; } catch { continue; }
      if (!/(?:^|\.)(?:strm\.yandex\.(?:net|ru)|cdn\.yandex\.net|music\.yandex\.net)$/.test(host)) continue;
      if (!["audio", "video", "fetch", "xmlhttprequest"].includes(row.initiatorType)) continue;
      mark("renderer-network", row.responseStatus || undefined, Math.round(row.duration),
        row.responseStart ? Math.round(row.responseStart - row.startTime) : undefined);
    }
  }).observe({ type: "resource" });
} catch { /* Resource Timing can be unavailable. */ }

document.addEventListener("click", event => {
  const button = event.target instanceof Element ? event.target.closest("[data-yavibe-wave-play]") : null;
  if (button?.getAttribute("data-test-id") === "PLAY_BUTTON") playbackTrace.command("play");
}, { capture: true });
