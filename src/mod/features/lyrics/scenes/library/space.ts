// Космос: планета (с кольцами, Земля, Марс, Юпитер), галактика, ракета

import { Kind, TAU, ease, lerp, seg, type SceneDef } from "../engine";
import { light, neon, rgrad, sparkle, emitting, rate } from "../kit";

type PlanetLook = {
  base: [string, string, string];
  bands: string[];
  ring: boolean;
  atmosphere: string;
  spot?: string;
};

const LOOKS: Record<string, PlanetLook> = {
  ringed: {
    base: ["255,226,170", "214,150,90", "70,40,40"],
    bands: ["240,200,140", "200,130,80", "250,220,170", "180,110,70", "230,180,120"],
    ring: true,
    atmosphere: "255,200,140",
  },
  earth: {
    base: ["150,210,255", "40,110,200", "8,20,60"],
    bands: ["60,150,90", "40,120,200", "70,160,100", "30,100,190", "240,250,255"],
    ring: false,
    atmosphere: "120,200,255",
  },
  mars: {
    base: ["255,170,120", "200,80,40", "60,16,10"],
    bands: ["210,100,60", "180,70,40", "230,130,80", "160,60,30", "220,110,70"],
    ring: false,
    atmosphere: "255,140,100",
  },
  jupiter: {
    base: ["255,230,200", "210,160,120", "70,40,30"],
    bands: ["230,200,170", "190,120,80", "245,225,200", "170,100,70", "220,180,140"],
    ring: false,
    atmosphere: "255,220,180",
    spot: "200,80,60",
  },
};

