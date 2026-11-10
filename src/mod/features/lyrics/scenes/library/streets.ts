// Улица и ночь: дорога, фонари, окно под дождём, стена, кроссовки, очки, граффити, свечи

import { Kind, Particles, TAU, clamp01, ease, lerp, path, seg, wobble, type SceneApi, type SceneDef } from "../engine";
import { boltPoints, emitting, hgrad, hitPulse, light, line, neon, rate, rgrad, roundRect, sheen, sparkle, vgrad } from "../kit";

// ---------- Дорога: неоновое шоссе к закатному солнцу ----------

const road: SceneDef = {
  id: "road",
  glow: "#ff9a5c",
  dur: 3,
  draw(s) {
    const { ctx, t } = s;
    const appear = ease.outCubic(seg(t, 0, 0.6));
    const hz = -16;
    const bottom = 100;
    const speed = 1 + hitPulse(s) * 1.5;
    const depth = (z: number) => hz + (bottom - hz) * z ** 2.2;

    light(s, 0, hz, 150, "255,80,170", 0.32 * appear);

    // Солнце в полоску
    const R = 40 * appear;
    ctx.save();
    s.alpha(1);
    ctx.fillStyle = vgrad(s, hz - R, hz, [
      [0, "rgb(255,236,120)"],
      [1, "rgb(255,70,150)"],
    ]);
    for (let y = hz - R; y < hz; y += 1) {
      const k = (y - (hz - R)) / R;
      const gap = k > 0.45 && Math.floor((k - 0.45) * 22) % 2 === 1;
      if (gap) continue;
      const w = Math.sqrt(Math.max(0, R * R - (y - hz) ** 2));
      ctx.fillRect(-w, y, w * 2, 1.05);
    }
    ctx.restore();
    light(s, 0, hz - R * 0.4, R * 1.8, "255,120,120", 0.35 * appear);

    // Земля: сетка, сходящаяся к горизонту
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.lineWidth = 1;
    for (let i = -10; i <= 10; i++) {
      const xb = i * 30;
      const a = (1 - Math.abs(i) / 11) * 0.5 * appear;
      const gradient = ctx.createLinearGradient(0, hz, 0, bottom);
      gradient.addColorStop(0, "rgba(255,60,200,0)");
      gradient.addColorStop(1, `rgba(255,60,200,${a})`);
      ctx.strokeStyle = gradient;
      ctx.beginPath();
      ctx.moveTo(i * 2, hz);
      ctx.lineTo(xb, bottom);
      ctx.stroke();
    }
    const fade = hgrad(s, -170, 170, [
      [0, "rgba(255,60,200,0)"],
      [0.5, "rgba(255,60,200,0.85)"],
      [1, "rgba(255,60,200,0)"],
    ]);
    ctx.strokeStyle = fade;
    for (let k = 0; k < 10; k++) {
      const z = ((k + t * speed * 1.6) % 10) / 10;
      const y = depth(z);
      s.alpha(z * appear);
      ctx.lineWidth = 0.5 + z * 1.5;
      ctx.beginPath();
      ctx.moveTo(-170, y);
      ctx.lineTo(170, y);
      ctx.stroke();
    }
    ctx.restore();

    // Полотно дороги и разметка
    ctx.save();
    s.alpha(0.85 * appear);
    ctx.fillStyle = vgrad(s, hz, bottom, [
      [0, "rgba(20,8,30,0.4)"],
      [1, "rgba(12,5,20,0.95)"],
    ]);
    ctx.beginPath();
    ctx.moveTo(-1, hz);
    ctx.lineTo(1, hz);
    ctx.lineTo(62, bottom);
    ctx.lineTo(-62, bottom);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    line(s, [-1, hz, -62, bottom], "255,150,80", 2, 8, appear);
    line(s, [1, hz, 62, bottom], "255,150,80", 2, 8, appear);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.strokeStyle = "rgb(255,240,220)";
    ctx.lineCap = "round";
    for (let j = 0; j < 6; j++) {
      const z0 = ((j + t * speed * 2.4) % 6) / 6;
      const z1 = Math.min(1, z0 + 0.08);
      s.alpha(z0 * appear);
      ctx.lineWidth = 0.6 + z0 * 3;
      ctx.beginPath();
      ctx.moveTo(0, depth(z0));
      ctx.lineTo(0, depth(z1));
      ctx.stroke();
    }
    ctx.restore();
    line(s, [-170, hz, 170, hz], "255,170,220", 1.2, 10, 0.8 * appear);
  },
};

