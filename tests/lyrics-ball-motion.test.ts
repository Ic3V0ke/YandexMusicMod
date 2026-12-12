import { describe, expect, test } from "bun:test";
import { BallMotion, planFlight, type Contact } from "../src/mod/features/lyrics/ball-motion";

const c = (at: number, x: number, y: number, word: number): Contact => ({ at, x, y, word });
const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

describe("independent ball animation score", () => {
  test("ordinary and rapid vocals use most of their interval instead of a last-moment jump", () => {
    for (const interval of [48, 80, 160, 260, 490]) {
      const a = c(2000, 25, 30, 0), b = c(2000 + interval, 165, 30, 1);
      const f = planFlight(a, b, 32)!;
      expect((f.stop - f.start) / interval).toBeGreaterThan(.89);
      expect(f.start).toBe(a.at);
      expect(f.stop).toBe(b.at);
      const m = new BallMotion([a, b], 32, 1);
      const middle = m.sample((f.start + f.stop) / 2)!;
      expect(middle.x).toBeCloseTo(95, 8);
      expect(middle.y).toBeLessThan(29);
      expect(m.sample(b.at)).toMatchObject({ x: b.x, y: b.y, landAt: b.at, ground: 1, vx: 0, vy: 0 });
    }
  });

  test("a change of line does not introduce velocity or position jumps at contact", () => {
    const a = c(500, 300, 75, 0), b = c(780, 40, 130, 1), d = c(875, 100, 130, 2);
    const m = new BallMotion([a, b, d], 34, 1);
    const at = m.sample(b.at)!;
    for (const t of [b.at - .001, b.at + .001]) {
      const p = m.sample(t)!;
      expect(distance(p, at)).toBeLessThan(.0001);
      expect(Math.hypot(p.vx, p.vy)).toBeLessThan(.001);
    }
    const leg = planFlight(a, b, 34)!;
    expect(m.sample(leg.start + 20)!.y).toBeLessThan(a.y);
    expect(m.sample(b.at - 20)!.y).toBeLessThan(b.y);
    expect(m.sample(620)).toEqual(m.sample(620));
  });

  test("waits at a fixed point during an instrumental break, then lands without clock drift", () => {
    const a = c(1500, 170, 45, 0), b = c(6300, 45, 115, 1);
    const m = new BallMotion([a, b], 33, 1);
    expect(m.sample(2200)).toEqual(m.sample(5100));
    expect(m.sample(5100)).toMatchObject({ x: a.x, y: a.y, ground: 0, vx: 0, vy: 0 });
    expect(m.sample(6100)).toMatchObject({ ground: -1, target: 1 });
    expect(m.sample(6300)).toMatchObject({ x: b.x, y: b.y, ground: 1 });
    expect(m.sample(2200)).toMatchObject({ x: a.x, y: a.y, ground: 0 });
  });

  test("groups simultaneous contacts and remains visible before and after the vocals", () => {
    const m = new BallMotion([c(1500, 17, 45, 0), c(1500, 28, 45, 1), c(1690, 65, 45, 2)], 30, 1);
    expect(m.sample(100)?.alpha).toBeGreaterThan(0);
    expect(m.sample(1310)).toMatchObject({ ground: -1, target: 1 });
    expect(m.contactAt(1500)?.word).toBe(1);
    expect(m.sample(1500)).toMatchObject({ x: 22.5, ground: 1 });
    expect(m.sample(3200)).toMatchObject({ x: 65, ground: 2, vx: 0, vy: 0 });
  });

  test("carries horizontal velocity through rapid contacts on the same row", () => {
    const m = new BallMotion([c(1000, 0, 40, 0), c(1170, 65, 40, 1), c(1370, 130, 40, 2)], 34, 1);
    const before = m.sample(1169.99)!;
    const after = m.sample(1170.01)!;
    expect(m.sample(1170)).toMatchObject({ x: 65, y: 40, ground: 1 });
    expect(before.vx).toBeGreaterThan(.1);
    expect(before.vx).toBeCloseTo(after.vx, 3);
    expect(distance(before, after)).toBeLessThan(.02);
  });
});


test("grounded anticipation rolls before takeoff without moving a lyric contact",()=>{
 const a={...c(1000,25,40,0),width:85}, b=c(1990,190,40,1);
 const leg=planFlight(a,b,32)!;
 const m=new BallMotion([a,b],32,1);
 expect(leg.roll).toBeGreaterThan(0);
 expect(m.sample(a.at)?.x).toBe(a.x);
 expect(m.sample(leg.rollStart-2)?.x).toBe(a.x);
 expect(m.sample((leg.rollStart+leg.start)/2)?.vx).toBeGreaterThan(0);
 expect(m.sample(leg.start)?.x).toBeCloseTo(m.sample(leg.start+.001)!.x,4);
 expect(m.sample(b.at)).toMatchObject({x:b.x,y:b.y,ground:1});
});
