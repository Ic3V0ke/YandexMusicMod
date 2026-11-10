// Цифровое: матрица, глитч, робот, НЛО, игра, батарейка, идея (лампочка), телевизор

import { Kind, TAU, clamp01, ease, lerp, path, seg, wobble, type SceneDef } from "../engine";
import { emitting, glowText, hash, hgrad, hitPulse, light, neon, rate, rays, rgrad, roundRect, sparkle, vgrad } from "../kit";

// ---------- Матрица: падающий зелёный код ----------

const GLYPHS = "アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホ0123456789ZXQ";
type Column = { x: number; speed: number; offset: number; len: number };

const matrix: SceneDef = {
  id: "matrix",
  glow: "#3dff7a",
  dur: 3,
  setup(s) {
    s.state.cols = Array.from({ length: 19 }, (_, i) => ({ x: -135 + i * 15, speed: s.range(80, 150), offset: s.range(-140, 40), len: Math.floor(s.range(6, 13)) }));
  },
  draw(s) {
    const { ctx, t } = s;
    const appear = seg(t, 0, 0.3);
    const frame = Math.floor(t * 12);
    light(s, 0, 0, 140, "40,255,110", 0.12 * appear);
    ctx.save();
    ctx.font = "700 12px 'MS Gothic', 'Yu Gothic', Consolas, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    (s.state.cols as Column[]).forEach((c, ci) => {
      const head = c.offset + t * c.speed - 100;
      const across = 1 - Math.abs(c.x) / 160;
      for (let k = 0; k < c.len; k++) {
        const y = head - k * 13;
        if (y < -108 || y > 108) continue;
        const cell = Math.floor((y + 1000) / 13);
        const glyph = GLYPHS[Math.floor(hash(ci, cell, frame + k) * GLYPHS.length)]!;
        const edge = clamp01(1.2 - Math.abs(y) / 100) * across * appear;
        if (k === 0) {
          s.alpha(edge);
          ctx.fillStyle = "rgb(220,255,232)";
          ctx.fillText(glyph, c.x, y);
          light(s, c.x, y, 9, "90,255,150", 0.6 * edge);
        } else {
          s.alpha((1 - k / c.len) * 0.85 * edge);
          ctx.fillStyle = "rgb(50,255,120)";
          ctx.fillText(glyph, c.x, y);
        }
      }
    });
    ctx.restore();
  },
};

// ---------- Глитч: сбой картинки ----------

const GLITCH_COLORS = ["255,40,200", "40,240,255", "255,255,255"];

const glitch: SceneDef = {
  id: "glitch",
  glow: "#ff3df2",
  dur: 2.4,
  draw(s) {
    const { ctx, t } = s;
    const frame = Math.floor(t * 16);
    const burst = t < 0.2 || hitPulse(s) > 0.3 ? 1 : hash(frame, 7) > 0.65 ? 0.9 : 0.35;
    if (!s.state.hit) {
      s.state.hit = true;
      s.impact(0.5);
    }

    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < 12; i++) {
      if (hash(frame, i, 1) > 0.25 + 0.6 * burst) continue;
      const y = lerp(-90, 90, hash(frame, i, 2));
      const h = lerp(2, 12, hash(frame, i, 3));
      const x = lerp(-150, 40, hash(frame, i, 4));
      const w = lerp(30, 150, hash(frame, i, 5));
      const rgb = GLITCH_COLORS[Math.floor(hash(frame, i, 6) * 3)]!;
      s.alpha(0.18 + 0.32 * burst);
      ctx.fillStyle = `rgb(${rgb})`;
      ctx.fillRect(x, y, w, h);
    }
    // Строки развёртки
    s.alpha(0.07);
    ctx.fillStyle = "rgb(200,200,255)";
    for (let y = -100; y < 100; y += 4) ctx.fillRect(-160, y, 320, 1);
    ctx.restore();

    // Надпись с расслоением каналов и сдвинутой полосой
    const shift = (hash(frame, 9) - 0.5) * 10 * burst;
    const jitterY = (hash(frame, 10) - 0.5) * 4 * burst;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    glowText(s, "ERROR", -3 + shift, jitterY, { size: 36, fill: "rgb(255,30,150)", alpha: 0.85, font: "Consolas, monospace" });
    glowText(s, "ERROR", 3 - shift, -jitterY, { size: 36, fill: "rgb(30,230,255)", alpha: 0.85, font: "Consolas, monospace" });
    ctx.restore();
    glowText(s, "ERROR", 0, 0, { size: 36, fill: "rgb(250,250,255)", glow: "255,120,240", blur: 8, alpha: 0.9, font: "Consolas, monospace" });

    const band = lerp(-14, 10, hash(frame, 11));
    ctx.save();
    ctx.beginPath();
    ctx.rect(-120, band, 240, 6);
    ctx.clip();
    glowText(s, "ERROR", (hash(frame, 12) - 0.5) * 30, 0, { size: 36, fill: "rgb(255,255,255)", font: "Consolas, monospace" });
    ctx.restore();

    // Битые пиксели вокруг надписи
    for (let i = 0; i < 14; i++) {
      if (hash(frame, i, 20) > 0.5 * burst + 0.15) continue;
      const x = lerp(-90, 90, hash(frame, i, 21));
      const y = lerp(-40, 40, hash(frame, i, 22));
      s.alpha(0.9);
      ctx.fillStyle = `rgb(${GLITCH_COLORS[i % 3]})`;
      ctx.fillRect(x, y, 4, 4);
    }
  },
};

