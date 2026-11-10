// Времена года и пейзажи: иней, листопад, сакура, пальма на закате, радуга, комета, горы

import { Kind, TAU, ease, lerp, seg, type SceneDef } from "../engine";
import { cloud, emitting, hitPulse, light, line, neon, portal, rate, sparkle, vgrad } from "../kit";

// ---------- Иней: снежинка-кристалл и морозные узоры по углам ----------

function snowArm() {
  const f = (n: number) => n.toFixed(1);
  let d = "M0,0 L0,-74 ";
  for (const [at, len] of [
    [24, 20],
    [42, 16],
    [58, 10],
  ] as const) {
    for (const side of [-1, 1]) {
      const a = -Math.PI / 2 + (side * Math.PI) / 3;
      d += `M0,${-at} L${f(Math.cos(a) * len)},${f(-at + Math.sin(a) * len)} `;
    }
  }
  return d + "M-6,-14 L0,-18 L6,-14";
}
const SNOW_ARM = snowArm();

type Twig = [number, number, number, number, number];

function fern(out: Twig[], x: number, y: number, a: number, len: number, depth: number, t0: number, rnd: () => number) {
  if (depth < 0) return;
  const x1 = x + Math.cos(a) * len;
  const y1 = y + Math.sin(a) * len;
  out.push([x, y, x1, y1, t0]);
  const t1 = t0 + 0.11;
  fern(out, x1, y1, a + (rnd() - 0.5) * 0.35, len * 0.8, depth - 1, t1, rnd);
  fern(out, x1, y1, a + 0.85 + rnd() * 0.35, len * 0.5, depth - 2, t1, rnd);
  fern(out, x1, y1, a - 0.85 - rnd() * 0.35, len * 0.5, depth - 2, t1, rnd);
}

const frost: SceneDef = {
  id: "frost",
  glow: "#a8e4ff",
  dur: 3.2,
  setup(s) {
    const { l, r, t, b } = s.bounds;
    const twigs: Twig[] = [];
    const corners: Array<[number, number, number]> = [
      [Math.max(l, -190), Math.max(t, -130), Math.PI / 4],
      [Math.min(r, 190), Math.max(t, -130), (Math.PI * 3) / 4],
      [Math.max(l, -190), Math.min(b, 130), -Math.PI / 4],
      [Math.min(r, 190), Math.min(b, 130), (-Math.PI * 3) / 4],
    ];
    for (const [x, y, a] of corners) fern(twigs, x, y, a + s.range(-0.2, 0.2), 30, 6, s.range(0, 0.15), s.rnd);
    s.state.twigs = twigs;
  },
  draw(s) {
    const { ctx, t } = s;
    // Узоры по углам
    const grown = new Path2D();
    for (const [x0, y0, x1, y1, t0] of s.state.twigs as Twig[]) {
      const k = ease.outCubic(seg(t, t0, t0 + 0.14));
      if (k <= 0) continue;
      grown.moveTo(x0, y0);
      grown.lineTo(lerp(x0, x1, k), lerp(y0, y1, k));
    }
    neon(s, grown, { rgb: "170,225,255", width: 1.1, glow: 6, core: 0.55, alpha: 0.85 });

    // Снежинка в центре
    const grow = ease.inOutSine(seg(t, 0.1, 1.2));
    const spin = t * 0.25 + (1 - grow) * 0.8;
    const pulse = hitPulse(s);
    light(s, 0, 0, 90 + pulse * 30, "150,210,255", 0.35 * seg(t, 0, 0.5));
    ctx.save();
    ctx.rotate(spin);
    ctx.scale(1 + pulse * 0.05, 1 + pulse * 0.05);
    for (let i = 0; i < 6; i++) {
      ctx.save();
      ctx.rotate((i / 6) * TAU);
      neon(s, SNOW_ARM, { rgb: "190,235,255", width: 2.4, glow: 12, core: 0.75, draw: grow });
      ctx.restore();
    }
    ctx.restore();
    const shine = Math.sin(seg(t, 1.2, 1.8) * Math.PI);
    sparkle(s, 0, -74, 14, shine, "255,255,255", t);
    sparkle(s, 64, 37, 10, Math.sin(seg(t, 1.45, 2) * Math.PI), "255,255,255", t);

    if (emitting(s)) {
      const n = rate(s, 10);
      for (let i = 0; i < n; i++) {
        s.particles.add({ kind: Kind.Dot, x: s.range(-150, 150), y: s.range(-100, 100), vx: s.range(-6, 6), vy: s.range(-6, 6), life: s.range(0.6, 1.2), r: s.range(0.8, 1.6), r2: 0.2, rgb: "220,240,255" });
      }
    }
  },
};

