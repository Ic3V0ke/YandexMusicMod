// Дикое: кот, акула, паутина, конфеты, торнадо, вулкан, мыльные пузыри

import { Kind, TAU, clamp01, ease, lerp, seg, type SceneDef } from "../engine";
import { emitting, hitPulse, light, line, neon, rate, rgrad, roundRect, vgrad } from "../kit";

// ---------- Кот: силуэт с горящими глазами ----------

const CAT = "M-4,-58 L-18,-78 L-25,-50 C-31,-42 -31,-24 -20,-14 C-36,0 -42,40 -36,68 L36,68 C42,40 36,0 20,-14 C31,-24 31,-42 25,-50 L18,-78 L4,-58 C1,-59.5 -1,-59.5 -4,-58 Z";

const cat: SceneDef = {
  id: "cat",
  glow: "#c48cff",
  dur: 3.2,
  draw(s) {
    const { ctx, t } = s;
    const pop = ease.outBack(seg(t, 0, 0.45), 1.7);
    const blink = 1 - Math.max(0, Math.sin(seg(t, 1.5, 1.7) * Math.PI)) * 0.92;
    const pulse = hitPulse(s);
    light(s, 0, -6, 120, "150,90,255", 0.3 * pop);

    ctx.save();
    ctx.translate(0, 10);
    ctx.scale(pop * 1.15, pop * 1.15);
    const sway = Math.sin(t * 2.2) * 14;
    const tail = new Path2D();
    tail.moveTo(30, 62);
    tail.bezierCurveTo(62, 70, 74, 40, 64 + sway * 0.3, 18);
    tail.bezierCurveTo(58 + sway * 0.5, 4, 66 + sway, -6, 74 + sway, -4);
    neon(s, tail, { rgb: "190,130,255", width: 5, glow: 10, core: 0.4 });
    neon(s, CAT, { rgb: "190,130,255", width: 2.6, glow: 12, fill: "rgba(12,8,24,0.92)" });

    for (const side of [-1, 1]) {
      const ex = side * 11;
      const ey = -36;
      light(s, ex, ey, 16, "190,255,110", (0.6 + pulse * 0.6) * blink);
      ctx.save();
      ctx.translate(ex, ey);
      ctx.scale(1, blink);
      s.alpha(1);
      ctx.fillStyle = "rgb(205,255,125)";
      ctx.beginPath();
      ctx.moveTo(-7, 0);
      ctx.quadraticCurveTo(0, -7, 7, 0);
      ctx.quadraticCurveTo(0, 7, -7, 0);
      ctx.fill();
      ctx.fillStyle = "rgb(10,20,5)";
      ctx.beginPath();
      ctx.ellipse(Math.sin(t * 1.4) * 2, 0, 1.3 + pulse * 1.4, 5, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    neon(s, "M-3,-27 L3,-27 L0,-24 Z", { rgb: "255,140,200", width: 1.2, glow: 4, fill: "rgb(255,140,200)" });
    for (const side of [-1, 1]) {
      for (let k = -1; k <= 1; k++) line(s, [side * 8, -25 + k * 2, side * 34, -27 + k * 6], "220,200,255", 0.7, 4, 0.7);
    }
    ctx.restore();
  },
};

// ---------- Акула: плавник режет воду ----------

const FIN = "M18,0 C12,-10 4,-26 -8,-36 C-6,-22 -10,-10 -16,0 Z";
const BODY = "M48,0 C30,-12 -10,-12 -34,-3 L-56,-14 L-50,0 L-56,14 L-34,3 C-10,12 30,12 48,0 Z";

const shark: SceneDef = {
  id: "shark",
  glow: "#5cc8ff",
  dur: 3.2,
  draw(s) {
    const { ctx, t } = s;
    const water = 22;
    const appear = ease.outCubic(seg(t, 0, 0.5));
    const surfaceAt = (x: number) => water + Math.sin(x * 0.06 + t * 3) * 2.5 + Math.sin(x * 0.13 - t * 2) * 1.2;

    const points: number[] = [];
    for (let x = -170; x <= 170; x += 6) points.push(x, surfaceAt(x));
    const sea = new Path2D();
    sea.moveTo(-170, 130);
    for (let i = 0; i < points.length; i += 2) sea.lineTo(points[i]!, points[i + 1]!);
    sea.lineTo(170, 130);
    sea.closePath();
    ctx.save();
    s.alpha(appear);
    ctx.fillStyle = vgrad(s, water, 110, [
      [0, "rgba(30,120,210,0.55)"],
      [1, "rgba(5,20,60,0)"],
    ]);
    ctx.fill(sea);
    ctx.restore();

    const phase = t * 1.5 - 1.3;
    const fx = Math.sin(phase) * 92;
    const dir = Math.cos(phase) >= 0 ? 1 : -1;
    const rise = ease.outCubic(seg(t, 0.2, 0.7));
    const pulse = hitPulse(s);

    light(s, fx, water + 24, 70, "255,60,90", pulse * 0.45);
    // Тень тела под водой
    ctx.save();
    ctx.translate(fx - dir * 6, water + 26);
    ctx.scale(dir * 1.1, 1.1);
    s.alpha(0.45 * rise);
    ctx.fillStyle = "rgb(8,24,50)";
    ctx.fill(new Path2D(BODY));
    ctx.restore();

    // Плавник над водой
    ctx.save();
    ctx.beginPath();
    ctx.rect(-200, -200, 400, surfaceAt(fx) + 200.5);
    ctx.clip();
    ctx.translate(fx, surfaceAt(fx) + (1 - rise) * 40);
    ctx.scale(dir * 1.25, 1.25);
    neon(s, FIN, {
      rgb: "150,215,255",
      width: 2.2,
      glow: 10,
      fill: vgrad(s, -36, 0, [
        [0, "rgb(70,100,140)"],
        [1, "rgb(25,40,70)"],
      ]),
    });
    ctx.restore();

    line(s, points, "130,215,255", 1.6, 8, appear);
    // Расходящийся след
    if (rise > 0.5) {
      const back = fx - dir * 22;
      line(s, [fx + dir * 18, surfaceAt(fx) + 1, back - dir * 46, water + 7], "220,245,255", 1.2, 5, 0.7 * rise);
      line(s, [fx + dir * 18, surfaceAt(fx) + 1, back - dir * 46, water - 3], "220,245,255", 1, 5, 0.5 * rise);
      if (emitting(s)) {
        const n = rate(s, 40);
        for (let i = 0; i < n; i++) {
          s.particles.add({ kind: Kind.Smoke, x: fx - dir * s.range(8, 20), y: surfaceAt(fx) - 1, vx: -dir * s.range(10, 40), vy: s.range(-14, -4), drag: 2, life: s.range(0.5, 0.9), r: 2, r2: 8, rgb: "220,240,255", a: 0.35 });
          if (s.rnd() < 0.5) s.particles.add({ kind: Kind.Dot, x: fx + dir * 16, y: surfaceAt(fx), vx: dir * s.range(10, 40), vy: s.range(-60, -20), g: 200, life: 0.5, r: 1, r2: 0.5, rgb: "200,240,255" });
        }
      }
    }
  },
};

// ---------- Паутина и паук на нити ----------

type Dew = [number, number, number];

const web: SceneDef = {
  id: "web",
  glow: "#d8e4ff",
  dur: 3.4,
  setup(s) {
    const cy = -14;
    const count = 11;
    const angles = Array.from({ length: count }, (_, i) => (i / count) * TAU + s.range(-0.12, 0.12));
    const lens = angles.map(() => s.range(100, 125));
    let spokes = "";
    for (let i = 0; i < count; i++) {
      spokes += `M0,${cy} L${(Math.cos(angles[i]!) * lens[i]!).toFixed(1)},${(cy + Math.sin(angles[i]!) * lens[i]!).toFixed(1)} `;
    }
    let spiral = "";
    let previous: [number, number] | null = null;
    const dew: Dew[] = [];
    for (let k = 0, r = 8; r < 94; k++, r += 6.8 / count) {
      const a = angles[k % count]!;
      const x = Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (!previous) spiral += `M${x.toFixed(1)},${y.toFixed(1)} `;
      else {
        const qx = ((previous[0] + x) / 2) * 0.93;
        const qy = cy + ((previous[1] + y) / 2 - cy) * 0.93;
        spiral += `Q${qx.toFixed(1)},${qy.toFixed(1)} ${x.toFixed(1)},${y.toFixed(1)} `;
      }
      previous = [x, y];
      if (r > 30 && s.rnd() < 0.09) dew.push([x, y, s.range(0, TAU)]);
    }
    s.state.spokes = spokes;
    s.state.spiral = spiral;
    s.state.dew = dew;
  },
  draw(s) {
    const { ctx, t } = s;
    light(s, 0, -14, 120, "170,190,255", 0.18 * seg(t, 0, 0.5));
    neon(s, s.state.spokes as string, { rgb: "215,225,255", width: 0.9, glow: 5, core: 0.6, draw: ease.outCubic(seg(t, 0, 0.5)) });
    neon(s, s.state.spiral as string, { rgb: "215,225,255", width: 0.8, glow: 5, core: 0.6, draw: ease.inOutSine(seg(t, 0.3, 1.5)) });
    const dewK = seg(t, 1.3, 1.7);
    for (const [x, y, ph] of s.state.dew as Dew[]) {
      const tw = 0.6 + 0.4 * Math.sin(t * 4 + ph);
      light(s, x, y, 6, "220,240,255", dewK * tw);
      light(s, x, y, 1.6, "255,255,255", dewK);
    }

    // Паук спускается
    const drop = ease.outBack(seg(t, 1.1, 1.8), 1.4);
    if (drop <= 0) return;
    const sx = 30;
    const sy = lerp(-130, 18, drop) + Math.sin(t * 2.4) * 3;
    line(s, [sx, -130, sx, sy - 8], "230,235,255", 0.7, 3, 0.8);
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(Math.sin(t * 2) * 0.08);
    const legs = new Path2D();
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const wiggle = Math.sin(t * 9 + i * 1.3) * 1.5;
        const by = -3 + i * 2.4;
        legs.moveTo(side * 4, by);
        legs.lineTo(side * (13 + i), by - 9 + i * 2.5 + wiggle);
        legs.lineTo(side * (19 + i * 1.5), by + 4 + i * 3);
      }
    }
    neon(s, legs, { rgb: "200,150,255", width: 1.4, glow: 5, core: 0.2 });
    const body = new Path2D();
    body.ellipse(0, 5, 7, 8.5, 0, 0, TAU);
    body.moveTo(4.5, -6);
    body.arc(0, -6, 4.5, 0, TAU);
    neon(s, body, { rgb: "200,150,255", width: 1.6, glow: 8, fill: "rgb(18,10,30)", core: 0.3 });
    light(s, -1.8, -6.5, 2.6, "255,60,80", 1);
    light(s, 1.8, -6.5, 2.6, "255,60,80", 1);
    ctx.restore();
  },
};

