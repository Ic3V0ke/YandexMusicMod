// Информация о текущем треке из плеера Яндекс Музыки

import { searchProperty } from "~/mod/features/utils/react-fiber-search.js";

import type { MatchInfo } from "./match";
import { getSonata } from "~/mod/features/stats/playback";

const PLAYER_SELECTOR = 'section[data-test-id="PLAYERBAR_DESKTOP"]';
const COVER_SELECTOR = '[data-test-id="PLAYERBAR_DESKTOP_COVER_CONTAINER"] img';
const DESCRIPTION_SELECTOR = '[class*="description_"]';

export type TrackInfo = MatchInfo & {
  /** Идентификатор трека без суффикса альбома */
  id: string;
  coverUri: string;
  averageColor: string;
  /** false для подкастов и аудиокниг, для них тексты не ищем */
  isMusic: boolean;
};

export type TrackReadResult = { status: "ok"; track: TrackInfo } | { status: "ad" } | { status: "none" };

/** Дешёвый отпечаток текущего трека. Меняется при смене обложки или названия в плеере */
export function getTrackSignature(): string {
  const meta = readSonataMeta();
  if (meta?.id) return `sonata|${meta.id}|${meta.title ?? ""}`;

  const player = document.querySelector(PLAYER_SELECTOR);
  if (!player) return "";

  const cover = player.querySelector<HTMLImageElement>(COVER_SELECTOR);
  const description = player.querySelector(DESCRIPTION_SELECTOR);
  return `${cover?.getAttribute("src") ?? ""}|${description?.textContent ?? ""}`;
}

/** Сведения о треке из метаданных Яндекса (entityMeta плеера или ответ /tracks) */
export function trackInfoFromMeta(meta: any): TrackInfo {
  const artists: string[] = Array.from((meta?.artists ?? []) as ArrayLike<any>)
    .filter((artist) => artist && !artist.composer)
    .map((artist) => String(artist.name ?? "").trim())
    .filter(Boolean);
  const firstAlbum = meta?.albums?.[0];
  const averageColor =
    typeof meta?.averageColor === "string"
      ? meta.averageColor
      : (meta?.averageColor?.color ?? meta?.derivedColors?.average ?? "");

  return {
    id: String(meta?.id ?? "").split(":")[0]!,
    title: String(meta?.title ?? "").trim(),
    version: String(meta?.version ?? "").trim(),
    artists,
    album: String(firstAlbum?.title ?? "").trim(),
    durationSec: Number(meta?.durationMs) > 0 ? Number(meta.durationMs) / 1000 : 0,
    coverUri: String(meta?.coverUri ?? firstAlbum?.coverUri ?? ""),
    averageColor: typeof averageColor === "string" ? averageColor : "",
    isMusic: !/podcast|audiobook|book|episode/i.test(String(meta?.type ?? "music")),
    ...(typeof meta?.language === "string" ? { language: meta.language } : {}),
  };
}

/** Метаданные текущего трека из контроллера плеера. Работают на любой странице, в том числе в полноэкранном плеере */
export function readSonataMeta(): any | null {
  try {
    return getSonata()?.state?.queueState?.currentEntity?.value?.entity?.data?.meta ?? null;
  } catch {
    return null;
  }
}

export function readNextLyricsTrack(): TrackInfo | null {
  const queue = getSonata()?.state?.queueState;
  if (queue?.repeat?.value === "one") return null;
  const pair = queue?.nextEntity?.value;
  const meta = pair?.entity?.data?.meta;
  if (!meta?.id || !meta.title || pair.entity.isAvailable === false || meta.smartPreviewParams) return null;
  const track = trackInfoFromMeta(meta);
  return track.isMusic && track.artists.length > 0 && track.durationSec > 0 ? track : null;
}

function metaToResult(meta: any): TrackReadResult {
  if (!meta || !meta.id) return { status: "none" };
  if (meta.title === "Промокод Upgrade") return { status: "ad" };
  return { status: "ok", track: trackInfoFromMeta(meta) };
}

export function readTrackInfo(): TrackReadResult {
  const fromSonata = metaToResult(readSonataMeta());
  if (fromSonata.status !== "none") return fromSonata;

  const player = document.querySelector(PLAYER_SELECTOR);
  if (!player) return { status: "none" };

  let props: any;
  try {
    props = searchProperty(player, "entityMeta");
  } catch {
    return { status: "none" };
  }

  return metaToResult(props?.entityMeta);
}

/** Ссылка на обложку из шаблона Яндекса с "%%" */
export function coverUrl(uri: string, size = 200): string {
  if (!uri) return "";
  return "https://" + uri.replace(/^https?:\/\//, "").replace("%%", `${size}x${size}`);
}
