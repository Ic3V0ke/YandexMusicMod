// Успех и шоу: кубок, прожекторы сцены, лайки, график роста, миллион, салют, конфетти

import { Kind, Particles, TAU, ease, lerp, path, seg, wobble, type SceneDef } from "../engine";
import { emitting, glowText, heartPath, hgrad, hitPulse, light, neon, rate, rays, rgrad, roundRect, sheen, sparkle, starPath, vgrad } from "../kit";

// ---------- Кубок победителя ----------

const CUP = "M-30,-46 L30,-46 C30,-12 18,4 0,8 C-18,4 -30,-12 -30,-46 Z";
const HANDLES = "M-29,-40 C-50,-40 -50,-10 -20,-8 M29,-40 C50,-40 50,-10 20,-8";
const STEM = "M-5,7 L5,7 L8,24 L-8,24 Z";
const BASE = "M-24,24 L24,24 L29,38 L-29,38 Z";
const CONFETTI = ["255,215,110", "255,255,255", "255,170,80"];

const trophy: SceneDef = {
  id: "trophy",
  glow: "#ffd36b",
  dur: 3.4,
  draw(s) {
    const { ctx, t } = s;
    const rise = ease.outBack(seg(t, 0, 0.7), 1.6);
    const kick = hitPulse(s);

    rays(s, 0, -20, 16, 140, 11, t * 0.35, "255,210,110", 0.16 * seg(t, 0.2, 0.7));
    light(s, 0, -16, 115, "255,190,80", 0.4 * rise);

    if (t > 0.35 && !s.state.burst) {
      s.state.burst = true;
      s.flash("255,220,140", 0.45);
      for (const rgb of CONFETTI) {
        s.particles.burst(16, 0, -44, { kind: Kind.Shard, speed: [70, 150], angle: -Math.PI / 2, spread: 1.25, g: 130, drag: 0.9, lifeRange: [1.3, 2.1], w: 5, h: 3, vr: 6, rgb }, s.rnd);
      }
    }

    ctx.save();
    ctx.translate(0, lerp(70, 0, rise) + Math.sin(t * 2) * 2);
    const scale = lerp(0.5, 1, rise) * (1 + kick * 0.08);
    ctx.scale(scale, scale);

    const gold = hgrad(s, -32, 32, [
      [0, "rgb(140,85,20)"],
      [0.32, "rgb(255,214,110)"],
      [0.48, "rgb(255,248,215)"],
      [0.68, "rgb(232,170,60)"],
      [1, "rgb(115,65,15)"],
    ]);

    ctx.save();
    s.alpha(1);
    ctx.lineCap = "round";
    ctx.strokeStyle = "rgb(220,160,60)";
    ctx.lineWidth = 5;
    ctx.stroke(path(HANDLES));
    ctx.strokeStyle = "rgba(255,240,190,0.7)";
    ctx.lineWidth = 1.4;
    ctx.stroke(path(HANDLES));
    ctx.fillStyle = gold;
    ctx.fill(path(STEM));
    ctx.fill(path(BASE));
    ctx.fill(path(CUP));
    // Тёмный ободок чаши сверху
    ctx.fillStyle = "rgba(90,50,10,0.6)";
    ctx.beginPath();
    ctx.ellipse(0, -46, 30, 4, 0, 0, TAU);
    ctx.fill();
    ctx.restore();

    neon(s, CUP, { rgb: "255,225,150", width: 1.2, glow: 8, core: 0.5 });
    ctx.save();
    ctx.translate(0, -24);
    ctx.rotate(Math.sin(t * 1.5) * 0.1);
    s.alpha(0.95);
    s.glow("rgb(255,250,220)", 6);
    ctx.fillStyle = "rgb(255,250,225)";
    ctx.fill(starPath(5, 10, 4.2));
    ctx.restore();
    sheen(s, path(CUP), seg(t, 0.8, 1.5), -45, 45, 60, 0.7);
    ctx.restore();

    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU + 0.3;
      const tw = Math.max(0, Math.sin((t - 0.5) * 3.5 + i * 1.7));
      sparkle(s, Math.cos(a) * 62, -14 + Math.sin(a) * 52, 5 + (i % 3) * 2, tw * seg(t, 0.5, 0.8), "255,240,200", t * 0.5);
    }
  },
};