// ---------- Фонари вдоль улицы ----------

const LAMPS = [
  { x: -100, base: 96, sc: 1 },
  { x: -38, base: 58, sc: 0.62 },
  { x: 4, base: 36, sc: 0.42 },
  { x: 34, base: 22, sc: 0.3 },
  { x: 56, base: 13, sc: 0.22 },
];

const streetLamps: SceneDef = {
  id: "lamps",
  glow: "#ffcf7a",
  dur: 3.2,
  draw(s) {
    const { ctx, t } = s;
    for (let i = LAMPS.length - 1; i >= 0; i--) {
      const lamp = LAMPS[i]!;
      const sc = lamp.sc;
      const onAt = 0.15 + i * 0.22;
      const flicker = t < onAt + 0.2 ? (Math.sin(t * 70 + i * 3) > 0.2 ? 1 : 0.2) : 1;
      const on = seg(t, onAt, onAt + 0.04) * flicker;
      const appear = seg(t, 0, 0.3);
      const top = lamp.base - 120 * sc;
      const hx = lamp.x + 20 * sc;
      const hy = top + 6 * sc;

      ctx.save();
      s.alpha(appear);
      ctx.strokeStyle = "rgb(60,60,80)";
      ctx.lineCap = "round";
      ctx.lineWidth = 3.4 * sc;
      ctx.beginPath();
      ctx.moveTo(lamp.x, lamp.base);
      ctx.lineTo(lamp.x, top + 8 * sc);
      ctx.quadraticCurveTo(lamp.x, top, hx, top + 2 * sc);
      ctx.stroke();
      ctx.fillStyle = "rgb(70,70,90)";
      ctx.beginPath();
      ctx.moveTo(hx - 8 * sc, top + 2 * sc);
      ctx.lineTo(hx + 8 * sc, top + 2 * sc);
      ctx.lineTo(hx + 5 * sc, hy);
      ctx.lineTo(hx - 5 * sc, hy);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      if (on <= 0) continue;
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const cone = ctx.createLinearGradient(0, hy, 0, lamp.base);
      cone.addColorStop(0, "rgba(255,210,130,0.5)");
      cone.addColorStop(1, "rgba(255,180,90,0.04)");
      s.alpha(on);
      ctx.fillStyle = cone;
      ctx.beginPath();
      ctx.moveTo(hx - 5 * sc, hy);
      ctx.lineTo(hx + 5 * sc, hy);
      ctx.lineTo(hx + 40 * sc, lamp.base);
      ctx.lineTo(hx - 40 * sc, lamp.base);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      light(s, hx, hy, 18 * sc, "255,240,200", on);
      light(s, hx, hy, 46 * sc, "255,190,100", 0.5 * on);
      ctx.save();
      ctx.translate(hx, lamp.base);
      ctx.scale(1, 0.3);
      light(s, 0, 0, 48 * sc, "255,190,110", 0.55 * on);
      ctx.restore();
      // Отражение на мокром асфальте
      ctx.save();
      ctx.translate(hx, lamp.base + 14 * sc);
      ctx.scale(0.25, 1.4);
      light(s, 0, 0, 20 * sc, "255,190,110", 0.35 * on);
      ctx.restore();

      if (emitting(s)) {
        const n = rate(s, 26 * sc);
        for (let k = 0; k < n; k++) {
          const y = s.range(hy, lamp.base - 8 * sc);
          const spread = lerp(5, 40, (y - hy) / (lamp.base - hy)) * sc;
          s.particles.add({ kind: Kind.Spark, x: hx + s.range(-spread, spread), y, vx: -25 * sc, vy: 240 * sc, life: 0.12, r: 0.8 * sc + 0.3, r2: 0.6 * sc, rgb: "255,225,180", a: 0.8 });
        }
      }
    }
  },
};

