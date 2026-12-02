import { describe, expect, test } from "bun:test";
import { machineTranslate } from "../src/mod/features/lyrics/machine";
import {
  alignTranslation,
  isTranslatable,
  resolveAutomaticTranslation,
  resolveBestTranslation,
} from "../src/mod/features/lyrics/translation";
import type { LyricLine } from "../src/mod/features/lyrics/lrc";

function googleResponse(lines: string[], original: string[]) {
  return {
    status: 200,
    data: [[[lines.join("\n"), original.join("\n")]], null, "en"],
  };
}

const bingPage = `IG:"TEST_IG" data-iid="translator.5023" params_AbusePreventionHelper = [1794902519578,"TEST_TOKEN",3600000]`;

describe("automatic Russian translation", () => {
  test("keeps line boundaries in a batched Google response", async () => {
    (globalThis as any).window = {
      yandexMusicMod: {
        axios: async () => googleResponse(["раз два", "три четыре"], ["one two", "three four"]),
      },
    };
    const result = await machineTranslate(["one two", "three four"]);
    expect(result).toEqual({ provider: "Google", lines: ["раз два", "три четыре"] });
  });

  test("falls back to Bing after Google rate limiting", async () => {
    let googleCalls = 0;
    let bingCalls = 0;
    (globalThis as any).window = {
      yandexMusicMod: {
        axios: async ({ url }: { url: string }) => {
          if (url.includes("translate.googleapis.com")) {
            googleCalls++;
            return { status: 429, data: "rate limited" };
          }
          if (url.includes("www.bing.com/translator")) return { status: 200, data: bingPage };
          if (url.includes("www.bing.com/ttranslatev3")) {
            bingCalls++;
            return { status: 200, data: [{ translations: [{ text: "первый\nвторой", to: "ru" }] }] };
          }
          throw new Error(`Unexpected URL: ${url}`);
        },
      },
    };
    const result = await machineTranslate(["first unique line", "second unique line"]);
    expect(result).toEqual({ provider: "Bing", lines: ["первый", "второй"] });
    expect(googleCalls).toBe(1);
    expect(bingCalls).toBe(1);
  });

  test("recovers every line when Bing merges a batch", async () => {
    const translated: string[] = [];
    (globalThis as any).window = {
      yandexMusicMod: {
        axios: async ({ url, data }: { url: string; data?: string }) => {
          if (url.includes("translate.googleapis.com")) return { status: 429, data: "rate limited" };
          if (url.includes("www.bing.com/translator")) return { status: 200, data: bingPage };
          const text = new URLSearchParams(data).get("text")!;
          translated.push(text);
          const russian = text === "alpha unique" ? "альфа" : text === "beta unique" ? "бета" : "альфа бета";
          return { status: 200, data: [{ translations: [{ text: russian, to: "ru" }] }] };
        },
      },
    };
    const result = await machineTranslate(["alpha unique", "beta unique"]);
    expect(result.lines).toEqual(["альфа", "бета"]);
    expect(translated).toEqual(["alpha unique\nbeta unique", "alpha unique", "beta unique"]);
  });

  test("uses machine translation after a Genius miss, caches it and keeps sync", async () => {
    let googleCalls = 0;
    (globalThis as any).window = {
      yandexMusicMod: {
        axios: async ({ url }: { url: string }) => {
          if (url.includes("api.genius.com")) return { status: 200, data: { response: { sections: [] } } };
          googleCalls++;
          return googleResponse(
            ["маленький свет", "мы идём домой", "ночь тиха"],
            ["a little light", "we walk home", "the night is quiet"],
          );
        },
      },
    };
    const track = { title: "Automatic cache song", version: "", artists: ["Test Artist"], album: "", durationSec: 100 };
    const original = ["a little light", "we walk home", "the night is quiet"];
    const result = await resolveBestTranslation(track, original);
    expect(result?.provider).toBe("Google");
    expect(result?.russian).toEqual(["маленький свет", "мы идём домой", "ночь тиха"]);
    expect(await resolveAutomaticTranslation(track, original)).toBe(result);
    expect(googleCalls).toBe(1);

    const lines: LyricLine[] = original.map((text, index) => ({ t: index * 3000 + 1000, text }));
    const aligned = alignTranslation(lines, result!, 100000)!;
    expect(aligned.map((line) => line.text)).toEqual(result!.russian);
    expect(aligned.map((line) => line.t)).toEqual(lines.map((line) => line.t));
  });

  test("offers translation for non-Russian scripts but not for Russian lyrics", () => {
    expect(isTranslatable(["知らない言葉を覚えてゆくたび"])).toBe(true);
    expect(isTranslatable(["a little light in the distance"])).toBe(true);
    expect(isTranslatable(["Вдалеке горит маленький огонёк"])).toBe(false);
  });
});