// ---------- Сцена: лучи прожекторов ----------

const BEAMS = [
  { x: -100, rgb: "255,236,190", ph: 0 },
  { x: -36, rgb: "255,110,220", ph: 1.4 },
  { x: 36, rgb: "110,200,255", ph: 2.8 },
  { x: 100, rgb: "255,236,190", ph: 4.2 },
];

const spotlights: SceneDef = {
  id: "stage",
  glow: "#fff2c4",
  dur: 3.2,
  setup(s) {
    s.state.haze = new Particles();
  },
  draw(s) {
    const { ctx, t } = s;
    const top = Math.max(s.bounds.t, -135);
    const floor = 85;
    const haze = s.state.haze as Particles;

    if (emitting(s)) {
      const n = rate(s, 10);
      for (let i = 0; i < n; i++) {
        haze.add({ kind: Kind.Smoke, x: s.range(-140, 140), y: floor + 10, vy: s.range(-14, -6), vx: s.range(-6, 6), life: s.range(2, 3), r: 20, r2: 50, rgb: "190,180,230", a: 0.07 });
      }
    }
    haze.update(s.dt);
    haze.draw(ctx, s.fade);

    BEAMS.forEach((beam, i) => {
      const onAt = 0.08 + i * 0.12;
      const flicker = t < onAt + 0.15 ? (Math.sin(t * 90 + i) > 0 ? 1 : 0.3) : 1;
      const on = seg(t, onAt, onAt + 0.05) * flicker;
      if (on <= 0) return;
      const angle = Math.sin(t * 1.25 + beam.ph) * 0.42;
      const length = (floor - top) / Math.cos(angle);

      ctx.save();
      ctx.translate(beam.x, top);
      ctx.rotate(angle);
      ctx.globalCompositeOperation = "lighter";
      const gradient = ctx.createLinearGradient(0, 0, 0, length);
      gradient.addColorStop(0, `rgba(${beam.rgb},0.6)`);
      gradient.addColorStop(0.7, `rgba(${beam.rgb},0.14)`);
      gradient.addColorStop(1, `rgba(${beam.rgb},0.05)`);
      s.alpha(on);
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.moveTo(-5, 0);
      ctx.lineTo(5, 0);
      ctx.lineTo(36, length);
      ctx.lineTo(-36, length);
      ctx.closePath();
      ctx.fill();
      s.alpha(on * 0.6);
      ctx.beginPath();
      ctx.moveTo(-1.5, 0);
      ctx.lineTo(1.5, 0);
      ctx.lineTo(10, length);
      ctx.lineTo(-10, length);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      light(s, beam.x, top + 2, 16, beam.rgb, on);
      const hitX = beam.x - Math.sin(angle) * length;
      ctx.save();
      ctx.translate(hitX, floor);
      ctx.scale(1, 0.28);
      light(s, 0, 0, 52, beam.rgb, 0.5 * on);
      ctx.restore();
    });
  },
};

// ---------- Лайки: счётчик и поток сердечек ----------

type FloatHeart = { x: number; y: number; vy: number; size: number; ph: number; rgb: string; age: number; life: number };
const HEART_COLORS = ["255,80,120", "255,140,175", "255,55,95", "255,170,200"];

function formatCount(n: number) {
  if (n < 1000) return String(n);
  return `${(n / 1000).toFixed(n < 10000 ? 1 : 0).replace(".", ",")}K`;
}

