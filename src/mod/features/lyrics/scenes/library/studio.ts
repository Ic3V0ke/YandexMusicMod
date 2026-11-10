// Студия: винил, гитара, пианино, перо пишет строки

import { Kind, TAU, ease, lerp, seg, type SceneDef } from "../engine";
import { emitting, hitPulse, light, line, neon, rate, rgrad, sparkle, vgrad } from "../kit";

// ---------- Винил на вертушке ----------

const vinyl: SceneDef = {
  id: "vinyl",
  glow: "#ff5c9a",
  dur: 3.2,
  draw(s) {
    const { ctx, t } = s;
    const pop = ease.outBack(seg(t, 0, 0.45), 1.5);
    const R = 66;
    const spin = Math.max(0, t - 0.3) * 5.5 - hitPulse(s) * 0.6;
    light(s, 0, 0, 120, "255,80,160", 0.3 * pop);

    ctx.save();
    ctx.translate(-12, 4);
    ctx.scale(pop, pop);
    s.alpha(1);
    ctx.fillStyle = rgrad(s, 0, 0, R * 0.3, R, [
      [0, "rgb(30,26,36)"],
      [1, "rgb(10,8,14)"],
    ]);
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.07)";
    ctx.lineWidth = 0.7;
    for (let r = R * 0.38; r < R - 2; r += 2.6) {
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TAU);
      ctx.stroke();
    }
    // Блики на дорожках вращаются вместе с пластинкой
    ctx.save();
    ctx.rotate(spin);
    ctx.globalCompositeOperation = "lighter";
    for (const base of [0, Math.PI]) {
      ctx.fillStyle = "rgba(200,180,255,0.12)";
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, R - 2, base - 0.25, base + 0.25);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    ctx.save();
    ctx.rotate(spin);
    ctx.fillStyle = vgrad(s, -R * 0.33, R * 0.33, [
      [0, "rgb(255,90,150)"],
      [1, "rgb(255,160,90)"],
    ]);
    ctx.beginPath();
    ctx.arc(0, 0, R * 0.33, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.fillRect(-10, -9, 20, 2.2);
    ctx.fillRect(-7, -4, 14, 1.6);
    ctx.fillStyle = "rgb(20,16,26)";
    ctx.beginPath();
    ctx.arc(0, 0, 2.4, 0, TAU);
    ctx.fill();
    ctx.restore();
    const ring = new Path2D();
    ring.arc(0, 0, R, 0, TAU);
    neon(s, ring, { rgb: "255,120,190", width: 1.8, glow: 12, core: 0.4 });

    // Тонарм опускается на пластинку
    const arm = ease.inOutCubic(seg(t, 0.15, 0.6));
    ctx.save();
    ctx.translate(R + 12, -R + 6);
    ctx.rotate(lerp(-0.2, 0.42, arm));
    const tonearm = "M0,0 L0,58 L-12,74";
    neon(s, tonearm, { rgb: "220,220,240", width: 3, glow: 6, core: 0.6 });
    ctx.fillStyle = "rgb(220,220,240)";
    ctx.beginPath();
    ctx.arc(0, 0, 6, 0, TAU);
    ctx.fill();
    ctx.fillRect(-16, 70, 10, 7);
    ctx.restore();
    ctx.restore();

    if (t > 0.6 && emitting(s)) {
      const n = rate(s, 2.5);
      for (let i = 0; i < n; i++) {
        s.particles.add({ kind: Kind.Ring, x: -12, y: 4, r: R * pop, r2: R * 1.6, life: 0.8, w: 1.2, rgb: "255,140,200", a: 0.35 });
      }
    }
  },
};

// ---------- Электрогитара: струны звенят ----------

const GUITAR_BODY =
  "M0,24 C-22,22 -42,36 -40,58 C-38,82 -14,94 0,92 C14,94 40,84 42,60 C44,44 34,34 24,30 C30,22 28,10 16,10 C8,10 6,24 0,24 Z";