// ---------- Окно: тёплый свет и капли на стекле ----------

type Drop = { x: number; y: number; r: number; wait: number; v: number };

const rainyWindow: SceneDef = {
  id: "window",
  glow: "#ffc27a",
  dur: 3.4,
  setup(s) {
    s.state.drops = Array.from({ length: 30 }, () => ({ x: s.range(-50, 50), y: s.range(-46, 46), r: s.range(0.9, 2.6), wait: s.range(0, 2), v: 0 }));
    s.state.rain = new Particles();
  },
  draw(s) {
    const { ctx, t } = s;
    const appear = ease.outCubic(seg(t, 0, 0.5));
    const rain = s.state.rain as Particles;
    const glowK = 0.85 + 0.15 * Math.sin(t * 2.3) * Math.sin(t * 5.1);

    if (emitting(s)) {
      const n = rate(s, 40);
      for (let i = 0; i < n; i++) {
        rain.add({ kind: Kind.Spark, x: s.range(-160, 170), y: s.range(-120, 60), vx: -40, vy: 320, life: 0.25, r: 0.7, r2: 0.6, rgb: "170,200,255", a: 0.45 });
      }
    }
    rain.update(s.dt);
    rain.draw(ctx, s.fade);

    light(s, 0, 0, 120, "255,170,90", 0.35 * appear * glowK);
    const glass = roundRect(-54, -50, 108, 100, 4);
    ctx.save();
    ctx.clip(glass);
    s.alpha(appear);
    ctx.fillStyle = rgrad(s, 8, 6, 4, 80, [
      [0, "rgb(255,214,150)"],
      [0.45, "rgb(220,130,60)"],
      [1, "rgb(70,30,20)"],
    ]);
    ctx.fillRect(-60, -60, 120, 120);
    // Занавески по краям
    ctx.fillStyle = hgrad(s, -54, 54, [
      [0, "rgba(90,30,40,0.85)"],
      [0.16, "rgba(90,30,40,0)"],
      [0.84, "rgba(90,30,40,0)"],
      [1, "rgba(90,30,40,0.85)"],
    ]);
    ctx.fillRect(-60, -60, 120, 120);

    for (const d of s.state.drops as Drop[]) {
      if (t > d.wait) {
        d.v = Math.min(70, d.v + s.dt * 90 * d.r);
        d.y += d.v * s.dt;
        d.x += Math.sin(d.y * 0.3) * 0.2;
      }
      if (d.y > 54) {
        if (!emitting(s)) continue;
        d.y = -54;
        d.v = 0;
        d.wait = t + s.range(0.2, 1.2);
      }
      if (d.v > 5) {
        ctx.strokeStyle = "rgba(255,240,220,0.35)";
        ctx.lineWidth = d.r * 0.6;
        ctx.beginPath();
        ctx.moveTo(d.x, d.y - Math.min(30, d.v * 0.5));
        ctx.lineTo(d.x, d.y);
        ctx.stroke();
      }
      ctx.fillStyle = "rgba(60,25,15,0.45)";
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, TAU);
      ctx.fill();
      ctx.fillStyle = "rgba(255,245,225,0.85)";
      ctx.beginPath();
      ctx.arc(d.x - d.r * 0.3, d.y - d.r * 0.35, d.r * 0.4, 0, TAU);
      ctx.fill();
    }
    ctx.restore();

    // Рама с перекрестьем
    neon(s, glass, { rgb: "255,200,140", width: 2.6, glow: 10, core: 0.5 });
    ctx.save();
    s.alpha(appear);
    ctx.strokeStyle = "rgb(60,30,25)";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, -50);
    ctx.lineTo(0, 50);
    ctx.moveTo(-54, -6);
    ctx.lineTo(54, -6);
    ctx.stroke();
    ctx.strokeStyle = "rgba(255,210,160,0.5)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
    sheen(s, glass, seg(t, 0.6, 1.6), -70, 70, 60, 0.25);
  },
};

// ---------- Стена: кладка и пролом со светом ----------

type Brick = { x: number; y: number; dist: number; vx: number; vy: number; vr: number; shade: number; order: number };

