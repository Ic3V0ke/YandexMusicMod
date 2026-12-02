import { describe, expect, test } from "bun:test";
import {
  alignTranslation,
  isEnglish,
  resolveTranslation,
  type Translation,
} from "../src/mod/features/lyrics/translation";
import type { LyricLine } from "../src/mod/features/lyrics/lrc";

const translation = (original: string[], russian: string[]): Translation => ({
  v: 1,
  original,
  russian,
  url: "https://genius.com/example-lyrics",
  title: "Example",
  fetchedAt: Date.now(),
});

describe("Russian translation timing", () => {
  test("keeps interludes and rebuilds word times inside the source vocal interval", () => {
    const lines: LyricLine[] = [
      { t: 0, text: "" },
      {
        t: 5000,
        text: "A little light",
        wordTimes: [
          { t: 5100, end: 5400, text: "A" },
          { t: 5500, end: 5800, text: "little" },
          { t: 5900, end: 6800, text: "light" },
        ],
      },
      { t: 9000, text: "" },
    ];
    const result = alignTranslation(lines, translation(["A little light"], ["Крошечный огонёк во тьме"]), 20000)!;
    expect(result.map((line) => line.t)).toEqual([0, 5000, 9000]);
    expect(result[0]).toEqual({ t: 0, text: "" });
    expect(result[1]!.wordTimes!.map((word) => word.text)).toEqual(["Крошечный", "огонёк", "во", "тьме"]);
    expect(result[1]!.wordTimes![0]!.t).toBe(5100);
    expect(result[1]!.wordTimes!.at(-1)!.end).toBeCloseTo(6800);
    expect(result[1]!.wordTimes).not.toBe(lines[1]!.wordTimes);
    for (const word of result[1]!.wordTimes!) {
      expect(word.end!).toBeGreaterThan(word.t);
      expect(word.end!).toBeLessThanOrEqual(6800.001);
    }
  });

  test("matches punctuation, apostrophes and repeats without dropping translated words", () => {
    const result = alignTranslation(
      [
        { t: 0, text: "I'm here!" },
        { t: 3000, text: "Stay with me" },
        { t: 6000, text: "I'm here" },
      ],
      translation(["I’m here", "Stay with me"], ["Я рядом", "Останься со мной"]),
      10000,
    )!;
    expect(result.map((line) => line.text)).toEqual(["Я рядом", "Останься со мной", "Я рядом"]);
  });

  test("handles split and joined English lines", () => {
    const joined = alignTranslation(
      [{ t: 1000, text: "The night is dark but I see you" }],
      translation(["The night is dark", "But I see you"], ["Ночь темна", "Но вижу я тебя"]),
      8000,
    )!;
    expect(joined.map((line) => line.text).join(" ")).toBe("Ночь темна Но вижу я тебя");
    expect(joined[1]!.t).toBeGreaterThan(joined[0]!.wordTimes!.at(-1)!.t);
    const split = alignTranslation(
      [
        { t: 1000, text: "The night is dark" },
        { t: 4000, text: "But I see you" },
      ],
      translation(["The night is dark but I see you"], ["Ночь темна но вижу я тебя"]),
      8000,
    )!;
    expect(split.map((line) => line.text).join(" ")).toBe("Ночь темна но вижу я тебя");
  });

  test("keeps every phrase through a line boundary that differs between sources", () => {
    const result = alignTranslation(
      [
        { t: 1000, text: "You saw the light" },
        { t: 3000, text: "And then we walked away together" },
      ],
      translation(
        ["You saw the light and then", "We walked away together"],
        ["Ты видел свет и после", "Мы вместе прочь ушли"],
      ),
      8000,
    )!;
    expect(result.map((line) => line.text)).toEqual(["Ты видел свет и после", "Мы вместе прочь ушли"]);
    expect(result[0]!.wordTimes!.at(-1)!.end).toBeLessThanOrEqual(result[1]!.wordTimes![0]!.t);
  });

  test("keeps a real pause between original words", () => {
    const result = alignTranslation(
      [
        {
          t: 900,
          text: "One two",
          wordTimes: [
            { t: 1000, end: 1100, text: "One" },
            { t: 3000, end: 3200, text: "two" },
          ],
        },
      ],
      translation(["One two"], ["раз два"]),
      5000,
    )!;
    expect(result[0]!.wordTimes![0]!.end).toBe(1100);
    expect(result[0]!.wordTimes![1]!.t).toBe(3000);
    expect(result[0]!.wordTimes![1]!.end).toBe(3200);
  });

  test("stretches translated rhythm over a held note instead of using a flat average", () => {
    const result = alignTranslation(
      [
        {
          t: 900,
          text: "I love you",
          wordTimes: [
            { t: 1000, end: 1100, text: "I" },
            { t: 1200, end: 3000, text: "love" },
            { t: 3200, end: 3400, text: "you" },
          ],
        },
      ],
      translation(["I love you"], ["Я люблю тебя"]),
      5000,
    )!;
    const held = result[0]!.wordTimes![1]!;
    const uniformDuration = (2400 * 2) / 4.45;
    expect(held.end! - held.t).toBeGreaterThan(uniformDuration * 1.15);
    expect(result[0]!.wordTimes![0]!.t).toBe(1000);
    expect(result[0]!.wordTimes!.at(-1)!.end).toBe(3400);
  });

  test("keeps punctuation pauses in the translated rhythm", () => {
    const lines: LyricLine[] = [
      {
        t: 900,
        text: "One two",
        wordTimes: [
          { t: 1000, end: 1100, text: "One" },
          { t: 3000, end: 3200, text: "two" },
        ],
      },
    ];
    const plain = alignTranslation(lines, translation(["One two"], ["раз два"]), 5000)!;
    const punctuated = alignTranslation(lines, translation(["One two"], ["раз, два"]), 5000)!;
    expect(punctuated[0]!.wordTimes![1]!.t).toBeGreaterThan(plain[0]!.wordTimes![1]!.t);
  });

  test("refuses unrelated lyrics and mismatched translation structures", () => {
    const source = [{ t: 0, text: "Different version" }];
    expect(alignTranslation(source, translation(["Completely unrelated"], ["Другой текст"]), 10000)).toBeNull();
    expect(alignTranslation(source, translation(["Different version"], ["Другой", "текст"]), 10000)).toBeNull();
  });

  test("enables translation for Latin lyrics and leaves Russian lyrics alone", () => {
    expect(isEnglish(["There is a light in the distance"])).toBe(true);
    expect(isEnglish(["Вдалеке горит огонёк"])).toBe(false);
    expect(isEnglish([])).toBe(false);
  });
});

