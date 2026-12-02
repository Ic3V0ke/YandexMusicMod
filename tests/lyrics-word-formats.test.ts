import { describe, expect, test } from "bun:test";
import { createRequire } from "node:module";
import { deflateSync } from "node:zlib";
import { parseLrc, stripWordTags } from "../src/mod/features/lyrics/lrc";
import { hasExactWords } from "../src/mod/features/lyrics/provider";
import { decodeKrc, krcToLrc, lyricsfileToLrc, qrcToLrc } from "../src/mod/features/lyrics/sources/word-formats";
import type { TrackInfo } from "../src/mod/features/lyrics/track";

const { decodeQrc, transformDesBlocks } = createRequire(import.meta.url)("../src/mod/lyrics-codec.cjs");
const metadata = { title: "Song", artist: "Singer" };
const qrcBody = `[ti:Song]
[1000,1000]Hello (1000,200)world(1200,500)
[2500,1000]Second (2500,200)line(2700,600)
`;
const qrc = `<?xml version="1.0"?><QrcInfos><LyricInfo><Lyric_1 LyricContent="${qrcBody}"/></LyricInfo></QrcInfos>`;

function encryptQrc(raw: string): string {
  const compressed = deflateSync(Buffer.from(raw));
  const data = Buffer.alloc(Math.ceil(compressed.length / 8) * 8);
  compressed.copy(data);
  transformDesBlocks(data, Buffer.from("!@#)(*$%"), true);
  transformDesBlocks(data, Buffer.from("123ZXC!@"), false);
  transformDesBlocks(data, Buffer.from("!@#)(NHL"), true);
  return data.toString("hex");
}

function encodeKrc(raw: string): string {
  const key = [0x40, 0x47, 0x61, 0x77, 0x5e, 0x32, 0x74, 0x47, 0x51, 0x36, 0x31, 0x2d, 0xce, 0xd2, 0x6e, 0x69];
  const compressed = deflateSync(Buffer.from(raw));
  const data = Buffer.concat([Buffer.from("krc1"), compressed]);
  for (let i = 4; i < data.length; i++) data[i] ^= key[(i - 4) % key.length]!;
  return data.toString("base64");
}

const track = {
  id: "1",
  title: "Song",
  version: "",
  artists: ["Singer"],
  album: "",
  durationSec: 200,
  coverUri: "",
  averageColor: "",
  isMusic: true,
} satisfies TrackInfo;

