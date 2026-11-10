// Музыка, звери и город: микрофон, ноты, колонка, птица, змея, волк, город

import { Kind, TAU, ease, lerp, pulse, seg, wobble, type SceneApi, type SceneDef } from "../engine";
import { emitting, light, line, neon, portal, rate, rgrad, sparkle, vgrad } from "../kit";

// ---------- Микрофон ----------

const MIC_HEAD = "M -26 -52 C -26 -80 26 -80 26 -52 L 26 -24 C 26 -10 -26 -10 -26 -24 Z";
const MIC_BODY = "M -16 -12 L 16 -12 L 10 64 Q 10 70 4 70 L -4 70 Q -10 70 -10 64 Z";

const mic: SceneDef = {
  id: "mic",
  glow: "#c9d6ff",
  dur: 3,
  draw(s) {
    const { ctx, t } = s;
    const appear = ease.outBack(seg(t, 0, 0.5), 1.4);
    // Звуковые волны в ритм
    for (let i = 0; i < 6; i++) {
      const born = 0.4 + i * 0.36;
      const age = t - born;
      if (age < 0 || age > 1.2) continue;
      const k = age / 1.2;
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        s.alpha((1 - k) * 0.8);
        ctx.strokeStyle = "rgb(190,170,255)";
        ctx.lineWidth = 2.4 * (1 - k) + 0.6;
        s.glow("rgb(160,130,255)", 10);
        ctx.beginPath();
        ctx.arc(0, -46, 34 + k * 80, side < 0 ? Math.PI - 0.6 : -0.6, side < 0 ? Math.PI + 0.6 : 0.6);
        ctx.stroke();
        ctx.restore();
      }
    }
    ctx.save();
    ctx.scale(appear, appear);
    ctx.rotate(-0.12 + Math.sin(t * 2) * 0.03);
    light(s, 0, -46, 80, "170,150,255", 0.35);
    neon(s, MIC_BODY, { rgb: "210,215,235", width: 2, glow: 8, fill: vgrad(s, -12, 70, [[0, "rgb(70,74,90)"], [1, "rgb(20,22,30)"]]) });
    const head = new Path2D(MIC_HEAD);
    ctx.save();
    ctx.clip(head);
    ctx.fillStyle = rgrad(s, -8, -60, 2, 40, [
      [0, "rgb(200,205,225)"],
      [1, "rgb(60,64,80)"],
    ]);
    ctx.fill(head);
    // Сетка
    s.alpha(0.6);
    ctx.strokeStyle = "rgb(30,32,44)";
    ctx.lineWidth = 1;
    for (let i = -30; i <= 30; i += 6) {
      ctx.beginPath();
      ctx.moveTo(i, -84);
      ctx.lineTo(i + 20, -10);
      ctx.moveTo(i, -84);
      ctx.lineTo(i - 20, -10);
      ctx.stroke();
    }
    ctx.restore();
    neon(s, head, { rgb: "220,225,250", width: 2.2, glow: 12 });
    const band = new Path2D();
    band.roundRect(-27, -24, 54, 8, 3);
    neon(s, band, { rgb: "180,160,255", width: 1.6, glow: 10, fill: "rgb(120,90,220)" });
    ctx.restore();
  },
};

// ---------- Ноты ----------

function note(s: SceneApi, x: number, y: number, size: number, rgb: string, alpha: number, double: boolean) {
  const { ctx } = s;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size, size);
  const head = new Path2D();
  head.ellipse(0, 0, 7, 5, -0.4, 0, TAU);
  if (double) head.ellipse(22, -6, 7, 5, -0.4, 0, TAU);
  neon(s, head, { rgb, width: 1.6, glow: 10, fill: `rgb(${rgb})`, alpha });
  const stem = double ? "M 6 -2 V -34 L 28 -40 V -8" : "M 6 -2 V -34 C 10 -26 20 -24 18 -12";
  neon(s, stem, { rgb, width: 2.2, glow: 10, alpha });
  ctx.restore();
}

const music: SceneDef = {
  id: "music",
  glow: "#ffb3f0",
  dur: 3.2,
  setup(s) {
    const colors = ["255,150,230", "150,210,255", "200,170,255", "150,255,210"];
    s.state.notes = Array.from({ length: 6 }, (_, index) => ({
      offset: index / 6,
      lane: Math.floor(s.range(0, 5)),
      rgb: colors[index % colors.length]!,
      double: s.rnd() < 0.4,
      size: s.range(0.9, 1.3),
    }));
  },
  draw(s) {
    const { t } = s;
    const k = ease.outCubic(seg(t, 0, 0.7));
    const wave = (x: number, lane: number) => -24 + lane * 10 + Math.sin(x * 0.03 + t * 2.4) * 16;
    // Нотный стан
    for (let lane = 0; lane < 5; lane++) {
      const points: number[] = [];
      for (let x = -150; x <= 150; x += 6) points.push(x, wave(x, lane));
      line(s, points, "230,200,255", 1, 5, 0.35 * k);
    }
    for (const n of s.state.notes as Array<{ offset: number; lane: number; rgb: string; double: boolean; size: number }>) {
      const u = (n.offset + t * 0.22) % 1;
      const x = lerp(150, -150, u);
      const alpha = Math.sin(u * Math.PI) * k;
      note(s, x, wave(x, n.lane), n.size, n.rgb, alpha, n.double);
    }
  },
};