const guitar: SceneDef = {
  id: "guitar",
  glow: "#ff8a3c",
  dur: 3,
  draw(s) {
    const { ctx, t } = s;
    const pop = ease.outBack(seg(t, 0, 0.45), 1.5);
    const strum = Math.exp(-Math.max(0, t - 0.6) * 3) * (t > 0.6 ? 1 : 0);
    const ring = Math.max(strum, hitPulse(s));
    light(s, 0, 20, 120, "255,120,50", (0.25 + ring * 0.3) * pop);

    ctx.save();
    ctx.rotate(-0.55);
    ctx.translate(0, -16);
    ctx.scale(pop, pop);
    // Гриф и голова
    s.alpha(1);
    ctx.fillStyle = "rgb(70,40,26)";
    ctx.fillRect(-5, -82, 10, 110);
    neon(s, "M-5,-82 L-5,24 M5,-82 L5,24", { rgb: "255,190,120", width: 1, glow: 4, core: 0.2 });
    neon(s, "M-6,-82 L-9,-104 L9,-108 L6,-82 Z", { rgb: "255,150,80", width: 1.6, glow: 8, core: 0.4, fill: "rgb(40,20,20)" });
    ctx.fillStyle = "rgba(255,230,200,0.6)";
    for (let f = 0; f < 10; f++) ctx.fillRect(-5, -78 + f * 10, 10, 0.8);
    neon(s, GUITAR_BODY, {
      rgb: "255,140,60",
      width: 2.4,
      glow: 14,
      core: 0.5,
      fill: rgrad(s, -6, 56, 4, 60, [
        [0, "rgb(255,170,60)"],
        [0.6, "rgb(200,60,30)"],
        [1, "rgb(60,10,10)"],
      ]),
    });
    ctx.fillStyle = "rgb(20,14,16)";
    ctx.fillRect(-10, 36, 20, 6);
    ctx.fillRect(-10, 50, 20, 6);
    ctx.fillRect(-9, 70, 18, 4);
    // Струны
    for (let i = 0; i < 6; i++) {
      const x = -3.75 + i * 1.5;
      const amp = ring * 1.6 * (1 - i * 0.08);
      const points: number[] = [];
      for (let k = 0; k <= 16; k++) {
        const u = k / 16;
        const y = lerp(-82, 72, u);
        points.push(x + Math.sin(u * Math.PI) * Math.sin(t * (70 + i * 9)) * amp, y);
      }
      line(s, points, "255,240,220", 0.45, 3, 0.9);
    }
    ctx.restore();

    if (ring > 0.3 && emitting(s)) {
      const n = rate(s, 30 * ring);
      for (let i = 0; i < n; i++) {
        const a = s.range(0, TAU);
        s.particles.add({ kind: Kind.Spark, x: 10, y: 24, vx: Math.cos(a) * s.range(60, 140), vy: Math.sin(a) * s.range(60, 140), drag: 2, life: 0.4, r: 1, r2: 0.3, rgb: "255,200,120" });
      }
    }
    if (t > 0.6 && !s.state.strummed) {
      s.state.strummed = true;
      s.impact(0.4);
      for (let i = 0; i < 3; i++) s.particles.add({ kind: Kind.Ring, x: 10, y: 24, r: 20, r2: 120, life: 0.7, delay: i * 0.12, w: 2, rgb: "255,160,80" });
    }
  },
};

// ---------- Пианино: клавиши и столбы света ----------

const MELODY = [0, 2, 4, 7, 9, 11, 9, 7, 4, 2, 4, 7, 11, 13];
const WHITE = 14;
const NOTE_RGB = ["255,90,150", "255,170,80", "255,230,90", "120,240,140", "90,200,255", "160,130,255"];

