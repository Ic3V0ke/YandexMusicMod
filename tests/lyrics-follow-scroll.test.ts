import { expect, test } from "bun:test";
import { planFollowScroll, sampleFollowScroll } from "../src/mod/features/lyrics/follow-scroll";
test("lyrics scrolling settles without overshoot in either direction", () => {
  for (const [from,to] of [[15,170],[180,20]] as const) {
    const run=planFollowScroll(from,to,100);
    expect(sampleFollowScroll(run,100).position).toBe(from);
    let last=from;
    for(let i=1;i<=80;i++){const p=sampleFollowScroll(run,100+i*1000/144).position;
      expect((p-last)*Math.sign(to-from)).toBeGreaterThanOrEqual(-1e-10);last=p;}
    expect(sampleFollowScroll(run,650)).toEqual({position:to,velocity:0,ended:true});
  }
});
test("retargeting a moving line does not jump in position", () => {
  const first=sampleFollowScroll(planFollowScroll(0,140,0),75);
  const second=planFollowScroll(first.position,280,75,first.velocity);
  const next=sampleFollowScroll(second,75);
  expect(next.position).toBe(first.position);
  expect(next.velocity).toBeCloseTo(first.velocity,8);
});