// ---------- Листопад ----------

const MAPLE = "M0,-15 L3,-8 L8,-11 L7,-4 L14,-5 L10,1 L13,4 L5,5 L6,10 L0,7 L-6,10 L-5,5 L-13,4 L-10,1 L-14,-5 L-7,-4 L-8,-11 L-3,-8 Z";
const LEAF_COLORS = ["255,140,40", "230,70,40", "255,200,60", "200,90,30", "255,110,60"];
type Leaf = { x: number; y: number; vx: number; vy: number; rot: number; vr: number; ph: number; size: number; delay: number; rgb: string };

const leaves: SceneDef = {
  id: "leaves",
  glow: "#ff9a3c",
  dur: 3.4,
  setup(s) {
    s.state.leaves = Array.from({ length: 22 }, (_, i) => ({
      x: s.range(-200, 140),
      y: s.range(-160, -100),
      vx: s.range(18, 45),
      vy: s.range(38, 70),
      rot: s.range(0, TAU),
      vr: s.range(-2.5, 2.5),
      ph: s.range(0, TAU),
      size: s.range(0.7, 1.3),
      delay: s.range(0, 1.4),
      rgb: LEAF_COLORS[i % LEAF_COLORS.length]!,
    })) satisfies Leaf[];
  },
  draw(s) {
    const { ctx, t } = s;
    const gust = 1 + hitPulse(s) * 2;
    light(s, 0, 20, 140, "255,140,50", 0.22 * seg(t, 0, 0.6));
    for (const leaf of s.state.leaves as Leaf[]) {
      const age = t - leaf.delay;
      if (age <= 0) continue;
      const x = leaf.x + leaf.vx * age * gust + Math.sin(age * 2 + leaf.ph) * 20;
      const y = leaf.y + leaf.vy * age;
      if (y > 140) continue;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(leaf.rot + leaf.vr * age + Math.sin(age * 2 + leaf.ph) * 0.5);
      ctx.scale(leaf.size * Math.cos(age * 2.6 + leaf.ph), leaf.size);
      s.alpha(0.95);
      ctx.fillStyle = `rgb(${leaf.rgb})`;
      ctx.fill(new Path2D(MAPLE));
      ctx.strokeStyle = "rgba(90,30,10,0.55)";
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(0, 16);
      ctx.lineTo(0, -10);
      ctx.moveTo(0, 2);
      ctx.lineTo(-8, -4);
      ctx.moveTo(0, 2);
      ctx.lineTo(8, -4);
      ctx.stroke();
      ctx.restore();
    }
    // Порывы ветра
    for (let i = 0; i < 3; i++) {
      const k = seg((t + i * 0.7) % 2.1, 0, 1.2);
      if (k <= 0 || k >= 1) continue;
      const y = -40 + i * 40;
      const x0 = lerp(-180, 120, ease.inOutSine(k));
      const len = 70 * Math.sin(k * Math.PI);
      line(s, [x0, y, x0 + len * 0.5, y - 4, x0 + len, y], "255,230,200", 1, 4, 0.35 * Math.sin(k * Math.PI));
    }
  },
};

// ---------- Сакура: ветка расцветает, лепестки летят ----------

const BRANCH = "M-180,-74 C-130,-68 -90,-60 -46,-62 C-12,-64 22,-56 56,-38";
const TWIGS = ["M-92,-61 C-80,-78 -66,-90 -46,-98", "M-26,-62 C-14,-50 -4,-40 4,-26", "M20,-55 C30,-70 40,-78 52,-82"];
const BLOSSOMS = [
  [-150, -72], [-118, -68], [-84, -78], [-58, -90], [-44, -98], [-30, -62],
  [0, -60], [4, -26], [-8, -40], [30, -50], [56, -38], [40, -76], [52, -82], [-70, -60],
];
type Petal = { x: number; y: number; vx: number; vy: number; rot: number; ph: number; delay: number; pink: boolean };

