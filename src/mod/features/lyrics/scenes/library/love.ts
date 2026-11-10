// Чувства: сердце, разбитое стекло, поцелуй, слёзы, глаза, сон, роза

import { Kind, TAU, clamp01, ease, lerp, pulse, seg, wobble, type SceneDef } from "../engine";
import { light, line, neon, rgrad, sparkle, vgrad, emitting, rate } from "../kit";

// ---------- Сердце ----------

const HEART =
  "M 0 52 C -30 30 -64 8 -64 -22 C -64 -46 -46 -60 -28 -60 C -14 -60 -4 -52 0 -42 C 4 -52 14 -60 28 -60 C 46 -60 64 -46 64 -22 C 64 8 30 30 0 52 Z";

const heart: SceneDef = {
  id: "heart",
  glow: "#ff5c8a",
  dur: 3,
  setup(s) {
    // Удары "тук-тук" парами
    s.state.beats = [0.45, 0.62, 1.35, 1.52, 2.25, 2.42];
    s.state.done = 0;
  },
  draw(s) {
    const { ctx, t } = s;
    const beats: number[] = [...s.state.beats, ...s.hits];
    let scale = 0;
    beats.forEach((beat, index) => {
      scale += pulse(t, beat, 0.05, 0.16) * (index % 2 === 0 ? 0.13 : 0.08);
    });
    while (s.state.done < beats.length && t >= beats[s.state.done]!) {
      if (s.state.done % 2 === 0) {
        s.particles.add({ kind: Kind.Ring, x: 0, y: -4, r: 50, r2: 140, life: 0.8, w: 4, rgb: "255,110,150" });
        s.particles.burst(10, 0, -4, { kind: Kind.Dot, speed: [60, 140], lifeRange: [0.6, 1.1], r: 2.4, r2: 1, rgb: "255,150,180", drag: 1.5 }, s.rnd);
        s.impact(0.2);
      }
      s.state.done++;
    }

    // Кардиограмма проходит за сердцем
    const sweep = (t * 0.9) % 1;
    const points: number[] = [];
    for (let i = 0; i <= 60; i++) {
      const x = lerp(-160, 160, i / 60);
      let y = 0;
      const local = x / 160;
      if (Math.abs(local) < 0.12) {
        const q = (local + 0.12) / 0.24;
        y = q < 0.3 ? -q * 50 : q < 0.55 ? lerp(-15, 40, (q - 0.3) / 0.25) : lerp(40, 0, (q - 0.55) / 0.45);
      }
      points.push(x, y + 10);
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(-170, -100, 340 * sweep, 200);
    ctx.clip();
    line(s, points, "255,90,130", 1.6, 8, 0.55);
    ctx.restore();

    const appear = ease.outBack(seg(t, 0, 0.5), 2);
    ctx.save();
    ctx.scale(appear * (1 + scale), appear * (1 + scale));
    light(s, 0, -4, 110, "255,60,110", 0.45);
    neon(s, HEART, {
      rgb: "255,120,160",
      width: 2.6,
      glow: 16,
      fill: rgrad(s, -18, -26, 4, 80, [
        [0, "rgba(255,150,180,0.95)"],
        [0.45, "rgba(220,30,80,0.95)"],
        [1, "rgba(110,0,40,0.95)"],
      ]),
    });
    // Блик
    ctx.save();
    s.alpha(0.55);
    ctx.fillStyle = "rgba(255,255,255,0.7)";
    ctx.beginPath();
    ctx.ellipse(-32, -34, 10, 5, -0.7, 0, TAU);
    ctx.fill();
    ctx.restore();
    ctx.restore();
  },
};

// ---------- Разбитое ----------

const shatter: SceneDef = {
  id: "shatter",
  glow: "#d6f1ff",
  dur: 2.6,
  setup(s) {
    const rays: number[][] = [];
    const count = 9;
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * TAU + s.range(-0.2, 0.2);
      const points = [0, 0];
      let r = 0;
      while (r < 120) {
        r += s.range(14, 26);
        const a = angle + s.range(-0.12, 0.12);
        points.push(Math.cos(a) * r, Math.sin(a) * r);
      }
      rays.push(points);
    }
    // Кольца паутины между лучами
    const rings: number[][] = [];
    for (const radius of [26, 52, 84]) {
      const points: number[] = [];
      for (let i = 0; i <= count; i++) {
        const ray = rays[i % count]!;
        // Ближайшая к нужному радиусу точка луча
        let best = 2;
        for (let j = 2; j < ray.length; j += 2) {
          if (Math.abs(Math.hypot(ray[j]!, ray[j + 1]!) - radius) < Math.abs(Math.hypot(ray[best]!, ray[best + 1]!) - radius)) best = j;
        }
        points.push(ray[best]!, ray[best + 1]!);
      }
      rings.push(points);
    }
    s.state.rays = rays;
    s.state.rings = rings;
  },
  draw(s) {
    const { ctx, t } = s;
    const hit = 0.15;
    if (t >= hit && !s.state.hit) {
      s.state.hit = true;
      s.impact(0.8);
      s.flash("220,240,255", 0.5, 200);
      s.particles.burst(24, 0, 0, { kind: Kind.Spark, speed: [150, 420], lifeRange: [0.2, 0.5], r: 1.3, rgb: "220,240,255", drag: 3 }, s.rnd);
    }
    if (t >= 1.3 && !s.state.fall) {
      s.state.fall = true;
      for (let i = 0; i < 26; i++) {
        const angle = s.rnd() * TAU;
        const r = s.range(10, 100);
        s.particles.add({
          kind: Kind.Shard,
          x: Math.cos(angle) * r,
          y: Math.sin(angle) * r,
          vx: Math.cos(angle) * s.range(10, 50),
          vy: s.range(-40, 20),
          g: 520,
          vr: s.range(-6, 6),
          life: s.range(1, 1.6),
          w: s.range(8, 18),
          h: s.range(5, 10),
          rgb: "200,230,255",
          a: 0.55,
        });
      }
    }
    const grow = ease.outCubic(seg(t, hit, hit + 0.25));
    const fade = 1 - seg(t, 1.3, 1.6);
    if (grow <= 0 || fade <= 0) return;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const ray of s.state.rays as number[][]) {
      const count = Math.max(2, Math.ceil((ray.length / 2) * grow));
      line(s, ray.slice(0, count * 2), "215,240,255", 1.5, 7, fade);
    }
    const ringGrow = seg(t, hit + 0.1, hit + 0.4);
    for (const ring of s.state.rings as number[][]) line(s, ring, "200,230,255", 1, 5, ringGrow * fade * 0.8);
    ctx.restore();
    light(s, 0, 0, 30, "230,245,255", grow * fade);
  },
};

