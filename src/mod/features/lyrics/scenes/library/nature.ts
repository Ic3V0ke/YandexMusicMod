// Стихии и небо: огонь, дождь, снег, гроза, море, солнце, луна, звёзды, облака, ветер, дым

import { Kind, TAU, clamp01, ease, lerp, pulse, rgba, seg, type SceneApi, type SceneDef } from "../engine";
import { boltPoints, cloud, emitting, hgrad, light, line, neon, portal, rate, rays, rgrad, sparkle, vgrad } from "../kit";


// ---------- Огонь ----------

const fire: SceneDef = {
  id: "fire",
  glow: "#ff9a3c",
  dur: 3,
  draw(s) {
    const grow = ease.outCubic(seg(s.t, 0, 0.6));
    const width = 58 * grow;
    if (emitting(s)) {
      for (let i = rate(s, 170); i > 0; i--) {
        const x = s.range(-width, width) * s.range(0.4, 1);
        const centre = 1 - Math.abs(x) / Math.max(1, width);
        const heat = s.rnd();
        s.particles.add({
          kind: Kind.Dot,
          x,
          y: 70 - s.range(0, 10),
          vx: -x * s.range(0.4, 1.2),
          vy: -s.range(120, 240) * (0.6 + centre * 0.7),
          wob: 26,
          wf: s.range(1, 2.2),
          rot: s.rnd() * TAU,
          life: s.range(0.55, 1.05) * (0.6 + centre * 0.5),
          r: s.range(12, 20) * (0.7 + centre * 0.5),
          r2: 2,
          rgb: heat > 0.75 ? "255,236,170" : heat > 0.35 ? "255,150,50" : "235,70,30",
          a: 0.5,
        });
      }
      for (let i = rate(s, 14); i > 0; i--) {
        s.particles.add({
          kind: Kind.Spark,
          x: s.range(-width, width) * 0.6,
          y: 50,
          vx: s.range(-30, 30),
          vy: -s.range(140, 260),
          wob: 60,
          wf: s.range(0.8, 1.6),
          drag: 0.6,
          life: s.range(1, 1.8),
          r: 1.3,
          rgb: "255,190,90",
        });
      }
    }
    const flicker = 0.85 + 0.15 * Math.sin(s.t * 19) * Math.sin(s.t * 7.3);
    light(s, 0, 50, 110 * grow * flicker, "255,120,40", 0.55 * (1 - s.leaving));
    light(s, 0, 66, 60 * grow, "255,220,150", 0.5 * (1 - s.leaving));
  },
};

// ---------- Дождь ----------

const CLOUD_PUFFS = [
  [-48, 0, 22],
  [-22, -14, 28],
  [8, -20, 32],
  [38, -8, 24],
  [56, 4, 16],
  [-60, 8, 14],
  [0, 4, 26],
  [30, 8, 20],
];

