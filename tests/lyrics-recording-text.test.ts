import { expect,test } from "bun:test";
import {compareRecordingText, compareRecordingTiming} from "../src/mod/features/lyrics/recording-text";
const verses=[
 "the room has stayed empty while the clock ticks on",
 "your old coat hangs above the faded wooden chair",
 "snow covers the narrow street and morning feels far away",
 "at sunrise the first quiet train is already gone"
];
test("allows presentation and section labels, not reordered verses",()=>{
 expect(compareRecordingText(verses.join("\n"), "[Verse 1]\n"+verses.join(" ")+"!")).toBe("agree");
 expect(compareRecordingText(verses.join("\n"),[...verses].reverse().join("\n"))).toBe("conflict");
 expect(compareRecordingText("a short chorus","unrelated words")).toBe("unknown");
});

test("rejects equally spelled recordings offset in time or drifting across verses",()=>{
 const native=verses.map((text,i)=>({text,t:4000+i*9000}));
 expect(compareRecordingTiming(native,native.map(x=>({...x,t:x.t+220})))).toBe("agree");
 expect(compareRecordingTiming(native,native.map(x=>({...x,t:x.t-3800})))).toBe("conflict");
 expect(compareRecordingTiming(native,native.map((x,i)=>({...x,t:x.t+(i<2?100:4400)})))).toBe("conflict");
 expect(compareRecordingTiming(native,native.slice(0,2))).toBe("unknown");
});
