import { pickBest, titleVariants, type Candidate, type MatchInfo } from "../match";
import { parseLrc } from "../lrc";
import type { RequestContext } from "../requests";
import { checkStatus, http } from "./http";
import { lyricLinesToLrc, type SourceResult } from "./types";
import { qrcToLrc } from "./word-formats";

const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/138.0 Safari/537.36",
  Referer: "https://y.qq.com/",
};
const LYRIC_METHOD = "music.musichallSong.PlayLyricInfo.GetPlayLyricInfo";

async function search(query: string, context?: RequestContext) {
  const response = await http({
    url: `https://c.y.qq.com/soso/fcgi-bin/client_search_cp?${new URLSearchParams({
      w: query,
      format: "json",
      p: "1",
      n: "10",
      t: "0",
      aggr: "1",
      cr: "1",
      lossless: "0",
      flag_qc: "0",
    })}`,
    headers: HEADERS,
    timeoutMs: 4500,
  }, context);
  if (!checkStatus(response, "QQ Music")) return [];
  return Array.isArray(response.data?.data?.song?.list) ? response.data.data.song.list : [];
}

function decodeBase64(value: string): string {
  return new TextDecoder().decode(Uint8Array.from(atob(value), (char) => char.charCodeAt(0)));
}

export async function lookupQq(info: MatchInfo, context?: RequestContext): Promise<SourceResult | null> {
  const artist = info.artists[0] ?? "";
  const [title = info.title] = titleVariants(info);
  let items = await search(`${artist} ${title}`.trim(), context);
  const candidates = () =>
    items.map((item: any) => ({
      item,
      trackName: String(item.songname ?? ""),
      artistName: (Array.isArray(item.singer) ? item.singer : []).map((singer: any) => singer.name ?? "").join(", "),
      albumName: item.albumname ?? null,
      duration: Number(item.interval) || 0,
    }));
  let best = pickBest<Candidate & { item: any }>(info, candidates());
  if (!best && title !== info.title) {
    items = await search(`${artist} ${info.title}`.trim(), context);
    best = pickBest<Candidate & { item: any }>(info, candidates());
  }
  if (!best) return null;

  const response = await http({
    url: "https://u.y.qq.com/cgi-bin/musicu.fcg",
    method: "POST",
    headers: { ...HEADERS, "Content-Type": "application/json" },
    data: {
      comm: { ct: 24, cv: 0 },
      [LYRIC_METHOD]: {
        method: "GetPlayLyricInfo",
        module: "music.musichallSong.PlayLyricInfo",
        param: {
          songMID: best.item.songmid,
          songID: Number(best.item.songid),
          trans: 0,
          roma: 0,
          crypt: 0,
          qrc: 1,
        },
      },
    },
    timeoutMs: 5000,
  }, context);
  if (!checkStatus(response, "QQ Music")) return null;

  const matched = { title: best.trackName, artist: best.artistName, duration: best.duration, album: best.albumName };
  const lyric = response.data?.[LYRIC_METHOD]?.data?.lyric;
  const decode = window.yandexMusicMod?.decodeQrc;
  if (typeof lyric === "string" && lyric && decode) {
    const result = await decode(lyric);
    if (result.ok && result.text) {
      const lrc = qrcToLrc(result.text, { title: best.trackName, artist: best.artistName });
      if (lrc) {
        const plain = parseLrc(lrc).filter((line) => line.text).map((line) => line.text).join("\n");
        return { source: "qq", lrc, wordLevel: true, plain, matched };
      }
    } else {
      console.warn("[lyrics] QQ QRC:", result.error);
    }
  }

  if (best.item.songmid) {
    const fallback = await http({
      url: `https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?${new URLSearchParams({
        songmid: best.item.songmid,
        format: "json",
        nobase64: "0",
        g_tk: "5381",
      })}`,
      headers: HEADERS,
      timeoutMs: 4500,
    }, context);
    if (checkStatus(fallback, "QQ Music") && typeof fallback.data?.lyric === "string") {
      const raw = decodeBase64(fallback.data.lyric);
      const lines = parseLrc(raw).filter((line) => !/^(?:Lyrics by|Composed by|Produced by|作词|作曲|编曲)/i.test(line.text));
      const lrc = lyricLinesToLrc(lines);
      if (lines.length) return { source: "qq", lrc, matched };
    }
  }
  return null;
}
