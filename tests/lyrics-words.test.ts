import { describe, expect, test } from "bun:test";
import { countSyllables, timeLine, timeLines, timingWeight } from "../src/mod/features/lyrics/words";
import type { LyricLine } from "../src/mod/features/lyrics/lrc";

describe("Russian syllable timing", () => {
  test("counts adjacent vowels and sung hyphenated repeats", () => {
    const cases: Record<string, number> = {
      свет: 1,
      поэт: 2,
      поэзия: 4,
      аист: 2,
      аэропорт: 4,
      "а-а-а": 3,
      "о-о": 2,
      "м-м-м": 3,
    };
    for (const [word, syllables] of Object.entries(cases)) expect(countSyllables(word)).toBe(syllables);
  });

  test("keeps English silent-e handling and gives Russian clitics less weight", () => {
    expect(countSyllables("make")).toBe(1);
    expect(countSyllables("little")).toBe(2);
    expect(timingWeight("и")).toBeLessThan(timingWeight("свет"));
    expect(timingWeight("снова")).toBe(2);
  });

  test("does not let minimum word duration overlap fast words", () => {
    const result = timeLine({ t: 0, text: "раз два три четыре пять шесть семь восемь" }, 900);
    for (let index = 0; index < result.words.length - 1; index++) {
      expect(result.words[index]!.end).toBeLessThanOrEqual(result.words[index + 1]!.start + 0.001);
      expect(result.words[index]!.end).toBeGreaterThan(result.words[index]!.start);
    }
  });

  test("uses neighbouring tempo instead of stretching an isolated long interval", () => {
    const lines: LyricLine[] = [
      { t: 0, text: "раз два три четыре" },
      { t: 1500, text: "пять шесть семь восемь" },
      { t: 3000, text: "девять десять" },
    ];
    const isolated = timeLine(lines[2]!, 12000).words;
    const local = timeLines(lines, 12000)[2]!.words;
    expect(local.at(-1)!.start).toBeLessThan(isolated.at(-1)!.start);
    expect(local.at(-1)!.end).toBeLessThanOrEqual(12000);
  });

  test("uses the next exact word start when the source has no word end", () => {
    const result = timeLine(
      {
        t: 900,
        text: "раз два",
        wordTimes: [
          { t: 1000, text: "раз" },
          { t: 1400, text: "два" },
        ],
      },
      2000,
    );
    expect(result.words[0]!.end).toBe(1400);
    expect(result.words[1]!.end).toBe(2000);
  });

  test("leaves exact source timings unchanged", () => {
    const line: LyricLine = {
      t: 900,
      text: "Точные слова",
      wordTimes: [
        { t: 1000, end: 1400, text: "Точные" },
        { t: 1500, end: 1900, text: "слова" },
      ],
    };
    expect(timeLines([line], 5000)[0]).toEqual(timeLine(line, 5000));
  });
});