// ---------- Колонка и бас ----------

const bass: SceneDef = {
  id: "bass",
  glow: "#9ad0ff",
  dur: 3,
  draw(s) {
    const { ctx, t } = s;
    const appear = ease.outBack(seg(t, 0, 0.5), 1.4);
    const period = 0.43;
    const beat = Math.floor(Math.max(0, t - 0.4) / period);
    const beatAt = 0.4 + beat * period;
    const hit = t >= 0.4 ? pulse(t, beatAt, 0.03, 0.14) : 0;
    if (t >= 0.4 && s.state.beat !== beat && emitting(s)) {
      s.state.beat = beat;
      s.particles.add({ kind: Kind.Ring, x: 0, y: 0, r: 60, r2: 150, life: 0.6, w: 4, rgb: "140,200,255" });
      s.impact(0.25);
      s.particles.burst(8, 0, 66, { kind: Kind.Dot, speed: [40, 100], angle: -Math.PI / 2, spread: 1, lifeRange: [0.3, 0.6], r: 1.6, rgb: "200,230,255", g: 300 }, s.rnd);
    }
    ctx.save();
    ctx.scale(appear, appear);
    const box = new Path2D();
    box.roundRect(-74, -80, 148, 160, 16);
    neon(s, box, { rgb: "170,190,230", width: 2, glow: 8, fill: "rgba(16,18,26,0.95)" });
    light(s, 0, 0, 100 + hit * 40, "100,170,255", 0.35 + hit * 0.4);
    const scale = 1 + hit * 0.1;
    ctx.save();
    ctx.scale(scale, scale);
    for (const [r, rgb, width] of [
      [60, "150,200,255", 2.6],
      [48, "110,150,220", 1.4],
      [36, "90,120,200", 1.2],
    ] as const) {
      const ring = new Path2D();
      ring.arc(0, 0, r, 0, TAU);
      neon(s, ring, { rgb, width, glow: 8, fill: r === 60 ? rgrad(s, 0, 0, 10, 60, [[0, "rgb(40,46,70)"], [1, "rgb(12,14,24)"]]) : null, core: 0.3 });
    }
    const cap = new Path2D();
    cap.arc(0, 0, 18, 0, TAU);
    neon(s, cap, { rgb: "200,225,255", width: 1.6, glow: 10, fill: rgrad(s, -5, -5, 1, 18, [[0, "rgb(160,180,220)"], [1, "rgb(30,36,56)"]]) });
    ctx.restore();
    ctx.restore();
  },
};

// ---------- Птица и полёт ----------

function bird(s: SceneApi, x: number, y: number, size: number, flap: number, alpha: number) {
  const { ctx } = s;
  ctx.save();
  ctx.translate(x, y);
  // Птица смотрит влево, по ходу полёта
  ctx.scale(-size, size);
  ctx.rotate(-0.2);
  const lift = Math.sin(flap);
  const p = new Path2D();
  // Тело
  p.moveTo(-26, 0);
  p.quadraticCurveTo(-10, -6, 16, -2);
  p.quadraticCurveTo(24, 0, 30, 4);
  p.quadraticCurveTo(14, 6, -6, 4);
  p.closePath();
  // Крылья: локоть и кончик двигаются
  const elbowY = -16 * lift;
  const tipY = -34 * lift + 6;
  p.moveTo(-4, -2);
  p.quadraticCurveTo(0, elbowY, 6, elbowY - 4);
  p.quadraticCurveTo(20, tipY - 6, 34, tipY);
  p.quadraticCurveTo(18, tipY + 10, 10, elbowY + 8);
  p.quadraticCurveTo(6, 0, 2, 0);
  p.closePath();
  neon(s, p, { rgb: "255,244,220", width: 1.6 / size, glow: 8, fill: "rgba(255,246,230,0.5)", alpha, core: 0.5 });
  ctx.restore();
}