// ---------- Робот ----------

const robot: SceneDef = {
  id: "robot",
  glow: "#5ee7ff",
  dur: 3,
  draw(s) {
    const { ctx, t } = s;
    const pop = ease.outBack(seg(t, 0, 0.45), 1.8) * (1 + hitPulse(s) * 0.08);
    const bob = Math.sin(t * 2.5) * 2;
    light(s, 0, 0, 100 * pop, "70,200,255", 0.3);

    ctx.save();
    ctx.translate(0, bob);
    ctx.scale(pop, pop);
    ctx.rotate(Math.sin(t * 1.7) * 0.04);

    // Антенна
    ctx.save();
    s.alpha(1);
    ctx.strokeStyle = "rgb(150,200,230)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -34);
    ctx.lineTo(0, -50);
    ctx.stroke();
    ctx.restore();
    const blink = Math.sin(t * 9) > 0 ? 1 : 0.3;
    light(s, 0, -54, 12, "255,70,90", blink);
    light(s, 0, -54, 4, "255,220,220", blink);

    // Голова и уши
    const head = roundRect(-42, -34, 84, 66, 15);
    neon(s, roundRect(-50, -12, 8, 22, 3), { rgb: "90,220,255", width: 1.6, glow: 8, fill: "rgb(30,50,70)" });
    neon(s, roundRect(42, -12, 8, 22, 3), { rgb: "90,220,255", width: 1.6, glow: 8, fill: "rgb(30,50,70)" });
    neon(s, head, {
      rgb: "90,220,255",
      width: 2.4,
      glow: 12,
      core: 0.6,
      fill: vgrad(s, -34, 32, [
        [0, "rgb(70,90,120)"],
        [1, "rgb(22,30,48)"],
      ]),
    });

    // Визор и бегающие глаза
    const visor = roundRect(-32, -22, 64, 20, 10);
    ctx.save();
    s.alpha(1);
    ctx.fillStyle = "rgb(6,12,22)";
    ctx.fill(visor);
    ctx.clip(visor);
    const look = Math.sin(t * 2.4) * 9;
    const lid = t > 1.5 && t < 1.62 ? 0.15 : 1;
    for (const side of [-1, 1]) {
      const ex = side * 12 + look;
      s.alpha(1);
      s.glow("rgb(90,230,255)", 10);
      ctx.fillStyle = "rgb(170,245,255)";
      ctx.fill(roundRect(ex - 6, -12 - 5 * lid, 12, 10 * lid, 4 * lid));
    }
    ctx.restore();

    // Рот-эквалайзер
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < 7; i++) {
      const h = 3 + 7 * Math.abs(Math.sin(t * 11 + i * 1.3));
      s.alpha(0.9);
      ctx.fillStyle = "rgb(90,220,255)";
      ctx.fillRect(-17 + i * 5, 16 - h / 2, 3, h);
    }
    ctx.restore();
    for (const [x, y] of [
      [-35, -27],
      [35, -27],
      [-35, 25],
      [35, 25],
    ] as const) {
      light(s, x, y, 3, "200,240,255", 0.8);
    }
    ctx.restore();

    if (emitting(s) && Math.sin(t * 9) > 0.9) {
      s.particles.burst(rate(s, 40), 0, -54 + bob, { kind: Kind.Spark, speed: [30, 70], angle: -Math.PI / 2, spread: 1.4, g: 80, lifeRange: [0.2, 0.4], r: 1, r2: 0.3, rgb: "255,200,160" }, s.rnd);
    }
  },
};