test("lookup checks the linked original, rejects fragments, deduplicates requests and caches success", async () => {
  const original = ["A little light in the distance", "We can walk through the rain", "You will always be beside me"];
  const russian = ["Крошечный свет вдалеке", "Мы пройдём сквозь дождь вдвоём", "Ты всегда останешься рядом со мной"];
  const dom = (lines: string[]) => ({ tag: "root", children: lines.flatMap((line) => [line, { tag: "br" }]) });
  let calls = 0;
  (globalThis as any).window = {
    yandexMusicMod: {
      axios: async ({ url }: { url: string }) => {
        calls++;
        await new Promise((resolve) => setTimeout(resolve, 1));
        if (url.includes("search/multi"))
          return {
            status: 200,
            data: {
              response: {
                sections: [
                  {
                    hits: [
                      { result: { id: 1, title: "Русский перевод" } },
                      { result: { id: 2, title: "Русский перевод" } },
                      { result: { id: 3, title: "Русский перевод" } },
                    ],
                  },
                ],
              },
            },
          };
        const id = Number(url.match(/songs\/(\d+)/)![1]);
        if (id === 10)
          return {
            status: 200,
            data: {
              response: { song: { title: "Test Song", artist_names: "Test Artist", lyrics: { dom: dom(original) } } },
            },
          };
        return {
          status: 200,
          data: {
            response: {
              song: {
                language: "ru",
                lyrics_state: "complete",
                title: "Русский перевод",
                url: "https://genius.com/test-lyrics",
                song_relationships: [
                  {
                    relationship_type: "translation_of",
                    songs: [{ id: 10, title: id === 1 ? "Wrong song" : "Test Song", artist_names: "Test Artist" }],
                  },
                ],
                lyrics: { dom: dom(id === 2 ? ["Обрывок"] : russian) },
              },
            },
          },
        };
      },
    },
  };
  const track = { title: "Test Song", artists: ["Test Artist"], version: "", album: "", durationSec: 100 };
  const [one, two] = await Promise.all([resolveTranslation(track), resolveTranslation(track)]);
  expect(one?.russian).toEqual(russian);
  expect(one).toBe(two);
  const before = calls;
  expect((await resolveTranslation(track))?.original).toEqual(original);
  expect(calls).toBe(before);
});

test("network failures and misses remain retryable", async () => {
  let status = 500;
  let calls = 0;
  (globalThis as any).window = {
    yandexMusicMod: {
      axios: async () => {
        calls++;
        return { status, data: { response: { sections: [] } } };
      },
    },
  };
  const track = { title: "Retry Song", artists: ["Test Artist"], version: "", album: "", durationSec: 100 };
  await expect(resolveTranslation(track)).rejects.toThrow();
  status = 200;
  expect(await resolveTranslation(track)).toBeNull();
  expect(await resolveTranslation(track)).toBeNull();
  expect(calls).toBe(3);
});
