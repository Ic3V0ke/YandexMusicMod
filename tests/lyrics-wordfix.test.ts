import { expect,test } from "bun:test";
import { canEstimateUntimedLyrics, estimateTimes, plainVocalLines } from "../src/mod/features/lyrics/approx";
import { prepareTimeline, fillMissingWordTiming } from "../src/mod/features/lyrics/timeline";
import type { LyricLine } from "../src/mod/features/lyrics/lrc";
const lyrics=["Я снова вижу этот город", "И слышу тишину вокруг", "[Припев 1]", "Постой, ещё одно движение", "Держи меня за руку друг", "Теперь становится теплее", "К утру я возвращаюсь снова", "Я слышу музыку вдали"];
test("Genius-like plain text keeps word anchors and absolute manual line anchors",()=>{
  const text=plainVocalLines(lyrics);
  expect(text[2]).toBe("");
  expect(text.length).toBe(lyrics.length);
  const a=[{index:3,t:25000},{index:6,t:44000}];
  expect(canEstimateUntimedLyrics(text,60000,a)).toBe(true);
  const lines=estimateTimes(text,60000,a), t=prepareTimeline(lines,60000,{estimatedLines:true});
  expect(t.quality).toBe("estimated");
  expect(t.timing[4]!.words.length).toBeGreaterThan(2);
  expect(t.timing[4]!.words[0]!.start).toBe(25000);
  expect(t.timing[7]!.words[0]!.start).toBe(44000);
  for (let i=0;i<t.timing.length;i++){
    const w=t.timing[i]!.words;
    w.forEach((v,j)=>{ expect(v.end).toBeLessThanOrEqual(lines[i+1]?.t??60000);if(j)expect(v.start).toBeGreaterThanOrEqual(w[j-1]!.end);});
  }
});
test("no fabricated timing for an incomplete snippet or unknown duration",()=>{
  expect(canEstimateUntimedLyrics(["only a fragment", "last bit"],180000)).toBe(false);
  expect(canEstimateUntimedLyrics(plainVocalLines(lyrics),0)).toBe(false);
});
test("cached mixed precision rows fill only missing words",()=>{
  const lines:LyricLine[]=[{text:"Measured words",t:1000,wordTimes:[{text:"Measured",t:1000},{text:"words",t:1400}]},{text:"строка с тремя словами",t:2300}];
  const base=prepareTimeline(lines,14000);
  const migrated=fillMissingWordTiming({...base,timing:[base.timing[0]!,{quality:"line",words:[]}]},14000);
  expect(migrated.timing[0]).toBe(base.timing[0]);
  expect(migrated.timing[1]?.words).toHaveLength(4);
  expect(migrated.timing[1]?.quality).toBe("estimated");
});
test("Chinese word segmentation keeps original non-spaced text",()=>{
  const lines=[{text:"我想听你唱歌",t:1000},{text:"我会等你回来",t:3000}];
  const w=prepareTimeline(lines,5000).timing[0]!.words;
  expect(w.length).toBeGreaterThan(1);
  expect(w.map(x=>(x.spaceBefore?" ":"")+x.text).join("")).toBe(lines[0]!.text);
});
test("invalid or physically unusable timing remains line-only",()=>{
  const lines=[{text:"слова в почти нулевом окне",t:1000},{text:"другая строка",t:1020}];
  const t=prepareTimeline(lines,0);
  expect(t.timing.every(x=>x.quality==="line"&&x.words.length===0)).toBe(true);
});