// ---------- Поцелуй ----------

const LIP_TOP =
  "M -60 0 C -46 -10 -30 -26 -14 -22 C -8 -20 -4 -16 0 -14 C 4 -16 8 -20 14 -22 C 30 -26 46 -10 60 0 C 40 4 20 2 0 4 C -20 2 -40 4 -60 0 Z";
const LIP_BOTTOM = "M -60 0 C -40 6 -20 4 0 6 C 20 4 40 6 60 0 C 44 24 22 34 0 34 C -22 34 -44 24 -60 0 Z";

const kiss: SceneDef = {
  id: "kiss",
  glow: "#ff6fa0",
  dur: 2.8,
  draw(s) {
    const { ctx, t } = s;
    const pucker = Math.sin(seg(t, 0.7, 1.2) * Math.PI);
    if (t >= 1.0 && !s.state.kissed) {
      s.state.kissed = true;
      s.particles.add({ kind: Kind.Ring, x: 0, y: 6, r: 20, r2: 110, life: 0.8, w: 3, rgb: "255,140,180" });
      s.particles.burst(22, 0, 6, { kind: Kind.Dot, speed: [40, 150], lifeRange: [0.7, 1.4], r: 2.6, r2: 1, rgb: "255,160,200", drag: 1.4, g: -20 }, s.rnd);
    }
    const appear = ease.outBack(seg(t, 0, 0.5), 1.6);
    ctx.save();
    ctx.scale(appear * (1 - pucker * 0.18), appear * (1 + pucker * 0.12));
    const fill = vgrad(s, -26, 34, [
      [0, "rgba(255,70,110,0.95)"],
      [1, "rgba(150,0,40,0.95)"],
    ]);
    light(s, 0, 6, 100, "255,60,110", 0.35);
    neon(s, LIP_TOP, { rgb: "255,120,160", width: 2.2, glow: 12, fill });
    neon(s, LIP_BOTTOM, { rgb: "255,120,160", width: 2.2, glow: 12, fill });
    ctx.save();
    s.alpha(0.6);
    ctx.fillStyle = "rgba(255,255,255,0.75)";
    ctx.beginPath();
    ctx.ellipse(-14, 18, 14, 3.5, -0.08, 0, TAU);
    ctx.fill();
    ctx.restore();
    ctx.restore();
  },
};

// ---------- Глаз ----------

const EYE = "M -82 0 C -50 -46 50 -46 82 0 C 50 46 -50 46 -82 0 Z";

