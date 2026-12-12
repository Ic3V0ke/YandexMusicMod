import { prepareTimeline, type LyricsTimeline } from "./timeline";

type Change = { index: number; source: number[]; corrected: number[] };

// Confirmed against the user's Centuries recording (Fall Out Boy, 19152669).
// The two chorus windows match acoustically at +60 s; their original word
// tags do not. The video clock is calibrated by visible word contacts (not
// the rounded player timer). Values are rounded vocal-onset estimates.
const changes: readonly Change[] = [
  { index: 4, source: [10400,10478,10588,10769,11212], corrected: [10840,10990,11250,11700,12260] },
  { index: 13, source: [42110,42187,42354,42688,43165,43354], corrected: [42110,42187,42354,42688,43630,44010] },
  { index: 24, source: [70650,70762,70874,71062,71442], corrected: [70840,70990,71250,71700,72260] },
];

export function refineRecordingLyrics(timeline: LyricsTimeline, id: string, durationMs: number, source?: string): LyricsTimeline {
  if (id !== "19152669" || source !== "lrclib" || Math.abs(durationMs - 228760) > 400 ||
      timeline.quality !== "word") return timeline;

  // If the provider changes the markup, stop applying this measurement.
  for (const { index, source, corrected } of changes) {
    const line = timeline.lines[index], words = line?.wordTimes;
    if (!words || line.t !== source[0] || words.length !== source.length ||
        words.some((word, i) => word.t !== source[i]) ||
        corrected.at(-1)! >= (timeline.lines[index + 1]?.t ?? Infinity)) return timeline;
  }

  const lines = timeline.lines.slice();
  for (const { index, corrected } of changes) {
    const line = lines[index]!;
    lines[index] = {
      ...line, t: corrected[0]!,
      wordTimes: line.wordTimes!.map((word,i) => corrected[i] === word.t ? word : { ...word, t: corrected[i]!, end: undefined }),
    };
  }
  const rebuilt = prepareTimeline(lines, durationMs);
  const timing = timeline.timing.slice();
  for (const { index } of changes) {
    const row = rebuilt.timing[index];
    if (row?.quality !== "word") return timeline;
    timing[index] = { ...row, quality: "audio" };
  }
  return { ...timeline, lines, timing };
}
