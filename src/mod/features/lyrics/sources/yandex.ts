import { getYandexLyrics, isPaywallLyrics } from "~/mod/features/utils/api";
import { parseLrc } from "../lrc";
import type { TrackInfo } from "../track";
import type { SourceResult } from "./types";

export async function lookupYandex(track: TrackInfo): Promise<SourceResult | null> {
  const response = await getYandexLyrics({ id: track.id });
  if (!response || isPaywallLyrics(response.text)) return null;
  const matched = {
    title: track.title + (track.version ? ` (${track.version})` : ""),
    artist: track.artists.join(", "),
    duration: track.durationSec,
  };
  if (!response.synced) return { source: "yandex", plain: response.text, matched };
  const lines = parseLrc(response.text);
  if (!lines.length) return null;
  const wordLines = lines.filter((line) => line.wordTimes?.length);
  const plain = lines.filter((line) => line.text).map((line) => line.text).join("\n");
  return {
    source: "yandex",
    lrc: response.text,
    wordLevel: wordLines.length >= 2,
    plain,
    matched,
  };
}