const likes: SceneDef = {
  id: "likes",
  glow: "#ff5c8a",
  dur: 3,
  setup(s) {
    s.state.hearts = [] as FloatHeart[];
  },
  draw(s) {
    const { ctx, t } = s;
    const hearts = s.state.hearts as FloatHeart[];

    if (emitting(s)) {
      const n = rate(s, 11);
      for (let i = 0; i < n; i++) {
        hearts.push({
          x: s.range(-100, 100),
          y: s.range(40, 70),
          vy: s.range(-85, -50),
          size: s.range(4, 9),
          ph: s.range(0, TAU),
          rgb: HEART_COLORS[Math.floor(s.rnd() * HEART_COLORS.length)]!,
          age: 0,
          life: s.range(1.2, 1.9),
        });
      }
    }
    ctx.save();
    for (let i = hearts.length - 1; i >= 0; i--) {
      const h = hearts[i]!;
      h.age += s.dt;
      if (h.age >= h.life) {
        hearts.splice(i, 1);
        continue;
      }
      h.y += h.vy * s.dt;
      const k = h.age / h.life;
      const x = h.x + Math.sin(h.age * 4 + h.ph) * 8;
      const scale = Math.min(1, h.age * 6) * (1 - k * 0.3);
      ctx.save();
      ctx.translate(x, h.y);
      ctx.scale(scale, scale);
      ctx.rotate(Math.sin(h.age * 3 + h.ph) * 0.25);
      s.alpha((1 - k * k) * 0.95);
      ctx.fillStyle = `rgb(${h.rgb})`;
      ctx.fill(heartPath(h.size));
      ctx.restore();
    }
    ctx.restore();

    const pop = ease.outBack(seg(t, 0, 0.4), 2.4) * (1 + hitPulse(s) * 0.12);
    const count = Math.floor(lerp(0, 99900, ease.outCubic(seg(t, 0.2, 1.9))));
    const tick = Math.abs(Math.sin(t * 22)) * seg(t, 0.2, 0.4) * (1 - seg(t, 1.6, 1.9));

    light(s, 0, 0, 90 * pop, "255,70,120", 0.4);
    ctx.save();
    ctx.scale(pop, pop);
    const pill = roundRect(-62, -22, 124, 44, 22);
    ctx.save();
    s.alpha(1);
    s.glow("rgb(255,60,110)", 14);
    ctx.fillStyle = hgrad(s, -62, 62, [
      [0, "rgb(255,70,120)"],
      [1, "rgb(255,120,90)"],
    ]);
    ctx.fill(pill);
    ctx.restore();
    neon(s, pill, { rgb: "255,190,210", width: 1.2, glow: 6, core: 0.5 });
    ctx.save();
    ctx.translate(-36, 1);
    const beat = 1 + tick * 0.15;
    ctx.scale(beat, beat);
    s.alpha(1);
    ctx.fillStyle = "#fff";
    ctx.fill(heartPath(9));
    ctx.restore();
    glowText(s, formatCount(count), 12, 1, { size: 22, fill: "#fff", glow: "255,200,220", blur: 4 });
    ctx.restore();
  },
};

// ---------- График роста ----------