const piano: SceneDef = {
  id: "piano",
  glow: "#a0b8ff",
  dur: 3.2,
  draw(s) {
    const { ctx, t } = s;
    const appear = ease.outCubic(seg(t, 0, 0.45));
    const kw = 19;
    const left = -(WHITE * kw) / 2;
    const top = 26;
    const h = 62;
    const step = 0.16;
    const pressedAt = (key: number) => {
      let best = -1;
      MELODY.forEach((m, i) => {
        const at = 0.4 + i * step;
        if (m === key && t >= at) best = at;
      });
      return best < 0 ? 0 : Math.exp(-(t - best) * 4);
    };

    ctx.save();
    ctx.translate(0, (1 - appear) * 40);
    // Столбы света над нажатыми клавишами
    for (let k = 0; k < WHITE; k++) {
      const p = pressedAt(k);
      if (p < 0.02) continue;
      const x = left + k * kw + kw / 2;
      const rgb = NOTE_RGB[k % NOTE_RGB.length]!;
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const g = ctx.createLinearGradient(0, top, 0, top - 130);
      g.addColorStop(0, `rgba(${rgb},${0.55 * p})`);
      g.addColorStop(1, `rgba(${rgb},0)`);
      s.alpha(1);
      ctx.fillStyle = g;
      ctx.fillRect(x - kw * 0.42, top - 130, kw * 0.84, 130);
      ctx.restore();
      light(s, x, top, 22, rgb, p);
    }
    for (let k = 0; k < WHITE; k++) {
      const p = pressedAt(k);
      const x = left + k * kw;
      ctx.save();
      s.alpha(appear);
      ctx.fillStyle = vgrad(s, top, top + h, [
        [0, p > 0.05 ? `rgb(${NOTE_RGB[k % NOTE_RGB.length]})` : "rgb(240,240,250)"],
        [1, "rgb(170,170,190)"],
      ]);
      ctx.fillRect(x + 0.8, top + p * 2, kw - 1.6, h - p * 2);
      ctx.restore();
    }
    for (let k = 0; k < WHITE - 1; k++) {
      if (k % 7 === 2 || k % 7 === 6) continue;
      const x = left + (k + 1) * kw;
      ctx.save();
      s.alpha(appear);
      ctx.fillStyle = "rgb(20,18,30)";
      ctx.fillRect(x - 6, top, 12, h * 0.6);
      ctx.fillStyle = "rgba(255,255,255,0.18)";
      ctx.fillRect(x - 4.5, top, 2, h * 0.55);
      ctx.restore();
    }
    neon(s, `M${left},${top} L${-left},${top}`, { rgb: "170,190,255", width: 2, glow: 10, core: 0.6, alpha: appear });
    ctx.restore();

    if (emitting(s)) {
      MELODY.forEach((m, i) => {
        const at = 0.4 + i * step;
        if (t >= at && !s.state[`n${i}`]) {
          s.state[`n${i}`] = true;
          const x = left + m * kw + kw / 2;
          s.particles.burst(8, x, top - 4, { kind: Kind.Dot, speed: [30, 90], angle: -Math.PI / 2, spread: 0.5, drag: 1, lifeRange: [0.6, 1], r: 1.8, r2: 0.4, rgb: NOTE_RGB[m % NOTE_RGB.length]! }, s.rnd);
        }
      });
    }
  },
};

// ---------- Перо выводит строки ----------

const PEN_STEPS = 260;
const penPoint = (u: number): [number, number] => [
  -112 + 222 * u - 15 * Math.sin(u * TAU * 5),
  4 - 28 * Math.cos(u * TAU * 5) * (0.75 + 0.25 * Math.sin(u * 7)),
];

const pen: SceneDef = {
  id: "pen",
  glow: "#8fd0ff",
  dur: 3.2,
  draw(s) {
    const { ctx, t } = s;
    const k = ease.inOutSine(seg(t, 0.15, 1.9));
    const count = Math.max(2, Math.floor(PEN_STEPS * k));
    const points: number[] = [];
    for (let i = 0; i <= count; i++) points.push(...penPoint((i / count) * k));
    light(s, 0, 0, 140, "120,180,255", 0.2 * seg(t, 0, 0.5));
    line(s, points, "130,200,255", 3, 12, 1);
    line(s, points, "255,255,255", 0.8, 0, 0.75);
    // Росчерк снизу
    const flourish = ease.outCubic(seg(t, 1.9, 2.4));
    if (flourish > 0) line(s, [-90, 46, lerp(-90, 100, flourish), 46 - flourish * 6], "130,200,255", 1.6, 8, 0.9);

    const [hx, hy] = k < 1 ? penPoint(k) : [lerp(-90, 100, flourish), 46 - flourish * 6];
    const lift = 1 - seg(t, 2.4, 2.8);
    if (lift <= 0) return;
    light(s, hx, hy, 12, "200,230,255", lift);
    ctx.save();
    ctx.translate(hx, hy - (1 - lift) * 20);
    ctx.rotate(0.6);
    s.alpha(lift);
    const body = new Path2D("M0,0 L5,-14 L4,-18 L4,-62 C4,-66 -4,-66 -4,-62 L-4,-18 L-5,-14 Z");
    neon(s, body, {
      rgb: "255,210,140",
      width: 1.4,
      glow: 8,
      core: 0.5,
      fill: vgrad(s, -66, 0, [
        [0, "rgb(30,26,60)"],
        [0.7, "rgb(60,50,110)"],
        [0.72, "rgb(230,190,110)"],
        [1, "rgb(255,230,160)"],
      ]),
      alpha: lift,
    });
    ctx.restore();
    if (k > 0 && k < 1 && emitting(s) && s.rnd() < 0.4) {
      s.particles.add({ kind: Kind.Dot, x: hx, y: hy, vx: s.range(-20, 20), vy: s.range(-30, 10), drag: 2, life: 0.5, r: 1.4, r2: 0.2, rgb: "170,220,255" });
    }
    if (k >= 1) sparkle(s, 100, 40, 12, Math.sin(seg(t, 2.3, 2.7) * Math.PI), "255,255,255", t);
  },
};

export const studioScenes: SceneDef[] = [vinyl, guitar, piano, pen];
