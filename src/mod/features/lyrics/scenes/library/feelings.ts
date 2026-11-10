// Чувства: пустота (чёрная дыра), пульс, бабочки, тишина, крик, тень, улыбка, боль

import { Kind, Particles, TAU, clamp01, ease, lerp, path, seg, wobble, type SceneApi, type SceneDef } from "../engine";
import { emitting, glowText, hitPulse, light, neon, rate, rgrad, sparkle } from "../kit";

// ---------- Пустота: чёрная дыра с аккреционным диском ----------

type Mote = { a: number; r: number; v: number; rgb: string };

const blackHole: SceneDef = {
  id: "void",
  glow: "#c29bff",
  dur: 3.4,
  setup(s) {
    s.state.motes = Array.from({ length: 64 }, () => ({
      a: s.range(0, TAU),
      r: s.range(40, 150),
      v: s.range(0.7, 1.3),
      rgb: s.rnd() < 0.5 ? "200,160,255" : "255,190,140",
    }));
  },
  draw(s) {
    const { ctx, t } = s;
    const open = ease.outBack(seg(t, 0, 0.8), 1.2);
    const R = 24 * open * (1 + hitPulse(s) * 0.18);
    const tilt = -0.28;
    const cos = Math.cos(tilt);
    const sin = Math.sin(tilt);

    if (!s.state.flashed) {
      s.state.flashed = true;
      s.flash("170,110,255", 0.45);
    }

    light(s, 0, 0, 130 * open, "150,90,255", 0.35);
    light(s, 0, 0, 60 * open, "255,170,120", 0.25);

    // Пылинки закручиваются по спирали и падают в дыру
    for (const m of s.state.motes as Mote[]) {
      if (m.r < 0) continue;
      m.r -= s.dt * m.v * (14 + 900 / Math.max(10, m.r));
      m.a += s.dt * m.v * (130 / Math.max(10, m.r));
      if (m.r < R * 0.9) {
        if (emitting(s)) {
          m.r = s.range(120, 160);
          m.a = s.range(0, TAU);
        } else {
          m.r = -1;
          continue;
        }
      }
      const x = Math.cos(m.a) * m.r;
      const y = Math.sin(m.a) * m.r * 0.42;
      const near = clamp01(1 - m.r / 150);
      light(s, x * cos - y * sin, x * sin + y * cos, 2 + near * 3, m.rgb, (0.3 + near * 0.7) * open);
    }

    const disk = (front: boolean) => {
      ctx.save();
      ctx.rotate(tilt);
      ctx.beginPath();
      if (front) ctx.rect(-220, 0, 440, 200);
      else ctx.rect(-220, -200, 440, 200);
      ctx.clip();
      ctx.globalCompositeOperation = "lighter";
      for (let i = 0; i < 7; i++) {
        const k = i / 6;
        const rx = R * 1.5 + i * 9;
        s.alpha((0.6 - k * 0.42) * open);
        ctx.strokeStyle = `rgb(${Math.round(lerp(255, 150, k))},${Math.round(lerp(205, 100, k))},${Math.round(lerp(150, 255, k))})`;
        ctx.lineWidth = lerp(5, 1.5, k);
        ctx.setLineDash([lerp(34, 10, k), lerp(8, 16, k)]);
        ctx.lineDashOffset = -t * (95 - i * 9);
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, rx * 0.3, 0, 0, TAU);
        ctx.stroke();
      }
      ctx.restore();
    };

    disk(false);

    // Горизонт событий
    ctx.save();
    s.alpha(open);
    ctx.fillStyle = rgrad(s, 0, 0, 0, R * 1.2, [
      [0, "rgba(0,0,0,1)"],
      [0.82, "rgba(2,0,6,1)"],
      [1, "rgba(2,0,6,0)"],
    ]);
    ctx.beginPath();
    ctx.arc(0, 0, R * 1.2, 0, TAU);
    ctx.fill();
    ctx.restore();

    // Свет задней части диска, загнутый гравитацией над дырой, и фотонное кольцо
    ctx.save();
    ctx.rotate(tilt);
    const lensed = new Path2D();
    lensed.ellipse(0, 0, R * 1.5, R * 1.22, 0, Math.PI * 1.05, Math.PI * 1.95);
    neon(s, lensed, { rgb: "255,170,110", width: 3, glow: 12, core: 0.45, alpha: 0.8 * open });
    ctx.restore();
    const ring = new Path2D();
    ring.arc(0, 0, R * 1.02, 0, TAU);
    neon(s, ring, { rgb: "255,205,160", width: 1.4, glow: 10, core: 0.85, alpha: open });

    disk(true);
  },
};