const wall: SceneDef = {
  id: "wall",
  glow: "#ff8a5c",
  dur: 3,
  setup(s) {
    const bricks: Brick[] = [];
    let order = 0;
    for (let row = 0; row < 7; row++) {
      const y = 42 - row * 14;
      const offset = row % 2 ? 15 : 0;
      for (let c = -5; c <= 5; c++) {
        const x = c * 30 + offset;
        if (Math.abs(x) > 140) continue;
        const angle = Math.atan2(y, x);
        const speed = s.range(110, 210);
        bricks.push({ x, y, dist: Math.hypot(x, y), vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 60, vr: s.range(-6, 6), shade: s.range(0.75, 1.15), order: order++ });
      }
    }
    s.state.bricks = bricks;
    s.state.cracks = Array.from({ length: 7 }, (_, i) => {
      const a = (i / 7) * TAU + s.range(-0.3, 0.3);
      return boltPoints(0, 0, Math.cos(a) * 80, Math.sin(a) * 50, s.rnd, 0.25, 4);
    });
  },
  draw(s) {
    const { ctx, t } = s;
    const breakAt = 1.1;
    const crack = seg(t, 0.8, breakAt);
    const broken = ease.outCubic(seg(t, breakAt, breakAt + 0.35)) * 95;

    if (t > breakAt && !s.state.hit) {
      s.state.hit = true;
      s.impact(1);
      s.flash("255,200,140", 0.7);
    }
    if (crack > 0) light(s, 0, 0, 40 + broken * 1.5, "255,220,170", 0.3 + crack * 0.5);

    for (const b of s.state.bricks as Brick[]) {
      const appearAt = b.order * 0.011;
      const k = ease.outCubic(seg(t, appearAt, appearAt + 0.25));
      if (k <= 0) continue;
      let x = b.x;
      let y = b.y - (1 - k) * 18;
      let rot = 0;
      let scale = 1;
      let alpha = k;
      if (b.dist < broken) {
        const age = t - breakAt - b.dist / 300;
        if (age > 0) {
          x += b.vx * age;
          y += b.vy * age + 160 * age * age;
          rot = b.vr * age;
          scale = 1 + age * 1.2;
          alpha = clamp01(1 - age / 0.8);
        }
      }
      if (alpha <= 0) continue;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.scale(scale, scale);
      s.alpha(alpha);
      const r = Math.round(150 * b.shade);
      ctx.fillStyle = `rgb(${r},${Math.round(r * 0.42)},${Math.round(r * 0.3)})`;
      ctx.fillRect(-14, -6, 28, 12);
      ctx.fillStyle = "rgba(255,200,170,0.25)";
      ctx.fillRect(-14, -6, 28, 2);
      ctx.fillStyle = "rgba(0,0,0,0.25)";
      ctx.fillRect(-14, 4, 28, 2);
      ctx.restore();
    }

    if (crack > 0 && t < breakAt + 0.3) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const cracks = s.state.cracks as number[][];
      for (const points of cracks) {
        const count = Math.max(4, Math.floor((points.length / 2) * crack) * 2);
        line(s, points.slice(0, count), "255,200,140", 1.6, 8, 1 - seg(t, breakAt, breakAt + 0.3));
      }
      ctx.restore();
    }
  },
};

// ---------- Кроссовки скачут ----------

const SHOE = "M-46,8 C-47,-6 -40,-14 -30,-15 L-15,-21 C-9,-30 3,-31 8,-23 L19,-12 C30,-8 44,-5 48,3 C50,9 48,14 43,14 L-42,14 C-46,14 -46,12 -46,8 Z";
const STRIPE = "M-30,2 C-12,6 8,2 26,-8";
const LACES = "M-12,-19 L-5,-13 M-5,-23 L2,-17 M2,-26 L9,-20";