const growth: SceneDef = {
  id: "chart",
  glow: "#3dffa8",
  dur: 3,
  setup(s) {
    const points: number[] = [];
    const count = 11;
    for (let i = 0; i < count; i++) {
      const k = i / (count - 1);
      const zig = i === 0 || i === count - 1 ? 0 : (i % 2 === 0 ? -1 : 1) * s.range(6, 15);
      points.push(lerp(-110, 104, k), lerp(52, -58, k) + zig);
    }
    s.state.points = points;
  },
  draw(s) {
    const { ctx, t } = s;
    const pts = s.state.points as number[];
    const segments = pts.length / 2 - 1;
    const progress = ease.inOutSine(seg(t, 0.1, 1.5)) * segments;

    ctx.save();
    s.alpha(0.08);
    ctx.strokeStyle = "rgb(120,255,190)";
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    for (let y = -60; y <= 60; y += 20) {
      ctx.moveTo(-118, y);
      ctx.lineTo(118, y);
    }
    ctx.stroke();
    ctx.restore();

    const visible: number[] = [pts[0]!, pts[1]!];
    const whole = Math.floor(progress);
    for (let i = 1; i <= whole; i++) visible.push(pts[i * 2]!, pts[i * 2 + 1]!);
    if (whole < segments) {
      const f = progress - whole;
      visible.push(lerp(pts[whole * 2]!, pts[whole * 2 + 2]!, f), lerp(pts[whole * 2 + 1]!, pts[whole * 2 + 3]!, f));
    }
    const hx = visible[visible.length - 2]!;
    const hy = visible[visible.length - 1]!;

    const area = new Path2D();
    area.moveTo(visible[0]!, 70);
    for (let i = 0; i < visible.length; i += 2) area.lineTo(visible[i]!, visible[i + 1]!);
    area.lineTo(hx, 70);
    area.closePath();
    ctx.save();
    s.alpha(0.9);
    ctx.fillStyle = vgrad(s, -60, 70, [
      [0, "rgba(60,255,160,0.38)"],
      [1, "rgba(60,255,160,0)"],
    ]);
    ctx.fill(area);
    ctx.restore();

    const lineShape = new Path2D();
    for (let i = 0; i < visible.length; i += 2) {
      if (i === 0) lineShape.moveTo(visible[i]!, visible[i + 1]!);
      else lineShape.lineTo(visible[i]!, visible[i + 1]!);
    }
    neon(s, lineShape, { rgb: "70,255,170", width: 3, glow: 12, core: 0.7 });

    for (let i = 0; i < visible.length - 2; i += 2) light(s, visible[i]!, visible[i + 1]!, 5, "200,255,225", 0.7);
    light(s, hx, hy, 26, "70,255,170", 0.6);
    light(s, hx, hy, 6, "240,255,245", 1);

    const done = seg(t, 1.5, 1.75);
    if (done > 0) {
      const lx = pts[pts.length - 4]!;
      const ly = pts[pts.length - 3]!;
      const angle = Math.atan2(hy - ly, hx - lx);
      ctx.save();
      ctx.translate(hx, hy);
      ctx.rotate(angle);
      ctx.scale(ease.outBack(done, 2), ease.outBack(done, 2));
      neon(s, poly3(), { rgb: "70,255,170", width: 2, glow: 10, fill: "rgb(160,255,210)" });
      ctx.restore();
      if (!s.state.burst) {
        s.state.burst = true;
        s.particles.burst(26, hx, hy, { kind: Kind.Spark, speed: [40, 110], g: 30, drag: 1.4, lifeRange: [0.5, 0.9], r: 1.4, r2: 0.3, rgb: "120,255,190" }, s.rnd);
        s.flash("70,255,170", 0.35, 110, hx, hy);
      }
    }
  },
};

function poly3() {
  return path("M12,0 L-6,-9 L-2,0 L-6,9 Z");
}

// ---------- Миллион: счётчик-одометр ----------