// ---------- Пульс: кардиомонитор ----------

/** Один удар на 90 единиц: зубцы P, QRS и T */
function ecgWave(u: number) {
  if (u < 14) return 0;
  if (u < 24) return -5 * Math.sin(((u - 14) / 10) * Math.PI);
  if (u < 30) return 0;
  if (u < 33) return lerp(0, 6, (u - 30) / 3);
  if (u < 37) return lerp(6, -44, (u - 33) / 4);
  if (u < 41) return lerp(-44, 16, (u - 37) / 4);
  if (u < 44) return lerp(16, 0, (u - 41) / 3);
  if (u < 56) return 0;
  if (u < 72) return -9 * Math.sin(((u - 56) / 16) * Math.PI);
  return 0;
}

const heartbeat: SceneDef = {
  id: "pulse",
  glow: "#ff4d6d",
  dur: 3,
  draw(s) {
    const { ctx, t } = s;
    const x0 = -135;
    const x1 = 135;
    const speed = 175;
    const sweep = 330;
    const travelled = t * speed;
    const amp = 1 + hitPulse(s) * 0.35;
    const local = (x: number) => (((x - x0) % 90) + 90) % 90;

    // Сетка монитора
    ctx.save();
    s.alpha(0.07 * seg(t, 0, 0.3));
    ctx.strokeStyle = "rgb(255,90,120)";
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    for (let x = -140; x <= 140; x += 20) {
      ctx.moveTo(x, -64);
      ctx.lineTo(x, 64);
    }
    for (let y = -60; y <= 60; y += 20) {
      ctx.moveTo(-140, y);
      ctx.lineTo(140, y);
    }
    ctx.stroke();
    ctx.restore();

    // Линия: чем давнее пройдена точка, тем бледнее; перед лучом старый след стирается
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";
    let px = 0;
    let py = 0;
    let has = false;
    for (let x = x0; x <= x1; x += 2) {
      const behind = travelled - (x - x0);
      if (behind < 0) {
        has = false;
        continue;
      }
      const d = behind % sweep;
      const a = Math.exp(-(d / speed) * 1.25) * clamp01((sweep - 40 - d) / 24);
      const y = ecgWave(local(x)) * amp;
      if (has && a > 0.01) {
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(x, y);
        s.alpha(a * 0.32);
        ctx.strokeStyle = "rgb(255,50,90)";
        ctx.lineWidth = 7;
        ctx.stroke();
        s.alpha(a);
        ctx.strokeStyle = "rgb(255,160,180)";
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      px = x;
      py = y;
      has = true;
    }
    ctx.restore();

    // Яркий луч и удар сердца, когда луч проходит пик
    const headX = x0 + (travelled % sweep);
    let beat = 0;
    if (headX <= x1) {
      const u = local(headX);
      const headY = ecgWave(u) * amp;
      light(s, headX, headY, 16, "255,200,210", 0.9);
      light(s, headX, headY, 40, "255,50,90", 0.45);
      beat = u >= 33 && u < 60 ? Math.exp(-(u - 35) / 8) : 0;
    }
    light(s, 0, 0, 150, "255,40,80", 0.08 + beat * 0.2);

    ctx.save();
    ctx.translate(112, -50);
    const scale = 1 + beat * 0.35;
    ctx.scale(scale, scale);
    s.alpha(0.9 * seg(t, 0, 0.3));
    s.glow("rgb(255,60,100)", 8 + beat * 10);
    ctx.fillStyle = "rgb(255,70,110)";
    ctx.fill(path("M0,7 C-2,5 -8,1 -8,-3 C-8,-7 -3,-9 0,-5 C3,-9 8,-7 8,-3 C8,1 2,5 0,7 Z"));
    ctx.restore();
  },
};

// ---------- Бабочки ----------

const WING_UP = "M0,-1 C6,-18 30,-28 34,-14 C36,-4 22,2 0,2 Z";
const WING_LOW = "M0,2 C14,2 26,10 20,22 C15,30 4,20 0,6 Z";

type Flyer = { x: number; y: number; vx: number; vy: number; ph: number; size: number; a: string; b: string; trail: string };

function drawButterfly(s: SceneApi, x: number, y: number, rot: number, flap: number, f: Flyer) {
  const ctx = s.ctx;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(f.size, f.size);
  for (const side of [1, -1]) {
    ctx.save();
    ctx.scale(side * (0.16 + 0.84 * flap), 1);
    const gradient = ctx.createLinearGradient(0, -24, 30, 20);
    gradient.addColorStop(0, `rgba(${f.a},0.95)`);
    gradient.addColorStop(1, `rgba(${f.b},0.8)`);
    ctx.globalCompositeOperation = "lighter";
    s.alpha(1);
    ctx.fillStyle = gradient;
    ctx.fill(path(WING_UP));
    ctx.fill(path(WING_LOW));
    ctx.strokeStyle = "rgba(255,255,255,0.75)";
    ctx.lineWidth = 0.9;
    ctx.stroke(path(WING_UP));
    ctx.stroke(path(WING_LOW));
    ctx.fillStyle = "rgba(255,255,255,0.7)";
    ctx.beginPath();
    ctx.arc(23, -13, 2.6, 0, TAU);
    ctx.arc(14, 12, 1.8, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
  ctx.globalCompositeOperation = "source-over";
  ctx.fillStyle = "rgb(40,28,60)";
  ctx.beginPath();
  ctx.ellipse(0, 4, 1.9, 10, 0, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.8)";
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(0, -5);
  ctx.quadraticCurveTo(-3, -12, -7, -15);
  ctx.moveTo(0, -5);
  ctx.quadraticCurveTo(3, -12, 7, -15);
  ctx.stroke();
  ctx.restore();
}

const butterflies: SceneDef = {
  id: "butterfly",
  glow: "#7fd8ff",
  dur: 3.2,
  setup(s) {
    s.state.flyers = [
      { x: -50, y: 60, vx: 12, vy: -42, ph: 0, size: 0.95, a: "120,220,255", b: "170,110,255", trail: "160,220,255" },
      { x: 40, y: 75, vx: -8, vy: -38, ph: 2, size: 0.72, a: "255,150,210", b: "255,190,120", trail: "255,180,220" },
      { x: 95, y: 40, vx: -16, vy: -30, ph: 4, size: 0.55, a: "120,255,220", b: "90,150,255", trail: "150,255,230" },
    ] satisfies Flyer[];
  },
  draw(s) {
    const { t } = s;
    for (const f of s.state.flyers as Flyer[]) {
      const x = f.x + f.vx * t + Math.sin(t * 2.1 + f.ph) * 14;
      const y = f.y + f.vy * t + Math.cos(t * 3.2 + f.ph) * 7;
      const heading = Math.atan2(f.vy, f.vx + Math.cos(t * 2.1 + f.ph) * 30);
      const flap = Math.abs(Math.sin(t * 15 + f.ph));
      light(s, x, y, 30 * f.size, f.trail, 0.35);
      drawButterfly(s, x, y, heading + Math.PI / 2, flap, f);
      if (emitting(s)) {
        const n = rate(s, 22);
        for (let i = 0; i < n; i++) {
          s.particles.add({ x: x + s.range(-6, 6), y: y + s.range(-4, 8), vy: s.range(4, 16), vx: s.range(-6, 6), life: s.range(0.6, 1.1), r: s.range(0.8, 1.6), r2: 0.2, rgb: f.trail });
        }
      }
    }
  },
};

// ---------- Тишина: капля и круги по воде ----------

const silence: SceneDef = {
  id: "silence",
  glow: "#d6e2ff",
  dur: 3.4,
  setup(s) {
    s.state.motes = Array.from({ length: 22 }, () => ({ x: s.range(-130, 130), y: s.range(-80, 70), r: s.range(0.6, 1.5), ph: s.range(0, TAU) }));
  },
  draw(s) {
    const { ctx, t } = s;
    const surface = 22;
    for (const m of s.state.motes as Array<{ x: number; y: number; r: number; ph: number }>) {
      light(s, m.x + Math.sin(t * 0.5 + m.ph) * 4, m.y - t * 3, m.r * 3, "220,230,255", 0.3 * (0.5 + 0.5 * Math.sin(t * 1.4 + m.ph)));
    }

    const fall = seg(t, 0, 0.55);
    if (fall < 1) {
      ctx.save();
      ctx.translate(0, lerp(-95, surface, ease.inCubic(fall)));
      s.alpha(0.95);
      s.glow("rgb(170,205,255)", 8);
      ctx.fillStyle = "rgb(225,238,255)";
      ctx.fill(path("M0,-8 C3,-3 4.5,1.5 0,4.5 C-4.5,1.5 -3,-3 0,-8 Z"));
      ctx.restore();
    } else if (!s.state.splashed) {
      s.state.splashed = true;
      s.particles.burst(12, 0, surface, { kind: Kind.Dot, speed: [25, 60], angle: -Math.PI / 2, spread: 0.9, g: 170, lifeRange: [0.4, 0.75], r: 1.3, r2: 0.4, rgb: "220,235,255" }, s.rnd);
    }

    light(s, 0, surface, 70, "150,185,255", 0.22 * seg(t, 0.5, 0.9));
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.strokeStyle = "rgb(205,222,255)";
    for (let i = 0; i < 5; i++) {
      const age = t - 0.55 - i * 0.42;
      if (age <= 0) continue;
      const r = 8 + age * 46;
      const a = clamp01(1 - age / 2.6) * (1 - i * 0.12);
      ctx.beginPath();
      ctx.ellipse(0, surface, r, r * 0.28, 0, 0, TAU);
      s.alpha(a * 0.25);
      ctx.lineWidth = 5;
      ctx.stroke();
      s.alpha(a * 0.85);
      ctx.lineWidth = Math.max(0.4, 1.7 * (1 - age / 3));
      ctx.stroke();
    }
    ctx.restore();
  },
};

// ---------- Крик: взрыв-облачко и рваные звуковые волны ----------

type Wave = { born: number; jit: number[] };

const scream: SceneDef = {
  id: "scream",
  glow: "#ff7a45",
  dur: 2.6,
  setup(s) {
    s.state.waves = [] as Wave[];
    s.state.next = 0.1;
    s.state.hitsSeen = 0;
    const burst = new Path2D();
    for (let i = 0; i < 28; i++) {
      const r = i % 2 === 0 ? s.range(44, 56) : s.range(26, 32);
      const a = (i / 28) * TAU;
      if (i === 0) burst.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else burst.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    burst.closePath();
    s.state.burst = burst;
  },
  draw(s) {
    const { ctx, t } = s;
    const st = s.state;
    const addWave = () => st.waves.push({ born: t, jit: Array.from({ length: 40 }, () => s.range(0.8, 1.2)) });

    if (t >= st.next && t < 1) {
      if (st.waves.length === 0) {
        s.impact(0.9);
        s.flash("255,120,60", 0.6);
      }
      addWave();
      st.next += 0.17;
    }
    if (s.hits.length > st.hitsSeen) {
      st.hitsSeen = s.hits.length;
      addWave();
      s.impact(0.7);
    }

    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const w of st.waves as Wave[]) {
      const age = t - w.born;
      if (age < 0 || age > 1.2) continue;
      const r = 42 + age * 175;
      ctx.beginPath();
      for (let i = 0; i <= 40; i++) {
        const a = (i / 40) * TAU;
        const rr = r * (1 + (w.jit[i % 40]! - 1) * 0.5);
        if (i === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr * 0.8);
        else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr * 0.8);
      }
      const a = 1 - age / 1.2;
      s.alpha(a * 0.35);
      ctx.strokeStyle = "rgb(255,90,40)";
      ctx.lineWidth = 8 * a + 1;
      ctx.stroke();
      s.alpha(a);
      ctx.strokeStyle = "rgb(255,200,120)";
      ctx.lineWidth = 2 * a + 0.5;
      ctx.stroke();
    }
    ctx.restore();

    const pop = ease.outBack(seg(t, 0.04, 0.32), 2.2) * (1 + hitPulse(s) * 0.15);
    const shake = wobble(t, 0.1, 9, 5) * 5;
    light(s, 0, 0, 100 * pop, "255,110,50", 0.45);
    ctx.save();
    ctx.translate(shake, wobble(t, 0.12, 7, 5) * 3);
    ctx.scale(pop, pop);
    ctx.rotate(Math.sin(t * 22) * 0.03);
    neon(s, st.burst as Path2D, {
      rgb: "255,190,80",
      width: 3,
      glow: 14,
      core: 0.6,
      fill: rgrad(s, 0, 0, 0, 56, [
        [0, "rgba(255,230,140,0.95)"],
        [0.55, "rgba(255,110,40,0.9)"],
        [1, "rgba(200,30,40,0.85)"],
      ]),
    });
    glowText(s, "!!!", 0, 2, { size: 36, fill: "#fff", glow: "255,240,200", blur: 6 });
    ctx.restore();
  },
};

// ---------- Тень: тьма ползёт с краёв, в ней загораются глаза ----------

const shadow: SceneDef = {
  id: "shadow",
  glow: "#9a86ff",
  dur: 3.4,
  setup(s) {
    s.state.smoke = new Particles();
  },
  draw(s) {
    const { ctx, t } = s;
    const smoke = s.state.smoke as Particles;
    const dark = ease.outCubic(seg(t, 0, 0.8));

    if (emitting(s)) {
      const n = rate(s, 60);
      for (let i = 0; i < n; i++) {
        const side = s.rnd() < 0.5 ? -1 : 1;
        smoke.add({
          kind: Kind.Smoke,
          x: side * s.range(110, 160),
          y: s.range(-95, 95),
          vx: -side * s.range(25, 65),
          vy: s.range(-8, 8),
          drag: 0.7,
          life: s.range(1.6, 2.4),
          r: s.range(16, 26),
          r2: s.range(36, 54),
          rgb: "6,4,14",
          a: 0.6,
        });
      }
    }

    ctx.save();
    s.alpha(dark * 0.8);
    ctx.fillStyle = rgrad(s, 0, 0, 10, 150, [
      [0, "rgba(5,3,12,0.85)"],
      [1, "rgba(5,3,12,0)"],
    ]);
    ctx.fillRect(-200, -150, 400, 300);
    ctx.restore();
    smoke.update(s.dt);
    smoke.draw(ctx, s.fade);

    // Глаза: загораются, моргают, щурятся
    const on = ease.outCubic(seg(t, 0.7, 1.1));
    if (on <= 0) return;
    const blink = 1 - Math.sin(seg(t, 1.9, 2.08) * Math.PI) * 0.92;
    const squint = 1 - 0.25 * ease.inOutSine(seg(t, 2.2, 2.6));
    const flicker = 0.85 + 0.15 * Math.sin(t * 31) * Math.sin(t * 7);
    for (const side of [-1, 1]) {
      const ex = side * 32;
      const ey = -8;
      light(s, ex, ey, 46, "140,100,255", 0.55 * on * flicker);
      ctx.save();
      ctx.translate(ex, ey);
      ctx.scale(1.5, 1.5);
      ctx.rotate(side * 0.18);
      const h = 7 * blink * squint;
      ctx.beginPath();
      ctx.moveTo(-12, 0);
      ctx.quadraticCurveTo(0, -h * 1.4, 12, 0);
      ctx.quadraticCurveTo(0, h * 1.1, -12, 0);
      ctx.closePath();
      s.alpha(on * flicker);
      s.glow("rgb(150,110,255)", 12);
      ctx.fillStyle = rgrad(s, 0, 0, 0, 12, [
        [0, "rgb(255,250,255)"],
        [0.5, "rgb(200,170,255)"],
        [1, "rgb(120,80,255)"],
      ]);
      ctx.fill();
      s.noGlow();
      ctx.fillStyle = "rgba(10,0,20,0.9)";
      ctx.beginPath();
      ctx.ellipse(side * 1.5, 0, 1.6, Math.max(0.3, h * 0.8), 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  },
};

// ---------- Улыбка и смех ----------

const smile: SceneDef = {
  id: "smile",
  glow: "#ffd84a",
  dur: 2.8,
  draw(s) {
    const { ctx, t } = s;
    const laugh = s.variant === "laugh";
    const drawK = ease.outCubic(seg(t, 0, 0.55));
    const bounce = 1 + wobble(t, 0.45, 3, 4) * 0.07 + hitPulse(s) * 0.12 + (laugh ? Math.abs(Math.sin(t * 9)) * 0.04 * seg(t, 0.6, 0.8) : 0);

    light(s, 0, 0, 95, "255,200,70", 0.35 * drawK);
    ctx.save();
    ctx.scale(bounce, bounce);
    ctx.rotate(Math.sin(t * 3) * (laugh ? 0.09 : 0.05));
    neon(s, "M0,-46 A46,46 0 1 1 -0.01,-46 Z", {
      rgb: "255,214,90",
      width: 3,
      glow: 12,
      draw: drawK,
      fill: rgrad(s, -12, -16, 4, 50, [
        [0, "rgba(255,236,140,0.5)"],
        [1, "rgba(255,150,40,0.22)"],
      ]),
    });

    const features = seg(t, 0.3, 0.6);
    const wink = !laugh && t > 1.25 && t < 1.55;
    // Глаза
    for (const side of [-1, 1]) {
      const x = side * 16;
      if (laugh || (wink && side === 1)) {
        neon(s, `M${x - 7},-10 Q${x},-20 ${x + 7},-10`, { rgb: "255,230,150", width: 3, glow: 8, draw: features });
      } else {
        ctx.save();
        s.alpha(features);
        s.glow("rgb(255,220,120)", 8);
        ctx.fillStyle = "rgb(255,240,190)";
        ctx.beginPath();
        ctx.ellipse(x, -13, 4.5, 7 * (t > 2.2 && t < 2.32 ? 0.15 : 1), 0, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
      light(s, side * 30, 8, 10, "255,120,140", 0.5 * features);
    }
    // Рот
    if (laugh) {
      ctx.save();
      s.alpha(features);
      ctx.fillStyle = "rgba(120,20,40,0.9)";
      ctx.fill(path("M-24,6 Q0,8 24,6 Q20,32 0,33 Q-20,32 -24,6 Z"));
      ctx.fillStyle = "rgba(255,110,130,0.9)";
      ctx.beginPath();
      ctx.ellipse(0, 26, 10, 5, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
      neon(s, "M-24,6 Q0,8 24,6 Q20,32 0,33 Q-20,32 -24,6 Z", { rgb: "255,230,150", width: 2.5, glow: 8, draw: features });
    } else {
      neon(s, "M-26,8 Q0,36 26,8", { rgb: "255,230,150", width: 3.5, glow: 10, draw: ease.outCubic(seg(t, 0.35, 0.75)) });
    }
    ctx.restore();

    if (laugh) {
      for (let i = 0; i < 5; i++) {
        const born = 0.45 + i * 0.28;
        const age = t - born;
        if (age < 0 || age > 1.3) continue;
        const side = i % 2 === 0 ? -1 : 1;
        const x = side * (62 + (i % 3) * 14);
        const y = 10 - age * 55 - i * 4;
        glowText(s, "HA", x, y, { size: 16 + (i % 2) * 5, fill: "#fff6c8", glow: "255,210,80", blur: 8, alpha: Math.sin((age / 1.3) * Math.PI) });
      }
    } else {
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * TAU + 0.5;
        sparkle(s, Math.cos(a) * 68, Math.sin(a) * 58, 6, Math.max(0, Math.sin((t - 0.6 - i * 0.12) * 3)) * seg(t, 0.6, 0.8), "255,240,190", t);
      }
    }
  },
};

// ---------- Боль: колючая проволока ----------

const pain: SceneDef = {
  id: "pain",
  glow: "#ff2d55",
  dur: 3,
  draw(s) {
    const { ctx, t } = s;
    const kick = hitPulse(s);
    const reveal = ease.outCubic(seg(t, 0, 0.7));
    const xEnd = lerp(-150, 150, reveal);
    const throb = 0.5 + 0.5 * Math.sin(t * 7);
    const sag = (x: number) => Math.sin(x * 0.013) * 10 + Math.cos(x * 0.031) * 4;

    if (!s.state.flashed) {
      s.state.flashed = true;
      s.flash("255,30,60", 0.35);
    }
    light(s, 0, 0, 150, "255,30,60", (0.16 + throb * 0.12 + kick * 0.3) * reveal);

    ctx.save();
    ctx.lineCap = "round";
    for (const phase of [0, Math.PI]) {
      ctx.beginPath();
      for (let x = -150; x <= xEnd; x += 3) {
        const y = sag(x) + Math.sin(x * 0.09 + phase) * 3.5;
        if (x === -150) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      s.alpha(1);
      ctx.strokeStyle = "rgb(120,118,130)";
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.strokeStyle = "rgba(235,235,245,0.6)";
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
    ctx.restore();

    const barbs: number[] = [];
    for (let x = -140; x <= xEnd; x += 26) {
      barbs.push(x);
      const y = sag(x);
      const born = ((x + 150) / 300) * 0.7;
      const pop = ease.outBack(seg(t, born, born + 0.2), 2);
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(pop, pop);
      ctx.rotate(x * 0.3);
      s.alpha(1);
      ctx.strokeStyle = "rgb(170,168,180)";
      ctx.lineWidth = 1.7;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(-8, -8);
      ctx.lineTo(8, 8);
      ctx.moveTo(-8, 8);
      ctx.lineTo(8, -8);
      ctx.stroke();
      ctx.restore();
      light(s, x, y, 12, "255,40,70", (0.35 + throb * 0.4 + kick) * pop);
    }

    if (emitting(s) && t > 0.6 && barbs.length > 0) {
      const n = rate(s, 7);
      for (let i = 0; i < n; i++) {
        const x = barbs[Math.floor(s.rnd() * barbs.length)]!;
        s.particles.add({ x: x + s.range(-3, 3), y: sag(x) + 6, vy: s.range(0, 10), g: 220, life: s.range(0.8, 1.2), r: 1.9, r2: 1.2, rgb: "230,20,50" });
      }
    }
  },
};

export const feelingScenes: SceneDef[] = [blackHole, heartbeat, butterflies, silence, scream, shadow, smile, pain];