describe("ready word-level sources", () => {
  test("reads LRCLIB Lyricsfile words without changing their time", () => {
    const yaml = `version: '1.0'
lines:
- text: Hello world
  start_ms: 1000
  end_ms: 1700
  words:
  - text: 'Hello '
    start_ms: 1000
  - text: world
    start_ms: 1200
- text: Second line
  start_ms: 2500
  end_ms: 3300
  words:
  - text: 'Second '
    start_ms: 2500
  - text: line
    start_ms: 2700
`;
    const lines = parseLrc(lyricsfileToLrc(yaml, metadata)!).filter((line) => line.text);
    expect(lines).toHaveLength(2);
    expect(lines[0]!.wordTimes!.map((word) => word.text)).toEqual(["Hello", "world"]);
    expect(lines[0]!.wordTimes![0]!.t).toBe(1000);
    expect(lines[1]!.wordTimes![1]!.t).toBe(2700);
  });

  test("decodes QQ DES and restores exact words", () => {
    const vector = Buffer.from([0xfd, 0x0e, 0x64, 0x06, 0x65, 0xbe, 0x74, 0x13, 0x77, 0x63, 0x3b, 0x02, 0x45, 0x4e, 0x70, 0x7a]);
    transformDesBlocks(vector, Buffer.from("TEST!KEY"), true);
    expect(vector).toEqual(Buffer.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 1, 2, 3, 4, 5, 6]));
    const decoded = decodeQrc(encryptQrc(qrc));
    const lines = parseLrc(qrcToLrc(decoded, metadata)!).filter((line) => line.text);
    expect(lines[0]!.text).toBe("Hello world");
    expect(lines[0]!.wordTimes!.map((word) => [word.text, word.t, word.end])).toEqual([
      ["Hello", 1000, 1200],
      ["world", 1200, 1700],
    ]);
    expect(lines[1]!.wordTimes![1]!.t).toBe(2700);
  });

  test("decodes Kugou KRC and does not insert spaces into CJK words", async () => {
    const raw = `[1000,1500]<0,200,0>Hello <200,200,0>world<400,300,0>
[3000,1000]<0,200,0>Second<200,300,0> line
`;
    const decoded = await decodeKrc(encodeKrc(raw));
    expect(decoded).toBe(raw);
    const lines = parseLrc(krcToLrc(decoded, metadata)!).filter((line) => line.text);
    expect(lines[0]!.wordTimes!.map((word) => [word.text, word.t, word.end])).toEqual([
      ["Hello", 1000, 1200],
      ["world", 1200, 1400],
    ]);

    const chinese = `[1000,1000]你(1000,200)好(1200,200)世(1400,200)界(1600,200)
[2500,1000]再(2500,200)见(2700,200)
`;
    expect(parseLrc(qrcToLrc(chinese, metadata)!).filter((line) => line.text)[0]!.text).toBe("你好世界");
  });

  test("removes service titles from word sources", () => {
    const raw = `[0,50]Snakes (Wavedash Remix|Explicit) - Arcane/PVRIS (MIYAVI)(0,50)\n${qrcBody}`;
    const lines = parseLrc(qrcToLrc(raw, { title: "Snakes (Wavedash Remix|Explicit)", artist: "Arcane, PVRIS" })!).filter(
      (line) => line.text,
    );
    expect(lines[0]!.text).toBe("Hello world");
  });

  test("labels only complete word timing for the matching recording", () => {
    const lrc = qrcToLrc(qrc, metadata)!;
    const result = { source: "qq" as const, lrc, wordLevel: true, matched: { ...metadata, duration: 200 } };
    expect(hasExactWords(result, track)).toBe(true);
    expect(hasExactWords({ ...result, matched: { ...metadata, duration: 160 } }, track)).toBe(false);
    expect(parseLrc(stripWordTags(lrc)).every((line) => !line.wordTimes)).toBe(true);
    expect(
      hasExactWords({ ...result, lrc: "[00:01.00]Hello\n[00:02.00]Second" }, track),
    ).toBe(false);
  });

  test("fetches QQ and Kugou through their public endpoints", async () => {
    (globalThis as any).window = {
      yandexMusicMod: {
        decodeQrc: async (hex: string) => {
          try {
            return { ok: true, text: decodeQrc(hex) };
          } catch (error) {
            return { ok: false, error: String(error) };
          }
        },
        axios: async (config: any) => {
          const url = String(config.url);
          if (url.includes("client_search_cp")) {
            return {
              status: 200,
              data: {
                data: {
                  song: {
                    list: [{ songname: "Song", songid: 1, songmid: "abc", interval: 200, singer: [{ name: "Singer" }] }],
                  },
                },
              },
            };
          }
          if (config.method === "POST") {
            return { status: 200, data: { "music.musichallSong.PlayLyricInfo.GetPlayLyricInfo": { data: { lyric: encryptQrc(qrc) } } } };
          }
          if (url.includes("mobileservice.kugou.com")) {
            return {
              status: 200,
              data: {
                data: {
                  info: [{ hash: "abc", album_audio_id: 1, duration: 200, songname: "Song", singername: "Singer" }],
                },
              },
            };
          }
          if (url.includes("krcs.kugou.com")) {
            return { status: 200, data: { candidates: [{ id: "1", accesskey: "key", song: "Song", singer: "Singer", duration: 200000 }] } };
          }
          if (url.includes("lyrics.kugou.com/download")) {
            return { status: 200, data: { fmt: "krc", content: encodeKrc("[1000,1000]<0,200,0>Hello <200,300,0>world\n[2500,1000]<0,200,0>Second <200,300,0>line\n") } };
          }
          throw new Error(`Unexpected URL ${url}`);
        },
      },
    };
    const info = { title: "Song", version: "", artists: ["Singer"], album: "", durationSec: 200 };
    const { lookupQq } = await import("../src/mod/features/lyrics/sources/qq");
    const { lookupKugou } = await import("../src/mod/features/lyrics/sources/kugou");
    const qq = await lookupQq(info);
    const kugou = await lookupKugou(info);
    expect(qq?.wordLevel).toBe(true);
    expect(kugou?.wordLevel).toBe(true);
    expect(parseLrc(qq!.lrc!).filter((line) => line.text)).toHaveLength(2);
    expect(parseLrc(kugou!.lrc!).filter((line) => line.text)[0]!.wordTimes![1]!.t).toBe(1200);
  });
});
