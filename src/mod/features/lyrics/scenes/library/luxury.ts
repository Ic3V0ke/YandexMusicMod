// Деньги и вещи: купюры, монета, бриллиант, корона, цепь, часы, машина, скорость, самолёт,
// бутылка, таблетки, телефон, фотовспышки, диско-шар, дом, ключ

import { Kind, TAU, clamp01, ease, lerp, pulse, rgba, seg, wobble, type SceneApi, type SceneDef } from "../engine";
import { emitting, hgrad, light, line, neon, rate, rgrad, sheen, sparkle, starPath, vgrad } from "../kit";

// ---------- Деньги ----------

type Bill = { x: number; y: number; vy: number; sway: number; phase: number; spin: number; flip: number; size: number; depth: number };

function drawBill(s: SceneApi, w: number, h: number, flip: number, symbol: string) {
  const { ctx } = s;
  const front = flip >= 0;
  ctx.save();
  ctx.scale(1, Math.max(0.08, Math.abs(flip)));
  const body = new Path2D();
  body.roundRect(-w / 2, -h / 2, w, h, 2);
  ctx.fillStyle = front ? "rgb(96,176,110)" : "rgb(58,120,74)";
  ctx.fill(body);
  ctx.strokeStyle = "rgba(210,255,215,0.85)";
  ctx.lineWidth = 0.9;
  ctx.strokeRect(-w / 2 + 2.5, -h / 2 + 2.5, w - 5, h - 5);
  ctx.beginPath();
  ctx.ellipse(0, 0, h * 0.32, h * 0.32, 0, 0, TAU);
  ctx.stroke();
  if (front) {
    ctx.fillStyle = "rgba(225,255,225,0.95)";
    ctx.font = `700 ${h * 0.5}px Arial, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(symbol, 0, h * 0.03);
  }
  ctx.restore();
}

const money: SceneDef = {
  id: "money",
  glow: "#8dffa8",
  dur: 3.4,
  fixed: true,
  setup(s) {
    const count = Math.round(20 * s.power);
    s.state.bills = Array.from({ length: count }, (): Bill => {
      const depth = s.range(0.5, 1.1);
      return {
        x: s.range(s.bounds.l + 40, s.bounds.r - 20),
        y: s.bounds.t - s.range(20, 260),
        vy: s.range(60, 110) * depth,
        sway: s.range(16, 40),
        phase: s.range(0, TAU),
        spin: s.range(-0.8, 0.8),
        flip: s.range(2, 4.5),
        size: s.range(0.8, 1.2) * depth,
        depth,
      };
    });
  },
  draw(s) {
    const { ctx, t } = s;
    const symbol = s.variant === "rub" ? "₽" : "$";
    const bills = (s.state.bills as Bill[]).slice().sort((a, b) => a.depth - b.depth);
    for (const bill of bills) {
      const y = bill.y + bill.vy * t + t * t * 6;
      const x = bill.x + Math.sin(t * 1.4 + bill.phase) * bill.sway;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.sin(t * 1.1 + bill.phase) * 0.6 + bill.spin);
      s.alpha(0.55 + bill.depth * 0.4);
      ctx.scale(bill.size, bill.size);
      drawBill(s, 46, 22, Math.cos(t * bill.flip + bill.phase), symbol);
      ctx.restore();
    }
    // Веер купюр в центре
    const fan = ease.outBack(seg(t, 0.1, 0.7), 1.6);
    if (fan > 0) {
      light(s, 0, 10, 110, "120,255,150", 0.3 * fan);
      for (let i = -2; i <= 2; i++) {
        ctx.save();
        ctx.translate(0, 40);
        ctx.rotate(i * 0.2 * fan);
        ctx.translate(0, -50);
        s.alpha(1);
        s.glow("rgb(120,255,150)", 10);
        drawBill(s, 80, 38, 1, symbol);
        ctx.restore();
      }
      sparkle(s, 30, -30, 12 * pulse(t, 0.7, 0.1, 0.4), 1);
    }
  },
};

// ---------- Монета и золото ----------

const coin: SceneDef = {
  id: "coin",
  glow: "#ffd25a",
  dur: 3,
  draw(s) {
    const { ctx, t } = s;
    // Крутится всё медленнее и останавливается лицом
    const turns = 5 * (1 - Math.exp(-t * 1.6));
    const angle = turns * Math.PI;
    const width = Math.cos(angle);
    const R = 52;
    const toss = Math.sin(seg(t, 0, 1.5) * Math.PI) * -26;
    ctx.save();
    ctx.translate(0, toss);
    light(s, 0, 0, 120, "255,200,80", 0.35);
    // Ребро даёт толщину
    const edge = Math.sign(width || 1) * 5 * (1 - Math.abs(width));
    ctx.save();
    ctx.translate(edge, 0);
    ctx.scale(Math.max(0.04, Math.abs(width)), 1);
    ctx.fillStyle = "rgb(150,100,20)";
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, TAU);
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.scale(Math.max(0.04, Math.abs(width)), 1);
    const face = new Path2D();
    face.arc(0, 0, R, 0, TAU);
    neon(s, face, {
      rgb: "255,214,110",
      width: 2.4,
      glow: 14,
      fill: rgrad(s, -16, -18, 4, R, [
        [0, "rgb(255,246,190)"],
        [0.5, "rgb(240,190,60)"],
        [1, "rgb(170,110,20)"],
      ]),
    });
    const inner = new Path2D();
    inner.arc(0, 0, R - 9, 0, TAU);
    neon(s, inner, { rgb: "255,230,150", width: 1.2, glow: 3, core: 0.2 });
    neon(s, starPath(5, 24, 10), { rgb: "255,240,180", width: 1.6, glow: 6, fill: "rgba(200,140,30,0.9)" });
    sheen(s, face, seg(t, 1.6, 2.2), -60, 60, 70, 0.7);
    ctx.restore();
    ctx.restore();
    const shine = pulse(t, 2.1, 0.08, 0.5);
    sparkle(s, 34, -36 + toss, 16 * shine, shine);
  },
};

// ---------- Бриллиант ----------

const diamond: SceneDef = {
  id: "diamond",
  glow: "#bff4ff",
  dur: 3.2,
  draw(s) {
    const { ctx, t } = s;
    const appear = ease.outBack(seg(t, 0, 0.6), 1.5);
    const rot = t * 0.9;
    const girdle = 60;
    const table = 32;
    const topY = -34;
    const girdleY = -12;
    const culetY = 58;
    const facets = 8;

    ctx.save();
    ctx.scale(appear, appear);
    ctx.translate(0, Math.sin(t * 1.8) * 3);
    light(s, 0, 0, 120, "150,230,255", 0.35);

    const outline = new Path2D();
    outline.moveTo(-table, topY);
    outline.lineTo(table, topY);
    outline.lineTo(girdle, girdleY);
    outline.lineTo(0, culetY);
    outline.lineTo(-girdle, girdleY);
    outline.closePath();
    neon(s, outline, {
      rgb: "200,245,255",
      width: 2.2,
      glow: 14,
      fill: vgrad(s, topY, culetY, [
        [0, "rgba(220,250,255,0.55)"],
        [0.4, "rgba(90,180,230,0.45)"],
        [1, "rgba(30,80,140,0.6)"],
      ]),
    });

    // Грани поворачиваются вокруг вертикальной оси
    ctx.save();
    ctx.clip(outline);
    for (let i = 0; i < facets; i++) {
      const a = (i / facets) * TAU + rot;
      if (Math.cos(a) < -0.1) continue;
      const gx = Math.sin(a) * girdle;
      const tx = Math.sin(a + Math.PI / facets) * table;
      const light2 = 0.35 + 0.65 * Math.max(0, Math.cos(a - 0.6));
      line(s, [gx, girdleY, 0, culetY], "210,245,255", 1, 4, 0.7 * light2);
      line(s, [gx, girdleY, tx, topY], "210,245,255", 1, 4, 0.7 * light2);
      line(s, [tx, topY, Math.sin(a + (Math.PI * 2) / facets) * girdle, girdleY], "210,245,255", 0.8, 3, 0.5 * light2);
    }
    line(s, [-girdle, girdleY, girdle, girdleY], "230,250,255", 1.2, 6, 0.9);
    ctx.restore();

    // Радужные лучи
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const colors = ["255,90,120", "255,200,90", "120,255,160", "90,180,255", "190,120,255"];
    colors.forEach((rgb, index) => {
      const angle = -0.9 + index * 0.18 + Math.sin(t * 0.8) * 0.15;
      const k = Math.max(0, Math.sin(t * 2 + index));
      line(s, [0, 10, Math.cos(angle) * 160, Math.sin(angle) * 160], rgb, 1.2, 8, 0.35 * k * appear);
    });
    ctx.restore();
    ctx.restore();

    for (let i = 0; i < 4; i++) {
      const phase = (t * 1.3 + i * 0.37) % 1;
      const x = [-40, 30, 10, -12][i]!;
      const y = [-30, -26, 20, -6][i]!;
      sparkle(s, x, y, 14 * Math.sin(phase * Math.PI), Math.sin(phase * Math.PI) * appear);
    }
  },
};

// ---------- Корона ----------

const CROWN =
  "M -60 26 L -72 -24 L -48 -2 L -34 -44 L -16 -10 L 0 -58 L 16 -10 L 34 -44 L 48 -2 L 72 -24 L 60 26 Z";
const CROWN_BAND = "M -62 26 H 62 V 44 Q 62 48 58 48 H -58 Q -62 48 -62 44 Z";

const crown: SceneDef = {
  id: "crown",
  glow: "#ffd76b",
  dur: 3,
  draw(s) {
    const { ctx, t } = s;
    const drop = ease.outCubic(seg(t, 0, 0.55));
    const land = wobble(t, 0.55, 3, 6);
    if (t >= 0.55 && !s.state.landed) {
      s.state.landed = true;
      s.impact(0.3);
      s.particles.burst(24, 0, 20, { kind: Kind.Dot, speed: [60, 200], lifeRange: [0.5, 1], r: 2.2, r2: 0.8, rgb: "255,220,120", drag: 2 }, s.rnd);
    }
    ctx.save();
    ctx.translate(0, lerp(-160, 0, drop) + land * 6 + Math.sin(t * 1.5) * 2);
    ctx.rotate(land * 0.05 + Math.sin(t * 1.2) * 0.03);
    light(s, 0, 0, 120, "255,200,80", 0.35);
    const gold = vgrad(s, -58, 48, [
      [0, "rgb(255,240,170)"],
      [0.5, "rgb(230,170,50)"],
      [1, "rgb(150,90,20)"],
    ]);
    neon(s, CROWN, { rgb: "255,220,120", width: 2.4, glow: 14, fill: gold });
    neon(s, CROWN_BAND, { rgb: "255,220,120", width: 2.2, glow: 10, fill: gold });
    sheen(s, new Path2D(CROWN + " " + CROWN_BAND), seg(t, 0.9, 1.5), -90, 90, 90, 0.7);
    // Камни на ободе и шарики на зубцах
    for (const [x, y, rgb] of [
      [-36, 37, "255,60,90"],
      [0, 37, "70,150,255"],
      [36, 37, "60,220,130"],
    ] as const) {
      const gem = new Path2D();
      gem.arc(x, y, 6, 0, TAU);
      neon(s, gem, { rgb, width: 1.4, glow: 10, fill: `rgb(${rgb})` });
    }
    for (const [x, y] of [
      [-72, -24],
      [-34, -44],
      [0, -58],
      [34, -44],
      [72, -24],
    ]) {
      const orb = new Path2D();
      orb.arc(x!, y! - 5, 5, 0, TAU);
      neon(s, orb, { rgb: "255,240,190", width: 1.4, glow: 8, fill: "rgb(255,236,170)" });
    }
    ctx.restore();
    for (let i = 0; i < 3; i++) {
      const phase = (t * 0.9 + i * 0.33) % 1;
      sparkle(s, [-50, 6, 46][i]!, [-40, -66, -30][i]!, 12 * Math.sin(phase * Math.PI), Math.sin(phase * Math.PI) * drop);
    }
  },
};

// ---------- Цепь ----------

const chain: SceneDef = {
  id: "chain",
  glow: "#ffd76b",
  dur: 3,
  draw(s) {
    const { ctx, t } = s;
    const drop = ease.outCubic(seg(t, 0, 0.7));
    const sag = 70 * drop + wobble(t, 0.7, 1.4, 2.5) * 16;
    const links = 15;
    const span = 220;
    const glint = (t * 0.7) % 1.4;
    for (let i = 0; i < links; i++) {
      const u = i / (links - 1);
      const x = -span / 2 + span * u;
      const y = -60 + Math.sin(u * Math.PI) * sag;
      const dy = Math.cos(u * Math.PI) * Math.PI * sag;
      const angle = Math.atan2(dy, span);
      const shine = Math.max(0, 1 - Math.abs(u - glint) * 6);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      const link = new Path2D();
      if (i % 2 === 0) link.ellipse(0, 0, 11, 7, 0, 0, TAU);
      else link.roundRect(-11, -2, 22, 4, 2);
      neon(s, link, { rgb: "255,214,110", width: i % 2 === 0 ? 3 : 2, glow: 8 + shine * 10, core: 0.4 + shine * 0.6, fill: i % 2 === 0 ? null : "rgb(220,160,40)" });
      ctx.restore();
      if (shine > 0.6) sparkle(s, x, y - 6, 10 * shine, shine);
    }
    // Подвеска
    const pendant = new Path2D();
    const py = -60 + sag + 26;
    pendant.moveTo(0, py - 20);
    pendant.lineTo(16, py);
    pendant.lineTo(0, py + 22);
    pendant.lineTo(-16, py);
    pendant.closePath();
    neon(s, pendant, { rgb: "200,245,255", width: 2, glow: 12, fill: "rgba(120,200,255,0.5)" });
  },
};

// ---------- Часы и время ----------

const clock: SceneDef = {
  id: "clock",
  glow: "#cfe3ff",
  dur: 3.2,
  draw(s) {
    const { ctx, t } = s;
    const appear = ease.outBack(seg(t, 0, 0.5), 1.4);
    const R = 66;
    ctx.save();
    ctx.scale(appear, appear);
    light(s, 0, 0, 120, "150,190,255", 0.3);
    const face = new Path2D();
    face.arc(0, 0, R, 0, TAU);
    neon(s, face, {
      rgb: "200,220,255",
      width: 2.6,
      glow: 14,
      fill: rgrad(s, 0, 0, 0, R, [
        [0, "rgba(40,50,80,0.9)"],
        [1, "rgba(14,18,34,0.95)"],
      ]),
    });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      const long = i % 3 === 0;
      const r0 = R - (long ? 14 : 8);
      line(s, [Math.cos(a) * r0, Math.sin(a) * r0, Math.cos(a) * (R - 4), Math.sin(a) * (R - 4)], "210,225,255", long ? 2.4 : 1.4, 4, 0.9);
    }
    // Стрелки сначала летят, потом успокаиваются
    const fast = 1 - Math.exp(-t * 1.4);
    const minute = fast * TAU * 3 - Math.PI / 2;
    const hour = fast * TAU * 0.25 - Math.PI / 2 + 1;
    const tick = Math.floor(t * 2);
    const second = (tick / 60) * TAU * 6 - Math.PI / 2 + wobble(t, tick / 2, 5, 12) * 0.08;
    for (let trail = 3; trail >= 0; trail--) {
      const lag = trail * 0.05 * (1 - fast);
      const m = (1 - Math.exp(-(t - lag) * 1.4)) * TAU * 3 - Math.PI / 2;
      line(s, [0, 0, Math.cos(m) * 52, Math.sin(m) * 52], "200,220,255", 3, 8, trail === 0 ? 1 : 0.25 * (1 - fast));
    }
    line(s, [0, 0, Math.cos(minute) * 52, Math.sin(minute) * 52], "235,242,255", 3, 8, 1);
    line(s, [0, 0, Math.cos(hour) * 34, Math.sin(hour) * 34], "235,242,255", 4.5, 8, 1);
    line(s, [-Math.cos(second) * 12, -Math.sin(second) * 12, Math.cos(second) * 58, Math.sin(second) * 58], "255,90,100", 1.4, 8, 1);
    const pin = new Path2D();
    pin.arc(0, 0, 4, 0, TAU);
    neon(s, pin, { rgb: "255,255,255", width: 1, glow: 6, fill: "rgb(255,255,255)" });
    ctx.restore();
  },
};

// ---------- Машина ----------

const CAR_BODY =
  "M -88 10 C -88 0 -82 -6 -68 -8 L -42 -12 C -28 -26 -8 -32 12 -32 L 34 -32 C 50 -30 62 -22 72 -14 L 86 -12 C 92 -10 94 -4 94 2 L 94 12 C 94 16 90 18 86 18 L -84 18 C -88 18 -88 14 -88 10 Z";
const CAR_WINDOW = "M -32 -13 C -20 -24 -6 -28 12 -28 L 30 -28 C 40 -27 50 -22 58 -14 Z";
const CAR_LINES = "M 14 -28 L 12 -13 M -60 2 H 70";

function wheel(s: SceneApi, x: number, y: number, spin: number) {
  const { ctx } = s;
  const tire = new Path2D();
  tire.arc(x, y, 15, 0, TAU);
  neon(s, tire, { rgb: "200,210,230", width: 2, glow: 6, fill: "rgb(18,20,26)", core: 0.3 });
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(spin);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU;
    line(s, [0, 0, Math.cos(a) * 10, Math.sin(a) * 10], "220,225,240", 1.6, 4, 0.9);
  }
  ctx.restore();
}

const car: SceneDef = {
  id: "car",
  glow: "#ff6b7d",
  dur: 3,
  fixed: true,
  draw(s) {
    const { ctx, t } = s;
    const arrive = ease.outCubic(seg(t, 0, 0.9));
    const leave = ease.inCubic(seg(t, s.dur - 0.7, s.dur + 0.5));
    const x = lerp(s.bounds.r + 120, 0, arrive) + lerp(0, s.bounds.l - 200, leave);
    const speed = (1 - arrive) * 6 + leave * 9;
    const bounce = Math.sin(t * 9) * 0.6 + wobble(t, 0.9, 2.5, 5) * 3;
    s.state.spin = (s.state.spin ?? 0) - (speed * 2 + 0.6) * s.dt * 6;

    // Дорога
    ctx.save();
    s.alpha(0.6);
    ctx.setLineDash([18, 16]);
    ctx.lineDashOffset = -t * (60 + speed * 120);
    line(s, [Math.max(s.bounds.l, -260), 36, s.bounds.r, 36], "255,255,255", 1.4, 4, 0.5);
    ctx.restore();

    // Линии скорости
    if (speed > 0.5) {
      for (let i = 0; i < 6; i++) {
        const y = -24 + i * 9;
        line(s, [x + 100, y, x + 100 + speed * 26, y], "255,255,255", 1, 4, Math.min(0.7, speed * 0.15));
      }
    }
    ctx.save();
    ctx.translate(x, bounce);
    // Свет фар
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const beam = ctx.createLinearGradient(-90, 0, -320, 0);
    beam.addColorStop(0, "rgba(255,245,210,0.5)");
    beam.addColorStop(1, "rgba(255,245,210,0)");
    s.alpha(1);
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(-88, 0);
    ctx.lineTo(-320, -30);
    ctx.lineTo(-320, 46);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    neon(s, CAR_BODY, {
      rgb: "255,100,120",
      width: 2.4,
      glow: 14,
      fill: vgrad(s, -32, 18, [
        [0, "rgba(200,30,60,0.95)"],
        [1, "rgba(80,6,20,0.95)"],
      ]),
    });
    neon(s, CAR_WINDOW, { rgb: "170,220,255", width: 1.6, glow: 6, fill: "rgba(30,50,80,0.92)", core: 0.3 });
    neon(s, CAR_LINES, { rgb: "255,150,160", width: 1, glow: 3, core: 0.2, alpha: 0.7 });
    sheen(s, new Path2D(CAR_BODY), seg(t, 0.9, 1.6), -90, 95, 40, 0.5);
    light(s, -86, 2, 12, "255,250,220", 1);
    light(s, 92, 0, 10, "255,40,50", 0.9);
    wheel(s, -54, 18, s.state.spin);
    wheel(s, 58, 18, s.state.spin);
    ctx.restore();
  },
};

// ---------- Скорость ----------

const speed: SceneDef = {
  id: "speed",
  glow: "#bff0ff",
  dur: 2.6,
  fixed: true,
  draw(s) {
    if (s.t < 0.05 && !s.state.whoosh) {
      s.state.whoosh = true;
      s.particles.add({ kind: Kind.Ring, x: 0, y: 0, r: 10, r2: 160, life: 0.6, w: 4, rgb: "200,240,255" });
      s.impact(0.3);
    }
    if (emitting(s)) {
      for (let i = rate(s, 70); i > 0; i--) {
        s.particles.add({
          kind: Kind.Spark,
          x: s.bounds.r + 40,
          y: s.range(-120, 120),
          vx: -s.range(1500, 2600),
          vy: 0,
          life: 0.9,
          r: s.range(0.8, 2),
          rgb: s.rnd() < 0.3 ? "160,220,255" : "255,255,255",
          a: s.range(0.3, 0.8),
        });
      }
    }
    light(s, 0, 0, 90, "160,220,255", 0.3 * (1 - s.leaving));
  },
};

// ---------- Самолёт ----------

const PLANE =
  "M -62 0 C -62 -6 -56 -9 -44 -9 L 46 -9 L 60 -28 L 68 -28 L 64 -8 C 68 -6 68 2 62 4 L -48 7 C -58 7 -62 4 -62 0 Z";
const PLANE_WING = "M -10 0 L 26 0 L 6 26 L -4 26 Z";

const plane: SceneDef = {
  id: "plane",
  glow: "#d6ecff",
  dur: 3.4,
  fixed: true,
  setup(s) {
    s.state.trail = [] as number[][];
  },
  draw(s) {
    const { ctx, t } = s;
    const k = seg(t, 0, s.dur + 0.8);
    const x = lerp(s.bounds.r + 60, s.bounds.l + (s.bounds.r - s.bounds.l) * 0.35, ease.inOutSine(k));
    const y = lerp(70, -90, ease.inOutSine(k)) + Math.sin(t * 1.2) * 4;
    const angle = -0.16;
    const trail = s.state.trail as number[][];
    trail.push([x + 64, y - 2, t]);
    while (trail.length > 0 && t - trail[0]![2]! > 1.6) trail.shift();
    // Инверсионный след
    ctx.save();
    ctx.lineCap = "round";
    for (let i = 1; i < trail.length; i++) {
      const [x0, y0, t0] = trail[i - 1]!;
      const [x1, y1] = trail[i]!;
      const age = (t - t0!) / 1.6;
      s.alpha((1 - age) * 0.6);
      ctx.strokeStyle = "rgb(235,240,255)";
      ctx.lineWidth = 1.5 + age * 8;
      ctx.beginPath();
      ctx.moveTo(x0!, y0!);
      ctx.lineTo(x1!, y1!);
      ctx.stroke();
    }
    ctx.restore();
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    neon(s, PLANE, { rgb: "220,235,255", width: 2, glow: 10, fill: vgrad(s, -28, 8, [[0, "rgba(220,228,245,0.95)"], [1, "rgba(120,130,160,0.95)"]]) });
    neon(s, PLANE_WING, { rgb: "200,215,240", width: 1.6, glow: 6, fill: "rgba(150,160,190,0.95)" });
    for (let i = 0; i < 7; i++) {
      const window = new Path2D();
      window.arc(-38 + i * 11, -3, 1.8, 0, TAU);
      neon(s, window, { rgb: "255,230,170", width: 0.6, glow: 4, fill: "rgb(255,230,170)", core: 0 });
    }
    const blink = (t * 1.2) % 1 < 0.12 ? 1 : 0;
    light(s, 66, -28, 10, "255,60,60", blink);
    light(s, 6, 24, 8, "120,255,140", 0.8);
    ctx.restore();
  },
};

// ---------- Бутылка шампанского ----------

const BOTTLE =
  "M -18 70 L -18 0 C -18 -14 -8 -22 -7 -36 L -7 -60 L 7 -60 L 7 -36 C 8 -22 18 -14 18 0 L 18 70 Q 18 76 12 76 L -12 76 Q -18 76 -18 70 Z";
const FOIL = "M -8 -62 L 8 -62 L 8 -46 L -8 -46 Z";

const drink: SceneDef = {
  id: "drink",
  glow: "#ffe08a",
  dur: 3,
  draw(s) {
    const { ctx, t } = s;
    const pop = 0.75;
    const shake = t < pop ? Math.sin(t * 40) * 0.05 * seg(t, 0.2, pop) : wobble(t, pop, 3, 5) * 0.08;
    const tilt = -0.42 + shake;
    const neck = { x: Math.sin(-tilt) * -62, y: -Math.cos(tilt) * 62 + 20 };

    if (t >= pop && !s.state.popped) {
      s.state.popped = true;
      s.state.cork = { x: neck.x, y: neck.y, vx: -s.range(70, 110), vy: -s.range(300, 340), spin: 0 };
      s.flash("255,240,200", 0.35, 140, neck.x, neck.y);
      s.impact(0.4);
      s.particles.add({ kind: Kind.Ring, x: neck.x, y: neck.y, r: 4, r2: 60, life: 0.5, w: 3, rgb: "255,245,220" });
    }
    if (s.state.popped && t < pop + 0.9 && emitting(s)) {
      for (let i = rate(s, 160); i > 0; i--) {
        const angle = -Math.PI / 2 + tilt + s.range(-0.3, 0.3);
        const v = s.range(120, 300);
        s.particles.add({ kind: Kind.Dot, x: neck.x, y: neck.y, vx: Math.cos(angle) * v, vy: Math.sin(angle) * v, g: 420, drag: 0.6, life: s.range(0.6, 1.1), r: s.range(1.8, 3.4), r2: 1, rgb: s.rnd() < 0.5 ? "255,250,235" : "255,226,150", a: 0.85 });
      }
    }
    const cork = s.state.cork as { x: number; y: number; vx: number; vy: number; spin: number } | undefined;
    if (cork) {
      cork.vy += 520 * s.dt;
      cork.x += cork.vx * s.dt;
      cork.y += cork.vy * s.dt;
      cork.spin += s.dt * 14;
      ctx.save();
      ctx.translate(cork.x, cork.y);
      ctx.rotate(cork.spin);
      const shape = new Path2D();
      shape.roundRect(-5, -7, 10, 14, 3);
      neon(s, shape, { rgb: "240,210,160", width: 1.2, glow: 4, fill: "rgb(200,160,100)", core: 0.2 });
      ctx.restore();
    }

    ctx.save();
    ctx.translate(0, 20);
    ctx.rotate(tilt);
    const glass = new Path2D(BOTTLE);
    neon(s, glass, {
      rgb: "130,230,170",
      width: 2.2,
      glow: 12,
      fill: vgrad(s, -60, 76, [
        [0, "rgba(30,90,60,0.9)"],
        [1, "rgba(8,40,26,0.95)"],
      ]),
    });
    // Пузырьки внутри
    ctx.save();
    ctx.clip(glass);
    for (let i = 0; i < 14; i++) {
      const y = 70 - ((t * 50 + i * 37) % 120);
      const x = Math.sin(i * 7.1 + t * 3) * 10;
      ctx.save();
      s.alpha(0.6);
      ctx.strokeStyle = "rgb(220,255,230)";
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.arc(x, y, 1.6, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
    const label = new Path2D();
    label.roundRect(-15, 14, 30, 30, 3);
    neon(s, label, { rgb: "255,230,170", width: 1.2, glow: 4, fill: "rgba(240,220,170,0.9)", core: 0.2 });
    neon(s, FOIL, { rgb: "255,220,120", width: 1.4, glow: 6, fill: "rgb(220,170,60)" });
    sheen(s, glass, seg(t, 1.4, 2), -20, 20, 90, 0.5);
    ctx.restore();
  },
};

// ---------- Таблетки ----------

const pill: SceneDef = {
  id: "pill",
  glow: "#ff9de0",
  dur: 2.8,
  draw(s) {
    const { ctx, t } = s;
    const split = ease.outCubic(seg(t, 1.1, 1.6));
    if (t >= 1.1 && !s.state.split) {
      s.state.split = true;
      const colors = ["255,150,220", "150,220,255", "255,240,150", "180,255,200"];
      for (let i = 0; i < 40; i++) {
        const angle = s.rnd() * TAU;
        const v = s.range(30, 140);
        s.particles.add({ kind: Kind.Dot, x: 0, y: 0, vx: Math.cos(angle) * v, vy: Math.sin(angle) * v, drag: 1.4, life: s.range(0.8, 1.6), r: s.range(1.4, 2.8), r2: 0.6, rgb: colors[i % 4]! });
      }
    }
    const angle = t * 2.2 * (1 - split * 0.7) - 0.5;
    ctx.save();
    ctx.rotate(angle);
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(side * (split * 26), side * split * 8);
      ctx.rotate(side * split * 0.4);
      const half = new Path2D();
      if (side < 0) half.roundRect(-46, -15, 46, 30, [15, 0, 0, 15]);
      else half.roundRect(0, -15, 46, 30, [0, 15, 15, 0]);
      neon(s, half, {
        rgb: side < 0 ? "255,140,200" : "235,240,255",
        width: 2,
        glow: 10,
        fill: vgrad(s, -15, 15, side < 0 ? [[0, "rgb(255,170,220)"], [1, "rgb(190,50,130)"]] : [[0, "rgb(255,255,255)"], [1, "rgb(170,180,200)"]]),
      });
      ctx.restore();
    }
    ctx.restore();
  },
};

// ---------- Телефон ----------

const phone: SceneDef = {
  id: "phone",
  glow: "#9fd6ff",
  dur: 3,
  draw(s) {
    const { ctx, t } = s;
    const ringing = (t > 0.4 && t < 1.0) || (t > 1.3 && t < 1.9) || (t > 2.2 && t < 2.6);
    const buzz = ringing ? Math.sin(t * 90) * 0.06 : 0;
    const appear = ease.outBack(seg(t, 0, 0.5), 1.6);
    // Волны звонка
    if (ringing) {
      const phase = (t * 2.5) % 1;
      for (const side of [-1, 1]) {
        for (let i = 0; i < 3; i++) {
          const r = 48 + i * 14 + phase * 10;
          ctx.save();
          ctx.globalCompositeOperation = "lighter";
          s.alpha((1 - phase) * (1 - i * 0.25) * 0.9);
          ctx.strokeStyle = "rgb(160,220,255)";
          ctx.lineWidth = 2;
          s.glow("rgb(120,200,255)", 8);
          ctx.beginPath();
          ctx.arc(0, -10, r, side < 0 ? Math.PI - 0.5 : -0.5, side < 0 ? Math.PI + 0.5 : 0.5);
          ctx.stroke();
          ctx.restore();
        }
      }
    }
    ctx.save();
    ctx.scale(appear, appear);
    ctx.rotate(buzz);
    const body = new Path2D();
    body.roundRect(-34, -66, 68, 132, 14);
    neon(s, body, { rgb: "200,220,255", width: 2.4, glow: 12, fill: "rgba(14,16,26,0.96)" });
    const screen = new Path2D();
    screen.roundRect(-28, -58, 56, 116, 9);
    ctx.save();
    ctx.fillStyle = vgrad(s, -58, 58, [
      [0, "rgb(70,60,170)"],
      [1, "rgb(20,120,170)"],
    ]);
    ctx.fill(screen);
    ctx.restore();
    const notch = new Path2D();
    notch.roundRect(-10, -56, 20, 6, 3);
    ctx.fillStyle = "rgb(8,8,12)";
    ctx.fill(notch);
    // Входящий звонок
    const avatar = new Path2D();
    avatar.arc(0, -20, 13, 0, TAU);
    neon(s, avatar, { rgb: "255,255,255", width: 1.4, glow: 6, fill: "rgba(255,255,255,0.25)", core: 0.3 });
    const accept = 1 + 0.12 * Math.sin(t * 8);
    for (const [x, rgb] of [
      [-14, "80,230,120"],
      [14, "255,80,90"],
    ] as const) {
      const button = new Path2D();
      button.arc(x, 36, 7 * (x < 0 ? accept : 1), 0, TAU);
      neon(s, button, { rgb, width: 1, glow: 8, fill: `rgb(${rgb})`, core: 0.3 });
    }
    ctx.restore();
  },
};

// ---------- Фотовспышки ----------

const photo: SceneDef = {
  id: "photo",
  glow: "#ffffff",
  dur: 2.8,
  fixed: true,
  setup(s) {
    s.state.flashes = Array.from({ length: Math.round(7 * s.power) }, () => ({
      t: s.range(0.2, 2.3),
      x: s.range(s.bounds.l + 60, s.bounds.r - 30),
      y: s.range(s.bounds.t + 30, s.bounds.b - 30),
    }));
    s.state.shots = [0.55, 1.4];
  },
  draw(s) {
    const { ctx, t } = s;
    for (const flash of s.state.flashes as Array<{ t: number; x: number; y: number }>) {
      const k = pulse(t, flash.t, 0.03, 0.14);
      if (k > 0.02) {
        sparkle(s, flash.x, flash.y, 22 * k, k);
        light(s, flash.x, flash.y, 60 * k, "255,255,255", k * 0.6);
      }
    }
    // Фотоаппарат в центре
    const appear = ease.outBack(seg(t, 0, 0.5), 1.5);
    let fire = 0;
    for (const shot of s.state.shots as number[]) {
      fire += pulse(t, shot, 0.02, 0.12);
      const key = `shot${shot}`;
      if (t >= shot && !s.state[key]) {
        s.state[key] = true;
        s.flash("255,255,255", 0.6, 260, -30, -38);
      }
    }
    ctx.save();
    ctx.scale(appear, appear);
    const body = new Path2D();
    body.roundRect(-62, -34, 124, 76, 12);
    body.roundRect(-26, -46, 40, 14, 4);
    neon(s, body, { rgb: "220,225,240", width: 2.2, glow: 10, fill: "rgba(24,26,34,0.96)" });
    const lens = new Path2D();
    lens.arc(4, 4, 28, 0, TAU);
    neon(s, lens, { rgb: "170,200,255", width: 2.4, glow: 10, fill: rgrad(s, -6, -6, 2, 30, [[0, "rgb(90,120,200)"], [1, "rgb(10,14,30)"]]) });
    const inner = new Path2D();
    inner.arc(4, 4, 16 - fire * 8, 0, TAU);
    neon(s, inner, { rgb: "120,170,255", width: 1.4, glow: 6, fill: "rgb(4,6,16)", core: 0.3 });
    const flashBox = new Path2D();
    flashBox.roundRect(-52, -26, 20, 12, 3);
    neon(s, flashBox, { rgb: "255,255,255", width: 1.2, glow: 8, fill: rgba("255,255,240", 0.3 + fire * 0.7), core: 0.4 });
    ctx.restore();
  },
};

// ---------- Диско-шар ----------

const disco: SceneDef = {
  id: "disco",
  glow: "#e6b8ff",
  dur: 3.4,
  fixed: true,
  setup(s) {
    const colors = ["255,120,200", "120,200,255", "255,230,120", "160,255,170", "200,150,255"];
    s.state.spots = Array.from({ length: 34 }, (_, index) => ({
      x: s.range(s.bounds.l, s.bounds.r),
      y: s.range(s.bounds.t, s.bounds.b),
      rgb: colors[index % colors.length]!,
      size: s.range(4, 9),
      speed: s.range(40, 80),
    }));
  },
  draw(s) {
    const { ctx, t } = s;
    const drop = ease.outBack(seg(t, 0, 0.6), 1.3);
    const width = s.bounds.r - s.bounds.l;
    for (const spot of s.state.spots as Array<{ x: number; y: number; rgb: string; size: number; speed: number }>) {
      const x = s.bounds.l + ((((spot.x - s.bounds.l + t * spot.speed) % width) + width) % width);
      light(s, x, spot.y, spot.size * 2.4, spot.rgb, 0.5 * drop);
    }
    const y = lerp(-200, -20, drop);
    line(s, [0, s.bounds.t, 0, y - 44], "200,200,220", 1, 3, 0.7);
    const R = 44;
    ctx.save();
    ctx.translate(0, y);
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, TAU);
    ctx.save();
    ctx.clip();
    ctx.fillStyle = rgrad(s, -12, -14, 4, R, [
      [0, "rgb(230,230,245)"],
      [1, "rgb(60,60,80)"],
    ]);
    ctx.fillRect(-R, -R, R * 2, R * 2);
    // Зеркальные квадратики
    const rows = 8;
    for (let row = 0; row < rows; row++) {
      const lat = -Math.PI / 2 + ((row + 0.5) / rows) * Math.PI;
      const ry = Math.sin(lat) * R;
      const rr = Math.cos(lat) * R;
      const cols = Math.max(4, Math.round(16 * Math.cos(lat)));
      for (let col = 0; col < cols; col++) {
        const lon = (col / cols) * TAU + t * 0.9;
        if (Math.cos(lon) <= 0) continue;
        const x = Math.sin(lon) * rr;
        const glint = Math.max(0, Math.sin(lon * 3 + row + t * 4)) ** 6;
        s.alpha(0.5 + glint * 0.5);
        ctx.fillStyle = glint > 0.5 ? "rgb(255,255,255)" : `rgb(${150 + row * 10},${150 + col * 4},200)`;
        const w = 5.2 * Math.cos(lon);
        ctx.fillRect(x - w / 2, ry - 2.6, w, 5.2);
      }
    }
    ctx.restore();
    const ball = new Path2D();
    ball.arc(0, 0, R, 0, TAU);
    neon(s, ball, { rgb: "230,210,255", width: 1.6, glow: 14, core: 0.3 });
    ctx.restore();
    const twinkle = (t * 1.5) % 1;
    sparkle(s, -16, y - 18, 14 * Math.sin(twinkle * Math.PI), 1);
  },
};

// ---------- Дом ----------

const HOUSE = "M -60 70 V -6 L 0 -58 L 60 -6 V 70 Z";
const CHIMNEY = "M 28 -34 V -62 H 42 V -22";
const DOOR = "M -12 70 V 30 Q -12 24 -6 24 H 6 Q 12 24 12 30 V 70";

const house: SceneDef = {
  id: "house",
  glow: "#ffd28a",
  dur: 3.2,
  draw(s) {
    const { ctx, t } = s;
    const draw = ease.outCubic(seg(t, 0, 0.9));
    neon(s, HOUSE, { rgb: "255,220,170", width: 2.4, glow: 12, fill: "rgba(40,28,24,0.92)", draw });
    neon(s, CHIMNEY, { rgb: "255,220,170", width: 2.2, glow: 10, draw });
    neon(s, DOOR, { rgb: "255,220,170", width: 2, glow: 8, draw });
    for (const [x, y, at] of [
      [-34, 6, 0.8],
      [34, 6, 1.1],
      [0, -22, 1.4],
    ] as const) {
      const on = ease.outCubic(seg(t, at, at + 0.3));
      const window = new Path2D();
      window.roundRect(x - 11, y - 10, 22, 20, 2);
      neon(s, window, { rgb: "255,220,150", width: 1.6, glow: 6 + on * 10, fill: rgba("255,200,110", 0.15 + on * 0.8), draw });
      line(s, [x, y - 10, x, y + 10, x, y, x - 11, y, x + 11, y], "120,80,40", 1, 0, on * 0.8);
      light(s, x, y, 40 * on, "255,190,100", on * 0.6);
    }
    if (emitting(s) && t > 0.8) {
      for (let i = rate(s, 6); i > 0; i--) {
        s.particles.add({ kind: Kind.Smoke, x: 35, y: -64, vx: s.range(-6, 6), vy: -s.range(20, 34), wob: 14, wf: 0.6, life: 2.4, r: 4, r2: 20, rgb: "210,210,220", a: 0.3 });
      }
    }
  },
};

// ---------- Ключ и замок ----------

const LOCK_SHACKLE = "M -24 -14 V -40 C -24 -62 24 -62 24 -40 V -14";
const KEY = "M 0 0 m -14 0 a 14 14 0 1 0 28 0 a 14 14 0 1 0 -28 0 M 14 0 H 70 M 54 0 V 10 M 64 0 V 8";

const lock: SceneDef = {
  id: "lock",
  glow: "#ffe08a",
  dur: 3,
  draw(s) {
    const { ctx, t } = s;
    const insert = ease.outCubic(seg(t, 0.2, 0.8));
    const turn = ease.inOutCubic(seg(t, 0.9, 1.2));
    const open = ease.outBack(seg(t, 1.25, 1.55), 2.2);
    if (t >= 1.25 && !s.state.click) {
      s.state.click = true;
      s.impact(0.2);
      s.particles.burst(14, 0, -30, { kind: Kind.Dot, speed: [50, 140], lifeRange: [0.4, 0.8], r: 2, rgb: "255,230,150", drag: 2 }, s.rnd);
    }
    ctx.save();
    ctx.translate(0, -open * 14);
    ctx.rotate(open * 0.0);
    neon(s, LOCK_SHACKLE, { rgb: "220,226,240", width: 7, glow: 10, core: 0.5 });
    ctx.restore();
    const body = new Path2D();
    body.roundRect(-40, -16, 80, 66, 10);
    neon(s, body, {
      rgb: "255,214,110",
      width: 2.4,
      glow: 12,
      fill: vgrad(s, -16, 50, [
        [0, "rgb(250,210,110)"],
        [1, "rgb(160,100,20)"],
      ]),
    });
    const hole = new Path2D();
    hole.arc(0, 10, 6, 0, TAU);
    hole.moveTo(-3, 12);
    hole.lineTo(-5, 30);
    hole.lineTo(5, 30);
    hole.lineTo(3, 12);
    ctx.fillStyle = "rgb(30,18,6)";
    ctx.fill(hole);
    // Ключ въезжает справа и поворачивается
    ctx.save();
    ctx.translate(lerp(160, 64, insert), 20);
    ctx.scale(-1, Math.max(0.15, Math.cos(turn * Math.PI * 0.5)));
    neon(s, KEY, { rgb: "230,236,250", width: 3, glow: 10, alpha: insert > 0 ? 1 : 0 });
    ctx.restore();
  },
};

export const luxuryScenes: SceneDef[] = [money, coin, diamond, crown, chain, clock, car, speed, plane, drink, pill, phone, photo, disco, house, lock];
