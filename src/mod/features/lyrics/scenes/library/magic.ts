// Магия и азарт: магический круг, яд, маски, кости, слоты, карты, зеркало, хрустальный шар

import { Kind, TAU, clamp01, ease, lerp, seg, wobble, type SceneDef } from "../engine";
import { emitting, glowText, hash, hitPulse, light, line, neon, rate, rgrad, roundRect, sheen, sparkle, vgrad } from "../kit";

const circle = (r: number) => `M${r},0 A${r},${r} 0 1 1 ${-r},0 A${r},${r} 0 1 1 ${r},0`;

// ---------- Магический круг ----------

function triangle(r: number, rotation: number) {
  const pts = [0, 1, 2].map((i) => {
    const a = rotation + (i / 3) * TAU;
    return `${(Math.cos(a) * r).toFixed(1)},${(Math.sin(a) * r).toFixed(1)}`;
  });
  return `M${pts[0]} L${pts[1]} L${pts[2]} Z`;
}
const HEX_A = triangle(66, -Math.PI / 2);
const HEX_B = triangle(66, Math.PI / 2);

const magic: SceneDef = {
  id: "magic",
  glow: "#b78cff",
  dur: 3.4,
  setup(s) {
    // Руны: по три-четыре черты в клетке 6x8
    s.state.glyphs = Array.from({ length: 18 }, () => {
      const segs: number[] = [];
      const count = 3 + Math.floor(s.rnd() * 2);
      for (let i = 0; i < count; i++) {
        segs.push(Math.round(s.range(-1, 1)) * 3, Math.round(s.range(-1, 1)) * 4, Math.round(s.range(-1, 1)) * 3, Math.round(s.range(-1, 1)) * 4);
      }
      return segs;
    });
  },
  draw(s) {
    const { ctx, t } = s;
    const open = ease.outCubic(seg(t, 0, 0.8));
    const pulse = hitPulse(s);
    light(s, 0, 0, 140, "150,90,255", (0.3 + pulse * 0.3) * open);
    light(s, 0, 0, 40, "200,240,255", (0.3 + 0.2 * Math.sin(t * 5)) * open);

    neon(s, circle(92), { rgb: "170,120,255", width: 2.4, glow: 12, core: 0.6, draw: open });
    neon(s, circle(76), { rgb: "120,220,255", width: 1.4, glow: 8, core: 0.5, draw: open });
    neon(s, circle(34), { rgb: "170,120,255", width: 1.6, glow: 8, core: 0.5, draw: ease.outCubic(seg(t, 0.4, 1)) });

    ctx.save();
    ctx.rotate(t * 0.5);
    const tri = ease.inOutSine(seg(t, 0.3, 1.1));
    neon(s, HEX_A, { rgb: "200,160,255", width: 1.8, glow: 10, core: 0.6, draw: tri });
    neon(s, HEX_B, { rgb: "200,160,255", width: 1.8, glow: 10, core: 0.6, draw: tri });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU - Math.PI / 2;
      const k = ease.outBack(seg(t, 0.9 + i * 0.04, 1.2 + i * 0.04), 2);
      if (k <= 0) continue;
      ctx.save();
      ctx.translate(Math.cos(a) * 66, Math.sin(a) * 66);
      ctx.scale(k, k);
      neon(s, circle(6), { rgb: "120,220,255", width: 1.4, glow: 8, core: 0.6, fill: "rgba(20,10,40,0.8)" });
      ctx.restore();
    }
    ctx.restore();

    ctx.save();
    ctx.rotate(-t * 0.35);
    const glyphs = s.state.glyphs as number[][];
    glyphs.forEach((segs, i) => {
      const k = seg(t, 0.6 + i * 0.025, 0.8 + i * 0.025);
      if (k <= 0) return;
      const a = (i / glyphs.length) * TAU;
      ctx.save();
      ctx.translate(Math.cos(a) * 84, Math.sin(a) * 84);
      ctx.rotate(a + Math.PI / 2);
      const p = new Path2D();
      for (let j = 0; j < segs.length; j += 4) {
        p.moveTo(segs[j]!, segs[j + 1]!);
        p.lineTo(segs[j + 2]!, segs[j + 3]!);
      }
      neon(s, p, { rgb: "200,180,255", width: 1.1, glow: 5, core: 0.7, alpha: k });
      ctx.restore();
    });
    ctx.restore();

    if (t > 0.8 && emitting(s)) {
      const n = rate(s, 30);
      for (let i = 0; i < n; i++) {
        const a = s.range(0, TAU);
        const r = s.range(30, 92);
        s.particles.add({ kind: Kind.Dot, x: Math.cos(a) * r, y: Math.sin(a) * r, vy: s.range(-60, -25), wob: 12, wf: 1.5, life: s.range(0.6, 1.2), r: s.range(0.8, 1.8), r2: 0.3, rgb: s.rnd() < 0.5 ? "190,150,255" : "140,230,255" });
      }
    }
  },
};