const petals: SceneDef = {
  id: "petals",
  glow: "#ffb6d5",
  dur: 3.4,
  setup(s) {
    s.state.petals = Array.from({ length: 34 }, () => ({
      x: s.range(-160, 60),
      y: s.range(-90, -40),
      vx: s.range(20, 55),
      vy: s.range(22, 45),
      rot: s.range(0, TAU),
      ph: s.range(0, TAU),
      delay: s.range(0.4, 2.2),
      pink: s.rnd() < 0.6,
    })) satisfies Petal[];
  },
  draw(s) {
    const { ctx, t } = s;
    const grow = ease.outCubic(seg(t, 0, 0.5));
    light(s, -40, -60, 140, "255,150,200", 0.28 * grow);
    neon(s, BRANCH, { rgb: "120,70,80", width: 5, glow: 4, core: 0, draw: grow });
    for (const twig of TWIGS) neon(s, twig, { rgb: "120,70,80", width: 2.6, glow: 3, core: 0, draw: ease.outCubic(seg(t, 0.25, 0.7)) });

    BLOSSOMS.forEach(([bx, by], i) => {
      const k = ease.outBack(seg(t, 0.4 + i * 0.05, 0.75 + i * 0.05), 2);
      if (k <= 0) return;
      ctx.save();
      ctx.translate(bx!, by!);
      ctx.rotate(i * 1.3 + Math.sin(t * 1.5 + i) * 0.08);
      ctx.scale(k * 1.15, k * 1.15);
      s.alpha(1);
      for (let p = 0; p < 5; p++) {
        ctx.rotate(TAU / 5);
        ctx.fillStyle = p % 2 ? "rgb(255,196,222)" : "rgb(255,214,232)";
        ctx.beginPath();
        ctx.ellipse(0, -5.5, 3.8, 5.5, 0, 0, TAU);
        ctx.fill();
      }
      ctx.fillStyle = "rgb(255,120,170)";
      ctx.beginPath();
      ctx.arc(0, 0, 2.2, 0, TAU);
      ctx.fill();
      ctx.restore();
      light(s, bx!, by!, 3, "255,240,180", k);
    });

    for (const petal of s.state.petals as Petal[]) {
      const age = t - petal.delay;
      if (age <= 0) continue;
      const x = petal.x + petal.vx * age + Math.sin(age * 2.2 + petal.ph) * 14;
      const y = petal.y + petal.vy * age;
      if (y > 140) continue;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(petal.rot + age * 1.6);
      ctx.scale(Math.cos(age * 3 + petal.ph), 1);
      s.alpha(Math.min(1, age * 4) * 0.95);
      ctx.fillStyle = petal.pink ? "rgb(255,180,210)" : "rgb(255,224,236)";
      ctx.beginPath();
      ctx.moveTo(0, -5);
      ctx.bezierCurveTo(4.5, -5, 5, 1, 0, 5.5);
      ctx.bezierCurveTo(-5, 1, -4.5, -5, 0, -5);
      ctx.fill();
      ctx.restore();
    }
  },
};

// ---------- Пальма на закате в круглом окне ----------

const FRONDS: Array<[number, number]> = [
  [-0.15, 44], [-0.75, 40], [-1.5, 34], [-2.3, 40], [-2.95, 44], [0.45, 36], [2.65, 36],
];