// ---------- Конфеты: леденец-спираль и дождь из конфет ----------

type Candy = { x: number; delay: number; speed: number; rot: number; vr: number; rgb: string };
const CANDY_COLORS = ["255,90,120", "255,210,70", "120,230,140", "150,140,255", "90,210,255"];

const candy: SceneDef = {
  id: "candy",
  glow: "#ff7ac0",
  dur: 3.2,
  setup(s) {
    s.state.candies = Array.from({ length: 12 }, (_, i) => ({
      x: s.range(-150, 150),
      delay: s.range(0, 1.6),
      speed: s.range(70, 130),
      rot: s.range(0, TAU),
      vr: s.range(-3, 3),
      rgb: CANDY_COLORS[i % CANDY_COLORS.length]!,
    })) satisfies Candy[];
  },
  draw(s) {
    const { ctx, t } = s;
    for (const c of s.state.candies as Candy[]) {
      const age = t - c.delay;
      if (age <= 0) continue;
      const y = -120 + age * c.speed;
      if (y > 130) continue;
      ctx.save();
      ctx.translate(c.x, y);
      ctx.rotate(c.rot + c.vr * age);
      s.alpha(0.9);
      ctx.fillStyle = `rgb(${c.rgb})`;
      ctx.beginPath();
      ctx.ellipse(0, 0, 9, 6.5, 0, 0, TAU);
      ctx.fill();
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(side * 8, 0);
        ctx.lineTo(side * 17, -6);
        ctx.lineTo(side * 15, 0);
        ctx.lineTo(side * 17, 6);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = "rgba(255,255,255,0.55)";
      ctx.beginPath();
      ctx.ellipse(-2, -2.5, 4, 1.6, -0.2, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    const pop = ease.outBack(seg(t, 0, 0.45), 1.7);
    const R = 46;
    light(s, 0, -18, 110, "255,110,190", 0.35 * pop);
    ctx.save();
    ctx.translate(0, -18);
    ctx.scale(pop * (1 + hitPulse(s) * 0.06), pop * (1 + hitPulse(s) * 0.06));
    ctx.rotate(Math.sin(t * 1.6) * 0.08);
    ctx.save();
    s.alpha(1);
    ctx.fillStyle = hgrad2(s);
    ctx.fill(roundRect(-3.5, R - 4, 7, 80, 3));
    ctx.restore();

    const disc = new Path2D();
    disc.arc(0, 0, R, 0, TAU);
    ctx.save();
    ctx.clip(disc);
    s.alpha(1);
    ctx.fillStyle = "rgb(255,246,250)";
    ctx.fillRect(-R, -R, R * 2, R * 2);
    ctx.save();
    ctx.rotate(t * 2.2);
    ctx.lineWidth = 10;
    ctx.lineCap = "round";
    for (let arm = 0; arm < 4; arm++) {
      ctx.strokeStyle = arm % 2 ? "rgb(110,200,255)" : "rgb(255,70,150)";
      ctx.beginPath();
      for (let r = 0; r <= R + 10; r += 2) {
        const a = (arm * TAU) / 4 + r * 0.11;
        if (r === 0) ctx.moveTo(0, 0);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = rgrad(s, 0, 0, 2, R * 1.1, [
      [0, "rgba(255,255,255,0.15)"],
      [0.7, "rgba(255,255,255,0)"],
      [1, "rgba(80,0,50,0.35)"],
    ], -16, -18);
    ctx.fillRect(-R, -R, R * 2, R * 2);
    ctx.fillStyle = "rgba(255,255,255,0.7)";
    ctx.beginPath();
    ctx.ellipse(-18, -22, 10, 5, -0.6, 0, TAU);
    ctx.fill();
    ctx.restore();
    neon(s, disc, { rgb: "255,170,215", width: 2, glow: 12, core: 0.4 });
    ctx.restore();
  },
};

function hgrad2(s: Parameters<SceneDef["draw"]>[0]) {
  const gradient = s.ctx.createLinearGradient(-4, 0, 4, 0);
  gradient.addColorStop(0, "rgb(200,190,190)");
  gradient.addColorStop(0.4, "rgb(255,252,250)");
  gradient.addColorStop(1, "rgb(180,170,170)");
  return gradient;
}

// ---------- Торнадо ----------

type Debris = { h: number; a: number; v: number; size: number };
const LAYERS = 22;

const tornado: SceneDef = {
  id: "tornado",
  glow: "#b6c8e6",
  dur: 3.2,
  setup(s) {
    s.state.debris = Array.from({ length: 30 }, () => ({ h: s.range(0.08, 1), a: s.range(0, TAU), v: s.range(3, 6), size: s.range(1.5, 4.5) })) satisfies Debris[];
  },
  draw(s) {
    const { ctx, t } = s;
    const yAt = (k: number) => lerp(90, -95, k);
    const rxAt = (k: number) => lerp(5, 80, k ** 1.6);
    const cxAt = (k: number) => Math.sin(t * 2.2 + k * 3) * 14 * k + Math.sin(t * 1.3) * 8 * (1 - k);
    const pulse = hitPulse(s);

    light(s, 0, -40, 130, "150,170,220", 0.22 * seg(t, 0, 0.6));
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";
    for (let i = 0; i < LAYERS; i++) {
      const k = i / (LAYERS - 1);
      const grow = ease.outCubic(seg(t, k * 0.6, k * 0.6 + 0.35));
      if (grow <= 0) continue;
      const rx = rxAt(k) * grow;
      ctx.setLineDash([rx * 0.9, rx * 0.5]);
      ctx.lineDashOffset = -t * (40 + rx * 5);
      ctx.strokeStyle = "rgb(190,205,235)";
      ctx.lineWidth = 1.2 + k * 2.4;
      s.alpha((0.25 + 0.4 * (1 - Math.abs(k - 0.5))) * (1 + pulse * 0.6));
      ctx.beginPath();
      ctx.ellipse(cxAt(k), yAt(k), rx, rx * 0.2, 0, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();

    const visible = seg(t, 0.3, 0.8);
    for (const d of s.state.debris as Debris[]) {
      const a = d.a + t * d.v;
      const x = cxAt(d.h) + Math.cos(a) * rxAt(d.h) * 1.12;
      const y = yAt(d.h) + Math.sin(a) * rxAt(d.h) * 0.22;
      const front = Math.sin(a) > 0;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(a * 3);
      s.alpha(visible * (front ? 0.95 : 0.4));
      ctx.fillStyle = front ? "rgb(110,100,95)" : "rgb(70,70,80)";
      ctx.fillRect(-d.size, -d.size * 0.5, d.size * 2, d.size);
      ctx.restore();
    }

    if (emitting(s)) {
      const n = rate(s, 30);
      for (let i = 0; i < n; i++) {
        const a = s.range(0, TAU);
        s.particles.add({ kind: Kind.Smoke, x: cxAt(0) + Math.cos(a) * 14, y: 92, vx: Math.cos(a) * s.range(30, 70), vy: s.range(-20, -5), drag: 1.5, life: s.range(0.6, 1.1), r: 4, r2: 16, rgb: "150,140,140", a: 0.3 });
      }
    }
  },
};

// ---------- Вулкан ----------

const MOUNTAIN = "M-150,105 L-36,-28 C-28,-36 -16,-32 -10,-36 L10,-36 C16,-32 28,-36 36,-28 L150,105 Z";
const LAVA_L = "M-6,-36 C-14,-20 -26,-2 -34,26 S -52,80 -64,105";
const LAVA_R = "M7,-36 C16,-16 22,8 38,38 S 62,90 74,105";

const volcano: SceneDef = {
  id: "volcano",
  glow: "#ff6a2a",
  dur: 3.2,
  draw(s) {
    const { ctx, t } = s;
    const appear = ease.outCubic(seg(t, 0, 0.45));
    const boomAt = 0.55;
    const heat = seg(t, 0.2, boomAt) + seg(t, boomAt, boomAt + 0.3);

    if (t > boomAt && !s.state.boom) {
      s.state.boom = true;
      s.impact(1);
      s.flash("255,140,60", 0.6);
      s.particles.burst(70, 0, -38, { kind: Kind.Dot, speed: [140, 300], angle: -Math.PI / 2, spread: 0.5, g: 300, lifeRange: [0.8, 1.4], r: 3.8, r2: 1.4, rgb: "255,150,50" }, s.rnd);
      s.particles.burst(30, 0, -38, { kind: Kind.Spark, speed: [180, 340], angle: -Math.PI / 2, spread: 0.35, g: 280, lifeRange: [0.5, 0.9], r: 1.4, r2: 0.6, rgb: "255,220,120" }, s.rnd);
    }
    if (t > boomAt && emitting(s)) {
      const n = rate(s, 46);
      for (let i = 0; i < n; i++) {
        const a = -Math.PI / 2 + s.range(-0.3, 0.3);
        const v = s.range(120, 230);
        s.particles.add({ kind: Kind.Dot, x: s.range(-6, 6), y: -38, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 300, life: s.range(0.7, 1.1), r: 3, r2: 1, rgb: s.rnd() < 0.5 ? "255,150,50" : "255,90,30" });
      }
      const smoke = rate(s, 14);
      for (let i = 0; i < smoke; i++) {
        s.particles.add({ kind: Kind.Smoke, x: s.range(-8, 8), y: -44, vx: s.range(-14, 20), vy: s.range(-70, -45), drag: 0.3, life: s.range(1.2, 1.8), r: 8, r2: 34, rgb: "70,58,66", a: 0.55 });
      }
    }

    light(s, 0, -30, 70 + heat * 50, "255,110,40", 0.25 + heat * 0.35);
    light(s, 0, 105, 180, "255,80,30", 0.2 * heat);
    ctx.save();
    s.alpha(appear);
    ctx.translate(0, (1 - appear) * 30);
    ctx.fillStyle = vgrad(s, -36, 105, [
      [0, "rgb(70,40,46)"],
      [1, "rgb(22,14,22)"],
    ]);
    ctx.fill(new Path2D(MOUNTAIN));
    ctx.restore();
    neon(s, MOUNTAIN, { rgb: "255,110,60", width: 1.6, glow: 8, core: 0.2, alpha: appear * (0.4 + heat * 0.3) });
    const flow = ease.inOutSine(seg(t, boomAt + 0.1, 2.2));
    neon(s, LAVA_L, { rgb: "255,120,40", width: 4.5, glow: 14, core: 0.8, draw: flow });
    neon(s, LAVA_R, { rgb: "255,120,40", width: 3.5, glow: 12, core: 0.8, draw: flow * 0.9 });
    ctx.save();
    ctx.translate(0, -36);
    ctx.scale(1, 0.25);
    light(s, 0, 0, 30, "255,230,150", 0.4 + heat * 0.6);
    ctx.restore();
  },
};

// ---------- Мыльные пузыри ----------

type Bubble = { x: number; y0: number; r: number; v: number; ph: number; born: number; pop: number; done?: boolean };

const bubbles: SceneDef = {
  id: "bubbles",
  glow: "#9ee6ff",
  dur: 3.4,
  setup(s) {
    s.state.list = Array.from({ length: 16 }, () => ({
      x: s.range(-140, 140),
      y0: s.range(70, 150),
      r: s.range(8, 26),
      v: s.range(28, 58),
      ph: s.range(0, TAU),
      born: 0,
      pop: s.range(1.2, 3.4),
    })) satisfies Bubble[];
  },
  draw(s) {
    const { ctx, t } = s;
    for (const b of s.state.list as Bubble[]) {
      if (b.done) continue;
      const x = b.x + Math.sin(t * 1.8 + b.ph) * 10;
      const age = t - b.born;
      if (age < 0) continue;
      const y = b.y0 - age * b.v;
      if (t > b.pop || y < -140) {
        if (y > -120) {
          s.particles.add({ kind: Kind.Ring, x, y, r: b.r, r2: b.r * 1.8, life: 0.25, w: 1.5, rgb: "200,240,255" });
          s.particles.burst(10, x, y, { kind: Kind.Dot, speed: [30, 80], drag: 3, lifeRange: [0.25, 0.45], r: 1.1, r2: 0.4, rgb: "210,240,255" }, s.rnd);
        }
        // Новый пузырь снизу, пока сцена играет
        if (emitting(s)) {
          b.x = s.range(-140, 140);
          b.y0 = s.range(80, 120);
          b.born = t + s.range(0, 0.4);
          b.pop = b.born + s.range(1.2, 2.6);
        } else b.done = true;
        continue;
      }
      const grow = ease.outBack(clamp01(age * 3 - (b.born ? 0 : b.ph * 0.1)), 1.5);
      const r = b.r * grow * (1 + Math.sin(t * 5 + b.ph) * 0.03);
      if (r <= 0.5) continue;
      ctx.save();
      s.alpha(1);
      ctx.fillStyle = rgrad(s, x, y, 0, r, [
        [0, "rgba(255,255,255,0)"],
        [0.7, "rgba(150,200,255,0.06)"],
        [0.88, "rgba(255,140,230,0.28)"],
        [0.96, "rgba(120,255,230,0.5)"],
        [1, "rgba(255,255,255,0.15)"],
      ]);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = "rgba(230,250,255,0.45)";
      ctx.lineWidth = 0.8;
      ctx.stroke();
      ctx.strokeStyle = "rgba(255,255,255,0.85)";
      ctx.lineWidth = r * 0.12;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(x, y, r * 0.68, Math.PI * 1.1, Math.PI * 1.4);
      ctx.stroke();
      ctx.restore();
      light(s, x + r * 0.35, y + r * 0.4, r * 0.25, "255,255,255", 0.5);
    }
  },
};

export const wildScenes: SceneDef[] = [cat, shark, web, candy, tornado, volcano, bubbles];