const rain: SceneDef = {
  id: "rain",
  glow: "#9cc8ff",
  dur: 3.2,
  setup(s) {
    s.state.splashes = [] as Array<{ x: number; t: number }>;
  },
  draw(s) {
    const { ctx, t } = s;
    const grow = ease.outCubic(seg(t, 0, 0.6));
    const ground = 92;
    // Капли по всей панели, тонко и полупрозрачно
    if (emitting(s)) {
      for (let i = rate(s, 70); i > 0; i--) {
        s.particles.add({
          kind: Kind.Spark,
          x: s.range(s.bounds.l, s.bounds.r + 120),
          y: s.bounds.t - 20,
          vx: -140,
          vy: s.range(820, 980),
          life: 1.4,
          r: 0.9,
          rgb: "170,200,255",
          a: 0.28,
        });
      }
      for (let i = rate(s, 36); i > 0; i--) {
        const x = s.range(-62, 62);
        s.particles.add({ kind: Kind.Spark, x, y: -36, vx: -60, vy: s.range(420, 520), life: (ground + 36) / 470, r: 1.3, rgb: "190,215,255", a: 0.85 });
        if (s.rnd() < 0.5) s.state.splashes.push({ x: x - 16, t: t + (ground + 36) / 470 });
      }
    }
    // Брызги на земле
    ctx.save();
    ctx.strokeStyle = "rgb(190,215,255)";
    ctx.lineWidth = 1;
    s.state.splashes = (s.state.splashes as Array<{ x: number; t: number }>).filter((splash) => t - splash.t < 0.5);
    for (const splash of s.state.splashes) {
      const k = (t - splash.t) / 0.5;
      if (k < 0) continue;
      s.alpha((1 - k) * 0.8);
      ctx.beginPath();
      ctx.ellipse(splash.x, ground, 3 + k * 14, 1 + k * 3, 0, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
    // Туча
    ctx.save();
    ctx.translate(Math.sin(t * 0.7) * 4, -52 + (1 - grow) * -30);
    cloud(s, 0, 0, grow, "70,82,110", 0.95, CLOUD_PUFFS);
    cloud(s, -4, -6, grow * 0.92, "120,135,170", 0.55, CLOUD_PUFFS);
    ctx.restore();
  },
};

// ---------- Снег и холод ----------

function snowflakePath(radius: number, k: number) {
  const p = new Path2D();
  for (let arm = 0; arm < 6; arm++) {
    const angle = (arm / 6) * TAU - Math.PI / 2;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const length = radius * k;
    p.moveTo(0, 0);
    p.lineTo(cos * length, sin * length);
    for (const [at, size] of [
      [0.38, 0.3],
      [0.64, 0.22],
      [0.85, 0.13],
    ] as const) {
      if (k < at) continue;
      const grow = clamp01((k - at) / 0.25);
      const bx = cos * radius * at;
      const by = sin * radius * at;
      for (const side of [-1, 1]) {
        const branch = angle + side * (Math.PI / 3);
        p.moveTo(bx, by);
        p.lineTo(bx + Math.cos(branch) * radius * size * grow, by + Math.sin(branch) * radius * size * grow);
      }
    }
  }
  // Шестиугольник в центре
  for (let i = 0; i <= 6; i++) {
    const angle = (i / 6) * TAU - Math.PI / 2;
    const r = radius * 0.16 * k;
    if (i === 0) p.moveTo(Math.cos(angle) * r, Math.sin(angle) * r);
    else p.lineTo(Math.cos(angle) * r, Math.sin(angle) * r);
  }
  return p;
}

const snow: SceneDef = {
  id: "snow",
  glow: "#bfe8ff",
  dur: 3.2,
  draw(s) {
    const { ctx, t } = s;
    const k = ease.outCubic(seg(t, 0.05, 1.1));
    if (emitting(s)) {
      for (let i = rate(s, 26); i > 0; i--) {
        s.particles.add({
          kind: Kind.Dot,
          x: s.range(s.bounds.l, s.bounds.r),
          y: s.bounds.t - 10,
          vx: s.range(-10, 10),
          vy: s.range(30, 60),
          wob: 24,
          wf: s.range(0.3, 0.7),
          rot: s.rnd() * TAU,
          life: s.range(4, 6),
          r: s.range(1.2, 2.6),
          rgb: "235,245,255",
          a: 0.7,
        });
      }
    }
    ctx.save();
    ctx.rotate(t * 0.25 + (1 - k) * -1.2);
    const flake = snowflakePath(78, k);
    neon(s, flake, { rgb: "170,225,255", width: 3, glow: 14, core: 0.8 });
    ctx.restore();
    light(s, 0, 0, 60 * k, "160,220,255", 0.35);
    // Иней искрится на кончиках
    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * TAU - Math.PI / 2 + t * 0.25;
      const twinkle = Math.max(0, Math.sin(t * 3 + i * 1.7));
      sparkle(s, Math.cos(angle) * 78 * k, Math.sin(angle) * 78 * k, 9 * twinkle * k, twinkle);
    }
  },
};

// ---------- Гроза ----------

const storm: SceneDef = {
  id: "storm",
  glow: "#c8c8ff",
  dur: 2.8,
  fixed: true,
  setup(s) {
    s.state.strikes = [0.3, 1.25];
    if (s.power > 1.2) s.state.strikes.push(2);
    s.state.bolts = [] as Array<{ t: number; main: number[]; branches: number[][] }>;
  },
  draw(s) {
    const { ctx, t } = s;
    const strikes: number[] = [...s.state.strikes, ...s.hits];
    while (s.state.bolts.length < strikes.length && t >= strikes[s.state.bolts.length]!) {
      const x0 = s.range(-30, 30);
      const main = boltPoints(x0, -150, x0 + s.range(-40, 40), 100, s.rnd, 0.28, 6);
      const branches: number[][] = [];
      for (let i = 0; i < 3; i++) {
        const at = 2 * Math.floor(s.range(0.2, 0.7) * (main.length / 2));
        const bx = main[at]!;
        const by = main[at + 1]!;
        branches.push(boltPoints(bx, by, bx + s.range(-70, 70), by + s.range(40, 90), s.rnd, 0.3, 4));
      }
      s.state.bolts.push({ t: strikes[s.state.bolts.length]!, main, branches });
      s.flash("210,215,255", 0.75, 340, x0, -20);
      s.impact(0.7);
    }
    // Тёмные тучи сверху
    const gloom = ease.outCubic(seg(t, 0, 0.4));
    cloud(s, 0, -140, 1.4, "40,40,60", 0.8 * gloom, CLOUD_PUFFS);
    for (const bolt of s.state.bolts as Array<{ t: number; main: number[]; branches: number[][] }>) {
      const age = t - bolt.t;
      if (age > 0.45) continue;
      // Молния мерцает два раза
      const flicker = age < 0.06 ? 1 : age < 0.1 ? 0.3 : age < 0.18 ? 0.9 : Math.max(0, 1 - (age - 0.18) / 0.27);
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      line(s, bolt.main, "170,170,255", 6, 24, flicker * 0.6);
      line(s, bolt.main, "235,235,255", 2.4, 10, flicker);
      for (const branch of bolt.branches) line(s, branch, "200,200,255", 1.4, 8, flicker * 0.8);
      ctx.restore();
    }
  },
};

// ---------- Море ----------

const ocean: SceneDef = {
  id: "ocean",
  glow: "#6fd3ff",
  dur: 3.4,
  draw(s) {
    const { ctx, t } = s;
    const open = ease.outBack(seg(t, 0, 0.7), 1.2);
    portal(s, 88, open, "120,210,255", () => {
      ctx.fillStyle = vgrad(s, -90, 90, [
        [0, "rgb(10,18,48)"],
        [0.5, "rgb(40,60,120)"],
        [0.52, "rgb(10,40,80)"],
        [1, "rgb(4,14,34)"],
      ]);
      ctx.fillRect(-90, -90, 180, 180);
      // Луна и дорожка
      light(s, 26, -38, 46, "255,240,200", 0.7);
      ctx.fillStyle = "rgb(255,246,220)";
      ctx.beginPath();
      ctx.arc(26, -38, 12, 0, TAU);
      ctx.fill();
      for (let i = 0; i < 14; i++) {
        const y = 6 + i * 6;
        const glint = Math.max(0, Math.sin(t * 4 + i * 1.9));
        s.alpha(glint * 0.8);
        ctx.fillStyle = "rgb(255,240,200)";
        ctx.fillRect(26 - (6 + i * 1.6) / 2 + Math.sin(t * 2 + i) * 4, y, 6 + i * 1.6, 1.4);
      }
      s.alpha(1);
      // Волны: несколько слоёв с разной скоростью
      const layers = [
        { y: 14, amp: 4, speed: 0.8, rgb: "30,90,150", alpha: 0.9 },
        { y: 32, amp: 6, speed: 1.2, rgb: "20,70,130", alpha: 0.92 },
        { y: 52, amp: 8, speed: 1.6, rgb: "12,50,100", alpha: 0.95 },
        { y: 72, amp: 10, speed: 2.1, rgb: "6,30,70", alpha: 1 },
      ];
      for (const layer of layers) {
        const p = new Path2D();
        p.moveTo(-92, 92);
        for (let x = -92; x <= 92; x += 4) {
          const y = layer.y + Math.sin(x * 0.06 + t * layer.speed * 2) * layer.amp + Math.sin(x * 0.13 - t * layer.speed * 1.3) * layer.amp * 0.4;
          p.lineTo(x, y);
        }
        p.lineTo(92, 92);
        p.closePath();
        s.alpha(layer.alpha);
        ctx.fillStyle = `rgb(${layer.rgb})`;
        ctx.fill(p);
        ctx.save();
        ctx.strokeStyle = "rgba(190,240,255,0.7)";
        ctx.lineWidth = 1.2;
        s.glow("rgb(140,220,255)", 6);
        ctx.stroke(p);
        ctx.restore();
      }
    });
  },
};

// ---------- Солнце ----------

const sun: SceneDef = {
  id: "sun",
  glow: "#ffd66b",
  dur: 3.2,
  draw(s) {
    const { ctx, t } = s;
    const sunset = s.variant === "sunset";
    const rise = ease.outCubic(seg(t, 0, 1.2));
    const y = sunset ? lerp(-10, 20, ease.inOutSine(seg(t, 0.4, s.dur + 0.6))) : lerp(50, -6, rise);
    const core = sunset ? "255,150,80" : "255,220,120";
    const outer = sunset ? "255,80,60" : "255,170,60";

    light(s, 0, y, 150, outer, 0.45);
    rays(s, 0, y, 18, 150, 9, t * 0.18, sunset ? "255,140,90" : "255,214,130", 0.32);
    rays(s, 0, y, 12, 110, 6, -t * 0.12 + 0.3, "255,240,200", 0.2);
    ctx.save();
    ctx.fillStyle = rgrad(s, 0, y, 0, 44, [
      [0, "rgb(255,255,240)"],
      [0.55, `rgb(${core})`],
      [1, `rgba(${outer},0.9)`],
    ]);
    s.glow(`rgb(${outer})`, 30);
    ctx.beginPath();
    ctx.arc(0, y, 42, 0, TAU);
    ctx.fill();
    ctx.restore();
    // Горизонт: солнце уходит за линию, линия гаснет к краям
    const horizon = 40;
    ctx.save();
    ctx.globalCompositeOperation = "destination-out";
    s.alpha(1);
    ctx.fillStyle = vgrad(s, horizon, horizon + 50, [
      [0, "rgba(0,0,0,1)"],
      [1, "rgba(0,0,0,0)"],
    ]);
    ctx.beginPath();
    ctx.ellipse(0, horizon + 25, 70, 25, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
    ctx.save();
    s.alpha(0.9);
    ctx.fillStyle = hgrad(s, -150, 150, [
      [0, "rgba(255,220,160,0)"],
      [0.5, sunset ? "rgba(255,160,110,1)" : "rgba(255,226,160,1)"],
      [1, "rgba(255,220,160,0)"],
    ]);
    s.glow(sunset ? "rgb(255,120,80)" : "rgb(255,200,120)", 10);
    ctx.fillRect(-150, horizon - 0.9, 300, 1.8);
    ctx.restore();
    // Горизонтальный блик
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    s.alpha(0.5);
    ctx.fillStyle = hgrad(s, -150, 150, [
      [0, "rgba(255,220,160,0)"],
      [0.5, "rgba(255,240,210,0.9)"],
      [1, "rgba(255,220,160,0)"],
    ]);
    ctx.fillRect(-150, y - 1.2, 300, 2.4);
    ctx.restore();
  },
};

// ---------- Луна и ночь ----------

const moon: SceneDef = {
  id: "moon",
  glow: "#fff1c9",
  dur: 3.4,
  setup(s) {
    s.state.stars = Array.from({ length: 16 }, () => ({
      x: s.range(-120, 120),
      y: s.range(-100, 100),
      size: s.range(2, 5),
      phase: s.range(0, TAU),
    }));
  },
  draw(s) {
    const { ctx, t } = s;
    const rise = ease.outCubic(seg(t, 0, 1));
    for (const star of s.state.stars as Array<{ x: number; y: number; size: number; phase: number }>) {
      if (Math.hypot(star.x, star.y) < 70) continue;
      const twinkle = 0.4 + 0.6 * Math.max(0, Math.sin(t * 2.4 + star.phase));
      sparkle(s, star.x, star.y, star.size * twinkle, twinkle * rise);
    }
    ctx.save();
    ctx.translate(0, lerp(30, 0, rise));
    ctx.rotate(lerp(-0.5, -0.2, rise));
    light(s, 0, 0, 120, "255,236,190", 0.35);
    // Серп: круг минус смещённый круг
    const clip = new Path2D();
    clip.rect(-200, -200, 400, 400);
    clip.arc(24, -10, 52, 0, TAU);
    ctx.save();
    ctx.clip(clip, "evenodd");
    const disk = new Path2D();
    disk.arc(0, 0, 60, 0, TAU);
    neon(s, disk, {
      rgb: "255,240,200",
      width: 2.4,
      glow: 18,
      fill: rgrad(s, -20, 0, 4, 64, [
        [0, "rgb(255,252,236)"],
        [1, "rgb(214,196,150)"],
      ]),
    });
    // Кратеры
    s.alpha(0.25);
    ctx.fillStyle = "rgb(150,130,100)";
    for (const [x, y, r] of [
      [-34, -14, 7],
      [-26, 22, 5],
      [-44, 10, 4],
      [-12, 40, 6],
    ]) {
      ctx.beginPath();
      ctx.arc(x!, y!, r!, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
    ctx.restore();
    // Облачко проплывает перед луной
    const drift = seg(t, 0.6, s.dur + 0.8);
    cloud(s, lerp(120, -140, drift), 30, 0.7, "180,180,210", 0.35, CLOUD_PUFFS);
  },
};

// ---------- Звёзды ----------

const stars: SceneDef = {
  id: "stars",
  glow: "#fff4c2",
  dur: 3.2,
  setup(s) {
    s.state.small = Array.from({ length: 22 }, () => ({
      x: s.range(-130, 130),
      y: s.range(-110, 110),
      size: s.range(3, 8),
      phase: s.range(0, TAU),
      delay: s.range(0.1, 1),
    }));
  },
  draw(s) {
    const { t } = s;
    const burst = ease.outBack(seg(t, 0.05, 0.6), 2);
    const spin = t * 0.5;
    light(s, 0, 0, 110 * burst, "255,230,160", 0.4);
    sparkle(s, 0, 0, 62 * burst, 1, "255,248,225", spin * 0.3);
    sparkle(s, 0, 0, 34 * burst, 0.8, "255,255,255", Math.PI / 4 + spin * 0.3);
    for (const star of s.state.small as Array<{ x: number; y: number; size: number; phase: number; delay: number }>) {
      const on = ease.outCubic(seg(t, star.delay, star.delay + 0.4));
      const twinkle = 0.35 + 0.65 * Math.max(0, Math.sin(t * 3 + star.phase));
      sparkle(s, star.x, star.y, star.size * on * twinkle, on * twinkle, "255,240,200");
    }
    // Звёздная пыль
    if (emitting(s)) {
      for (let i = rate(s, 30); i > 0; i--) {
        const angle = s.rnd() * TAU;
        s.particles.add({
          kind: Kind.Dot,
          x: Math.cos(angle) * 20,
          y: Math.sin(angle) * 20,
          vx: Math.cos(angle) * s.range(20, 70),
          vy: Math.sin(angle) * s.range(20, 70) + 10,
          drag: 0.5,
          life: s.range(1.2, 2.2),
          r: s.range(0.8, 1.8),
          rgb: "255,225,150",
        });
      }
    }
    // Падающая звезда
    const shoot = seg(t, 0.9, 1.6);
    if (shoot > 0 && shoot < 1) {
      const x = lerp(140, -240, ease.inOutSine(shoot));
      const y = lerp(-120, -30, ease.inOutSine(shoot));
      line(s, [x, y, x + 70, y - 18], "255,245,220", 1.6, 8, Math.sin(shoot * Math.PI));
      sparkle(s, x, y, 7, Math.sin(shoot * Math.PI));
    }
  },
};

// ---------- Облака и небо ----------

const sky: SceneDef = {
  id: "sky",
  glow: "#cfe6ff",
  dur: 3.4,
  draw(s) {
    const { t } = s;
    const k = ease.outCubic(seg(t, 0, 0.9));
    rays(s, -40, s.bounds.t - 30, 9, 300, 18, Math.sin(t * 0.4) * 0.05, "255,246,220", 0.18 * k, 0.6, 2.2);
    cloud(s, -50 + t * 6, -10, 1.1 * k, "200,215,240", 0.5, CLOUD_PUFFS);
    cloud(s, 60 + t * 10, 40, 0.8 * k, "220,230,250", 0.45, CLOUD_PUFFS);
    cloud(s, 10 + t * 4, -60, 0.6 * k, "235,240,255", 0.4, CLOUD_PUFFS);
  },
};

// ---------- Ветер ----------

const wind: SceneDef = {
  id: "wind",
  glow: "#c8fff0",
  dur: 3,
  setup(s) {
    s.state.gusts = Array.from({ length: 6 }, (_, index) => ({
      y: -70 + index * 28 + s.range(-8, 8),
      delay: index * 0.12 + s.range(0, 0.2),
      amp: s.range(8, 18),
      curl: s.rnd() < 0.5,
    }));
  },
  draw(s) {
    const { ctx, t } = s;
    for (const gust of s.state.gusts as Array<{ y: number; delay: number; amp: number; curl: boolean }>) {
      const k = seg(t, gust.delay, gust.delay + 1.4);
      if (k <= 0 || k >= 1) continue;
      const head = ease.outCubic(k);
      const tail = ease.inCubic(k);
      const points: number[] = [];
      for (let i = 0; i <= 40; i++) {
        const u = lerp(tail, head, i / 40);
        const x = lerp(160, -200, u);
        let y = gust.y + Math.sin(u * 9 + gust.delay * 5) * gust.amp;
        let px = x;
        // Завиток в конце порыва
        if (gust.curl && u > 0.7) {
          const c = (u - 0.7) / 0.3;
          px = x + Math.sin(c * TAU) * 22 * c;
          y = y - (1 - Math.cos(c * TAU)) * 14 * c;
        }
        points.push(px, y);
      }
      ctx.save();
      line(s, points, "210,255,240", 2, 10, Math.sin(k * Math.PI) * 0.9);
      ctx.restore();
    }
    // Листья
    if (emitting(s) && s.rnd() < 0.08 * s.power) {
      s.particles.add({ kind: Kind.Shard, x: 160, y: s.range(-80, 80), vx: -s.range(180, 260), vy: s.range(-20, 20), wob: 40, wf: 1.2, vr: s.range(4, 8), life: 2, w: 9, h: 4, rgb: "150,230,140" });
    }
  },
};

// ---------- Дым и туман ----------

const CIGARETTE = { x0: -70, x1: 34, y: 46 };

const smoke: SceneDef = {
  id: "smoke",
  glow: "#d9d9e6",
  dur: 3.4,
  draw(s) {
    const { ctx, t } = s;
    const fog = s.variant === "fog";
    if (fog) {
      if (emitting(s)) {
        for (let i = rate(s, 10); i > 0; i--) {
          s.particles.add({
            kind: Kind.Smoke,
            x: s.bounds.r + 40,
            y: s.range(-140, 140),
            vx: -s.range(60, 110),
            vy: s.range(-6, 6),
            life: 5,
            r: 40,
            r2: 90,
            rgb: "200,205,220",
            a: 0.22,
          });
        }
      }
      return;
    }

    const show = ease.outCubic(seg(t, 0, 0.5));
    ctx.save();
    ctx.translate(0, (1 - show) * 30);
    ctx.rotate(-0.14);
    ctx.scale(1.25, 1.25);
    const { x0, x1, y } = CIGARETTE;
    const paper = new Path2D();
    paper.roundRect(x0 + 28, y - 7, x1 - x0 - 28, 14, 3);
    const filter = new Path2D();
    filter.roundRect(x0, y - 7, 30, 14, 3);
    neon(s, filter, { rgb: "240,190,120", width: 1.4, glow: 4, fill: "rgba(196,130,60,0.95)", core: 0.2 });
    neon(s, paper, { rgb: "245,245,250", width: 1.4, glow: 6, fill: "rgba(232,232,236,0.95)", core: 0.3 });
    const ember = 0.75 + 0.25 * Math.sin(t * 5) * Math.sin(t * 2.3);
    light(s, x1, y, 22 * ember, "255,110,40", 0.9);
    light(s, x1, y, 7, "255,230,160", ember);
    ctx.restore();

    if (emitting(s)) {
      // Кончик сигареты после поворота
      const tipX = 1.25 * (x1 * Math.cos(-0.14) - y * Math.sin(-0.14));
      const tipY = 1.25 * (x1 * Math.sin(-0.14) + y * Math.cos(-0.14)) + (1 - show) * 30;
      for (let i = rate(s, 26); i > 0; i--) {
        s.particles.add({
          kind: Kind.Smoke,
          x: tipX + s.range(-2, 2),
          y: tipY - 4,
          vx: s.range(-8, 8),
          vy: -s.range(36, 60),
          wob: 22,
          wf: s.range(0.5, 0.9),
          rot: t * 2,
          life: s.range(2.2, 3.2),
          r: 3,
          r2: s.range(30, 48),
          rgb: "225,225,238",
          a: 0.34,
        });
      }
    }
  },
};

export const natureScenes: SceneDef[] = [fire, rain, snow, storm, ocean, sun, moon, stars, sky, wind, smoke];
export { CLOUD_PUFFS };