const million: SceneDef = {
  id: "million",
  glow: "#ffd36b",
  dur: 3,
  draw(s) {
    const { ctx, t } = s;
    const digits = s.variant === "billion" ? "1000000000" : "1000000";
    const size = digits.length > 7 ? 22 : 29;
    const w = size * 0.64;
    const gap = size * 0.32;
    const groups = Math.floor((digits.length - 1) / 3);
    const total = digits.length * w + groups * gap;
    const appear = ease.outBack(seg(t, 0, 0.35), 1.8);
    const settleLast = 0.35 + (digits.length - 1) * 0.11 + 0.55;

    light(s, 0, 0, 120, "255,190,80", 0.32 * appear);
    ctx.save();
    ctx.scale(appear * (1 + hitPulse(s) * 0.08), appear * (1 + hitPulse(s) * 0.08));
    const plate = roundRect(-total / 2 - 12, -size * 0.85, total + 24, size * 1.7, 10);
    ctx.save();
    s.alpha(0.85);
    ctx.fillStyle = vgrad(s, -size, size, [
      [0, "rgba(40,28,10,0.95)"],
      [0.5, "rgba(20,14,6,0.95)"],
      [1, "rgba(40,28,10,0.95)"],
    ]);
    ctx.fill(plate);
    ctx.restore();
    neon(s, plate, { rgb: "255,205,110", width: 1.4, glow: 10, core: 0.5 });

    const fill = vgrad(s, -size * 0.5, size * 0.5, [
      [0, "#fff6d6"],
      [0.5, "#ffd36b"],
      [1, "#d08d1c"],
    ]);
    ctx.font = `900 ${size}px system-ui, 'Segoe UI', sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    let x = -total / 2 + w / 2;
    for (let i = 0; i < digits.length; i++) {
      const target = Number(digits[i]);
      const settle = 0.35 + i * 0.11;
      const k = ease.outCubic(seg(t, 0.05, settle + 0.55));
      const roll = target + (1 - k) * 10 * (3 + i);
      const shown = Math.floor(roll);
      const frac = roll - shown;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x - w / 2, -size * 0.7, w, size * 1.4);
      ctx.clip();
      s.alpha(1);
      s.glow("rgb(255,190,70)", 8);
      ctx.fillStyle = fill;
      ctx.fillText(String(shown % 10), x, -frac * size * 1.15);
      ctx.fillText(String((shown + 1) % 10), x, (1 - frac) * size * 1.15);
      ctx.restore();
      x += w;
      const fromRight = digits.length - 1 - i;
      if (fromRight > 0 && fromRight % 3 === 0) x += gap;
    }
    sheen(s, plate, seg(t, settleLast, settleLast + 0.6), -total / 2 - 20, total / 2 + 20, 60, 0.4);
    ctx.restore();

    if (t > settleLast && !s.state.burst) {
      s.state.burst = true;
      s.flash("255,210,110", 0.45);
      s.particles.burst(40, 0, 0, { kind: Kind.Dot, speed: [50, 140], drag: 1.6, lifeRange: [0.6, 1.2], r: 1.6, r2: 0.4, rgb: "255,215,120" }, s.rnd);
    }
  },
};

// ---------- Салют ----------

type Rocket = { x: number; top: number; t0: number; rgb: string; done: boolean };
const ROCKET_COLORS = ["255,110,200", "110,220,255", "255,220,110", "170,255,140", "255,150,90", "200,150,255"];

const fireworks: SceneDef = {
  id: "fireworks",
  glow: "#ff9de0",
  dur: 3.4,
  setup(s) {
    s.state.rockets = [
      { x: -70, top: -60, t0: 0, rgb: ROCKET_COLORS[0]!, done: false },
      { x: 60, top: -74, t0: 0.35, rgb: ROCKET_COLORS[1]!, done: false },
      { x: -10, top: -38, t0: 0.75, rgb: ROCKET_COLORS[2]!, done: false },
      { x: 95, top: -28, t0: 1.15, rgb: ROCKET_COLORS[3]!, done: false },
      { x: -105, top: -18, t0: 1.5, rgb: ROCKET_COLORS[4]!, done: false },
    ] satisfies Rocket[];
    s.state.hitsSeen = 0;
  },
  draw(s) {
    const { t } = s;
    const rockets = s.state.rockets as Rocket[];
    if (s.hits.length > s.state.hitsSeen) {
      s.state.hitsSeen = s.hits.length;
      rockets.push({ x: s.range(-100, 100), top: s.range(-70, -20), t0: t, rgb: ROCKET_COLORS[Math.floor(s.rnd() * ROCKET_COLORS.length)]!, done: false });
    }
    for (const r of rockets) {
      const k = seg(t, r.t0, r.t0 + 0.55);
      if (k <= 0 || r.done) continue;
      if (k < 1) {
        const y = lerp(100, r.top, ease.outCubic(k));
        const x = r.x + Math.sin(k * 9) * 2;
        light(s, x, y, 8, "255,240,210", 1);
        light(s, x, y, 18, r.rgb, 0.5);
        s.particles.add({ x, y: y + 3, vx: s.range(-8, 8), vy: s.range(10, 30), life: 0.45, r: 1.3, r2: 0.2, rgb: "255,200,140" });
        continue;
      }
      r.done = true;
      s.particles.burst(80, r.x, r.top, { kind: Kind.Spark, speed: [45, 135], g: 42, drag: 1.1, lifeRange: [0.9, 1.5], r: 2.4, r2: 0.5, rgb: r.rgb }, s.rnd);
      s.particles.burst(34, r.x, r.top, { kind: Kind.Dot, speed: [20, 90], g: 30, drag: 1.4, lifeRange: [0.9, 1.6], r: 1.8, r2: 0.5, rgb: "255,250,235" }, s.rnd);
      s.particles.add({ kind: Kind.Ring, x: r.x, y: r.top, r: 6, r2: 60, life: 0.45, w: 2.5, rgb: r.rgb });
      s.flash(r.rgb, 0.5, 120, r.x, r.top);
    }
    // Остаточное свечение на месте разрыва
    for (const r of rockets) {
      const age = t - r.t0 - 0.55;
      if (!r.done || age < 0 || age > 1.4) continue;
      light(s, r.x, r.top + age * 10, 70, r.rgb, 0.45 * (1 - age / 1.4));
    }
  },
};

// ---------- Конфетти и шарики ----------

const PARTY = ["255,90,120", "255,210,80", "90,200,255", "140,255,150", "200,130,255", "255,255,255"];
const BALLOONS = [
  { x: -70, delay: 0.1, rgb: "255,80,120", hi: "255,190,205" },
  { x: 8, delay: 0.3, rgb: "90,190,255", hi: "200,235,255" },
  { x: 78, delay: 0.2, rgb: "255,200,70", hi: "255,240,190" },
];

const confetti: SceneDef = {
  id: "confetti",
  glow: "#ffe066",
  dur: 3.2,
  draw(s) {
    const { ctx, t } = s;
    if (t > 0.08 && !s.state.burst) {
      s.state.burst = true;
      s.flash("255,230,150", 0.35);
      for (const side of [-1, 1]) {
        for (const rgb of PARTY) {
          s.particles.burst(9, side * 112, 88, { kind: Kind.Shard, speed: [130, 240], angle: -Math.PI / 2 - side * 0.45, spread: 0.45, g: 150, drag: 1.5, lifeRange: [1.6, 2.5], w: 6, h: 3.2, vr: 8, rgb }, s.rnd);
        }
      }
    }

    // Хлопушки
    for (const side of [-1, 1]) {
      const kick = wobble(t, 0.08, 4, 6) * 0.25;
      ctx.save();
      ctx.translate(side * 112, 92);
      ctx.rotate(side * (0.45 + kick));
      const cone = path("M-9,14 L9,14 L3,-14 L-3,-14 Z");
      ctx.save();
      s.alpha(1);
      ctx.fillStyle = hgrad(s, -9, 9, [
        [0, "rgb(255,90,140)"],
        [0.5, "rgb(255,220,120)"],
        [1, "rgb(120,90,255)"],
      ]);
      ctx.fill(cone);
      ctx.restore();
      neon(s, cone, { rgb: "255,230,200", width: 1, glow: 6, core: 0.4 });
      ctx.restore();
    }

    // Шарики поднимаются и покачиваются
    for (const b of BALLOONS) {
      const age = t - b.delay;
      if (age < 0) continue;
      const y = 120 - age * 52;
      const x = b.x + Math.sin(age * 1.8 + b.x) * 7;
      const tilt = Math.sin(age * 1.8 + b.x + 0.6) * 0.12;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(tilt);
      s.alpha(0.9);
      ctx.strokeStyle = "rgba(255,255,255,0.6)";
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(0, 20);
      ctx.bezierCurveTo(5, 30, -5, 40, 2, 52);
      ctx.stroke();
      s.alpha(1);
      ctx.fillStyle = rgrad(s, -5, -7, 2, 22, [
        [0, `rgb(${b.hi})`],
        [0.45, `rgb(${b.rgb})`],
        [1, "rgba(40,10,40,1)"],
      ]);
      ctx.beginPath();
      ctx.ellipse(0, 0, 15, 18, 0, 0, TAU);
      ctx.fill();
      ctx.fill(path("M-3,17 L3,17 L0,21 Z"));
      ctx.fillStyle = "rgba(255,255,255,0.6)";
      ctx.beginPath();
      ctx.ellipse(-6, -8, 3, 5, -0.5, 0, TAU);
      ctx.fill();
      ctx.restore();
      light(s, x, y, 26, b.rgb, 0.25);
    }
  },
};

export const fameScenes: SceneDef[] = [trophy, spotlights, likes, growth, million, fireworks, confetti];