const palm: SceneDef = {
  id: "palm",
  glow: "#ffa86a",
  dur: 3.2,
  draw(s) {
    const { ctx, t } = s;
    const open = ease.outBack(seg(t, 0, 0.5), 1.4);
    const horizon = 18;
    light(s, 0, 0, 130, "255,130,90", 0.3 * open);
    ctx.save();
    ctx.scale(1.15, 1.15);
    portal(s, 74, open, "255,180,120", () => {
      s.alpha(1);
      ctx.fillStyle = vgrad(s, -74, horizon, [
        [0, "rgb(60,30,110)"],
        [0.55, "rgb(240,90,120)"],
        [1, "rgb(255,196,120)"],
      ]);
      ctx.fillRect(-80, -80, 160, horizon + 80);
      const sunY = horizon - 6 + (1 - ease.outCubic(seg(t, 0.1, 1.2))) * 20;
      light(s, 16, sunY, 60, "255,200,120", 0.6);
      s.alpha(1);
      ctx.fillStyle = vgrad(s, sunY - 22, sunY + 22, [
        [0, "rgb(255,240,150)"],
        [1, "rgb(255,120,80)"],
      ]);
      ctx.beginPath();
      ctx.arc(16, sunY, 22, 0, TAU);
      ctx.fill();
      ctx.fillStyle = vgrad(s, horizon, 80, [
        [0, "rgb(70,40,100)"],
        [1, "rgb(20,12,40)"],
      ]);
      ctx.fillRect(-80, horizon, 160, 62);
      // Дорожка солнца на воде
      ctx.fillStyle = "rgba(255,200,130,0.85)";
      for (let i = 0; i < 9; i++) {
        const y = horizon + 3 + i * 5.5;
        const w = (22 - i * 2) * (0.8 + 0.2 * Math.sin(t * 4 + i * 1.7));
        ctx.fillRect(16 - w + Math.sin(t * 3 + i) * 2, y, w * 2, 1.6);
      }
      // Пальма
      ctx.strokeStyle = "rgb(22,10,30)";
      ctx.fillStyle = "rgb(22,10,30)";
      ctx.lineCap = "round";
      const topX = -30 + Math.sin(t * 1.4) * 1.5;
      const topY = -22;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(-58, 80);
      ctx.quadraticCurveTo(-52, 20, topX, topY);
      ctx.stroke();
      ctx.save();
      ctx.translate(topX, topY);
      for (const [a0, len] of FRONDS) {
        const a = a0 + Math.sin(t * 1.6 + a0 * 2) * 0.06;
        const tx = Math.cos(a) * len;
        const ty = Math.sin(a) * len + len * 0.35;
        const mx = Math.cos(a) * len * 0.5;
        const my = Math.sin(a) * len * 0.5 - len * 0.12;
        const nx = -Math.sin(a) * 6;
        const ny = Math.cos(a) * 6;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(mx + nx, my + ny, tx, ty);
        ctx.quadraticCurveTo(mx - nx, my - ny, 0, 0);
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(2, 4, 3, 0, TAU);
      ctx.arc(-3, 5, 3, 0, TAU);
      ctx.fill();
      ctx.restore();
      // Чайки
      ctx.lineWidth = 1.4;
      for (let i = 0; i < 2; i++) {
        const bx = lerp(-10, 60, (t * 0.18 + i * 0.3) % 1) + i * 8;
        const by = -40 + i * 10 + Math.sin(t * 2 + i) * 2;
        const flap = Math.sin(t * 8 + i * 2) * 2;
        ctx.beginPath();
        ctx.moveTo(bx - 5, by - flap);
        ctx.quadraticCurveTo(bx - 2, by - 2, bx, by);
        ctx.quadraticCurveTo(bx + 2, by - 2, bx + 5, by - flap);
        ctx.stroke();
      }
    });
    ctx.restore();
  },
};

// ---------- Радуга ----------

const RAINBOW = ["255,70,90", "255,150,60", "255,230,80", "90,230,120", "80,180,255", "150,110,255"];
const PUFFS = [
  [0, 0, 14], [15, -4, 12], [-15, -2, 11], [7, 7, 12], [-8, 7, 12], [26, 4, 9], [-26, 5, 9],
];

const rainbow: SceneDef = {
  id: "rainbow",
  glow: "#9fd8ff",
  dur: 3.2,
  draw(s) {
    const { t } = s;
    const cy = 64;
    const drawK = ease.inOutSine(seg(t, 0.05, 1.1));
    light(s, 0, -10, 140, "200,180,255", 0.2 * drawK);
    RAINBOW.forEach((rgb, i) => {
      const r = 112 - i * 7;
      neon(s, `M${-r},${cy} A${r},${r} 0 0 1 ${r},${cy}`, { rgb, width: 6.5, glow: 10, core: 0.3, alpha: 0.9, draw: drawK });
    });
    if (drawK > 0 && drawK < 1) {
      const a = Math.PI + drawK * Math.PI;
      sparkle(s, Math.cos(a) * 94, cy + Math.sin(a) * 94, 14, 1, "255,255,255", t * 3);
    }
    const puff = ease.outBack(seg(t, 0, 0.4), 1.6);
    cloud(s, -94, cy + 4, 1.1 * puff, "255,255,255", 0.9, PUFFS);
    cloud(s, 94, cy + 4, 1.1 * ease.outBack(seg(t, 0.9, 1.3), 1.6), "255,255,255", 0.9, PUFFS);
    if (drawK >= 1 && !s.state.done) {
      s.state.done = true;
      s.particles.burst(30, 94, cy - 10, { kind: Kind.Dot, speed: [40, 120], angle: -Math.PI / 2, spread: 1.2, drag: 2, lifeRange: [0.5, 0.9], r: 1.6, r2: 0.4, rgb: "255,240,200" }, s.rnd);
    }
  },
};

// ---------- Комета: падающая звезда, загадай желание ----------

type Star = [number, number, number, number];

const comet: SceneDef = {
  id: "comet",
  glow: "#9fd0ff",
  dur: 3,
  setup(s) {
    s.state.stars = Array.from({ length: 50 }, () => [s.range(-190, 190), s.range(-120, 120), s.range(0.6, 1.8), s.range(0, TAU)]) satisfies Star[];
  },
  draw(s) {
    const { ctx, t } = s;
    const sky = seg(t, 0, 0.5);
    for (const [x, y, r, ph] of s.state.stars as Star[]) {
      light(s, x, y, r * 2.4, "220,230,255", sky * (0.35 + 0.35 * Math.sin(t * 3 + ph)));
    }
    const k = ease.inOutSine(seg(t, 0.15, 2.1));
    const x0 = Math.max(s.bounds.l, -180) * 0.9;
    const y0 = -90;
    const x1 = Math.min(s.bounds.r, 160) * 0.7;
    const y1 = 36;
    const hx = lerp(x0, x1, k);
    const hy = lerp(y0, y1, k);
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    const ux = dx / len;
    const uy = dy / len;
    const tail = 130 * Math.min(1, k * 4) * (1 - seg(t, 2.1, 2.6));
    const alive = 1 - seg(t, 2.05, 2.4);

    if (tail > 1) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const tx = hx - ux * tail;
      const ty = hy - uy * tail;
      const gradient = ctx.createLinearGradient(hx, hy, tx, ty);
      gradient.addColorStop(0, "rgba(200,230,255,0.85)");
      gradient.addColorStop(0.3, "rgba(120,170,255,0.4)");
      gradient.addColorStop(1, "rgba(120,170,255,0)");
      s.alpha(1);
      ctx.fillStyle = gradient;
      const w = 7;
      ctx.beginPath();
      ctx.moveTo(hx - uy * w * 0.5, hy + ux * w * 0.5);
      ctx.lineTo(tx - uy * w * 1.6, ty + ux * w * 1.6);
      ctx.lineTo(tx + uy * w * 1.6, ty - ux * w * 1.6);
      ctx.lineTo(hx + uy * w * 0.5, hy - ux * w * 0.5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      line(s, [hx, hy, hx - ux * tail * 0.7, hy - uy * tail * 0.7], "230,245,255", 1.4, 6, 0.8 * alive);
    }
    if (alive > 0) {
      light(s, hx, hy, 34, "140,190,255", 0.6 * alive);
      light(s, hx, hy, 9, "255,255,255", alive);
      sparkle(s, hx, hy, 16 + hitPulse(s) * 10, alive, "255,255,255", t * 2);
      if (emitting(s)) {
        const n = rate(s, 50);
        for (let i = 0; i < n; i++) {
          s.particles.add({ kind: Kind.Dot, x: hx, y: hy, vx: -ux * s.range(20, 70) + s.range(-20, 20), vy: -uy * s.range(20, 70) + s.range(-20, 20), drag: 1.5, life: s.range(0.4, 0.9), r: s.range(0.8, 1.8), r2: 0.2, rgb: s.rnd() < 0.5 ? "190,220,255" : "255,225,170" });
        }
      }
    }
    // Желание сбылось: россыпь звёздочек в конце пути
    const wish = seg(t, 2.05, 2.6);
    if (wish > 0) {
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * TAU + 0.4;
        const d = 10 + wish * 26;
        sparkle(s, x1 + Math.cos(a) * d, y1 + Math.sin(a) * d, 9, Math.sin(wish * Math.PI), "255,240,200", a);
      }
    }
  },
};