function drawEye(s: Parameters<SceneDef["draw"]>[0], open: number, look: number, iris: string) {
  const { ctx } = s;
  const shape = new Path2D(EYE);
  ctx.save();
  ctx.scale(1, Math.max(0.02, open));
  ctx.save();
  ctx.clip(shape);
  ctx.fillStyle = "rgba(240,244,255,0.92)";
  ctx.fill(shape);
  // Радужка
  ctx.fillStyle = rgrad(s, look, 0, 4, 30, [
    [0, "rgb(20,20,30)"],
    [0.35, `rgb(${iris})`],
    [1, "rgb(10,30,40)"],
  ]);
  ctx.beginPath();
  ctx.arc(look, 0, 30, 0, TAU);
  ctx.fill();
  ctx.fillStyle = "rgb(5,5,10)";
  ctx.beginPath();
  ctx.arc(look, 0, 12, 0, TAU);
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.95)";
  ctx.beginPath();
  ctx.arc(look - 9, -9, 5, 0, TAU);
  ctx.fill();
  ctx.restore();
  neon(s, shape, { rgb: "200,225,255", width: 2.4, glow: 12 });
  ctx.restore();
}

const eye: SceneDef = {
  id: "eye",
  glow: "#a8dcff",
  dur: 3,
  draw(s) {
    const { t } = s;
    const open = ease.outBack(seg(t, 0.1, 0.55), 1.4);
    const blinkAt = s.dur - 0.5;
    const blink = t > blinkAt && t < blinkAt + 0.22 ? 1 - Math.sin(((t - blinkAt) / 0.22) * Math.PI) : 1;
    const look = Math.sin(seg(t, 0.8, 2.4) * TAU) * 22;
    light(s, 0, 0, 120, "120,190,255", 0.25);
    drawEye(s, open * blink, look, "70,170,210");
    // Ресницы
    if (open * blink > 0.6) {
      const points: number[][] = [];
      for (let i = -3; i <= 3; i++) {
        const x = i * 16;
        const y = -Math.sqrt(Math.max(0, 1 - (x / 82) ** 2)) * 30 * open * blink;
        points.push([x, y, x + i * 3, y - 12]);
      }
      for (const [x0, y0, x1, y1] of points) line(s, [x0!, y0!, x1!, y1!], "200,225,255", 1.6, 6, 0.8);
    }
  },
};

// ---------- Слёзы ----------

const TEAR = "M 0 -14 C 4 -6 9 0 9 6 C 9 12 5 16 0 16 C -5 16 -9 12 -9 6 C -9 0 -4 -6 0 -14 Z";

const tears: SceneDef = {
  id: "tears",
  glow: "#9fe0ff",
  dur: 3.2,
  draw(s) {
    const { ctx, t } = s;
    const open = ease.outCubic(seg(t, 0, 0.5));
    ctx.save();
    ctx.translate(0, -44);
    ctx.scale(0.62, 0.62);
    drawEye(s, open * 0.75, -6, "90,150,200");
    ctx.restore();

    for (const [start, x] of [
      [0.5, 30],
      [1.5, 22],
    ] as const) {
      const form = seg(t, start, start + 0.5);
      const slide = seg(t, start + 0.5, start + 1.1);
      const fall = seg(t, start + 1.1, start + 1.45);
      if (form <= 0) continue;
      let y = -26 + ease.inCubic(slide) * 60;
      if (fall > 0) y = 34 + fall * fall * 60;
      if (fall >= 1) {
        const key = `splash${start}`;
        if (!s.state[key]) {
          s.state[key] = true;
          s.particles.burst(10, x, 94, { kind: Kind.Dot, speed: [40, 110], angle: -Math.PI / 2, spread: 1.1, lifeRange: [0.3, 0.6], r: 1.8, rgb: "170,220,255", g: 400 }, s.rnd);
          s.particles.add({ kind: Kind.Ring, x, y: 94, r: 4, r2: 30, life: 0.5, w: 2, rgb: "170,220,255" });
        }
        continue;
      }
      // Мокрый след
      if (slide > 0) line(s, [x, -26, x + 1, y - 8], "160,215,255", 2, 6, 0.4 * (1 - fall));
      ctx.save();
      ctx.translate(x, y);
      const size = lerp(0.2, 0.75, ease.outCubic(form));
      ctx.scale(size, size * (1 + fall * 0.3));
      neon(s, TEAR, {
        rgb: "170,225,255",
        width: 2,
        glow: 10,
        fill: rgrad(s, -3, 0, 1, 16, [
          [0, "rgba(255,255,255,0.95)"],
          [1, "rgba(80,160,230,0.6)"],
        ]),
      });
      ctx.restore();
    }
  },
};

// ---------- Сон и мечта ----------