const fly: SceneDef = {
  id: "fly",
  glow: "#fff0d2",
  dur: 3.2,
  fixed: true,
  draw(s) {
    const { t } = s;
    const k = seg(t, 0, s.dur + 0.8);
    const flock = [
      { dx: 0, dy: 0, size: 1.6, phase: 0 },
      { dx: 40, dy: 34, size: 1, phase: 1.3 },
      { dx: 70, dy: -24, size: 0.8, phase: 2.2 },
    ];
    for (const b of flock) {
      // Птицы летят влево вверх, через текст
      const x = lerp(140, -360, ease.inOutSine(k)) + b.dx;
      const y = lerp(60, -110, ease.inOutSine(k)) + b.dy + Math.sin(t * 2 + b.phase) * 8;
      bird(s, x, y, b.size, t * 9 + b.phase, 1);
      if (emitting(s) && s.rnd() < 0.3) {
        s.particles.add({ kind: Kind.Dot, x: x + 20 * b.size, y, vx: s.range(20, 50), vy: s.range(-10, 20), life: 1, r: 1.6, rgb: "255,230,180" });
      }
    }
  },
};

// ---------- Змея ----------

const snake: SceneDef = {
  id: "snake",
  glow: "#7dff9b",
  dur: 3.2,
  fixed: true,
  draw(s) {
    const { ctx, t } = s;
    const travel = ease.outCubic(seg(t, 0, 1.6));
    const headX = lerp(s.bounds.r + 40, -40, travel) + Math.max(0, t - s.dur) * -200;
    const segments = 46;
    const spacing = 5;
    const points: Array<[number, number]> = [];
    for (let i = 0; i < segments; i++) {
      const x = headX + i * spacing;
      const y = Math.sin(x * 0.045 + t * 5) * 18 * Math.min(1, i / 8 + 0.3);
      points.push([x, y]);
    }
    ctx.save();
    ctx.lineCap = "round";
    // Тело сужается к хвосту
    for (let i = segments - 1; i > 0; i--) {
      const [x0, y0] = points[i]!;
      const [x1, y1] = points[i - 1]!;
      const width = lerp(16, 3, i / segments);
      s.alpha(1);
      ctx.strokeStyle = `rgb(${i % 4 < 2 ? "40,140,70" : "30,110,56"})`;
      ctx.lineWidth = width;
      s.glow("rgb(100,255,140)", 8);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }
    ctx.restore();
    // Голова и язык
    const [hx, hy] = points[0]!;
    const [nx, ny] = points[2]!;
    const angle = Math.atan2(hy - ny, hx - nx);
    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate(angle);
    const tongue = (t * 1.6) % 1 < 0.3 ? Math.sin(((t * 1.6) % 1) / 0.3 * Math.PI) : 0;
    if (tongue > 0) line(s, [8, 0, 8 + 16 * tongue, 0, 12 + 16 * tongue, -4, 8 + 16 * tongue, 0, 12 + 16 * tongue, 4], "255,80,100", 1.4, 6, 1);
    const head = new Path2D();
    head.ellipse(0, 0, 13, 9, 0, 0, TAU);
    neon(s, head, { rgb: "120,255,150", width: 1.8, glow: 10, fill: "rgb(40,140,70)" });
    for (const side of [-1, 1]) {
      ctx.fillStyle = "rgb(255,230,80)";
      ctx.beginPath();
      ctx.ellipse(4, side * 4.5, 2.4, 1.6, 0, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  },
};

// ---------- Волк ----------

const WOLF_OUTLINE =
  "M 0 -40 L -22 -46 L -46 -84 L -58 -36 L -66 -8 L -50 20 L -26 46 L -10 60 L 0 66 L 10 60 L 26 46 L 50 20 L 66 -8 L 58 -36 L 46 -84 L 22 -46 Z";
const WOLF_FACETS =
  "M -46 -84 L -36 -30 L -22 -46 M -58 -36 L -36 -30 L 0 -40 M -36 -30 L -40 2 L -66 -8 M -40 2 L -50 20 M -40 2 L -16 18 L 0 -14 L -36 -30 " +
  "M -16 18 L -26 46 M -16 18 L 0 32 L 0 -14 M 0 32 L -10 60 " +
  "M 46 -84 L 36 -30 L 22 -46 M 58 -36 L 36 -30 L 0 -40 M 36 -30 L 40 2 L 66 -8 M 40 2 L 50 20 M 40 2 L 16 18 L 0 -14 L 36 -30 " +
  "M 16 18 L 26 46 M 16 18 L 0 32 M 0 32 L 10 60";
const WOLF_NOSE = "M -8 52 L 8 52 L 0 62 Z";
const WOLF_EYE = "M -32 -12 L -18 -18 L -10 -10 L -22 -6 Z";

const wolf: SceneDef = {
  id: "wolf",
  glow: "#bcd8ff",
  dur: 3.2,
  draw(s) {
    const { ctx, t } = s;
    const draw = ease.outCubic(seg(t, 0, 0.9));
    const eyes = ease.outCubic(seg(t, 0.8, 1.1));
    const howl = ease.inOutSine(seg(t, 1.5, 2)) * (1 - ease.inOutSine(seg(t, 2.6, 3)));
    light(s, 50, -70, 70 * howl, "230,240,255", 0.5 * howl);
    ctx.save();
    ctx.rotate(-howl * 0.35);
    ctx.translate(0, Math.sin(t * 1.4) * 2);
    neon(s, WOLF_OUTLINE, { rgb: "190,215,255", width: 2.2, glow: 12, fill: vgrad(s, -84, 66, [[0, "rgba(50,60,84,0.95)"], [1, "rgba(16,20,32,0.95)"]]), draw });
    neon(s, WOLF_FACETS, { rgb: "150,180,230", width: 1, glow: 4, core: 0.2, alpha: draw * 0.8 });
    neon(s, WOLF_NOSE, { rgb: "190,215,255", width: 1.4, glow: 6, fill: "rgb(10,12,20)", alpha: draw });
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.scale(side, 1);
      neon(s, WOLF_EYE, { rgb: "255,200,80", width: 1.2, glow: 14, fill: `rgba(255,214,100,${eyes})`, alpha: eyes });
      ctx.restore();
      light(s, side * 21, -12, 18 * eyes, "255,190,80", eyes * 0.8);
    }
    ctx.restore();
    // Вой: дуги от морды вверх
    if (howl > 0.3) {
      for (let i = 0; i < 3; i++) {
        const phase = (t * 1.5 + i / 3) % 1;
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        s.alpha((1 - phase) * howl * 0.7);
        ctx.strokeStyle = "rgb(200,220,255)";
        ctx.lineWidth = 2;
        s.glow("rgb(170,200,255)", 8);
        ctx.beginPath();
        ctx.arc(26, -60, 20 + phase * 60, -2.4, -0.9);
        ctx.stroke();
        ctx.restore();
      }
    }
  },
};

// ---------- Город ----------

const city: SceneDef = {
  id: "city",
  glow: "#ffb86b",
  dur: 3.4,
  setup(s) {
    const back: Array<[number, number, number]> = [];
    const front: Array<[number, number, number]> = [];
    let x = -96;
    while (x < 96) {
      const w = s.range(12, 24);
      back.push([x, w, s.range(40, 110)]);
      x += w + 1;
    }
    x = -96;
    while (x < 96) {
      const w = s.range(16, 30);
      front.push([x, w, s.range(30, 80)]);
      x += w + 2;
    }
    s.state.back = back;
    s.state.front = front;
    s.state.windows = front.flatMap(([bx, bw, bh]) => {
      const list: Array<{ x: number; y: number; at: number }> = [];
      for (let wy = 92 - bh + 6; wy < 84; wy += 8) {
        for (let wx = bx + 4; wx < bx + bw - 4; wx += 6) if (s.rnd() < 0.55) list.push({ x: wx, y: wy, at: s.range(0.3, 2.4) });
      }
      return list;
    });
  },
  draw(s) {
    const { ctx, t } = s;
    const open = ease.outBack(seg(t, 0, 0.7), 1.2);
    portal(s, 90, open, "255,180,110", () => {
      ctx.fillStyle = vgrad(s, -90, 90, [
        [0, "rgb(20,12,40)"],
        [0.6, "rgb(90,30,70)"],
        [1, "rgb(255,120,80)"],
      ]);
      ctx.fillRect(-90, -90, 180, 180);
      light(s, 40, -50, 26, "255,240,220", 0.7);
      for (const [x, w, h] of s.state.back as Array<[number, number, number]>) {
        ctx.fillStyle = "rgb(40,20,50)";
        ctx.fillRect(x, 92 - h - 10, w, h + 10);
      }
      for (const [x, w, h] of s.state.front as Array<[number, number, number]>) {
        ctx.fillStyle = "rgb(14,8,20)";
        ctx.fillRect(x, 92 - h, w, h);
      }
      for (const window of s.state.windows as Array<{ x: number; y: number; at: number }>) {
        const on = seg(t, window.at, window.at + 0.15);
        if (on <= 0) continue;
        s.alpha(on);
        ctx.fillStyle = "rgb(255,214,140)";
        ctx.fillRect(window.x, window.y, 3, 4);
      }
      s.alpha(1);
      // Фары внизу
      for (let i = 0; i < 4; i++) {
        const x = ((t * 60 + i * 50) % 220) - 110;
        light(s, x, 86, 6, i % 2 ? "255,60,60" : "255,240,200", 0.9);
      }
    });
  },
};

export const lifeScenes: SceneDef[] = [mic, music, bass, fly, snake, wolf, city];
