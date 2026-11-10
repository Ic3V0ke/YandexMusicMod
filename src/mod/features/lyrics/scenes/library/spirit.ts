// Мистика: ангел, демон, молитва, призрак, свет

import { Kind, TAU, ease, lerp, seg, type SceneApi, type SceneDef } from "../engine";
import { emitting, light, line, neon, rate, rays, rgrad, sparkle, vgrad } from "../kit";

// ---------- Ангел ----------

const FEATHER = "M 0 0 C 20 -8 50 -9 74 0 C 50 7 20 7 0 0 Z";

function wing(s: SceneApi, side: number, open: number, flap: number) {
  const { ctx } = s;
  const feathers = 8;
  ctx.save();
  ctx.translate(side * 8, -8);
  ctx.scale(side, 1);
  for (let i = 0; i < feathers; i++) {
    const k = i / (feathers - 1);
    // Сложено: перья вниз; раскрыто: веером вверх и в сторону
    const folded = 1.3 + k * 0.25;
    const spread = -0.9 + k * 1.5;
    const angle = lerp(folded, spread, open) + flap * (1 - k) * 0.25;
    const length = 0.55 + Math.sin(k * Math.PI) * 0.45 + (1 - k) * 0.25;
    ctx.save();
    ctx.rotate(angle);
    ctx.scale(length, length * 1.1);
    neon(s, FEATHER, {
      rgb: "255,246,225",
      width: 1.6 / length,
      glow: 8,
      fill: "rgba(255,250,240,0.55)",
      core: 0.4,
    });
    ctx.restore();
  }
  ctx.restore();
}

const angel: SceneDef = {
  id: "angel",
  glow: "#fff1c4",
  dur: 3.4,
  draw(s) {
    const { ctx, t } = s;
    const open = ease.outBack(seg(t, 0.2, 1), 1.2);
    const flap = Math.sin(t * 3) * open;
    rays(s, 0, s.bounds.t - 20, 9, 300, 22, Math.sin(t * 0.5) * 0.04, "255,244,210", 0.2, Math.PI * 0.32, Math.PI * 0.68);
    light(s, 0, -10, 120, "255,230,170", 0.35);
    ctx.save();
    ctx.translate(0, Math.sin(t * 1.6) * 4);
    wing(s, -1, open, flap);
    wing(s, 1, open, flap);
    // Нимб
    const halo = new Path2D();
    halo.ellipse(0, -50, 26, 7, 0, 0, TAU);
    neon(s, halo, { rgb: "255,224,130", width: 3, glow: 16, core: 0.7, alpha: ease.outCubic(seg(t, 0.5, 1)) });
    ctx.restore();
    if (emitting(s) && t > 0.8 && s.rnd() < 0.06 * s.power) {
      s.particles.add({ kind: Kind.Shard, x: s.range(-90, 90), y: -30, vx: s.range(-10, 10), vy: s.range(15, 30), wob: 30, wf: 0.6, vr: s.range(-2, 2), life: 3, w: 10, h: 3, rgb: "255,250,235", a: 0.8 });
    }
  },
};

// ---------- Демон ----------

const HORN_LEFT = "M -26 -18 C -40 -34 -50 -58 -40 -88 C -34 -66 -22 -50 -8 -38 Z";
const HORN_RIGHT = "M 26 -18 C 40 -34 50 -58 40 -88 C 34 -66 22 -50 8 -38 Z";
const DEMON_EYE = "M -16 -5 C -8 -10 6 -8 16 0 C 6 6 -8 6 -16 -5 Z";

const devil: SceneDef = {
  id: "devil",
  glow: "#ff3d3d",
  dur: 3.2,
  draw(s) {
    const { ctx, t } = s;
    const rise = ease.outCubic(seg(t, 0, 0.9));
    const eyes = ease.outBack(seg(t, 0.7, 1.05), 2);
    if (emitting(s)) {
      for (let i = rate(s, 90); i > 0; i--) {
        const x = s.range(-110, 110);
        s.particles.add({
          kind: Kind.Dot,
          x,
          y: 100,
          vx: -x * 0.2,
          vy: -s.range(80, 170),
          wob: 24,
          wf: s.range(1, 2),
          rot: s.rnd() * TAU,
          life: s.range(0.5, 1),
          r: s.range(8, 14),
          r2: 2,
          rgb: s.rnd() < 0.5 ? "255,70,30" : "200,20,20",
          a: 0.45,
        });
      }
    }
    const flicker = 0.8 + 0.2 * Math.sin(t * 17) * Math.sin(t * 5);
    light(s, 0, 70, 160 * flicker, "200,20,10", 0.5);
    ctx.save();
    ctx.translate(0, lerp(60, 0, rise));
    const horn = vgrad(s, -88, -18, [
      [0, "rgb(255,210,190)"],
      [0.4, "rgb(150,20,20)"],
      [1, "rgb(50,4,6)"],
    ]);
    neon(s, HORN_LEFT, { rgb: "255,90,70", width: 2.2, glow: 12, fill: horn });
    neon(s, HORN_RIGHT, { rgb: "255,90,70", width: 2.2, glow: 12, fill: horn });
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(side * 24, 4);
      ctx.scale(side, Math.max(0.05, eyes));
      ctx.rotate(0.3);
      neon(s, DEMON_EYE, { rgb: "255,60,40", width: 1.6, glow: 16, fill: "rgb(255,200,120)", core: 0.8 });
      ctx.restore();
      light(s, side * 24, 4, 34 * eyes * flicker, "255,40,20", eyes);
    }
    ctx.restore();
  },
};

