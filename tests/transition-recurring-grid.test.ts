import { expect,test } from "bun:test";
import {estimateGrid, type Frame} from "../src/mod/features/transition-engine/analysis";
const frame=(at:number, strength:number): Frame=>({at,attackAt:at,attackStrength:strength,bass:.6,presence:.2,rms:.12,peak:.34,onset:.33,chroma:Array(12).fill(0)});
test("stable bass pulses survive syncopated extra attacks and retain measured phase",()=>{
 const period=60/172.4, offset=.097;
 const signal=Array.from({length:58},(_,i)=>[frame(i*period+offset,1.4),
   frame(i*period+offset+period*(.24+(i*19%29)/110),.75)]).flat().sort((a,b)=>a.at-b.at);
 const g=estimateGrid(signal);
 expect(g).not.toBeNull();
 expect(Math.abs(g!.bpm-172.4)).toBeLessThan(1.1);
 expect(Math.abs(g!.beat-offset)).toBeLessThan(.027);
 expect(g!.confidence).toBeGreaterThanOrEqual(.61);
});
test("a change of tempo between halves does not qualify as a recurring grid",()=>{
 const p=Array.from({length:54},(_,i)=>frame(i<27?i*.39:27*.39+(i-27)*.533,1.0));
 const g=estimateGrid(p);
 expect(g===null || g.confidence<.61).toBe(true);
});