// ---------- НЛО с лучом ----------

const UFO_LIGHTS = ["255,90,120", "255,220,90", "90,255,160", "90,200,255"];

const ufo: SceneDef = {
  id: "ufo",
  glow: "#9dff6b",
  dur: 3.4,
  draw(s) {
    const { ctx, t } = s;
    const arrive = ease.outCubic(seg(t, 0, 0.9));
    const x = lerp(-170, 0, arrive) + Math.sin(t * 1.6) * 6 * arrive;
    const y = -42 + Math.sin(t * 2.5) * 5;
    const tilt = (1 - arrive) * 0.35 + Math.sin(t * 2) * 0.05;
    const beam = seg(t, 0.85, 1.15) * (0.75 + 0.25 * Math.sin(t * 23) * Math.sin(t * 7));
    const ground = 92;

    if (beam > 0) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const gradient = ctx.createLinearGradient(0, y, 0, ground);
      gradient.addColorStop(0, "rgba(180,255,150,0.55)");
      gradient.addColorStop(1, "rgba(120,255,120,0.08)");
      s.alpha(beam);
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.moveTo(x - 14, y + 8);
      ctx.lineTo(x + 14, y + 8);
      ctx.lineTo(x + 50, ground);
      ctx.lineTo(x - 50, ground);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      ctx.save();
      ctx.translate(x, ground);
      ctx.scale(1, 0.25);
      light(s, 0, 0, 70, "140,255,120", 0.5 * beam);
      ctx.restore();
      if (emitting(s)) {
        const n = rate(s, 26);
        for (let i = 0; i < n; i++) {
          s.particles.add({ x: x + s.range(-40, 40), y: ground - s.range(0, 10), vx: 0, vy: s.range(-70, -40), life: s.range(0.8, 1.3), r: s.range(1, 2), r2: 0.4, rgb: "190,255,170" });
        }
      }
    }

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(tilt);
    // Купол
    ctx.save();
    s.alpha(0.9);
    ctx.fillStyle = rgrad(s, -6, -16, 2, 24, [
      [0, "rgba(220,255,255,0.95)"],
      [0.6, "rgba(90,220,255,0.55)"],
      [1, "rgba(40,120,200,0.4)"],
    ]);
    ctx.beginPath();
    ctx.ellipse(0, -4, 20, 19, 0, Math.PI, TAU);
    ctx.fill();
    ctx.restore();
    // Корпус
    const body = new Path2D();
    body.ellipse(0, 0, 48, 11, 0, 0, TAU);
    neon(s, body, {
      rgb: "190,240,255",
      width: 1.4,
      glow: 10,
      core: 0.5,
      fill: hgrad(s, -48, 48, [
        [0, "rgb(60,70,90)"],
        [0.45, "rgb(210,220,235)"],
        [0.6, "rgb(150,160,180)"],
        [1, "rgb(50,60,80)"],
      ]),
    });
    const active = Math.floor(t * 10) % 8;
    for (let i = 0; i < 8; i++) {
      const a = Math.PI * (0.1 + (i / 7) * 0.8);
      const lx = -Math.cos(a) * 40;
      const ly = Math.sin(a) * 6;
      const rgb = UFO_LIGHTS[i % 4]!;
      light(s, lx, ly, i === active ? 9 : 5, rgb, i === active ? 1 : 0.6);
    }
    ctx.restore();
  },
};

// ---------- Игра: геймпад и LEVEL UP ----------

const PAD = "M-50,-14 C-50,-27 -38,-31 -24,-31 L24,-31 C38,-31 50,-27 50,-14 L58,20 C62,36 47,44 37,33 L27,20 L-27,20 L-37,33 C-47,44 -62,36 -58,20 Z";
const BUTTONS = [
  { x: 30, y: -17, rgb: "90,230,255" },
  { x: 39, y: -8, rgb: "255,90,150" },
  { x: 30, y: 1, rgb: "255,220,90" },
  { x: 21, y: -8, rgb: "120,255,150" },
];

