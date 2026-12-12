import { describe, expect, test } from "bun:test";
import { BallMotion } from "../src/mod/features/lyrics/ball-motion";
import { ballPhysics } from "../src/mod/features/lyrics/ball-physics";

const motion = new BallMotion([{at:0,word:0,x:0,y:0},{at:400,word:1,x:140,y:0},{at:480,word:2,x:175,y:0},{at:6800,word:3,x:7,y:40}],32,1);

describe("media-clock visual ball physics", () => {
  test("matches compression on both sides of an exact onset", () => {
    const air=ballPhysics(motion.sample(399.999)!,399.999,32);
    const contact=ballPhysics(motion.sample(400)!,400,32);
    expect(motion.sample(400)).toMatchObject({ x:140, y:0, ground:1 });
    expect(contact.vertical).toBeLessThan(.84);
    expect(air.vertical).toBeCloseTo(contact.vertical,5);
    expect(air.axial).toBeCloseTo(1,5);
  });
  test("extends on launch, rounds off at the apex, never becomes a drop", () => {
    const t=motion.sample(100)!;
    const apex=(t.takeoffAt+t.landAt)/2;
    const top=ballPhysics(motion.sample(apex)!,apex,32);
    expect(top.vertical).toBeCloseTo(1,5);
    expect(top.axial).toBeCloseTo(1,5);
    let stretched=false;
    for(let i=1;i<480;i++){
      const p=motion.sample(i)!;const f=ballPhysics(p,i,32);
      stretched ||= f.axial>1.17;
      expect(f.vertical).toBeGreaterThanOrEqual(.72);
      expect(f.vertical).toBeLessThan(1.30);
      expect(f.axial).toBeLessThan(1.36);
    }
    expect(stretched).toBe(true);
  });
  test("long silence has a true rest pose; seek and pause are deterministic", () => {
    const still=ballPhysics(motion.sample(2000)!,2000,32);
    expect(still).toMatchObject({vertical:1,axial:1});
    expect(ballPhysics(motion.sample(4000)!,4000,32)).toEqual(still);
  });

  test("releases a grounded anticipation continuously into flight", () => {
    const t = motion.sample(4000)!.takeoffAt;
    const before = ballPhysics(motion.sample(t - .001)!, t - .001, 32);
    const after = ballPhysics(motion.sample(t + .001)!, t + .001, 32);
    expect(before.vertical).toBeLessThan(.9);
    expect(before.vertical).toBeCloseTo(after.vertical, 5);
    expect(after.lift).toBe(0);
  });

  test("rebounds only where there is room; brisk notes keep their timestamps", () => {
    expect(ballPhysics(motion.sample(550)!, 550, 32).lift).toBeGreaterThan(1);
    expect(ballPhysics(motion.sample(3200)!, 3200, 32).lift).toBe(0);
    expect(motion.sample(480)).toMatchObject({ x:175, y:0, ground:2 });
    expect(motion.sample(6800)).toMatchObject({ x:7, y:40, ground:3 });
  });
});
