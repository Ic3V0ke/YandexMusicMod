// Общий формат ответа источников текстов

export type SourceId = "lrclib" | "deezer" | "netease" | "genius";

export const SOURCE_NAMES: Record<SourceId, string> = {
  lrclib: "LRCLIB",
  deezer: "Deezer",
  netease: "NetEase",
  genius: "Genius",
};

export type SourceResult = {
  source: SourceId;
  /** LRC. Если wordLevel, в строках есть пословные метки "<mm:ss.xx>слово" */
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
  return `${String(minutes).padStart(2, "0")}:${seconds.toFixed(2).padStart(5, "0")}`;
}

// Строка показывается чуть раньше первого слова, чтобы её успели прочитать
const LINE_EARLY_MS = 300;
// Если между строками тишина дольше, показываем проигрыш
const GAP_MS = 4500;

/** Пословная разметка в расширенный LRC: "[00:12.10]<00:12.40>Я<00:12.60> <00:12.70>самый<00:13.10> ..." */
export function wordLinesToLrc(lines: TimedWordLine[]): string {
  const out: string[] = [];
  let previousStart = -1;
  let previousEnd = 0;

  for (const line of lines) {
    const words = line.words.filter((word) => word.word.trim());
    if (words.length === 0) continue;
    const first = words[0]!.start;

    if (previousStart >= 0 && first - previousEnd > GAP_MS) out.push(`[${lrcTime(previousEnd + 400)}]`);

    const lineStart = Math.max(previousStart + 10, first - LINE_EARLY_MS, 0);
    const body = words.map((word) => `<${lrcTime(word.start)}>${word.word.trim()}<${lrcTime(Math.max(word.end, word.start + 40))}>`).join(" ");
    out.push(`[${lrcTime(lineStart)}]${body}`);

    previousStart = lineStart;
    previousEnd = Math.max(line.end, words[words.length - 1]!.end);
  }

  return out.join("\n");
}

/** Строки с временем начала в обычный LRC */
export function linesToLrc(lines: Array<{ ms: number; text: string }>): string {
  return lines.map((line) => `[${lrcTime(line.ms)}]${line.text.trim()}`).join("\n");
}