const game: SceneDef = {
  id: "game",
  glow: "#ff4dff",
  dur: 3,
  draw(s) {
    const { ctx, t } = s;
    const pop = ease.outBack(seg(t, 0, 0.4), 1.8);
    const press = wobble(t, 0.6, 5, 6) * 0.04 + hitPulse(s) * 0.08;
    light(s, 0, 0, 100, "200,70,255", 0.3 * pop);

    ctx.save();
    ctx.translate(0, 14);
    ctx.scale(pop * (1 + press), pop * (1 + press));
    ctx.rotate(Math.sin(t * 2) * 0.05);
    neon(s, PAD, {
      rgb: "255,100,255",
      width: 2.5,
      glow: 12,
      draw: ease.outCubic(seg(t, 0, 0.6)),
      fill: vgrad(s, -31, 40, [
        [0, "rgb(70,30,100)"],
        [1, "rgb(25,10,45)"],
      ]),
    });
    const lit = seg(t, 0.35, 0.6);
    neon(s, "M-36,-14 L-24,-14 M-30,-20 L-30,-8", { rgb: "230,220,255", width: 4.5, glow: 6, core: 0.4, alpha: lit });
    const active = Math.floor(t * 6) % 4;
    BUTTONS.forEach((b, i) => {
      const on = i === active ? 1 : 0.35;
      light(s, b.x, b.y, 9 + on * 5, b.rgb, lit * on);
      ctx.save();
      s.alpha(lit);
      ctx.fillStyle = `rgb(${b.rgb})`;
      ctx.beginPath();
      ctx.arc(b.x, b.y, 3.6, 0, TAU);
      ctx.fill();
      ctx.restore();
    });
    for (const sx of [-14, 14]) {
      const stick = new Path2D();
      stick.arc(sx + Math.sin(t * 5 + sx) * 1.5, 8, 6, 0, TAU);
      neon(s, stick, { rgb: "200,180,255", width: 1.4, glow: 6, alpha: lit, fill: "rgb(40,20,60)" });
    }
    ctx.restore();

    const up = seg(t, 0.85, 1.15);
    if (up > 0) {
      if (!s.state.burst) {
        s.state.burst = true;
        s.flash("255,120,255", 0.35, 120, 0, -52);
        s.particles.burst(24, 0, -52, { kind: Kind.Dot, speed: [40, 110], drag: 1.4, lifeRange: [0.5, 0.9], r: 1.6, r2: 0.4, rgb: "255,230,120" }, s.rnd);
      }
      const scale = ease.outBack(up, 2.6);
      ctx.save();
      ctx.translate(0, -52 - seg(t, 1.15, 2.5) * 8);
      ctx.scale(scale, scale);
      glowText(s, "LEVEL UP", 0, 0, {
        size: 19,
        font: "Consolas, monospace",
        fill: hgrad(s, -50, 50, [
          [0, "#ffe27a"],
          [0.5, "#ffffff"],
          [1, "#ff8af0"],
        ]),
        glow: "255,140,240",
        blur: 10,
      });
      ctx.restore();
    }
  },
};

// ---------- Батарейка заряжается ----------

const BOLT = "M5,-17 L-9,2 L-1,2 L-5,17 L9,-2 L1,-2 Z";

const battery: SceneDef = {
  id: "battery",
  glow: "#7dff5a",
  dur: 3,
  draw(s) {
    const { ctx, t } = s;
    const pop = ease.outBack(seg(t, 0, 0.35), 1.8) * (1 + hitPulse(s) * 0.08);
    const full = seg(t, 1.25, 1.4);
    light(s, 0, 0, 110, "110,255,90", (0.2 + full * 0.25) * pop);

    ctx.save();
    ctx.scale(pop, pop);
    neon(s, roundRect(-48, -24, 90, 48, 10), { rgb: "190,255,180", width: 2.4, glow: 10, core: 0.6, fill: "rgba(10,25,10,0.7)" });
    neon(s, roundRect(43, -10, 8, 20, 3), { rgb: "190,255,180", width: 2, glow: 8, fill: "rgb(140,220,130)" });

    for (let i = 0; i < 4; i++) {
      const k = ease.outCubic(seg(t, 0.25 + i * 0.25, 0.4 + i * 0.25));
      if (k <= 0) continue;
      const x = -42 + i * 20.5;
      ctx.save();
      s.alpha(k);
      s.glow("rgb(110,255,90)", 10);
      ctx.fillStyle = vgrad(s, -18, 18, [
        [0, "rgb(200,255,170)"],
        [1, "rgb(60,220,70)"],
      ]);
      ctx.fill(roundRect(x, 18 - 36 * k, 17, 36 * k, 3));
      ctx.restore();
    }

    const boltPulse = full > 0 ? 1 + Math.max(0, Math.sin((t - 1.3) * 6)) * 0.2 : 0.85;
    ctx.save();
    ctx.scale(boltPulse, boltPulse);
    s.alpha(full > 0 ? 1 : 0.35 + 0.25 * Math.sin(t * 8));
    s.glow("rgb(255,255,180)", 12);
    ctx.fillStyle = full > 0 ? "rgb(255,255,220)" : "rgb(220,255,210)";
    ctx.fill(path(BOLT));
    ctx.restore();
    ctx.restore();

    if (full > 0) {
      glowText(s, "100%", 0, 42, { size: 16, fill: "rgb(200,255,190)", glow: "110,255,90", blur: 8, alpha: full });
      if (!s.state.burst) {
        s.state.burst = true;
        s.flash("140,255,110", 0.4);
        s.particles.burst(30, 0, 0, { kind: Kind.Spark, speed: [60, 140], drag: 1.6, lifeRange: [0.4, 0.8], r: 1.4, r2: 0.3, rgb: "200,255,150" }, s.rnd);
      }
    }
  },
};