// ---------- Горы: хребты слоями и луна ----------

const RIDGES = [
  {
    d: "M-190,40 L-120,-10 L-80,10 L-20,-72 L30,-20 L60,-36 L120,10 L190,-6 L190,130 L-190,130 Z",
    top: "rgb(86,92,150)",
    bottom: "rgb(40,40,80)",
    rim: "180,200,255",
  },
  {
    d: "M-190,50 L-140,20 L-100,40 L-60,5 L-10,45 L40,12 L90,40 L140,8 L190,30 L190,130 L-190,130 Z",
    top: "rgb(46,46,96)",
    bottom: "rgb(24,22,52)",
    rim: "140,150,230",
  },
  {
    d: "M-190,82 L-130,58 L-80,76 L-30,52 L20,80 L80,56 L130,78 L190,62 L190,130 L-190,130 Z",
    top: "rgb(22,20,46)",
    bottom: "rgb(10,8,22)",
    rim: "110,110,200",
  },
];
const SNOWCAPS = ["M-20,-72 L-35,-51 L-28,-54 L-22,-47 L-15,-55 L-7.5,-59 Z", "M60,-36 L52,-26 L57,-28 L62,-24 L66,-29 L69,-28 Z"];

const mountain: SceneDef = {
  id: "mountain",
  glow: "#a8b8ff",
  dur: 3.2,
  draw(s) {
    const { ctx, t } = s;
    const moonUp = ease.outCubic(seg(t, 0.2, 1.6));
    const mx = 70;
    const my = lerp(30, -66, moonUp);
    light(s, mx, my, 90, "200,210,255", 0.4 * moonUp);
    ctx.save();
    s.alpha(seg(t, 0.2, 0.6));
    ctx.fillStyle = "rgb(236,240,255)";
    ctx.beginPath();
    ctx.arc(mx, my, 20, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "rgba(180,190,220,0.6)";
    for (const [cx, cy, r] of [
      [-6, -5, 4],
      [7, 4, 5],
      [-3, 9, 2.5],
    ]) {
      ctx.beginPath();
      ctx.arc(mx + cx!, my + cy!, r!, 0, TAU);
      ctx.fill();
    }
    ctx.restore();

    RIDGES.forEach((ridge, i) => {
      const k = ease.outCubic(seg(t, i * 0.15, 0.6 + i * 0.15));
      if (k <= 0) return;
      ctx.save();
      ctx.translate(Math.sin(t * 0.4) * (i + 1) * 2, (1 - k) * (40 + i * 20));
      s.alpha(k);
      ctx.fillStyle = vgrad(s, -72, 130, [
        [0, ridge.top],
        [1, ridge.bottom],
      ]);
      ctx.fill(new Path2D(ridge.d));
      neon(s, ridge.d, { rgb: ridge.rim, width: 1.2, glow: 6, core: 0.2, alpha: k * (0.55 - i * 0.12) });
      if (i === 0) {
        ctx.fillStyle = "rgb(235,240,255)";
        s.alpha(k);
        for (const cap of SNOWCAPS) ctx.fill(new Path2D(cap));
      }
      ctx.restore();
      // Туман между хребтами
      if (i < 2) {
        ctx.save();
        ctx.translate(Math.sin(t * 0.6 + i) * 20, 40 + i * 30);
        ctx.scale(1, 0.18);
        light(s, 0, 0, 200, "170,170,230", 0.25 * k);
        ctx.restore();
      }
    });
    sparkle(s, -20, -72, 12, Math.sin(seg(t, 1, 1.5) * Math.PI), "255,255,255", t);
  },
};

export const seasonScenes: SceneDef[] = [frost, leaves, petals, palm, rainbow, comet, mountain];
