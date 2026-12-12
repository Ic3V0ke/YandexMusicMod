import { load } from "js-yaml";
import { normalize } from "../match";
import { wordLinesToLrc, type TimedWord, type TimedWordLine } from "./types";

type MatchMetadata = { title: string; artist: string };

const CREDIT = /^\s*(?:作词|作曲|编曲|制作人|制作|混音|母带|监制|录音|和声|出品|发行|企划|统筹|OP|SP|Lyrics?\s+by|Composed\s+by|Produced\s+by|Written\s+by|Arranged\s+by)\s*[:：]/i;

function cleanLines(lines: TimedWordLine[], metadata: MatchMetadata): TimedWordLine[] {
  const result: TimedWordLine[] = [];
  for (const line of lines) {
    const words: TimedWord[] = [];
    for (const word of line.words) {
      if (!word.word.trim() || !Number.isFinite(word.start)) continue;
      const start = Math.max(0, word.start);
      const previous = words[words.length - 1];
      if (previous && start < previous.start) continue;
      const end = Number(word.end);
      words.push({ word: word.word, start, end: Number.isFinite(end) && end > start ? end : undefined });
    }
    const text = words.map((word) => word.word).join("").trim();
    if (!words.length || CREDIT.test(text)) continue;
    const normalized = normalize(text);
    const title = normalize(metadata.title);
    const firstArtist = normalize(metadata.artist.split(",")[0]!);
    if (
      (normalized === title && words[0]!.start < 500 && result.length === 0) ||
      normalized === normalize(`${metadata.title} - ${metadata.artist}`) ||
      (firstArtist && normalized.startsWith(title) && normalized.includes(firstArtist))
    ) {
      continue;
    }
    if (/[:：]\s*$/.test(text) && normalized === normalize(metadata.artist)) continue;
    result.push({
      start: words[0]!.start,
      end: Math.max(line.end, words.at(-1)!.end ?? words.at(-1)!.start),
      words,
    });
  }
  return result;
}

function finish(lines: TimedWordLine[], metadata: MatchMetadata): string | null {
  const cleaned = cleanLines(lines, metadata);
  return cleaned.length >= 2 ? wordLinesToLrc(cleaned, true) : null;
}

export function lyricsfileToLrc(raw: string, metadata: MatchMetadata): string | null {
  try {
    const document = load(raw) as any;
    if (!Array.isArray(document?.lines)) return null;
    const lines = document.lines.map((line: any) => ({
      start: Number(line.start_ms) || 0,
      end: Number(line.end_ms) || 0,
      words: (Array.isArray(line.words) ? line.words : []).map((word: any) => {
        const start = Number(word.start_ms);
        return {
          word: String(word.text ?? ""),
          start,
          end: Number.isFinite(Number(word.end_ms)) ? Number(word.end_ms) : undefined,
        };
      }),
    }));
    return finish(lines, metadata);
  } catch {
    return null;
  }
}

export function qrcToLrc(raw: string, metadata: MatchMetadata): string | null {
  const match = raw.match(/LyricContent="([\s\S]*?)"\s*(?:\/>|[a-zA-Z]+=)/);
  const body = (match?.[1] ?? raw)
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
  const lines: TimedWordLine[] = [];

  for (const text of body.split(/\r?\n/)) {
    const header = /^\[(\d+),(\d+)\](.*)$/.exec(text.trim());
    if (!header) continue;
    const rest = header[3]!;
    const words: TimedWord[] = [];
    let textStart = 0;
    for (const token of rest.matchAll(/\((\d+),(\d+)\)/g)) {
      const start = Number(token[1]);
      words.push({
        word: rest.slice(textStart, token.index),
        start,
        end: start + Number(token[2]),
      });
      textStart = token.index + token[0].length;
    }
    lines.push({ start: Number(header[1]), end: Number(header[1]) + Number(header[2]), words });
  }
  return finish(lines, metadata);
}

export function krcToLrc(raw: string, metadata: MatchMetadata): string | null {
  const lines: TimedWordLine[] = [];
  for (const text of raw.split(/\r?\n/)) {
    const header = /^\[(\d+),(\d+)\](.*)$/.exec(text.trim());
    if (!header) continue;
    const start = Number(header[1]);
    const rest = header[3]!;
    const words: TimedWord[] = [];
    const tokens = [...rest.matchAll(/<(\d+),(\d+),\d+>/g)];
    for (const [index, token] of tokens.entries()) {
      const offset = Number(token[1]);
      const duration = Number(token[2]);
      const textStart = token.index + token[0].length;
      words.push({
        word: rest.slice(textStart, tokens[index + 1]?.index ?? rest.length),
        start: start + offset,
        end: start + offset + duration,
      });
    }
    lines.push({ start, end: start + Number(header[2]), words });
  }
  return finish(lines, metadata);
}

const KRC_KEY = [0x40, 0x47, 0x61, 0x77, 0x5e, 0x32, 0x74, 0x47, 0x51, 0x36, 0x31, 0x2d, 0xce, 0xd2, 0x6e, 0x69];

export async function decodeKrc(base64: string): Promise<string> {
  const encoded = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  if (encoded.length < 8) throw new Error("Kugou вернул пустой KRC");
  const compressed = encoded.slice(4).map((byte, index) => byte ^ KRC_KEY[index % KRC_KEY.length]!);
  const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate"));
  return new Response(stream).text();
}
