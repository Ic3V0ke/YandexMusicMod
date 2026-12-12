import { getYandexLyrics, isPaywallLyrics } from "~/mod/features/utils/api";
import { parseLrc } from "../lrc";
import type { TrackInfo } from "../track";
import type { SourceResult } from "./types";
import { scheduleRequest, type RequestContext } from "../requests";

export async function lookupYandex(track: TrackInfo, context?: RequestContext): Promise<SourceResult | null> {
  const response = await scheduleRequest(() => getYandexLyrics({ id: track.id }, context?.signal), context);
  if (!response || isPaywallLyrics(response.text)) return null;
  const matched = {
    title: track.title + (track.version ? ` (${track.version})` : ""),
    artist: track.artists.join(", "),
    duration: track.durationSec,
    album: track.album,
  };
  if (!response.synced) return { source: "yandex", plain: response.text, matched };
  const lines = parseLrc(response.text);
  if (!lines.length) return null;
  const wordLines = lines.filter((line) => line.wordTimes?.length);
  const plain = lines.filter((line) => line.text).map((line) => line.text).join("\n");
  return {
    source: "yandex",
    lrc: response.text,
    wordLevel: wordLines.length > 0,
    plain,
    matched,
  };
}
