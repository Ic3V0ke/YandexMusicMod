// NetEase Cloud Music: большой каталог с синхронизированными текстами, у популярных треков есть
// пословная разметка (yrc). Ответ содержит служебные строки с авторами на китайском, их убираем.

import { pickBest, titleVariants, type MatchInfo } from "../match";
import type { RequestContext } from "../requests";
import { checkStatus, http } from "./http";
import { wordLinesToLrc, type SourceResult, type TimedWordLine } from "./types";

const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0 Safari/537.36",
  Referer: "https://music.163.com/",
};

// Строки с авторами и служебной информацией: "作词 : ...", "作曲 : ...", "编曲 : ..."
const CREDIT = /^\s*(?:作词|作曲|编曲|制作人|制作|混音|母带|监制|录音|和声|吉他|贝斯|鼓|弦乐|出品|发行|企划|统筹|OP|SP|Lyrics?|Composer|Producer|Arranger|Written by|Mixed by|Mastered by)\s*[:：]/i;
const PURE_MUSIC = /纯音乐|此歌曲为没有填词的纯音乐/;

type NeteaseSong = { id: number; name: string; duration: number; artists?: Array<{ name?: string }>; album?: { name?: string } };

async function search(query: string, context?: RequestContext): Promise<NeteaseSong[]> {
  const response = await http({
    url: `https://music.163.com/api/search/get?s=${encodeURIComponent(query)}&type=1&limit=10&offset=0`,
    headers: HEADERS,
    timeoutMs: 4500,
  }, context);
  if (!checkStatus(response, "NetEase")) return [];
  const songs = response.data?.result?.songs;
  return Array.isArray(songs) ? songs : [];
}

/** "[33520,8130](33520,2670,0)Look (36190,210,0)if ..." -> строки со временем слов */
function parseYrc(raw: string): TimedWordLine[] {
  const lines: TimedWordLine[] = [];
  for (const text of raw.split(/\r?\n/)) {
    const head = /^\[(\d+),(\d+)\](.*)$/.exec(text.trim());
    if (!head) continue;
    const start = Number(head[1]);
    const duration = Number(head[2]);
    const words = [...head[3]!.matchAll(/\((\d+),(\d+),\d+\)([^(]*)/g)].map((match) => ({
      start: Number(match[1]),
      end: Number(match[1]) + Number(match[2]),
      word: match[3]!,
    }));
    const lineText = words.map((word) => word.word).join("");
    if (!lineText.trim() || CREDIT.test(lineText)) continue;

    // В yrc пробелы входят в слова: "Look' (..)if" - склеиваем куски без пробела в одно слово
    const merged: TimedWordLine["words"] = [];
    for (const word of words) {
      const previous = merged[merged.length - 1];
      if (previous && !/\s$/.test(previous.word) && !/^\s/.test(word.word)) {
        previous.word += word.word;
        previous.end = word.end;
      } else {
        merged.push({ ...word });
      }
    }
    lines.push({ start, end: start + duration, words: merged.map((word) => ({ ...word, word: word.word.trim() })) });
  }
  return lines;
}

function cleanLrc(raw: string): string {
  return raw
    .split(/\r?\n/)
    .filter((line) => {
      const body = line.replace(/^(?:\s*\[[^\]]*\])+/, "");
      return /^\s*\[\d{1,3}:\d{2}/.test(line) && !CREDIT.test(body);
    })
    .join("\n");
}

export async function lookupNetease(info: MatchInfo, context?: RequestContext): Promise<SourceResult | null> {
  const artist = info.artists[0] ?? "";
  const [title = info.title] = titleVariants(info);

  const songs = await search(`${artist} ${title}`.trim(), context);
  const best = pickBest(
    info,
    songs.map((song) => ({
      song,
      trackName: song.name,
      artistName: (song.artists ?? []).map((item) => item.name ?? "").join(", "),
      albumName: song.album?.name ?? null,
      duration: (Number(song.duration) || 0) / 1000,
    })),
  );
  if (!best) return null;

  const response = await http({
    url: `https://music.163.com/api/song/lyric?id=${best.song.id}&lv=1&kv=1&tv=-1&yv=1`,
    headers: HEADERS,
    timeoutMs: 4500,
  }, context);
  if (!checkStatus(response, "NetEase")) return null;

  const data = response.data ?? {};
  const matched = { title: best.trackName, artist: best.artistName, duration: best.duration, album: best.albumName };
  const lrcRaw = typeof data.lrc?.lyric === "string" ? data.lrc.lyric : "";
  if (data.nolyric || PURE_MUSIC.test(lrcRaw)) return { source: "netease", instrumental: true, matched };

  const yrcRaw = typeof data.yrc?.lyric === "string" ? data.yrc.lyric : "";
  if (yrcRaw) {
    const wordLines = parseYrc(yrcRaw);
    if (wordLines.length >= 2) return { source: "netease", lrc: wordLinesToLrc(wordLines), wordLevel: true, matched };
  }

  const lrc = cleanLrc(lrcRaw);
  if (lrc.split("\n").filter((line) => line.replace(/\[[^\]]*\]/g, "").trim()).length >= 2) {
    return { source: "netease", lrc, matched };
  }
  return null;
}