// ---------- Идея: лампочка загорается ----------

const BULB = "M0,-50 C27,-50 39,-30 35,-12 C32,2 21,8 19,20 L-19,20 C-21,8 -32,2 -35,-12 C-39,-30 -27,-50 0,-50 Z";
const FILAMENT = "M-8,18 L-8,2 L-4,-8 L0,0 L4,-8 L8,2 L8,18";

const idea: SceneDef = {
  id: "idea",
  glow: "#ffe680",
  dur: 3,
  draw(s) {
    const { ctx, t } = s;
    const drawK = ease.outCubic(seg(t, 0, 0.5));
    const flicker = t < 0.55 ? 0 : t < 0.9 ? (hash(Math.floor(t * 30), 3) > 0.45 ? 1 : 0.15) : 1;
    const on = flicker * (1 + hitPulse(s) * 0.3);
    const y0 = -6;

    ctx.save();
    ctx.translate(0, y0 + Math.sin(t * 2) * 1.5);
    if (on > 0) {
      rays(s, 0, -18, 14, 120, 8, t * 0.3, "255,230,140", 0.18 * on);
      light(s, 0, -18, 110, "255,210,110", 0.45 * on);
    }
    neon(s, BULB, {
      rgb: on > 0.5 ? "255,240,180" : "220,220,240",
      width: 2.4,
      glow: 10 + on * 6,
      draw: drawK,
      fill:
        on > 0
          ? rgrad(s, 0, -18, 2, 40, [
              [0, "rgba(255,250,220,0.95)"],
              [0.5, "rgba(255,220,120,0.65)"],
              [1, "rgba(255,170,60,0.35)"],
            ])
          : "rgba(120,130,160,0.12)",
    });
    neon(s, FILAMENT, { rgb: on > 0.5 ? "255,250,230" : "180,170,160", width: 1.6, glow: 4 + on * 8, alpha: drawK });
    ctx.save();
    s.alpha(drawK);
    ctx.lineCap = "round";
    const widths = [38, 34, 26];
    widths.forEach((w, i) => {
      ctx.strokeStyle = i % 2 === 0 ? "rgb(170,170,190)" : "rgb(120,120,140)";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(-w / 2, 25 + i * 6);
      ctx.lineTo(w / 2, 25 + i * 6);
      ctx.stroke();
    });
    ctx.fillStyle = "rgb(110,110,130)";
    ctx.beginPath();
    ctx.arc(0, 43, 5, 0, Math.PI);
    ctx.fill();
    ctx.restore();
    ctx.restore();

    if (t > 0.9 && !s.state.burst) {
      s.state.burst = true;
      s.flash("255,230,140", 0.45);
      s.particles.burst(20, 0, -24, { kind: Kind.Dot, speed: [50, 120], drag: 1.5, lifeRange: [0.5, 0.9], r: 1.6, r2: 0.4, rgb: "255,240,170" }, s.rnd);
    }
    if (on > 0.5) {
      for (let i = 0; i < 4; i++) {
        const a = -Math.PI / 2 + (i - 1.5) * 0.7;
        sparkle(s, Math.cos(a) * 62, -24 + Math.sin(a) * 50, 6, Math.max(0, Math.sin((t - 0.9) * 4 + i * 1.3)), "255,245,200", t);
      }
    }
  },
};

