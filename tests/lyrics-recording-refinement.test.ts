import { test, expect } from "bun:test";
import { refineRecordingLyrics } from "../src/mod/features/lyrics/recording-refinement";
import { highlightLines, prepareTimeline } from "../src/mod/features/lyrics/timeline";
const source = [ [10400,10478,10588,10769,11212], [42110,42187,42354,42688,43165,43354], [70650,70762,70874,71062,71442] ];
function fixture() {
  const lines=Array.from({length:28},(_,i)=>({t:i*3000,text:"Other line"} as import("../src/mod/features/lyrics/lrc").LyricLine));
  for (const [j,i] of [4,13,24].entries()) {
    const words=source[j]!.map((t,k)=>({t,text:"word"+k,spaceBefore:k>0}));
    lines[i]={t:words[0]!.t,text:words.map(x=>x.text).join(" "),wordTimes:words};
    lines[i+1]={t:[14010,44670,74190][j]!,text:"Other line"};
  }
  return prepareTimeline(lines,228760);
}
test("a measured recording overlay keeps line and word contact times in agreement",()=>{
  const base=fixture(), result=refineRecordingLyrics(base,"19152669",228760,"lrclib");
  expect(result).not.toBe(base);
  const lines=highlightLines(result);
  expect(lines[4]!.t).toBe(10840);
  expect(lines[24]!.t).toBe(70840);
  for(const i of [4,24]) expect(result.timing[i]!.quality).toBe("audio");
  expect(result.timing[24]!.words.map(w=>w.start-60000)).toEqual(result.timing[4]!.words.map(w=>w.start));
  expect(result.timing[13]!.words.slice(-2).map(w=>w.start)).toEqual([43630,44010]);
  expect(result.timing[12]).toBe(base.timing[12]);
  expect(base.lines[4]!.t).toBe(10400);
});
test("alternate editions, sources and newly changed provider offsets stay untouched",()=>{
  const base=fixture();
  expect(refineRecordingLyrics(base,"58484725",228760,"lrclib")).toBe(base);
  expect(refineRecordingLyrics(base,"19152669",218760,"lrclib")).toBe(base);
  expect(refineRecordingLyrics(base,"19152669",228760,"yandex")).toBe(base);
  base.lines[4]!.wordTimes![1]!.t++;
  expect(refineRecordingLyrics(base,"19152669",228760,"lrclib")).toBe(base);
});