// ---------- Яд: колба, пробка вылетает, ядовитый пар ----------

const FLASK = "M-8,-62 L8,-62 L8,-34 C30,-26 44,-6 44,16 C44,44 24,62 0,62 C-24,62 -44,44 -44,16 C-44,-6 -30,-26 -8,-34 Z";
type Bub = { x: number; y: number; r: number; v: number };

const poison: SceneDef = {
  id: "poison",
  glow: "#7dff5c",
  dur: 3.2,
  setup(s) {
    s.state.bubbles = Array.from({ length: 14 }, () => ({ x: s.range(-30, 30), y: s.range(0, 60), r: s.range(1.5, 4.5), v: s.range(25, 55) })) satisfies Bub[];
  },
  draw(s) {
    const { ctx, t } = s;
    const pop = ease.outBack(seg(t, 0, 0.4), 1.6);
    const popAt = 0.9;
    const glow = 0.5 + hitPulse(s) * 0.5 + 0.1 * Math.sin(t * 6);
    if (t > popAt && !s.state.popped) {
      s.state.popped = true;
      s.impact(0.5);
      s.particles.burst(24, 0, -64, { kind: Kind.Smoke, speed: [30, 90], angle: -Math.PI / 2, spread: 0.7, drag: 2, lifeRange: [0.6, 1.1], r: 6, r2: 20, rgb: "110,255,110", a: 0.35 }, s.rnd);
    }
    light(s, 0, 20, 110, "100,255,90", 0.35 * glow * pop);

    ctx.save();
    ctx.scale(pop * 1.1, pop * 1.1);
    const flask = new Path2D(FLASK);
    ctx.save();
    ctx.clip(flask);
    s.alpha(1);
    ctx.fillStyle = "rgba(30,60,40,0.35)";
    ctx.fill(flask);
    const surface = new Path2D();
    surface.moveTo(-50, 70);
    for (let x = -50; x <= 50; x += 4) surface.lineTo(x, -6 + Math.sin(x * 0.12 + t * 4) * 2.5 + Math.sin(t * 2.3) * 2);
    surface.lineTo(50, 70);
    surface.closePath();
    ctx.fillStyle = vgrad(s, -8, 62, [
      [0, "rgb(150,255,110)"],
      [1, "rgb(20,120,50)"],
    ]);
    ctx.fill(surface);
    ctx.strokeStyle = "rgba(220,255,200,0.75)";
    ctx.lineWidth = 1.2;
    for (const b of s.state.bubbles as Bub[]) {
      const y = 60 - ((b.y + t * b.v) % 66);
      ctx.beginPath();
      ctx.arc(b.x + Math.sin(t * 3 + b.y) * 2, y, b.r, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();

    // Череп на стекле
    ctx.save();
    ctx.translate(0, 26);
    s.alpha(0.9);
    ctx.strokeStyle = "rgb(230,255,220)";
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-14, -6);
    ctx.lineTo(14, 14);
    ctx.moveTo(14, -6);
    ctx.lineTo(-14, 14);
    ctx.stroke();
    ctx.fillStyle = "rgb(230,255,220)";
    ctx.beginPath();
    ctx.arc(0, -2, 9, 0, TAU);
    ctx.fill();
    ctx.fillRect(-5, 4, 10, 6);
    ctx.fillStyle = "rgb(30,80,40)";
    ctx.beginPath();
    ctx.arc(-3.5, -2, 2.6, 0, TAU);
    ctx.arc(3.5, -2, 2.6, 0, TAU);
    ctx.fill();
    ctx.restore();

    neon(s, flask, { rgb: "150,255,150", width: 2.2, glow: 12, core: 0.55 });
    sheen(s, flask, seg(t, 0.4, 1.2), -60, 60, 140, 0.4);

    // Пробка
    const fly = Math.max(0, t - popAt);
    ctx.save();
    ctx.translate(fly * 40, -66 - fly * 150 + fly * fly * 200);
    ctx.rotate(fly * 9);
    s.alpha(1 - seg(t, popAt + 0.6, popAt + 0.9));
    ctx.fillStyle = "rgb(170,120,80)";
    ctx.fill(roundRect(-9, -7, 18, 12, 2));
    ctx.restore();
    ctx.restore();

    if (t > popAt && emitting(s)) {
      const n = rate(s, 22);
      for (let i = 0; i < n; i++) {
        s.particles.add({ kind: Kind.Smoke, x: s.range(-6, 6) * pop, y: -70 * pop, vx: s.range(-10, 10), vy: s.range(-55, -35), wob: 18, wf: 0.8, life: s.range(1, 1.6), r: 5, r2: 22, rgb: "110,255,110", a: 0.3 });
      }
    }
  },
};

// ---------- Маски: комедия и трагедия ----------

const FACE = "M0,-30 C20,-30 28,-18 26,0 C24,20 12,32 0,34 C-12,32 -24,20 -26,0 C-28,-18 -20,-30 0,-30 Z";

function drawMask(s: Parameters<SceneDef["draw"]>[0], happy: boolean, rgb: string, fill: string) {
  const ctx = s.ctx;
  neon(s, FACE, { rgb, width: 2.2, glow: 10, core: 0.5, fill });
  const eyes = new Path2D();
  for (const side of [-1, 1]) {
    const ex = side * 10;
    const tilt = happy ? 0 : side * 3;
    eyes.moveTo(ex - 7, -6 + (happy ? 0 : -tilt));
    eyes.quadraticCurveTo(ex, happy ? -13 : -10, ex + 7, -6 + (happy ? 0 : tilt));
    eyes.quadraticCurveTo(ex, happy ? -3 : -1, ex - 7, -6 + (happy ? 0 : -tilt));
  }
  const mouth = new Path2D();
  if (happy) {
    mouth.moveTo(-14, 10);
    mouth.quadraticCurveTo(0, 30, 14, 10);
    mouth.quadraticCurveTo(0, 18, -14, 10);
  } else {
    mouth.moveTo(-12, 24);
    mouth.quadraticCurveTo(0, 6, 12, 24);
    mouth.quadraticCurveTo(0, 16, -12, 24);
  }
  ctx.save();
  s.alpha(1);
  ctx.fillStyle = "rgb(14,8,24)";
  ctx.fill(eyes);
  ctx.fill(mouth);
  ctx.restore();
  neon(s, eyes, { rgb, width: 1, glow: 4, core: 0.3 });
  neon(s, mouth, { rgb, width: 1, glow: 4, core: 0.3 });
  const brows = new Path2D();
  for (const side of [-1, 1]) {
    brows.moveTo(side * 4, happy ? -16 : -14);
    brows.quadraticCurveTo(side * 10, happy ? -22 : -20, side * 18, happy ? -16 : -20);
  }
  neon(s, brows, { rgb, width: 1.6, glow: 4, core: 0.4 });
}

const masks: SceneDef = {
  id: "mask",
  glow: "#ffd27a",
  dur: 3.2,
  draw(s) {
    const { ctx, t } = s;
    const pop = ease.outBack(seg(t, 0, 0.45), 1.7);
    light(s, -20, 0, 90, "255,190,90", 0.25 * pop);
    light(s, 24, 6, 90, "120,150,255", 0.25 * pop);
    const swing = Math.sin(t * 2) * 0.08 + wobble(t, 0.2, 3, 3) * 0.2;
    ctx.save();
    ctx.translate(28, 8);
    ctx.rotate(0.28 - swing);
    ctx.scale(pop * 1.35, pop * 1.35);
    drawMask(s, false, "140,170,255", "rgba(30,36,80,0.92)");
    ctx.restore();
    ctx.save();
    ctx.translate(-26, -6);
    ctx.rotate(-0.26 + swing);
    ctx.scale(pop * 1.35, pop * 1.35);
    drawMask(s, true, "255,210,110", "rgba(80,56,20,0.92)");
    ctx.restore();
    line(s, [-26, -48, -10, -70, 12, -70, 28, -34], "255,120,160", 1.6, 6, 0.8 * pop);
  },
};

// ---------- Игральные кости ----------

const PIPS: Record<number, Array<[number, number]>> = {
  1: [[0, 0]],
  2: [[-1, -1], [1, 1]],
  3: [[-1, -1], [0, 0], [1, 1]],
  4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
  5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
  6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
};
const DICE = [
  { from: [-170, -110], to: [-30, 18], at: 0.85, final: 6, spin: 11 },
  { from: [170, -90], to: [34, 26], at: 1.0, final: 6, spin: -9 },
];

const dice: SceneDef = {
  id: "dice",
  glow: "#ffffff",
  dur: 3,
  draw(s) {
    const { ctx, t } = s;
    DICE.forEach((d, i) => {
      const k = clamp01(t / d.at);
      const landed = t >= d.at;
      if (landed && !s.state[`land${i}`]) {
        s.state[`land${i}`] = true;
        s.impact(0.5);
        s.particles.burst(12, d.to[0]!, d.to[1]! + 22, { kind: Kind.Smoke, speed: [20, 60], angle: -Math.PI / 2, spread: 1.3, drag: 3, lifeRange: [0.4, 0.7], r: 4, r2: 12, rgb: "220,220,240", a: 0.25 }, s.rnd);
      }
      const x = lerp(d.from[0]!, d.to[0]!, ease.outCubic(k));
      const bounce = Math.abs(Math.sin(k * Math.PI * 2.5)) * (1 - k) * 70;
      const y = lerp(d.from[1]!, d.to[1]!, ease.outCubic(k)) - bounce;
      const settle = landed ? wobble(t, d.at, 4, 6) * 0.12 : 0;
      const rot = (1 - k) ** 2 * d.spin + settle + (i ? 0.12 : -0.1);
      const face = landed ? d.final : 1 + Math.floor(hash(Math.floor(t / 0.07), i) * 6);

      ctx.save();
      ctx.translate(x, d.to[1]! + 26);
      ctx.scale(1 - bounce / 140, 0.2);
      s.alpha(0.5);
      ctx.fillStyle = "rgba(0,0,0,0.6)";
      ctx.beginPath();
      ctx.arc(0, 0, 26, 0, TAU);
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      const scale = 1 + (landed ? hitPulse(s) * 0.08 : 0);
      ctx.scale(scale, scale);
      const body = roundRect(-21, -21, 42, 42, 9);
      neon(s, body, {
        rgb: "255,255,255",
        width: 1.6,
        glow: 10,
        core: 0.5,
        fill: rgrad(s, -8, -10, 2, 40, [
          [0, "rgb(255,255,255)"],
          [1, "rgb(200,200,220)"],
        ]),
      });
      ctx.fillStyle = face === 1 ? "rgb(230,40,70)" : "rgb(30,22,44)";
      s.alpha(1);
      for (const [px, py] of PIPS[face]!) {
        ctx.beginPath();
        ctx.arc(px * 11, py * 11, face === 1 ? 6 : 4.2, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    });
    if (t > 1.05) sparkle(s, 52, 2, 12, Math.sin(seg(t, 1.05, 1.5) * Math.PI), "255,255,255", t);
  },
};

// ---------- Слоты: три семёрки и джекпот ----------

const SYMBOLS = [
  { text: "7", fill: "rgb(255,60,80)" },
  { text: "★", fill: "rgb(255,210,60)" },
  { text: "♦", fill: "rgb(80,190,255)" },
  { text: "BAR", fill: "rgb(40,30,60)" },
  { text: "♥", fill: "rgb(255,90,160)" },
];
const SYM_H = 36;

const slots: SceneDef = {
  id: "slots",
  glow: "#ffcf4a",
  dur: 3.4,
  draw(s) {
    const { ctx, t } = s;
    const pop = ease.outBack(seg(t, 0, 0.4), 1.5);
    const stops = [0.9, 1.25, 1.6];
    const jackpot = t > stops[2]! + 0.1;
    if (jackpot && !s.state.win) {
      s.state.win = true;
      s.impact(0.8);
      s.flash("255,210,90", 0.5);
      s.particles.burst(50, 0, -10, { kind: Kind.Dot, speed: [120, 260], angle: -Math.PI / 2, spread: 1.2, g: 260, lifeRange: [0.8, 1.3], r: 3, r2: 1.5, rgb: "255,210,80" }, s.rnd);
      s.particles.burst(24, 0, -10, { kind: Kind.Shard, speed: [100, 220], angle: -Math.PI / 2, spread: 1.1, g: 300, lifeRange: [0.9, 1.4], w: 7, h: 7, vr: 6, rgb: "255,200,60" }, s.rnd);
    }
    light(s, 0, 0, 130, "255,180,60", (0.25 + (jackpot ? 0.25 + 0.15 * Math.sin(t * 12) : 0)) * pop);

    ctx.save();
    ctx.scale(pop * 1.1, pop * 1.1);
    const body = roundRect(-92, -54, 184, 108, 16);
    neon(s, body, {
      rgb: "255,200,90",
      width: 2.6,
      glow: 12,
      core: 0.5,
      fill: vgrad(s, -54, 54, [
        [0, "rgb(120,20,60)"],
        [1, "rgb(40,8,30)"],
      ]),
    });
    // Лампочки по краю
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * TAU;
      const x = Math.cos(a) * 98;
      const y = Math.sin(a) * 60;
      const on = jackpot ? (Math.floor(t * 10) + i) % 2 === 0 : (Math.floor(t * 4) + i) % 3 === 0;
      light(s, x, y, on ? 6 : 3, "255,230,140", on ? 1 : 0.35);
    }

    stops.forEach((stop, i) => {
      const x = (i - 1) * 56;
      const win = roundRect(x - 24, -34, 48, 68, 8);
      ctx.save();
      ctx.clip(win);
      s.alpha(1);
      ctx.fillStyle = vgrad(s, -34, 34, [
        [0, "rgb(180,170,190)"],
        [0.5, "rgb(255,255,255)"],
        [1, "rgb(180,170,190)"],
      ]);
      ctx.fillRect(x - 24, -34, 48, 68);
      const spinning = t < stop;
      const pos = -Math.max(0, stop - t) * 520 + (spinning ? 0 : wobble(t, stop, 5, 7) * 6);
      const base = Math.round(pos / SYM_H);
      for (let k = -2; k <= 2; k++) {
        const idx = base + k;
        const y = pos - idx * SYM_H;
        const sym = SYMBOLS[((idx % SYMBOLS.length) + SYMBOLS.length) % SYMBOLS.length]!;
        ctx.save();
        ctx.translate(x, -y);
        if (spinning) ctx.scale(1, 1.5);
        glowText(s, sym.text, 0, 0, { size: sym.text === "BAR" ? 15 : 28, fill: sym.fill, weight: 900, alpha: spinning ? 0.75 : 1 });
        ctx.restore();
      }
      ctx.restore();
      neon(s, win, { rgb: jackpot ? "255,240,160" : "255,200,90", width: 1.6, glow: jackpot ? 12 : 6, core: 0.5 });
    });
    ctx.restore();

    if (jackpot) {
      const k = ease.outBack(seg(t, stops[2]! + 0.1, stops[2]! + 0.45), 2);
      ctx.save();
      ctx.translate(0, -80);
      ctx.scale(k, k);
      glowText(s, "JACKPOT", 0, 0, {
        size: 26,
        fill: vgrad(s, -13, 13, [
          [0, "rgb(255,250,200)"],
          [1, "rgb(255,170,40)"],
        ]),
        glow: "255,180,60",
        blur: 14,
      });
      ctx.restore();
    }
  },
};

// ---------- Карты: четыре туза веером ----------

const ACES = [
  { suit: "♠", red: false },
  { suit: "♥", red: true },
  { suit: "♣", red: false },
  { suit: "♦", red: true },
];
const CARD_FONT = "'Segoe UI Symbol', 'Segoe UI', system-ui, sans-serif";

const cards: SceneDef = {
  id: "cards",
  glow: "#ff5c7a",
  dur: 3.2,
  draw(s) {
    const { ctx, t } = s;
    const spread = ease.outBack(seg(t, 0.15, 0.7), 1.4);
    const rise = ease.outCubic(seg(t, 0, 0.35));
    light(s, 0, 0, 120, "255,80,120", 0.25 * rise);
    const card = roundRect(-23, -33, 46, 66, 5);
    ACES.forEach((ace, i) => {
      const angle = lerp(-0.5, 0.5, i / 3) * spread;
      const flip = seg(t, 0.6 + i * 0.13, 0.85 + i * 0.13);
      const face = flip > 0.5;
      ctx.save();
      ctx.translate(0, 74 + (1 - rise) * 60);
      ctx.rotate(angle);
      ctx.translate(0, -74 - hitPulse(s) * (4 + i * 2));
      ctx.scale(1.3 * Math.abs(Math.cos(flip * Math.PI)), 1.3);
      if (!face) {
        neon(s, card, { rgb: "255,200,120", width: 1.4, glow: 6, core: 0.4, fill: "rgb(130,20,40)" });
        const pattern = roundRect(-18, -28, 36, 56, 3);
        ctx.save();
        ctx.clip(pattern);
        ctx.strokeStyle = "rgba(255,190,120,0.55)";
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        for (let d = -60; d <= 60; d += 7) {
          ctx.moveTo(d - 30, -30);
          ctx.lineTo(d + 30, 30);
          ctx.moveTo(d + 30, -30);
          ctx.lineTo(d - 30, 30);
        }
        ctx.stroke();
        ctx.restore();
      } else {
        neon(s, card, { rgb: ace.red ? "255,120,140" : "200,210,255", width: 1.4, glow: 8, core: 0.6, fill: "rgb(250,248,245)" });
        const color = ace.red ? "rgb(220,30,60)" : "rgb(25,20,40)";
        glowText(s, "A", -15, -23, { size: 11, fill: color, weight: 800, font: CARD_FONT });
        glowText(s, ace.suit, -15, -13, { size: 9, fill: color, font: CARD_FONT });
        ctx.save();
        ctx.rotate(Math.PI);
        glowText(s, "A", -15, -23, { size: 11, fill: color, weight: 800, font: CARD_FONT });
        glowText(s, ace.suit, -15, -13, { size: 9, fill: color, font: CARD_FONT });
        ctx.restore();
        glowText(s, ace.suit, 0, 2, { size: 32, fill: color, font: CARD_FONT });
        sheen(s, card, seg(t, 1.3 + i * 0.1, 1.8 + i * 0.1), -40, 40, 80, 0.45);
      }
      ctx.restore();
    });
  },
};

// ---------- Зеркало ----------

const mirror: SceneDef = {
  id: "mirror",
  glow: "#cfe0ff",
  dur: 3.2,
  draw(s) {
    const { ctx, t } = s;
    const pop = ease.outBack(seg(t, 0, 0.45), 1.5);
    light(s, 0, 0, 120, "180,200,255", 0.3 * pop);
    ctx.save();
    ctx.scale(pop, pop);
    const glass = new Path2D();
    glass.ellipse(0, 0, 50, 70, 0, 0, TAU);
    ctx.save();
    ctx.clip(glass);
    s.alpha(1);
    ctx.fillStyle = rgrad(s, -10, -20, 4, 90, [
      [0, "rgb(200,215,245)"],
      [0.6, "rgb(90,100,150)"],
      [1, "rgb(30,30,60)"],
    ]);
    ctx.fillRect(-60, -80, 120, 160);
    // Отражение: силуэт проступает из глубины
    const ghost = seg(t, 0.6, 1.6);
    s.alpha(0.55 * ghost);
    ctx.fillStyle = "rgb(30,26,56)";
    ctx.beginPath();
    ctx.arc(0, -12, 17, 0, TAU);
    ctx.moveTo(-40, 70);
    ctx.bezierCurveTo(-38, 26, -20, 14, 0, 14);
    ctx.bezierCurveTo(20, 14, 38, 26, 40, 70);
    ctx.fill();
    // Рябь по стеклу на ударах
    const ripple = hitPulse(s);
    if (ripple > 0.02) {
      ctx.strokeStyle = "rgba(230,240,255,0.5)";
      ctx.lineWidth = 1.2;
      for (let i = 0; i < 3; i++) {
        s.alpha(ripple * (1 - i * 0.3));
        ctx.beginPath();
        ctx.ellipse(0, 0, 10 + (1 - ripple) * 40 + i * 12, 14 + (1 - ripple) * 56 + i * 16, 0, 0, TAU);
        ctx.stroke();
      }
    }
    ctx.restore();
    sheen(s, glass, (t * 0.55) % 1.4, -80, 80, 200, 0.5);

    const frame = new Path2D();
    frame.ellipse(0, 0, 56, 77, 0, 0, TAU);
    neon(s, frame, { rgb: "255,210,120", width: 5, glow: 12, core: 0.55 });
    neon(s, glass, { rgb: "255,230,170", width: 1.2, glow: 4, core: 0.4 });
    neon(s, "M-18,-78 C-10,-94 10,-94 18,-78 M-8,-86 C-4,-80 4,-80 8,-86 M-14,78 C-6,90 6,90 14,78", { rgb: "255,210,120", width: 2.2, glow: 8, core: 0.5 });
    ctx.restore();
    sparkle(s, 30 * pop, -40 * pop, 12, Math.sin(seg(t, 1, 1.5) * Math.PI), "255,255,255", t);
  },
};

// ---------- Хрустальный шар судьбы ----------

const MIST = [
  { rgb: "190,110,255", r: 34, f: 1.1, ph: 0 },
  { rgb: "110,200,255", r: 28, f: 1.6, ph: 2 },
  { rgb: "255,120,210", r: 24, f: 2.1, ph: 4 },
];

const fate: SceneDef = {
  id: "fate",
  glow: "#c08cff",
  dur: 3.4,
  draw(s) {
    const { ctx, t } = s;
    const pop = ease.outBack(seg(t, 0, 0.45), 1.5);
    const R = 50;
    const cy = -10;
    const wake = seg(t, 0.3, 1.2);
    const pulse = hitPulse(s);
    light(s, 0, cy, 130, "160,90,255", (0.3 + wake * 0.2 + pulse * 0.3) * pop);

    ctx.save();
    ctx.scale(pop, pop);
    // Подставка
    s.alpha(1);
    ctx.fillStyle = vgrad(s, cy + R - 8, cy + R + 22, [
      [0, "rgb(200,150,80)"],
      [1, "rgb(90,50,30)"],
    ]);
    ctx.beginPath();
    ctx.moveTo(-28, cy + R - 6);
    ctx.lineTo(28, cy + R - 6);
    ctx.lineTo(40, cy + R + 20);
    ctx.lineTo(-40, cy + R + 20);
    ctx.closePath();
    ctx.fill();
    neon(s, `M-40,${cy + R + 20} L40,${cy + R + 20}`, { rgb: "255,200,120", width: 2, glow: 6, core: 0.4 });

    const ball = new Path2D();
    ball.arc(0, cy, R, 0, TAU);
    ctx.save();
    ctx.clip(ball);
    s.alpha(1);
    ctx.fillStyle = rgrad(s, 0, cy, 4, R, [
      [0, "rgb(60,30,110)"],
      [1, "rgb(14,8,30)"],
    ]);
    ctx.fillRect(-R, cy - R, R * 2, R * 2);
    for (const m of MIST) {
      for (let k = 0; k < 4; k++) {
        const a = t * m.f + m.ph + k * 0.5;
        const x = Math.cos(a) * (R * 0.45) * Math.sin(t * 0.7 + k);
        const y = cy + Math.sin(a * 1.3) * R * 0.35;
        light(s, x, y, m.r * (0.7 + 0.15 * k), m.rgb, (0.22 + pulse * 0.2) * wake);
      }
    }
    for (let i = 0; i < 10; i++) {
      const a = i * 2.4 + t * 0.6;
      const r = R * (0.2 + 0.7 * hash(i, 3));
      light(s, Math.cos(a) * r, cy + Math.sin(a) * r * 0.8, 2.2, "255,255,255", wake * (0.4 + 0.6 * Math.abs(Math.sin(t * 3 + i))));
    }
    ctx.restore();
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.strokeStyle = "rgba(255,255,255,0.55)";
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(0, cy, R * 0.8, Math.PI * 1.1, Math.PI * 1.35);
    ctx.stroke();
    ctx.restore();
    neon(s, ball, { rgb: "200,160,255", width: 1.8, glow: 14, core: 0.5 });
    ctx.restore();

    // Искры на орбите вокруг шара
    for (let i = 0; i < 3; i++) {
      const a = t * 1.4 + (i / 3) * TAU;
      const x = Math.cos(a) * 72 * pop;
      const y = cy + Math.sin(a) * 18 * pop;
      if (Math.sin(a) < 0 && Math.abs(x) < R) continue;
      sparkle(s, x, y, 8, wake, "230,200,255", a);
    }
  },
};

export const magicScenes: SceneDef[] = [magic, poison, masks, dice, slots, cards, mirror, fate];
