import { parseLrc, type LyricLine } from "./lrc";
import { timeLines, type WordTiming } from "./words";

export const TIMELINE_VERSION = 2;
export type SyncQuality = "word" | "audio" | "estimated" | "line" | "unsynced";
export type TimelineLine = {
  quality: Exclude<SyncQuality, "unsynced">;
  words: WordTiming[];
};
export type LyricsTimeline = {
  version: typeof TIMELINE_VERSION;
  quality: Exclude<SyncQuality, "unsynced">;
  lines: LyricLine[];
  timing: TimelineLine[];
};

const lexical = (value: string) => value.replace(/[\s\p{P}\p{S}]/gu, "");

function hasCompressedLines(lines: LyricLine[], durationMs: number) {
  const sung = lines.filter(line => lexical(line.text).length >= 5);
  if (sung.length < 8) return false;
  let burst = 0, crowded = 0;
  for (let i = 1; i < sung.length; i++) {
    const gap = sung[i]!.t - sung[i - 1]!.t;
    if (gap < 210) {
      burst++;
      crowded++;
      if (burst >= 6) return true;
    } else burst = 0;
  }
  const first = sung[0]!.t, last = sung.at(-1)!.t;
  return crowded >= (sung.length - 1) * .42 ||
    sung.length >= 14 && durationMs > 40000 && last < durationMs * .42 &&
    (last - first) / (sung.length - 1) < 730;
}

/** Source tags may precede the line for a pickup, but must describe this recording. */
export function readSourceLines(lrc: string, durationMs: number, allowWords = true): LyricLine[] {
  const lines = parseLrc(lrc);
  if (lines.length > 650 || lines.some((line) => line.text.length > 800)) return [];
  const limit = durationMs > 0 ? durationMs + 1600 : 3600_000;
  if (lines.some((line) => line.text && line.t > limit) || hasCompressedLines(lines, durationMs)) return [];

  return lines.map((line, index) => {
    const words = line.wordTimes;
    const next = lines[index + 1];
    const nextWord = next?.wordTimes?.[0]?.t;
    const sameOnset = next?.t === line.t;
    const nextStart = next && nextWord !== undefined && Math.abs(nextWord - next.t) <= 1000 ? nextWord : next?.t;
    const lastStart = Math.min(limit, sameOnset ? line.t + 15500 : (nextStart ?? line.t + 15500) + 60);
    const valid = allowWords && words?.length && words.length <= 160 &&
      lexical(words.map((word) => word.text).join("")) === lexical(line.text) &&
      words[0]!.t <= line.t + 1500 &&
      words.every((word, i) => word.t >= Math.max(0, line.t - 1000) && word.t <= lastStart &&
        (i === 0 || word.t >= words[i - 1]!.t) && (word.end === undefined || word.end <= limit) &&
        word.text.split(/\s+/).filter((part) => lexical(part)).length <= 1) &&
      (sameOnset || (nextStart ?? Infinity) >= words[0]!.t);
    if (valid || !words) return line;
    return { t: line.t, text: line.text };
  });
}

function timelineQuality(timing: readonly TimelineLine[]): LyricsTimeline["quality"] {
  return timing.some((line) => line.quality === "word") ? "word"
    : timing.some((line) => line.quality === "audio") ? "audio"
    : timing.some((line) => line.quality === "estimated") ? "estimated" : "line";
}

/** Infer only inside each line's own interval; never borrow time from the next line. */
export function prepareTimeline(
  lines: LyricLine[],
  durationMs: number,
  options: { estimatedLines?: boolean; alignment?: "audio" | "estimated" } = {},
): LyricsTimeline {
  const aligned = timeLines(lines, durationMs);
  const timing = lines.map((line, index): TimelineLine => {
    const prepared = aligned[index]!;
    if (prepared.exact) return { quality: options.alignment ?? "word", words: prepared.words };
    const next = lines[index + 1];
    const nextOnset = next ? Math.min(next.t, next.wordTimes?.[0]?.t ?? next.t) : durationMs;
    const stop = durationMs > line.t ? Math.min(nextOnset, durationMs) : nextOnset;
    if (!lexical(line.text) || !Number.isFinite(stop) || stop <= line.t) {
      return { quality: options.estimatedLines ? "estimated" : "line", words: [] };
    }
    const words = prepared.words
      .filter(word => lexical(word.text) && word.start >= line.t && word.start < stop)
      .map(word => word.end > stop ? { ...word, end: stop } : word)
      .filter(word => word.end > word.start);
    // Fewer than ~1 visual frame per word is not a credible individual timing.
    // The line retains its timestamp, even if this particular window is unusable.
    if (!words.length || words.length !== prepared.words.length || stop - line.t < words.length * 20) {
      return { quality: options.estimatedLines ? "estimated" : "line", words: [] };
    }
    return { quality: "estimated", words };
  });

  return { version: TIMELINE_VERSION, quality: timelineQuality(timing), lines, timing };
}

/** Upgrade old cached line-only rows in memory; no request, migration or re-render loop. */
export function fillMissingWordTiming(timeline: LyricsTimeline, durationMs: number): LyricsTimeline {
  if (!timeline.timing.some((row, i) => row.quality === "line" && lexical(timeline.lines[i]?.text ?? ""))) return timeline;
  const estimated = prepareTimeline(timeline.lines, durationMs);
  const timing = timeline.timing.map((row, i) =>
    row.quality === "line" && estimated.timing[i]?.quality === "estimated" ? estimated.timing[i]! : row);
  return { ...timeline, timing, quality: timelineQuality(timing) };
}

/** Switch the highlight at a measured word onset even when a provider shows the next line early. */
export function highlightLines(timeline: LyricsTimeline): LyricLine[] {
  let previous = 0;
  return timeline.lines.map((line, index) => {
    const timing = timeline.timing[index]!;
    const t = timing.quality === "word" || timing.quality === "audio"
      ? timing.words[0]?.start ?? line.t
      : line.t;
    previous = Math.max(previous, t);
    return { ...line, t: previous };
  });
}

/** Timeline jumps clear visual state and never replay crossed cues in a burst. */
export function isTimelineJump(previousMs: number | null, timeMs: number, wallMs: number, rate: number) {
  return previousMs === null || timeMs < previousMs - 1 ||
    timeMs - previousMs > Math.min(350, Math.max(70, wallMs * Math.max(1, rate) + 60));
}
