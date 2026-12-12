// Genius: самая полная база текстов, особенно русского рэпа, но только без таймкодов.
// Используется API мобильного приложения с гостевым токеном (тот же, что в external-apis/genius).

import { normalize, scoreCandidate, titleVariants, type MatchInfo } from "../match";
import type { RequestContext } from "../requests";
import { checkStatus, http } from "./http";
import type { SourceResult } from "./types";

export const GENIUS_API = "https://api.genius.com";
const API = GENIUS_API;
export const GENIUS_HEADERS = {
  Authorization: "Bearer ZTejoT_ojOEasIkT9WrMBhBQOz6eYKK5QULCMECmOhvwqjRZ6WbpamFe3geHnvp3",
  "User-Agent": "okhttp/4.10.0, Genius/7.8.1.4575 (Android; Android 9; Asus ASUS_I005DA)",
  "X-Genius-Android-Version": "7.8.1.4575",
  "X-Genius-Logged-Out": "true",
};
const HEADERS = GENIUS_HEADERS;

// Без длительности трека совпадение должно быть увереннее, чем у остальных источников
const MIN_SCORE = 0.68;

type GeniusHit = {
  id: number;
  title: string;
  artist_names?: string;
  primary_artist?: { name?: string };
  lyrics_state?: string;
};

export function flatten(node: any): string {
  if (typeof node === "string") return node;
  if (!node || typeof node !== "object") return "";
  if (node.tag === "br") return "\n";
  const inner = Array.isArray(node.children) ? node.children.map(flatten).join("") : "";
  return node.tag === "p" || node.tag === "div" ? `${inner}\n\n` : inner;
}

/** Убираем заголовки разделов "[Куплет 1: ...]": вместо них пустая строка между частями песни */
export function cleanText(raw: string): string {
  const lines = raw.replace(/ |​/g, " ").split("\n");
  const out: string[] = [];
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (/^\[[^\]]*\]$/.test(line)) {
      if (out.length > 0 && out[out.length - 1] !== "") out.push("");
      continue;
    }
    if (line === "" && (out.length === 0 || out[out.length - 1] === "")) continue;
    out.push(line);
  }
  while (out.length > 0 && out[out.length - 1] === "") out.pop();
  return out.join("\n");
}

export async function lookupGenius(info: MatchInfo, context?: RequestContext): Promise<SourceResult | null> {
  const artist = info.artists[0] ?? "";
  const [title = info.title] = titleVariants(info);

  const response = await http({
    url: `${API}/search/multi?q=${encodeURIComponent(`${artist} ${title}`.trim())}`,
    headers: HEADERS,
    timeoutMs: 5000,
  }, context);
  if (!checkStatus(response, "Genius")) return null;

  const sections: any[] = response.data?.response?.sections ?? [];
  const hits: GeniusHit[] = sections
    .filter((section) => section?.type === "song" || section?.type === "top_hit")
    .flatMap((section) => (section.hits ?? []).map((hit: any) => hit?.result))
    .filter((hit: any) => hit && typeof hit.id === "number" && typeof hit.title === "string");

  let best: { hit: GeniusHit; score: number } | null = null;
  const seen = new Set<number>();
  for (const hit of hits) {
    if (seen.has(hit.id)) continue;
    seen.add(hit.id);
    const artistName = hit.primary_artist?.name ?? hit.artist_names ?? "";
    // Переводы и подборки Genius не подходят
    if (/genius|translation|перевод/i.test(`${artistName} ${hit.title}`)) continue;
    if (hit.lyrics_state && hit.lyrics_state !== "complete") continue;
    const score = scoreCandidate(info, {
      trackName: hit.title,
      artistName: hit.artist_names ?? artistName,
      duration: 0,
    });
    if (score !== null && score >= MIN_SCORE && (!best || score > best.score)) best = { hit, score };
  }
  if (!best) return null;

  const song = await http({ url: `${API}/songs/${best.hit.id}?text_format=dom`, headers: HEADERS, timeoutMs: 5000 }, context);
  if (!checkStatus(song, "Genius")) return null;

  const dom = song.data?.response?.song?.lyrics?.dom;
  const plain = cleanText(flatten(dom));
  // Заглушки вроде "Lyrics for this song have yet to be released"
  if (!plain || plain.split("\n").length < 3 || normalize(plain).length < 40) return null;

  return {
    source: "genius",
    plain,
    matched: {
      title: best.hit.title,
      artist: best.hit.artist_names ?? best.hit.primary_artist?.name ?? "",
      duration: 0,
    },
  };
}
