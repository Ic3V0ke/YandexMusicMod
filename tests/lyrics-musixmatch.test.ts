import { describe, expect, test } from "bun:test";
import { parseLrc } from "../src/mod/features/lyrics/lrc";
import { lookupMusixmatch, richsyncToLrc } from "../src/mod/features/lyrics/sources/musixmatch";

const richsyncBody = JSON.stringify([
  {
    ts: 10,
    te: 12,
    l: [
      { c: "Я", o: 0 },
      { c: "вижу свет", o: 0.5 },
    ],
  },
  {
    ts: 14,
    te: 15.5,
    l: [
      { c: "и", o: 0 },
      { c: "снова", o: 0.2 },
      { c: "тёмная ночь", o: 0.7 },
    ],
  },
]);

describe("Musixmatch Richsync", () => {
  test("converts token offsets and splits multi-word chunks without overlaps", () => {
    const lines = parseLrc(richsyncToLrc(richsyncBody)!).filter((line) => line.text);
    expect(lines).toHaveLength(2);
    expect(lines[0]!.text).toBe("Я вижу свет");
    expect(lines[0]!.wordTimes!.map((word) => word.text)).toEqual(["Я", "вижу", "свет"]);
    expect(lines[0]!.wordTimes![0]!.t).toBe(10000);
    expect(lines[0]!.wordTimes![0]!.end).toBe(10500);
    expect(lines[0]!.wordTimes![1]!.end).toBe(11500);
    expect(lines[0]!.wordTimes![2]!.end).toBe(12000);
    expect(lines[1]!.wordTimes!.at(-1)!.end).toBe(15500);
  });

  test("rejects malformed and incomplete richsync", () => {
    expect(richsyncToLrc("not json")).toBeNull();
    expect(richsyncToLrc(JSON.stringify([{ ts: 10, te: 12, l: [{ c: "Одна строка", o: 0 }] }]))).toBeNull();
  });

  test("uses richsync from the matched track through the mod network bridge", async () => {
    let requestedUrl = "";
    (globalThis as any).window = {
      yandexMusicMod: {
        axios: async ({ url }: { url: string }) => {
          requestedUrl = url;
          return {
            status: 200,
            data: {
              message: {
                header: { status_code: 200 },
                body: {
                  macro_calls: {
                    "matcher.track.get": {
                      message: {
                        body: {
                          track: {
                            track_name: "Звезда по имени Солнце",
                            artist_name: "Кино",
                            track_length: 225,
                            album_name: "Звезда по имени Солнце",
                          },
                        },
                      },
                    },
                    "track.richsync.get": {
                      message: { body: { richsync: { richsync_body: richsyncBody, richsync_language: "ru" } } },
                    },
                    "track.lyrics.get": {
                      message: { body: { lyrics: { lyrics_body: "Я вижу свет\nи снова тёмная ночь" } } },
                    },
                  },
                },
              },
            },
          };
        },
      },
    };
    const result = await lookupMusixmatch({
      title: "Звезда по имени Солнце",
      version: "",
      artists: ["Кино"],
      album: "",
      durationSec: 225,
    });
    expect(requestedUrl).toContain("macro.subtitles.get");
    expect(result?.source).toBe("musixmatch");
    expect(result?.wordLevel).toBe(true);
    expect(parseLrc(result!.lrc!).filter((line) => line.text)).toHaveLength(2);
    expect(result?.plain).toContain("Я вижу свет");
  });
});
