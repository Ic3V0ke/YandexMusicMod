// Musixmatch Richsync: время отдельных слов, если оно доступно для найденного трека.

import { musixmatchApi } from "~/mod/features/ui/external-apis/musixmatch";
import type { AllMetaResponse } from "~/mod/features/ui/external-apis/musixmatch/models";
import { scoreCandidate, type MatchInfo } from "../match";
import { timingWeight } from "../words";
import { checkStatus, http } from "./http";
import { wordLinesToLrc, type SourceResult, type TimedWord, type TimedWordLine } from "./types";

function splitChunk(text: string, start: number, end: number): TimedWord[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const weights = words.map(timingWeight);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let cursor = start;
  return words.map((word, index) => {
    const wordStart = cursor;
    cursor += ((end - start) * weights[index]!) / total;
    return { word, start: wordStart, end: cursor };
  });
}

/** Richsync хранит секунды в ts/te и смещения токенов o относительно начала строки */
export function richsyncToLrc(body: unknown): string | null {
  let raw: unknown = body;
  if (typeof body === "string") {
    try {
      raw = JSON.parse(body);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(raw)) return null;

  const source = raw
    .filter((line) => Number.isFinite(Number(line?.ts)) && Array.isArray(line?.l))
    .sort((a, b) => Number(a.ts) - Number(b.ts));
  const lines: TimedWordLine[] = [];

  for (let lineIndex = 0; lineIndex < source.length; lineIndex++) {
    const line = source[lineIndex]!;
    const lineStart = Number(line.ts) * 1000;
    const nextLineStart = Number(source[lineIndex + 1]?.ts) * 1000;
    const declaredEnd = Number(line.te) * 1000;
    const chunks = line.l.map((chunk: any) => ({
      text: String(chunk?.c ?? ""),
      start: lineStart + (Number.isFinite(Number(chunk?.o)) ? Number(chunk.o) : 0) * 1000,
    }));
    const words: TimedWord[] = [];

    for (let index = 0; index < chunks.length; index++) {
      const chunk = chunks[index]!;
      if (!chunk.text.trim()) continue;
      const nextStart = chunks[index + 1]?.start ?? Infinity;
      const fallbackEnd = [nextStart, declaredEnd, nextLineStart].find(
        (end) => Number.isFinite(end) && end > chunk.start,
      );
      const end = fallbackEnd ?? chunk.start + 250;
      words.push(...splitChunk(chunk.text, chunk.start, end));
    }

    if (!words.length) continue;
    const end = Math.max(words.at(-1)!.end, Number.isFinite(declaredEnd) ? declaredEnd : 0);
    lines.push({ start: lineStart, end, words });
  }

  return lines.length >= 2 ? wordLinesToLrc(lines) : null;
}

export async function lookupMusixmatch(info: MatchInfo): Promise<SourceResult | null> {
  const config = await musixmatchApi.getAllMetaRequest(
    info.title,
    info.artists[0] ?? "",
    info.durationSec || undefined,
  );
  if (config.isErr()) return null;

  const response = await http({
    url: config.value.url,
    method: "GET",
    headers: config.value.headers as Record<string, string>,
    timeoutMs: 5500,
  });
  if (!checkStatus(response, "Musixmatch")) return null;
  if (response.data?.message?.header?.status_code !== 200) return null;

  const body = response.data.message.body as AllMetaResponse;
  const track = body?.macro_calls?.["matcher.track.get"]?.message?.body?.track;
  if (!track) return null;
  const matched = {
    title: String(track.track_name ?? ""),
    artist: String(track.artist_name ?? ""),
    duration: Number(track.track_length) || 0,
  };
  const score = scoreCandidate(info, {
    trackName: matched.title,
    artistName: matched.artist,
    duration: matched.duration,
    albumName: track.album_name,
  });
  if (score === null || score < 0.65) return null;

  const richsync = body.macro_calls["track.richsync.get"]?.message?.body?.richsync;
  const lrc = richsyncToLrc(richsync?.richsync_body);
  if (!lrc) return null;

  const lyrics = body.macro_calls["track.lyrics.get"]?.message?.body?.lyrics;
  const plain =
    typeof lyrics?.lyrics_body === "string" && lyrics.lyrics_body.trim() ? lyrics.lyrics_body.trim() : undefined;
  return { source: "musixmatch", lrc, wordLevel: true, plain, matched };
}