// ---------- Молитва и свет свыше ----------

const pray: SceneDef = {
  id: "pray",
  glow: "#fff0c2",
  dur: 3.4,
  draw(s) {
    const { ctx, t } = s;
    const k = ease.outCubic(seg(t, 0, 1));
    rays(s, 0, s.bounds.t - 30, 11, 340, 26, Math.sin(t * 0.4) * 0.05, "255,240,200", 0.26 * k, Math.PI * 0.3, Math.PI * 0.7);
    light(s, 0, -10, 140 * k, "255,226,160", 0.35);
    const cross = new Path2D();
    cross.roundRect(-5, -64, 10, 112, 4);
    cross.roundRect(-34, -38, 68, 10, 4);
    ctx.save();
    ctx.scale(lerp(0.7, 1, k), lerp(0.7, 1, k));
    neon(s, cross, { rgb: "255,232,170", width: 2, glow: 18, fill: "rgba(255,240,200,0.85)", core: 0.8, alpha: k });
    ctx.restore();
    if (emitting(s)) {
      for (let i = rate(s, 14); i > 0; i--) {
        s.particles.add({ kind: Kind.Dot, x: s.range(-120, 120), y: s.range(40, 110), vx: s.range(-6, 6), vy: -s.range(16, 36), wob: 8, life: s.range(2, 3), r: s.range(1, 2.4), rgb: "255,230,170" });
      }
    }
  },
};

// ---------- Призрак ----------

const ghost: SceneDef = {
  id: "ghost",
  glow: "#d6f3ff",
  dur: 3.2,
  draw(s) {
    const { ctx, t } = s;
    const appear = ease.outCubic(seg(t, 0, 0.8));
    const flicker = 0.75 + 0.25 * Math.sin(t * 11) * Math.sin(t * 3.7);
    const x = Math.sin(t * 0.9) * 26;
    const y = Math.sin(t * 1.7) * 8 + lerp(30, 0, appear);
    const body = new Path2D();
    body.moveTo(-42, 44);
    body.lineTo(-42, -10);
    body.bezierCurveTo(-42, -66, 42, -66, 42, -10);
    body.lineTo(42, 44);
    for (let i = 0; i <= 8; i++) {
      const px = 42 - (84 * i) / 8;
      const py = 44 + (i % 2 === 0 ? 0 : 12) + Math.sin(t * 7 + i) * 4;
      body.lineTo(px, py);
    }
    body.closePath();
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.sin(t * 0.9) * 0.08);
    light(s, 0, 0, 100, "180,230,255", 0.3 * flicker);
    neon(s, body, {
      rgb: "200,240,255",
      width: 2.2,
      glow: 16,
      fill: rgrad(s, -10, -20, 4, 70, [
        [0, "rgba(255,255,255,0.75)"],
        [1, "rgba(160,210,240,0.25)"],
      ]),
      alpha: flicker,
    });
    for (const side of [-1, 1]) {
      ctx.fillStyle = "rgba(10,20,40,0.9)";
      ctx.beginPath();
      ctx.ellipse(side * 14, -14, 6, 10, 0, 0, TAU);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.ellipse(0, 10, 6, 8 + Math.sin(t * 4) * 2, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
    if (emitting(s) && s.rnd() < 0.5) {
      s.particles.add({ kind: Kind.Smoke, x: x + s.range(-30, 30), y: y + 50, vx: s.range(-10, 10), vy: s.range(10, 30), life: 1.4, r: 6, r2: 22, rgb: "200,235,255", a: 0.2 });
    }
  },
};

// ---------- Свет и сияние ----------

const shine: SceneDef = {
  id: "shine",
  glow: "#fff6d8",
  dur: 2.8,
  fixed: true,
  draw(s) {
    const { ctx, t } = s;
    const k = ease.outCubic(seg(t, 0, 0.6));
    const x = lerp(30, -20, seg(t, 0, s.dur));
    if (t < 0.05 && !s.state.flash) {
      s.state.flash = true;
      s.flash("255,250,230", 0.45, 260);
    }
    light(s, x, 0, 150 * k, "255,236,190", 0.45);
    light(s, x, 0, 40 * k, "255,255,255", 1);
    // Анаморфная полоса
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    s.alpha(0.8 * k);
    ctx.fillStyle = "rgba(190,220,255,1)";
    ctx.beginPath();
    ctx.ellipse(x, 0, 260 * k, 2.4, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
    rays(s, x, 0, 14, 120, 4, t * 0.3, "255,245,220", 0.35 * k);
    // Отражения в объективе по прямой через центр
    for (const [u, size, rgb] of [
      [-0.6, 16, "160,255,200"],
      [-1.2, 28, "160,200,255"],
      [-1.8, 10, "255,190,160"],
    ] as const) {
      const hx = x * u - 40 * u;
      const hy = 30 * u;
      ctx.save();
      s.alpha(0.25 * k);
      ctx.strokeStyle = `rgb(${rgb})`;
      ctx.fillStyle = `rgba(${rgb},0.25)`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let i = 0; i <= 6; i++) {
        const a = (i / 6) * TAU;
        if (i === 0) ctx.moveTo(hx + Math.cos(a) * size, hy + Math.sin(a) * size);
        else ctx.lineTo(hx + Math.cos(a) * size, hy + Math.sin(a) * size);
      }
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    sparkle(s, x, 0, 30 * k, k, "255,255,255", t * 0.4);
  },
};

export const spiritScenes: SceneDef[] = [angel, devil, pray, ghost, shine];
