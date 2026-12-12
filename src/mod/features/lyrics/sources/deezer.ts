// Deezer: анонимный токен, поиск трека и тексты через GraphQL. Тексты лицензированные (Musixmatch, LyricFind):
// часто есть синхронизированные строки, а у части треков - время каждого слова.

import { pickBest, titleVariants, type MatchInfo } from "../match";
import type { RequestContext } from "../requests";
import { checkStatus, http } from "./http";
import { linesToLrc, wordLinesToLrc, type SourceResult } from "./types";

const AUTH_URL = "https://auth.deezer.com/login/anonymous?jo=p&rto=c&i=c";
const SEARCH_URL = "https://api.deezer.com/search";
const GRAPHQL_URL = "https://pipe.deezer.com/api";
const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0 Safari/537.36";

const LYRICS_QUERY = `query SynchronizedTrackLyrics($trackId: String!) {
  track(trackId: $trackId) {
    lyrics {
      text
      synchronizedLines { line milliseconds duration }
      synchronizedWordByWordLines { start end words { start end word } }
    }
  }
}`;

let token: { jwt: string; expiresAt: number } | null = null;

function jwtExpiry(jwt: string): number {
  try {
    const payload = JSON.parse(atob(jwt.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/")));
    if (Number(payload.exp) > 0) return Number(payload.exp) * 1000;
  } catch {}
  return Date.now() + 3 * 60 * 1000;
}

async function getJwt(context?: RequestContext): Promise<string | null> {
  if (token && token.expiresAt - 30_000 > Date.now()) return token.jwt;
  const response = await http({ url: AUTH_URL, headers: { "User-Agent": USER_AGENT }, timeoutMs: 4000 }, context);
  if (!checkStatus(response, "Deezer")) return null;
  const jwt = typeof response.data?.jwt === "string" ? response.data.jwt : null;
  if (!jwt) return null;
  token = { jwt, expiresAt: jwtExpiry(jwt) };
  return jwt;
}

type DeezerTrack = { id: number; title: string; duration: number; artist?: { name?: string }; album?: { title?: string } };

async function search(query: string, context?: RequestContext): Promise<DeezerTrack[]> {
  const response = await http({
    url: `${SEARCH_URL}?q=${encodeURIComponent(query)}&limit=10`,
    headers: { "User-Agent": USER_AGENT },
    timeoutMs: 4000,
  }, context);
  if (!checkStatus(response, "Deezer")) return [];
  return Array.isArray(response.data?.data) ? response.data.data : [];
}

export async function lookupDeezer(info: MatchInfo, context?: RequestContext): Promise<SourceResult | null> {
  const artist = info.artists[0] ?? "";
  const [title = info.title] = titleVariants(info);

  let items = await search(`${artist} ${title}`.trim(), context);
  const candidates = () =>
    items.map((item) => ({
      item,
      trackName: item.title,
      artistName: item.artist?.name ?? "",
      albumName: item.album?.title ?? null,
      duration: Number(item.duration) || 0,
    }));

  let best = pickBest(info, candidates());
  if (!best && title !== info.title) {
    items = await search(`${artist} ${info.title}`.trim(), context);
    best = pickBest(info, candidates());
  }
  if (!best) return null;

  const jwt = await getJwt(context);
  if (!jwt) return null;

  const response = await http({
    url: GRAPHQL_URL,
    method: "POST",
    headers: { Authorization: `Bearer ${jwt}`, "Content-Type": "application/json", "User-Agent": USER_AGENT },
    data: { operationName: "SynchronizedTrackLyrics", variables: { trackId: String(best.item.id) }, query: LYRICS_QUERY },
    timeoutMs: 5000,
  }, context);
  if (!checkStatus(response, "Deezer")) return null;

  const lyrics = response.data?.data?.track?.lyrics;
  if (!lyrics) return null;

  const matched = { title: best.trackName, artist: best.artistName, duration: best.duration, album: best.albumName };
  const plain = typeof lyrics.text === "string" && lyrics.text.trim() ? lyrics.text.replace(/\r\n/g, "\n").trim() : undefined;

  const wordLines = Array.isArray(lyrics.synchronizedWordByWordLines) ? lyrics.synchronizedWordByWordLines : [];
  if (wordLines.length >= 2) {
    const lrc = wordLinesToLrc(
      wordLines.map((line: any) => ({
        start: Number(line.start) || 0,
        end: Number(line.end) || 0,
        words: (Array.isArray(line.words) ? line.words : []).map((word: any) => ({
          start: Number(word.start) || 0,
          end: Number(word.end) || 0,
          word: String(word.word ?? ""),
        })),
      })),
    );
    if (lrc) return { source: "deezer", lrc, wordLevel: true, plain, matched };
  }

  const lines = Array.isArray(lyrics.synchronizedLines) ? lyrics.synchronizedLines : [];
  if (lines.length >= 2) {
    const lrc = linesToLrc(lines.map((line: any) => ({ ms: Number(line.milliseconds) || 0, text: String(line.line ?? "") })));
    return { source: "deezer", lrc, plain, matched };
  }

  return plain ? { source: "deezer", plain, matched } : null;
}