const sneakers: SceneDef = {
  id: "sneakers",
  glow: "#7af0ff",
  dur: 2.8,
  draw(s) {
    const { ctx, t } = s;
    const appear = ease.outBack(seg(t, 0, 0.35), 1.6);
    const period = 0.55;
    const phase = (t % period) / period;
    const height = Math.sin(phase * Math.PI) * 28;
    const squash = 1 - 0.14 * Math.exp(-phase * 14) - 0.1 * Math.exp(-(1 - phase) * 14);
    const ground = 40;

    const hop = Math.floor(t / period);
    if (hop !== s.state.hop) {
      s.state.hop = hop;
      if (t > 0.1 && emitting(s)) {
        for (const side of [-1, 1]) {
          s.particles.burst(5, side * 30, ground + 12, { kind: Kind.Smoke, speed: [20, 50], angle: side > 0 ? -0.3 : Math.PI + 0.3, spread: 0.4, drag: 2, lifeRange: [0.4, 0.7], r: 5, r2: 14, rgb: "200,210,230", a: 0.25 }, s.rnd);
        }
      }
    }

    ctx.save();
    ctx.translate(0, ground + 16);
    ctx.scale((1 - height / 70) * 1.4, 0.18);
    s.alpha(0.5 * appear);
    ctx.fillStyle = "rgba(0,0,0,0.6)";
    ctx.beginPath();
    ctx.arc(0, 0, 48, 0, TAU);
    ctx.fill();
    ctx.restore();

    // Волна от приземления, плоская на земле
    const landed = clamp01(phase / 0.45);
    if (t > period && landed < 1) {
      ctx.save();
      ctx.translate(0, ground + 16);
      ctx.scale(1, 0.18);
      ctx.globalCompositeOperation = "lighter";
      s.alpha((1 - landed) * appear);
      ctx.strokeStyle = "rgb(140,240,255)";
      ctx.lineWidth = 10 * (1 - landed) + 2;
      ctx.beginPath();
      ctx.arc(0, 0, 40 + landed * 80, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }

    for (let i = 0; i < 3; i++) {
      const y = ground - height - 8 + i * 9;
      const len = 26 + i * 10;
      const a = (0.25 + 0.35 * Math.sin(phase * Math.PI)) * appear;
      line(s, [-80 - len, y, -76, y], "140,240,255", 1.6, 6, a);
    }

    ctx.save();
    ctx.translate(Math.sin(t * 1.3) * 6, ground - height + 14);
    ctx.scale(1.45 * appear, 1.45 * appear * squash);
    ctx.translate(0, -14);
    ctx.rotate(-0.16 * Math.sin(phase * Math.PI));
    light(s, 0, 0, 70, "100,220,255", 0.25);
    neon(s, SHOE, {
      rgb: "120,240,255",
      width: 2.4,
      glow: 12,
      fill: vgrad(s, -30, 14, [
        [0, "rgba(220,250,255,0.35)"],
        [1, "rgba(60,140,200,0.25)"],
      ]),
    });
    neon(s, STRIPE, { rgb: "255,100,200", width: 3, glow: 10 });
    neon(s, "M-46,9 L48,9", { rgb: "255,255,255", width: 2.6, glow: 8, core: 0.9 });
    neon(s, LACES, { rgb: "220,250,255", width: 1.4, glow: 4 });
    ctx.restore();
  },
};

// ---------- Солнечные очки падают на место ----------

const LENS = "M6,-12 L42,-12 C45,-12 46,-9 45,-5 C42,10 33,17 22,17 C11,17 5,9 4,-3 C3,-8 3,-12 6,-12 Z";

function lensFill(s: SceneApi) {
  return vgrad(s, -12, 17, [
    [0, "rgb(255,120,190)"],
    [0.42, "rgb(130,60,210)"],
    [0.5, "rgb(25,15,50)"],
    [1, "rgb(8,8,24)"],
  ]);
}

const shades: SceneDef = {
  id: "shades",
  glow: "#b0e0ff",
  dur: 2.8,
  draw(s) {
    const { ctx, t } = s;
    const drop = seg(t, 0, 0.5);
    const y = lerp(-120, -2, ease.outBack(drop, 1.3));
    const rot = (1 - drop) * 0.5 + wobble(t, 0.5, 3, 5) * 0.08;
    light(s, 0, y, 90, "160,120,255", 0.25 * drop);

    ctx.save();
    ctx.translate(0, y);
    ctx.rotate(rot);
    const scale = 1.65 * (1 + hitPulse(s) * 0.08);
    ctx.scale(scale, scale);
    for (const side of [1, -1]) {
      ctx.save();
      ctx.scale(side, 1);
      const lens = path(LENS);
      ctx.save();
      s.alpha(1);
      ctx.fillStyle = lensFill(s);
      ctx.fill(lens);
      ctx.restore();
      neon(s, lens, { rgb: "230,230,255", width: 2.2, glow: 8, core: 0.5 });
      line(s, [45, -10, 62, -15], "230,230,255", 2.2, 6);
      sheen(s, lens, seg(t, 0.75 + (side > 0 ? 0.08 : 0), 1.25 + (side > 0 ? 0.08 : 0)), -10, 60, 30, 0.85);
      ctx.restore();
    }
    neon(s, "M5,-9 C2,-13 -2,-13 -5,-9", { rgb: "230,230,255", width: 2.2, glow: 6 });
    ctx.restore();
    sparkle(s, 40 * 1.65, y - 16, 12, Math.max(0, Math.sin(seg(t, 1.15, 1.6) * Math.PI)), "255,255,255", t);
  },
};

// ---------- Граффити: брызги краски и тег ----------

type Splat = { x: number; y: number; r: number; rgb: string; t0: number; shape: Path2D; drops: number[][]; drips: number[][]; fired?: boolean };
const SPLATS = [
  { x: -72, y: -22, r: 26, rgb: "255,60,170", t0: 0.05 },
  { x: 42, y: -38, r: 22, rgb: "60,220,255", t0: 0.22 },
  { x: 78, y: 24, r: 24, rgb: "255,215,60", t0: 0.4 },
  { x: -18, y: 34, r: 20, rgb: "140,255,90", t0: 0.55 },
  { x: -100, y: 42, r: 15, rgb: "190,120,255", t0: 0.7 },
];

const graffiti: SceneDef = {
  id: "graffiti",
  glow: "#ff5ce1",
  dur: 3,
  setup(s) {
    s.state.splats = SPLATS.map((base) => {
      const shape = new Path2D();
      for (let i = 0; i < 22; i++) {
        const a = (i / 22) * TAU;
        const r = base.r * (i % 2 === 0 ? s.range(0.9, 1.15) : s.range(0.7, 0.85));
        if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      shape.closePath();
      const drops = Array.from({ length: 7 }, () => {
        const a = s.range(0, TAU);
        const d = base.r * s.range(1.2, 1.9);
        return [Math.cos(a) * d, Math.sin(a) * d, s.range(1, 3.4)];
      });
      const drips = Array.from({ length: 3 }, () => [s.range(-base.r * 0.6, base.r * 0.6), s.range(14, 36), s.range(1.5, 3)]);
      return { ...base, shape, drops, drips };
    }) satisfies Splat[];
  },
  draw(s) {
    const { ctx, t } = s;
    for (const sp of s.state.splats as Splat[]) {
      const k = ease.outBack(seg(t, sp.t0, sp.t0 + 0.16), 1.6);
      if (k <= 0) continue;
      if (!sp.fired) {
        sp.fired = true;
        s.particles.burst(18, sp.x, sp.y, { kind: Kind.Dot, speed: [40, 120], drag: 3, lifeRange: [0.3, 0.6], r: 1.2, r2: 0.6, rgb: sp.rgb }, s.rnd);
      }
      light(s, sp.x, sp.y, sp.r * 2.6, sp.rgb, 0.3 * k);
      ctx.save();
      ctx.translate(sp.x, sp.y);
      s.alpha(0.92);
      ctx.fillStyle = `rgb(${sp.rgb})`;
      ctx.save();
      ctx.scale(k, k);
      ctx.fill(sp.shape);
      for (const [dx, dy, r] of sp.drops) {
        ctx.beginPath();
        ctx.arc(dx!, dy!, r!, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
      const drip = ease.inOutSine(seg(t, sp.t0 + 0.2, sp.t0 + 1.4));
      for (const [dx, len, w] of sp.drips) {
        const l = len! * drip;
        ctx.fillRect(dx! - w! / 2, sp.r * 0.5, w!, l);
        ctx.beginPath();
        ctx.arc(dx!, sp.r * 0.5 + l, w! * 0.8, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }
    const tag = ease.inOutSine(seg(t, 0.85, 1.6));
    if (tag > 0) {
      const d = "M-92,4 C-70,-40 -40,40 -12,0 S 30,-44 52,-6 S 84,20 96,-14";
      neon(s, d, { rgb: "255,255,255", width: 7, glow: 14, core: 0.9, draw: tag });
      neon(s, d, { rgb: "40,10,60", width: 2.4, glow: 0, core: 0, draw: tag, alpha: 0.6 });
    }
  },
};

// ---------- Свечи ----------

const CANDLES = [
  { x: -58, h: 58, s: 1.15, ph: 1, t0: 0.25 },
  { x: 0, h: 84, s: 1.45, ph: 0, t0: 0.05 },
  { x: 58, h: 48, s: 1.1, ph: 2, t0: 0.4 },
];

const candles: SceneDef = {
  id: "candle",
  glow: "#ffb347",
  dur: 3.4,
  draw(s) {
    const { ctx, t } = s;
    const base = 72;
    const appear = ease.outCubic(seg(t, 0, 0.35));
    for (const c of CANDLES) {
      const top = base - c.h;
      const lit = ease.outBack(seg(t, c.t0, c.t0 + 0.3), 2);
      const flicker = 1 + 0.08 * Math.sin(t * 17 + c.ph) + 0.05 * Math.sin(t * 29 + c.ph * 2);
      const sway = Math.sin(t * 5 + c.ph) * 1.4 + Math.sin(t * 11 + c.ph) * 0.6;

      light(s, c.x, top - 14 * c.s, 70 * c.s * flicker, "255,160,60", 0.45 * lit);
      ctx.save();
      s.alpha(appear);
      ctx.fillStyle = vgrad(s, top, base, [
        [0, "rgb(255,236,205)"],
        [0.3, "rgb(240,214,180)"],
        [1, "rgb(150,110,90)"],
      ]);
      ctx.fill(roundRect(c.x - 9 * c.s, top, 18 * c.s, c.h, 3));
      ctx.fillStyle = "rgb(255,242,220)";
      ctx.beginPath();
      ctx.moveTo(c.x - 9 * c.s, top + 2);
      ctx.quadraticCurveTo(c.x - 5 * c.s, top + 12 * c.s, c.x - 3 * c.s, top + 2);
      ctx.fill();
      ctx.strokeStyle = "rgb(40,30,30)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(c.x, top);
      ctx.lineTo(c.x + sway * 0.2, top - 5 * c.s);
      ctx.stroke();
      ctx.restore();

      if (lit <= 0) continue;
      const h = 24 * c.s * flicker * lit;
      const w = 6 * c.s * lit;
      const fx = c.x;
      const fy = top - 4 * c.s;
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.translate(fx, fy);
      const flame = new Path2D();
      flame.moveTo(0, 2);
      flame.bezierCurveTo(-w * 1.3, -h * 0.2, -w * 0.5, -h * 0.6, sway, -h);
      flame.bezierCurveTo(w * 0.5, -h * 0.6, w * 1.3, -h * 0.2, 0, 2);
      s.alpha(1);
      ctx.fillStyle = rgrad(s, 0, -h * 0.25, 0, h * 0.8, [
        [0, "rgba(255,255,240,1)"],
        [0.35, "rgba(255,220,120,0.95)"],
        [0.7, "rgba(255,130,40,0.7)"],
        [1, "rgba(255,80,20,0)"],
      ]);
      ctx.fill(flame);
      ctx.restore();
      light(s, fx, fy - h * 0.3, 10 * c.s, "255,240,200", 0.8 * lit);
      if (emitting(s) && s.rnd() < s.dt * 4) {
        s.particles.add({ x: fx + sway, y: fy - h, vy: s.range(-40, -20), vx: s.range(-5, 5), wob: 10, wf: 2, life: s.range(0.8, 1.4), r: 1, r2: 0.3, rgb: "255,190,110" });
      }
    }
  },
};

export const streetScenes: SceneDef[] = [road, streetLamps, rainyWindow, wall, sneakers, shades, graffiti, candles];
