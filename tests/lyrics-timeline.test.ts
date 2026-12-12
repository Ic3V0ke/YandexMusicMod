import { describe, expect, test } from "bun:test";
import { isEntryFresh } from "../src/mod/features/lyrics/cache";
import { findActiveLine, parseLrc, serializeLrc } from "../src/mod/features/lyrics/lrc";
import { pickBest } from "../src/mod/features/lyrics/match";
import { lyricsKey } from "../src/mod/features/lyrics/provider";
import { scheduleRequest } from "../src/mod/features/lyrics/requests";
import { highlightLines, isTimelineJump, prepareTimeline, readSourceLines } from "../src/mod/features/lyrics/timeline";
import type { TrackInfo } from "../src/mod/features/lyrics/track";

const track: TrackInfo = {
  id: "1", title: "Daylight", version: "", album: "Night", artists: ["The Runners"], durationSec: 160,
  coverUri: "", averageColor: "", isMusic: true,
};

describe("lyrics timeline", () => {
  test("keeps supplied short ends, repeated words and source offset", () => {
    const lines = readSourceLines(
      "[offset:+100]\n[00:00.100]♪\n[00:02.500]<00:03.000>раз<00:03.023> <00:03.080>раз\n" +
      "[00:04.000]<00:04.300>小<00:04.500>夜\n[00:08.000]♪", 12_000,
    );
    const result = prepareTimeline(lines, 12_000);
    expect(result.quality).toBe("word");
    const words = result.timing[1]!.words;
    expect(words.map(({ start }) => start)).toEqual([2900, 2980]);
    expect(words[0]).toMatchObject({ end: 2923, endFromSource: true });
    expect(words[1]!.endFromSource).toBe(false);
    expect(result.timing[2]!.words.map(({ spaceBefore }) => spaceBefore)).toEqual([false, false]);
    expect(findActiveLine(highlightLines(result), 2899)).toBe(0);
    expect(findActiveLine(highlightLines(result), 2900)).toBe(1);
    expect(lines.at(-1)).toMatchObject({ t: 7900, text: "" });
  });

  test("rejects partial, reversed or out-of-range word tags without losing valid lines", () => {
    const lines = readSourceLines("[00:01.00]First <00:01.40>words\n[00:02.00]<00:02.50>then <00:02.10>again\n" +
      "[00:03.00]<00:03.00>another <10:00.00>word", 90_000);
    expect(lines).toHaveLength(3);
    expect(lines.every(line => !line.wordTimes)).toBe(true);
    expect(readSourceLines("[00:12.00]first\n[04:00.00]other", 90_000)).toEqual([]);
  });

  test("does not stretch inferred words across long instrumental intervals", () => {
    const timeline = prepareTimeline(parseLrc("[00:01.00]тишина после слов\n[00:19.70]снова есть голос"), 24_000);
    expect(timeline.quality).toBe("estimated");
    expect(timeline.timing[0]!.words.at(-1)!.end).toBeLessThan(12_000);
    expect(timeline.timing[1]!.words.at(-1)!.end).toBeLessThanOrEqual(24_000);
  });

  test("keeps a well-bounded estimate explicitly approximate", () => {
    const timeline = prepareTimeline(parseLrc("[00:01.00]и слышу тебя\n[00:02.70]снова голос"), 4000);
    expect(timeline.timing[0]!.quality).toBe("estimated");
    const words = timeline.timing[0]!.words;
    expect(words[0]!.start).toBe(1000);
    expect(words[0]!.end - 1000).toBeLessThan(words[1]!.end - words[1]!.start);
    expect(words.at(-1)!.end).toBeLessThanOrEqual(2700);
  });

  test("rejects a compressed timeline and keeps valid word times when a neighbouring line is malformed", () => {
    const collapsed = Array.from({ length: 20 }, (_, i) =>
      `[00:02.${String(i * 35).padStart(3, "0")}]Разметка другой песни ${i}`).join("\n");
    expect(readSourceLines(collapsed, 180_000)).toEqual([]);
    const mixed = readSourceLines("[00:02.00]<00:02.10>first<00:02.20> <00:02.31>word\n" +
      "[00:04.00]<00:11.00>too <00:12.00>late\n[00:06.00]third line", 20_000);
    expect(mixed[1]!.wordTimes).toBeUndefined();
    expect(parseLrc(serializeLrc(mixed))[0]?.wordTimes).toEqual(mixed[0]!.wordTimes!);
  });

  test("skips crossed events on discontinuities", () => {
    expect(isTimelineJump(1900, 1920, 14, 1.4)).toBe(false);
    expect(isTimelineJump(1900, 925, 14, 1.4)).toBe(true);
    expect(isTimelineJump(1900, 2390, 14, .65)).toBe(true);
  });

});

describe("lyrics recording identity", () => {
  const normal = { trackName: "Daylight", artistName: "The Runners", albumName: "Night", duration: 160 };

  test("takes recording metadata before added timing", () => {
    const candidates = [
      { ...normal, trackName: "Daylight Live", syncedLyrics: "[00:00]Живая версия" },
      { ...normal, artistName: "Another Artist", syncedLyrics: "[00:00]Другая запись" },
      { ...normal, albumName: "Compilation", duration: 168, syncedLyrics: "[00:00]Другой монтаж" },
      normal,
    ];
    expect(pickBest(track, candidates)).toEqual(normal);
  });

  test("distinguishes slowed, sped-up and named remixes", () => {
    expect(pickBest({ ...track, version: "Slowed" }, [{ ...normal, trackName: "Daylight (Sped Up)" }])).toBeNull();
    expect(pickBest({ ...track, version: "Alice Remix" }, [{ ...normal, trackName: "Daylight (Boris Remix)" }])).toBeNull();
    expect(pickBest({ ...track, version: "Alice Remix" }, [{ ...normal, trackName: "Daylight (Alice Remix)" }])).not.toBeNull();
  });

  test("cache identity changes with edition and duration", () => {
    expect(lyricsKey({ ...track, version: "Instrumental" })).not.toBe(lyricsKey(track));
    expect(lyricsKey({ ...track, durationSec: 160.19 })).not.toBe(lyricsKey(track));
  });

  test("negative results expire sooner than a completed search with lyrics", () => {
    const fetchedAt = Date.now() - 21 * 60 * 1000;
    expect(isEntryFresh({ v: 8, kind: "miss", fetchedAt })).toBe(false);
    expect(isEntryFresh({ v: 8, kind: "plain", plain: "Первый куплет", fetchedAt })).toBe(true);
  });
});

test("the current recording overtakes speculative network work and cancelled jobs never start", async () => {
  const releases: Array<() => void> = [];
  const network = Array.from({ length: 4 }, () =>
    scheduleRequest(() => new Promise<void>((resolve) => { releases.push(resolve); })),
  );
  const order: string[] = [];
  const request = (name: string, priority: number, signal = new AbortController().signal) =>
    scheduleRequest(async () => { order.push(name); }, { priority: () => priority, signal });
  const next = request("next", 0);
  const current = request("current", 1);
  const obsolete = new AbortController();
  const cancelled = request("obsolete", 1, obsolete.signal).catch(() => undefined);
  obsolete.abort();

  await Promise.resolve();
  expect(releases).toHaveLength(4);
  releases[0]!();
  await current;
  expect(order).toEqual(["current"]);
  for (const release of releases.slice(1)) release();
  await Promise.all([...network, next, cancelled]);
  expect(order).toEqual(["current", "next"]);
});