const dream: SceneDef = {
  id: "dream",
  glow: "#d9b8ff",
  dur: 3.4,
  setup(s) {
    const colors = ["210,170,255", "160,200,255", "255,180,230", "180,255,240"];
    s.state.orbs = Array.from({ length: 16 }, (_, index) => ({
      x: s.range(-150, 150),
      y: s.range(-110, 110),
      r: s.range(10, 30),
      rgb: colors[index % colors.length]!,
      phase: s.range(0, TAU),
      speed: s.range(8, 20),
    }));
  },
  draw(s) {
    const { t } = s;
    const k = ease.outCubic(seg(t, 0, 1));
    for (const orb of s.state.orbs as Array<{ x: number; y: number; r: number; rgb: string; phase: number; speed: number }>) {
      const y = orb.y - t * orb.speed;
      const x = orb.x + Math.sin(t * 0.8 + orb.phase) * 10;
      const breathe = 0.7 + 0.3 * Math.sin(t * 1.6 + orb.phase);
      light(s, x, y, orb.r * k * breathe * 1.8, orb.rgb, 0.7, true);
      light(s, x, y, orb.r * k * 0.5, "255,255,255", 0.25 * breathe, true);
    }
    for (let i = 0; i < 6; i++) {
      const angle = i * 1.1 + t * 0.3;
      const twinkle = Math.max(0, Math.sin(t * 2.5 + i * 2));
      sparkle(s, Math.cos(angle) * 70, Math.sin(angle * 1.3) * 60, 7 * twinkle, twinkle * k, "240,225,255");
    }
  },
};

// ---------- Роза ----------

const PETAL = "M 0 0 C -18 -6 -22 -30 -10 -44 C -4 -50 4 -50 10 -44 C 22 -30 18 -6 0 0 Z";
const STEM = "M 0 30 C 4 60 -6 90 2 140";
const LEAF = "M 0 0 C 10 -10 26 -10 34 -2 C 24 6 10 8 0 0 Z";

const rose: SceneDef = {
  id: "rose",
  glow: "#ff5a7a",
  dur: 3.2,
  draw(s) {
    const { ctx, t } = s;
    const stem = ease.outCubic(seg(t, 0, 0.6));
    ctx.save();
    ctx.translate(0, -20);
    neon(s, STEM, { rgb: "120,220,140", width: 2.4, glow: 8, draw: stem });
    for (const [y, side] of [
      [64, 1],
      [96, -1],
    ] as const) {
      const leaf = ease.outBack(seg(t, 0.4 + (y - 64) / 200, 0.8 + (y - 64) / 200), 1.6);
      if (leaf <= 0) continue;
      ctx.save();
      ctx.translate(1, y);
      ctx.scale(side * leaf, leaf);
      ctx.rotate(-0.4);
      neon(s, LEAF, { rgb: "120,220,140", width: 1.6, glow: 6, fill: "rgba(30,90,50,0.9)" });
      ctx.restore();
    }

    // Лепестки раскрываются слоями от центра
    const layers = [
      { count: 6, size: 1.25, delay: 0.75, twist: 0.25 },
      { count: 5, size: 0.95, delay: 0.55, twist: 0 },
      { count: 4, size: 0.66, delay: 0.38, twist: 0.4 },
      { count: 3, size: 0.4, delay: 0.25, twist: 0.9 },
    ];
    const sway = Math.sin(t * 1.4) * 0.04;
    for (const layer of layers) {
      const open = ease.outBack(seg(t, layer.delay, layer.delay + 0.6), 1.3);
      if (open <= 0) continue;
      for (let i = 0; i < layer.count; i++) {
        ctx.save();
        ctx.rotate((i / layer.count) * TAU + layer.twist + sway);
        ctx.scale(layer.size * open, layer.size * open);
        neon(s, PETAL, {
          rgb: "255,110,140",
          width: 1.8 / layer.size,
          glow: 8,
          fill: rgrad(s, 0, -10, 2, 46, [
            [0, "rgba(90,0,20,0.96)"],
            [0.6, "rgba(200,20,60,0.96)"],
            [1, "rgba(255,90,120,0.96)"],
          ]),
          core: 0.35,
        });
        ctx.restore();
      }
    }
    light(s, 0, 0, 90, "255,60,100", 0.3);
    ctx.restore();

    // Лепестки опадают в конце
    if (t > s.dur - 0.9 && !s.state.fall) {
      s.state.fall = true;
      for (let i = 0; i < 5; i++) {
        s.particles.add({ kind: Kind.Shard, x: s.range(-30, 30), y: s.range(-40, 0), vx: s.range(-30, 30), vy: s.range(0, 30), g: 60, wob: 30, wf: 0.8, vr: s.range(-3, 3), life: 2, w: 12, h: 8, rgb: "220,40,80" });
      }
    }
  },
};

export const loveScenes: SceneDef[] = [heart, shatter, kiss, eye, tears, dream, rose];