// ---------- Телевизор: помехи, настроечная таблица, выключение ----------

const BARS = ["235,235,235", "235,230,70", "70,230,235", "70,230,90", "230,70,230", "235,60,60", "60,70,235"];

const tv: SceneDef = {
  id: "tv",
  glow: "#9ad7ff",
  dur: 3,
  draw(s) {
    const { ctx, t } = s;
    const pop = ease.outBack(seg(t, 0, 0.4), 1.7) * (1 + hitPulse(s) * 0.06);
    const frame = Math.floor(t * 20);
    light(s, -10, 0, 110, "140,200,255", 0.25 * pop);

    ctx.save();
    ctx.scale(pop, pop);
    ctx.rotate(wobble(t, 0, 2, 3) * 0.05);
    // Антенны
    ctx.save();
    s.alpha(1);
    ctx.strokeStyle = "rgb(170,170,190)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-6, -42);
    ctx.lineTo(-30, -74);
    ctx.moveTo(6, -42);
    ctx.lineTo(28, -72);
    ctx.stroke();
    ctx.restore();
    light(s, -30, -74, 4, "255,200,200", 0.9);
    light(s, 28, -72, 4, "255,200,200", 0.9);

    neon(s, roundRect(-62, -42, 124, 86, 14), {
      rgb: "255,190,140",
      width: 2,
      glow: 10,
      core: 0.4,
      fill: vgrad(s, -42, 44, [
        [0, "rgb(120,70,45)"],
        [1, "rgb(60,32,22)"],
      ]),
    });
    for (const ky of [-14, 10]) {
      const knob = new Path2D();
      knob.arc(46, ky, 6, 0, TAU);
      neon(s, knob, { rgb: "255,210,170", width: 1.2, glow: 4, fill: "rgb(50,30,20)" });
    }

    const screen = roundRect(-52, -34, 86, 70, 12);
    ctx.save();
    ctx.clip(screen);
    s.alpha(1);
    ctx.fillStyle = "rgb(8,10,14)";
    ctx.fillRect(-60, -40, 100, 80);
    const off = seg(t, 2.25, 2.6);
    if (t < 1.2) {
      for (let i = 0; i < 18; i++) {
        for (let j = 0; j < 14; j++) {
          const v = Math.floor(hash(i, j, frame) * 220);
          ctx.fillStyle = `rgb(${v},${v},${v + 15})`;
          ctx.fillRect(-52 + i * 4.8, -34 + j * 5, 4.8, 5);
        }
      }
      const bar = ((t * 90) % 90) - 40;
      ctx.fillStyle = "rgba(255,255,255,0.25)";
      ctx.fillRect(-52, bar, 86, 8);
    } else if (off < 1) {
      const squeeze = 1 - ease.inCubic(off);
      ctx.save();
      ctx.translate(-9, 1);
      ctx.scale(off > 0.5 ? 1 - (off - 0.5) * 1.9 : 1, Math.max(0.02, squeeze));
      BARS.forEach((rgb, i) => {
        ctx.fillStyle = `rgb(${rgb})`;
        ctx.fillRect(-43 + i * 12.3, -35, 12.3, 50);
      });
      ctx.fillStyle = "rgb(30,30,60)";
      ctx.fillRect(-43, 15, 86, 20);
      ctx.fillStyle = "rgb(240,240,240)";
      ctx.fillRect(-20, 18, 22, 14);
      if (off > 0) {
        ctx.fillStyle = `rgba(255,255,255,${off})`;
        ctx.fillRect(-43, -35, 86, 70);
      }
      ctx.restore();
    }
    if (off >= 0.95) light(s, -9, 1, 6, "255,255,255", 1 - seg(t, 2.6, 2.9));
    // Блик на выпуклом стекле
    ctx.globalCompositeOperation = "lighter";
    ctx.fillStyle = vgrad(s, -34, 36, [
      [0, "rgba(255,255,255,0.18)"],
      [0.4, "rgba(255,255,255,0.03)"],
      [1, "rgba(255,255,255,0)"],
    ]);
    ctx.fillRect(-52, -34, 86, 70);
    ctx.restore();
    neon(s, screen, { rgb: "200,220,255", width: 1.2, glow: 6, core: 0.3 });
    ctx.restore();
  },
};

export const techScenes: SceneDef[] = [matrix, glitch, robot, ufo, game, battery, idea, tv];
