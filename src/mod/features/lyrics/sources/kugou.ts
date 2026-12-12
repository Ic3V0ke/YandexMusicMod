import { pickBest, titleVariants, type Candidate, type MatchInfo } from "../match";
import { parseLrc } from "../lrc";
import type { RequestContext } from "../requests";
import { checkStatus, http } from "./http";
import { lyricLinesToLrc, type SourceResult } from "./types";
import { decodeKrc, krcToLrc } from "./word-formats";

const HEADERS = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/138.0 Safari/537.36" };

function plainLrc(raw: string): string {
  const lines = parseLrc(raw).filter((line) => !/^(?:Lyrics by|Composed by|Produced by|作词|作曲|编曲)/i.test(line.text));
  return lyricLinesToLrc(lines);
}

export async function lookupKugou(info: MatchInfo, context?: RequestContext): Promise<SourceResult | null> {
  const [title = info.title] = titleVariants(info);
  const artist = info.artists[0] ?? "";
  const query = `${artist} ${title}`.trim();
  const search = await http({
    url: `https://mobileservice.kugou.com/api/v3/search/song?${new URLSearchParams({
      keyword: query,
      page: "1",
      pagesize: "12",
      showtype: "10",
      plat: "2",
      version: "7910",
      tag: "1",
      correct: "1",
      privilege: "1",
      sver: "5",
    })}`,
    headers: HEADERS,
    timeoutMs: 4500,
  }, context);
  if (!checkStatus(search, "Kugou")) return null;
  const items = (Array.isArray(search.data?.data?.info) ? search.data.data.info : []).flatMap((item: any) => [
    item,
    ...(Array.isArray(item.group) ? item.group : []),
  ]);
  const best = pickBest<Candidate & { item: any }>(
    info,
    items.slice(0, 40).map((item: any) => ({
      item,
      trackName: String(item.songname_original ?? item.songname ?? item.filename ?? ""),
      artistName: String(item.singername ?? ""),
      albumName: item.album_name ?? null,
      duration: Number(item.duration) || 0,
    })),
  );
  if (!best?.item.hash) return null;

  const candidatesResponse = await http({
    url: `https://krcs.kugou.com/search?${new URLSearchParams({
      ver: "1",
      man: "no",
      client: "pc",
      keyword: query,
      duration: String(Math.round(info.durationSec * 1000)),
      hash: String(best.item.hash),
      album_audio_id: String(best.item.album_audio_id ?? ""),
      lrctxt: "1",
    })}`,
    headers: HEADERS,
    timeoutMs: 4500,
  }, context);
  if (!checkStatus(candidatesResponse, "Kugou")) return null;
  const candidate = pickBest<Candidate & { item: any }>(
    info,
    (Array.isArray(candidatesResponse.data?.candidates) ? candidatesResponse.data.candidates : []).map((item: any) => ({
      item,
      trackName: String(item.song ?? ""),
      artistName: String(item.singer ?? ""),
      duration: (Number(item.duration) || 0) / 1000,
    })),
  );
  if (!candidate?.item.id || !candidate.item.accesskey) return null;

  const download = async (format: "krc" | "lrc") => {
    const response = await http({
      url: `https://lyrics.kugou.com/download?${new URLSearchParams({
        ver: "1",
        client: "pc",
        id: String(candidate.item.id),
        accesskey: String(candidate.item.accesskey),
        fmt: format,
        charset: "utf8",
      })}`,
      headers: HEADERS,
      timeoutMs: 4500,
    }, context);
    if (!checkStatus(response, "Kugou")) return null;
    return response.data;
  };

  const matched = { title: candidate.trackName, artist: candidate.artistName, duration: candidate.duration };
  const data = await download("krc");
  if (data?.content) {
    try {
      const raw = data.fmt === "krc" ? await decodeKrc(String(data.content)) : new TextDecoder().decode(Uint8Array.from(atob(String(data.content)), (char) => char.charCodeAt(0)));
      const lrc = krcToLrc(raw, { title: candidate.trackName, artist: candidate.artistName });
      if (lrc) {
        const plain = parseLrc(lrc).filter((line) => line.text).map((line) => line.text).join("\n");
        return { source: "kugou", lrc, wordLevel: true, plain, matched };
      }
    } catch (error) {
      console.warn("[lyrics] Не удалось разобрать KRC:", error);
    }
  }

  const fallback = await download("lrc");
  if (fallback?.content) {
    const raw = new TextDecoder().decode(Uint8Array.from(atob(String(fallback.content)), (char) => char.charCodeAt(0)));
    const lrc = plainLrc(raw);
    if (parseLrc(lrc).length) return { source: "kugou", lrc, matched };
  }
  return null;
}