const planet: SceneDef = {
  id: "planet",
  glow: "#ffcf8a",
  dur: 3.6,
  setup(s) {
    s.state.stars = Array.from({ length: 30 }, () => ({ x: s.range(-160, 160), y: s.range(-120, 120), r: s.range(0.6, 1.6), phase: s.range(0, TAU) }));
    s.state.spots = Array.from({ length: 9 }, () => ({ lat: s.range(-0.8, 0.8), lon: s.range(0, TAU), size: s.range(0.08, 0.2) }));
  },
  draw(s) {
    const { ctx, t } = s;
    const look = LOOKS[s.variant] ?? LOOKS.ringed!;
    const appear = ease.outCubic(seg(t, 0, 0.9));
    const R = 54;
    const spin = t * 0.5;

    for (const star of s.state.stars as Array<{ x: number; y: number; r: number; phase: number }>) {
      const twinkle = 0.5 + 0.5 * Math.sin(t * 2 + star.phase);
      light(s, star.x, star.y, star.r * 3, "255,255,255", twinkle * appear * 0.8);
    }

    ctx.save();
    ctx.translate(0, lerp(20, 0, appear));
    ctx.scale(lerp(0.6, 1, appear), lerp(0.6, 1, appear));
    const tilt = -0.32;

    const drawRing = (front: boolean) => {
      if (!look.ring) return;
      ctx.save();
      ctx.rotate(tilt);
      ctx.beginPath();
      if (front) ctx.rect(-200, 0, 400, 200);
      else ctx.rect(-200, -200, 400, 200);
      ctx.clip();
      for (const [radius, width, alpha] of [
        [96, 10, 0.55],
        [80, 6, 0.75],
        [110, 3, 0.4],
      ] as const) {
        ctx.save();
        s.alpha(alpha);
        ctx.strokeStyle = "rgb(240,214,170)";
        ctx.lineWidth = width;
        s.glow("rgb(255,220,170)", 8);
        ctx.beginPath();
        ctx.ellipse(0, 0, radius, radius * 0.26, 0, 0, TAU);
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    };

    drawRing(false);
    light(s, 0, 0, R * 1.8, look.atmosphere, 0.45);

    // Шар: полосы и пятна прокручиваются, края темнее
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, TAU);
    ctx.clip();
    ctx.fillStyle = rgrad(s, 0, 0, 0, R, [
      [0, `rgb(${look.base[1]})`],
      [1, `rgb(${look.base[2]})`],
    ]);
    ctx.fillRect(-R, -R, R * 2, R * 2);
    ctx.rotate(-0.25);
    look.bands.forEach((rgb, index) => {
      const y = -R + ((index + 0.5) / look.bands.length) * R * 2;
      const height = (R * 2) / look.bands.length;
      ctx.save();
      s.alpha(0.55);
      ctx.fillStyle = `rgb(${rgb})`;
      ctx.beginPath();
      for (let x = -R; x <= R; x += 4) {
        const wave = Math.sin(x * 0.12 + spin * 3 + index) * 2.5;
        if (x === -R) ctx.moveTo(x, y - height * 0.32 + wave);
        else ctx.lineTo(x, y - height * 0.32 + wave);
      }
      for (let x = R; x >= -R; x -= 4) ctx.lineTo(x, y + height * 0.32 + Math.sin(x * 0.1 - spin * 2 + index) * 2.5);
      ctx.fill();
      ctx.restore();
    });
    // Пятна на поверхности проходят по кругу и сжимаются у края
    for (const spot of s.state.spots as Array<{ lat: number; lon: number; size: number }>) {
      const lon = spot.lon + spin;
      const depth = Math.cos(lon);
      if (depth <= 0) continue;
      const x = Math.sin(lon) * R * Math.cos(spot.lat);
      const y = spot.lat * R;
      ctx.save();
      s.alpha(0.5 * depth);
      ctx.fillStyle = `rgb(${look.bands[0]})`;
      ctx.beginPath();
      ctx.ellipse(x, y, R * spot.size * depth, R * spot.size * 0.6, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    if (look.spot) {
      const lon = 1 + spin;
      const depth = Math.cos(lon);
      if (depth > 0) {
        ctx.save();
        s.alpha(0.85 * depth);
        ctx.fillStyle = `rgb(${look.spot})`;
        ctx.beginPath();
        ctx.ellipse(Math.sin(lon) * R * 0.9, 16, 12 * depth, 7, 0, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
    }
    ctx.rotate(0.25);
    // Свет сверху слева, тень справа снизу
    s.alpha(1);
    ctx.fillStyle = rgrad(s, -R * 0.35, -R * 0.35, R * 0.1, R * 1.25, [
      [0, "rgba(255,255,255,0.25)"],
      [0.5, "rgba(0,0,0,0)"],
      [1, "rgba(0,0,10,0.85)"],
    ]);
    ctx.fillRect(-R, -R, R * 2, R * 2);
    ctx.restore();

    const sphere = new Path2D();
    sphere.arc(0, 0, R, 0, TAU);
    neon(s, sphere, { rgb: look.atmosphere, width: 1.6, glow: 14, core: 0.25 });
    drawRing(true);

    // Спутник
    const orbit = t * 1.1;
    const mx = Math.cos(orbit) * 92;
    const my = Math.sin(orbit) * 26 - 8;
    if (Math.sin(orbit) > 0 || Math.abs(mx) > R) {
      light(s, mx, my, 9, "230,230,255", 0.8);
      ctx.fillStyle = "rgb(220,220,235)";
      ctx.beginPath();
      ctx.arc(mx, my, 4, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  },
};

// ---------- Галактика ----------

const galaxy: SceneDef = {
  id: "galaxy",
  glow: "#c9a2ff",
  dur: 3.6,
  setup(s) {
    const stars: Array<{ r: number; a: number; rgb: string; size: number }> = [];
    for (let i = 0; i < 520; i++) {
      const arm = i % 3;
      const r = Math.pow(s.rnd(), 0.7) * 100;
      const a = (arm / 3) * TAU + r * 0.055 + s.range(-0.35, 0.35) * (1 - r / 140);
      const k = r / 100;
      const rgb = k < 0.2 ? "255,240,220" : k < 0.55 ? (s.rnd() < 0.5 ? "200,170,255" : "255,170,220") : s.rnd() < 0.5 ? "140,180,255" : "190,150,255";
      stars.push({ r, a, rgb, size: s.range(0.8, 2.2) * (1.2 - k * 0.5) });
    }
    s.state.stars = stars;
  },
  draw(s) {
    const { ctx, t } = s;
    const grow = ease.outCubic(seg(t, 0, 1.2));
    ctx.save();
    ctx.rotate(-0.35);
    ctx.scale(1, 0.48);
    ctx.globalCompositeOperation = "lighter";
    light(s, 0, 0, 120 * grow, "150,110,255", 0.35);
    for (const star of s.state.stars as Array<{ r: number; a: number; rgb: string; size: number }>) {
      // Внутренние звёзды вращаются быстрее
      const angle = star.a + t * (0.9 / Math.sqrt(star.r + 8)) * 3 - (1 - grow) * 2;
      const r = star.r * grow;
      const x = Math.cos(angle) * r * 1.2;
      const y = Math.sin(angle) * r * 1.2;
      s.alpha(0.85);
      ctx.fillStyle = `rgb(${star.rgb})`;
      ctx.fillRect(x - star.size / 2, y - star.size / 2, star.size, star.size);
    }
    ctx.restore();
    light(s, 0, 0, 44 * grow, "255,235,210", 0.9);
    light(s, 0, 0, 14 * grow, "255,255,255", 1);
  },
};

// ---------- Ракета ----------

const ROCKET_BODY = "M 0 -70 C 16 -54 22 -30 22 0 L 22 34 L -22 34 L -22 0 C -22 -30 -16 -54 0 -70 Z";
const ROCKET_FINS = "M -22 8 L -40 38 L -40 50 L -22 36 Z M 22 8 L 40 38 L 40 50 L 22 36 Z";
const ROCKET_NOZZLE = "M -13 34 L 13 34 L 17 46 L -17 46 Z";

const rocket: SceneDef = {
  id: "rocket",
  glow: "#ffb35c",
  dur: 3,
  draw(s) {
    const { ctx, t } = s;
    const ignite = seg(t, 0.2, 0.7);
    const lift = Math.max(0, t - 0.75);
    const y = 10 - lift * lift * 80;
    const shake = ignite > 0 && lift < 0.6 ? Math.sin(t * 70) * 1.6 : 0;

    if (t >= 0.2 && !s.state.ignited) {
      s.state.ignited = true;
      s.impact(0.4);
    }
    if (ignite > 0 && emitting(s)) {
      for (let i = rate(s, 140); i > 0; i--) {
        const hot = s.rnd();
        s.particles.add({
          kind: Kind.Dot,
          x: shake + s.range(-8, 8),
          y: y + 50,
          vx: s.range(-30, 30),
          vy: s.range(180, 300),
          drag: 2,
          life: s.range(0.25, 0.5),
          r: s.range(7, 12),
          r2: 3,
          rgb: hot > 0.6 ? "255,240,200" : hot > 0.25 ? "255,160,60" : "255,90,40",
          a: 0.6,
        });
      }
      for (let i = rate(s, 26); i > 0; i--) {
        s.particles.add({
          kind: Kind.Smoke,
          x: shake + s.range(-14, 14),
          y: Math.min(110, y + 70),
          vx: s.range(-90, 90),
          vy: s.range(-10, 30),
          drag: 1.4,
          life: s.range(1.2, 2),
          r: 10,
          r2: s.range(30, 50),
          rgb: "200,200,210",
          a: 0.3,
        });
      }
    }
    ctx.save();
    ctx.translate(shake, y);
    ctx.scale(0.9, 0.9);
    const hull = rgrad(s, -8, -20, 2, 70, [
      [0, "rgba(240,244,255,0.95)"],
      [1, "rgba(90,100,130,0.95)"],
    ]);
    neon(s, ROCKET_FINS, { rgb: "255,90,90", width: 2, glow: 8, fill: "rgba(160,30,40,0.95)" });
    neon(s, ROCKET_BODY, { rgb: "220,230,255", width: 2.2, glow: 10, fill: hull });
    neon(s, ROCKET_NOZZLE, { rgb: "180,190,210", width: 1.6, glow: 4, fill: "rgba(50,55,70,0.95)", core: 0.3 });
    const window = new Path2D();
    window.arc(0, -20, 9, 0, TAU);
    neon(s, window, { rgb: "120,210,255", width: 2, glow: 10, fill: "rgba(40,120,200,0.9)" });
    light(s, 0, 54, 34 * ignite, "255,170,80", ignite);
    ctx.restore();
    if (lift > 0.2) sparkle(s, s.range(-60, 60), s.range(-100, 100), 4, 0.6);
  },
};

export const spaceScenes: SceneDef[] = [planet, galaxy, rocket];
