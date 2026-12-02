// Общий формат ответа источников текстов

export type SourceId = "yandex" | "lrclib" | "deezer" | "musixmatch" | "netease" | "qq" | "kugou" | "genius";

export const SOURCE_NAMES: Record<SourceId, string> = {
  yandex: "Яндекс Музыка",
  lrclib: "LRCLIB",
  deezer: "Deezer",
  musixmatch: "Musixmatch",
  netease: "NetEase",
  qq: "QQ Music",
  kugou: "Kugou",
  genius: "Genius",
};

export type SourceResult = {
  source: SourceId;
  /** LRC. Если wordLevel, в строках есть пословные метки "<mm:ss.xxx>слово" */
  lrc?: string | undefined;
  wordLevel?: boolean;
  plain?: string | undefined;
  instrumental?: boolean;
  matched: { title: string; artist: string; duration: number };
};

/** Слово с точным временем звучания, мс */
export type TimedWord = { start: number; end: number; word: string };
export type TimedWordLine = { start: number; end: number; words: TimedWord[] };

export function lrcTime(ms: number): string {
  const total = Math.max(0, ms) / 1000;
  const minutes = Math.floor(total / 60);
  const seconds = total - minutes * 60;
  return `${String(minutes).padStart(2, "0")}:${seconds.toFixed(3).padStart(6, "0")}`;
}

// Строка показывается чуть раньше первого слова, чтобы её успели прочитать
const LINE_EARLY_MS = 300;
// Если между строками тишина дольше, показываем проигрыш
const GAP_MS = 4500;

function wordsToLrc(words: Array<{ t: number; end?: number; text: string }>): string {
  return words
    .map((word) => `<${lrcTime(word.t)}>${word.text.trim()}<${lrcTime(Math.max(word.end ?? 0, word.t + 40))}>`)
    .join(" ");
}

/** Пословная разметка в расширенный LRC: "[00:12.100]<00:12.400>Я<00:12.600> <00:12.700>самый<00:13.100> ..." */
export function wordLinesToLrc(lines: TimedWordLine[], preserveSpacing = false): string {
  const out: string[] = [];
  let previousStart = -1;
  let previousEnd = 0;

  for (const line of lines) {
    const words = line.words.filter((word) => word.word.trim());
    if (words.length === 0) continue;
    const first = words[0]!.start;

    if (previousStart >= 0 && first - previousEnd > GAP_MS) out.push(`[${lrcTime(previousEnd + 400)}]`);

    const lineStart = Math.max(previousStart + 10, first - LINE_EARLY_MS, 0);
    const body = preserveSpacing
      ? words
          .map((word) => `<${lrcTime(word.start)}>${word.word}<${lrcTime(Math.max(word.end, word.start + 40))}>`)
          .join("")
      : wordsToLrc(words.map((word) => ({ t: word.start, end: word.end, text: word.word })));
    out.push(`[${lrcTime(lineStart)}]${body}`);

    previousStart = lineStart;
    previousEnd = Math.max(line.end, words[words.length - 1]!.end);
  }

  return out.join("\n");
}

/** Сохраняет исходные таймкоды строк и миллисекунды слов после переноса ритма между версиями */
export function lyricLinesToLrc(lines: Array<import("../lrc").LyricLine>): string {
  return lines
    .map((line) => {
      const start = `[${lrcTime(line.t)}]`;
      if (!line.text) return start;
      return start + (line.wordTimes?.length ? wordsToLrc(line.wordTimes) : line.text);
    })
    .join("\n");
}

/** Строки с временем начала в обычный LRC */
export function linesToLrc(lines: Array<{ ms: number; text: string }>): string {
  return lines.map((line) => `[${lrcTime(line.ms)}]${line.text.trim()}`).join("\n");
}
