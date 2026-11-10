// Оружие, взрывы, полиция, тюрьма, кровь, смерть

import { Kind, TAU, clamp01, ease, lerp, pulse, rgba, seg, wobble, type SceneApi, type SceneDef } from "../engine";
import { boltPoints, hgrad, light, line, neon, rgrad, sheen, sparkle, starPath, vgrad } from "../kit";

// ---------- Пистолет ----------

const GUN_SLIDE = "M -64 -32 H 54 Q 62 -32 62 -24 V -12 H -64 Z";
const GUN_FRAME =
  "M -64 -12 H 50 V -4 H 14 C 14 10 8 18 -4 18 H -14 C -17 18 -19 16 -20 13 L -26 50 C -27 57 -31 61 -38 61 H -53 C -59 61 -62 57 -61 51 L -54 -4 H -64 Z " +
  "M 8 -4 C 8 6 4 12 -4 12 H -10 C -12 12 -13.5 10 -13.5 7 V -4 Z";
const GUN_DETAILS = "M -56 -29 V -15 M -51 -29 V -15 M -46 -29 V -15 M -41 -29 V -15 M 10 -32 H 26 M -2 -4 C -1 2 -3 7 -7 9";
const GUN_GRIP_TEXTURE = "M -50 8 L -32 8 M -51 18 L -31 18 M -52 28 L -30 28 M -53 38 L -29 38 M -54 48 L -28 48";
const MUZZLE = { x: 63, y: -22 };
const PORT = { x: 18, y: -33 };

const gun: SceneDef = {
  id: "gun",
  glow: "#ffc061",
  dur: 2.9,
  setup(s) {
    const shots = [0.62, 1.08];
    if (s.power > 1.2) shots.push(1.5);
    s.state.shots = shots;
    s.state.fired = 0;
    s.state.flashes = [] as Array<{ t: number; seed: number }>;
  },
  draw(s) {
    const { ctx, t } = s;
    const shots: number[] = [...s.state.shots, ...s.hits.map((hit) => hit + 0.05)];

    // Отдача: затвор уходит назад, ствол подбрасывает вверх
    let recoil = 0;
    let climb = 0;
    for (const shot of shots) {
      recoil += pulse(t, shot, 0.02, 0.09);
      climb += pulse(t, shot, 0.03, 0.2);
    }
    const aim = ease.outBack(seg(t, 0, 0.55), 1.2);
    const angle = lerp(0.5, 0, aim) + climb * 0.26 + wobble(t, 0, 1.2, 1.5) * 0.02;
    const gx = lerp(40, 10, aim) + recoil * 7;
    const gy = 6 + Math.sin(t * 1.6) * 2;

    // Пистолет смотрит влево, на текст
    const toWorld = (px: number, py: number) => {
      const sx = -px;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      return [gx + sx * cos - py * sin, gy + sx * sin + py * cos] as const;
    };

    // Выстрелы: вспышка, трассер, гильза, дым
    while (s.state.fired < shots.length && t >= shots[s.state.fired]!) {
      const [mx, my] = toWorld(MUZZLE.x, MUZZLE.y);
      const direction = Math.PI + angle;
      s.state.flashes.push({ t: shots[s.state.fired]!, seed: s.rnd() });
      s.flash("255,196,120", 0.55, 240, mx, my);
      s.impact(0.9);
      s.particles.add({ kind: Kind.Spark, x: mx, y: my, vx: Math.cos(direction) * 3200, vy: Math.sin(direction) * 3200, life: 0.5, r: 2.4, rgb: "255,236,190" });
      s.particles.burst(14, mx, my, { kind: Kind.Spark, speed: [260, 720], angle: direction, spread: 0.35, lifeRange: [0.12, 0.3], r: 1.4, rgb: "255,200,110", drag: 3 }, s.rnd);
      for (let i = 0; i < 7; i++) {
        s.particles.add({
          kind: Kind.Smoke,
          x: mx + s.range(-4, 4),
          y: my + s.range(-4, 4),
          vx: Math.cos(direction) * s.range(20, 70),
          vy: s.range(-40, -14),
          drag: 1.2,
          life: s.range(1.1, 1.8),
          r: 5,
          r2: s.range(20, 34),
          rgb: "205,208,220",
          a: 0.28,
          wob: 10,
          wf: 0.8,
        });
      }
      const [px, py] = toWorld(PORT.x, PORT.y);
      s.particles.add({ kind: Kind.Shard, x: px, y: py, vx: s.range(70, 130), vy: s.range(-230, -170), g: 640, life: 1.3, r: 1, rgb: "226,180,90", w: 7, h: 3, vr: s.range(12, 20) });
      s.state.fired++;
    }

    ctx.save();
    ctx.translate(gx, gy);
    ctx.rotate(angle);
    ctx.scale(-1, 1);

    const body = vgrad(s, -32, 61, [
      [0, "rgba(58,66,82,0.95)"],
      [1, "rgba(16,19,27,0.95)"],
    ]);
    const draw = ease.outCubic(seg(t, 0, 0.7));
    neon(s, GUN_FRAME, { rgb: "170,196,235", width: 2, glow: 10, fill: body, draw, evenodd: true });
    ctx.save();
    ctx.translate(-recoil * 9, 0);
    neon(s, GUN_SLIDE, { rgb: "205,222,250", width: 2.2, glow: 11, fill: body, draw });
    neon(s, GUN_DETAILS, { rgb: "150,175,215", width: 1.1, glow: 4, core: 0.3, alpha: draw });
    sheen(s, new Path2D(GUN_SLIDE), seg(t, 0.25, 0.85), -80, 80, 60, 0.4);
    ctx.restore();
    neon(s, GUN_GRIP_TEXTURE, { rgb: "120,140,175", width: 1, glow: 2, core: 0, alpha: 0.6 * draw });

    // Пламя у дула
    for (const flash of s.state.flashes as Array<{ t: number; seed: number }>) {
      const age = t - flash.t;
      if (age < 0 || age > 0.12) continue;
      const k = 1 - age / 0.12;
      let seed = flash.seed;
      const jitter = () => {
        seed = (seed * 9301 + 49297) % 233280;
        return seed / 233280;
      };
      ctx.save();
      ctx.translate(MUZZLE.x + 6, MUZZLE.y);
      ctx.globalCompositeOperation = "lighter";
      s.alpha(k);
      const star = starPath(7, 40 * (0.7 + k * 0.5), 9, 0, jitter);
      ctx.fillStyle = rgrad(s, 0, 0, 0, 40, [
        [0, "rgba(255,255,240,1)"],
        [0.35, "rgba(255,214,120,0.95)"],
        [1, "rgba(255,120,40,0)"],
      ]);
      ctx.scale(1.6, 0.8);
      ctx.fill(star);
      ctx.restore();
      light(s, MUZZLE.x + 10, MUZZLE.y, 70 * k, "255,190,110", k);
    }
    ctx.restore();
  },
};

// ---------- Нож ----------

const KNIFE_BLADE = "M -8 -14 L 66 -14 Q 86 -12 98 -2 Q 82 7 60 9 L -8 9 Z";
const KNIFE_GUARD = "M -16 -21 Q -8 -22 -6 -18 V 13 Q -8 17 -16 16 Z";
const KNIFE_HANDLE = "M -16 -11 H -82 Q -94 -10 -94 -1 Q -94 9 -82 10 H -16 Z";
const KNIFE_LINES = "M 0 -7 H 56 M -60 -1 m -3 0 a 3 3 0 1 0 6 0 a 3 3 0 1 0 -6 0 M -36 -1 m -3 0 a 3 3 0 1 0 6 0 a 3 3 0 1 0 -6 0";

const knife: SceneDef = {
  id: "knife",
  glow: "#d8ecff",
  dur: 2.6,
  draw(s) {
    const { ctx, t } = s;
    const spin = ease.outCubic(seg(t, 0, 0.7));
    const slash = seg(t, 1.15, 1.45);
    const swing = Math.sin(slash * Math.PI) * 0.9;
    const angle = lerp(-TAU * 1.5, -0.35, spin) + swing;

    if (t >= 1.2 && !s.state.slashed) {
      s.state.slashed = true;
      s.impact(0.6);
      s.particles.burst(22, -20, 10, { kind: Kind.Spark, speed: [120, 420], angle: Math.PI * 0.85, spread: 0.6, lifeRange: [0.2, 0.5], r: 1.3, rgb: "220,240,255", drag: 3 }, s.rnd);
    }

    // След удара: светлая дуга
    if (slash > 0 && slash < 1) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.lineCap = "round";
      for (let i = 0; i < 14; i++) {
        const k = i / 14;
        const a0 = lerp(-2.4, 0.9, ease.outCubic(slash)) - k * 1.2;
        s.alpha((1 - k) * Math.sin(slash * Math.PI) * 0.8);
        ctx.strokeStyle = "rgb(210,235,255)";
        ctx.lineWidth = 7 * (1 - k);
        s.glow("rgb(140,200,255)", 12);
        ctx.beginPath();
        ctx.arc(0, 0, 96, a0 - 0.12, a0);
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.save();
    ctx.translate(lerp(60, 6, spin), lerp(-40, 0, spin));
    ctx.rotate(angle);
    const steel = vgrad(s, -14, 9, [
      [0, "rgba(235,242,255,0.55)"],
      [0.55, "rgba(120,138,165,0.35)"],
      [1, "rgba(210,225,245,0.55)"],
    ]);
    neon(s, KNIFE_BLADE, { rgb: "220,236,255", width: 2, glow: 12, fill: steel });
    neon(s, KNIFE_GUARD, { rgb: "190,170,140", width: 1.8, glow: 6, fill: "rgba(70,60,50,0.9)" });
    neon(s, KNIFE_HANDLE, { rgb: "220,90,90", width: 2, glow: 8, fill: "rgba(36,18,22,0.92)" });
    neon(s, KNIFE_LINES, { rgb: "200,215,235", width: 1, glow: 3, core: 0.2, alpha: 0.7 });
    sheen(s, new Path2D(KNIFE_BLADE), seg(t, 0.7, 1.1), -10, 100, 40, 0.9);
    if (t > 0.75 && t < 1.1) sparkle(s, lerp(-5, 96, seg(t, 0.7, 1.1)), -12, 12, Math.sin(seg(t, 0.75, 1.1) * Math.PI));
    ctx.restore();
  },
};

// ---------- Взрыв и удар ----------

const explosion: SceneDef = {
  id: "explosion",
  glow: "#ffb35c",
  dur: 2.6,
  fixed: true,
  setup(s) {
    s.state.booms = [0.12];
    s.state.done = 0;
  },
  draw(s) {
    const { ctx, t } = s;
    const impactOnly = s.variant === "impact";
    const booms: number[] = [...s.state.booms, ...s.hits];

    while (s.state.done < booms.length && t >= booms[s.state.done]!) {
      const x = s.state.done === 0 ? 0 : s.range(-40, 40);
      const y = s.state.done === 0 ? 0 : s.range(-30, 30);
      s.state.done++;
      s.impact(impactOnly ? 0.9 : 1.3);
      s.flash(impactOnly ? "255,255,255" : "255,210,150", impactOnly ? 0.5 : 0.9, impactOnly ? 200 : 300, x, y);
      s.particles.add({ kind: Kind.Ring, x, y, r: 8, r2: 170, life: 0.65, w: 3, rgb: "255,220,170", a: 0.7 });
      s.particles.add({ kind: Kind.Ring, x, y, r: 4, r2: 120, life: 0.55, w: 3, rgb: "255,170,90", delay: 0.07 });
      if (impactOnly) {
        s.particles.burst(26, x, y, { kind: Kind.Spark, speed: [300, 700], lifeRange: [0.15, 0.35], r: 2, rgb: "255,255,255", drag: 4 }, s.rnd);
        continue;
      }
      // Огненный шар, обломки и дым
      for (let i = 0; i < 70; i++) {
        const angle = s.rnd() * TAU;
        const speed = s.range(30, 230);
        const hot = s.rnd();
        s.particles.add({
          kind: Kind.Dot,
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed * 0.8,
          g: -50,
          drag: 2.6,
          life: s.range(0.5, 1.3),
          r: s.range(6, 12),
          r2: s.range(14, 24),
          rgb: hot > 0.85 ? "255,236,190" : hot > 0.45 ? "255,140,50" : "220,60,30",
          a: 0.42,
        });
      }
      s.particles.burst(44, x, y, { kind: Kind.Spark, speed: [200, 560], lifeRange: [0.5, 1.2], r: 1.6, rgb: "255,200,110", g: 280, drag: 1.1 }, s.rnd);
      for (let i = 0; i < 16; i++) {
        const angle = s.rnd() * TAU;
        s.particles.add({
          kind: Kind.Smoke,
          x: x + Math.cos(angle) * 20,
          y: y + Math.sin(angle) * 14,
          vx: Math.cos(angle) * s.range(20, 60),
          vy: s.range(-50, -20),
          drag: 0.8,
          life: s.range(1.8, 2.6),
          r: 16,
          r2: s.range(44, 70),
          rgb: "70,58,58",
          a: 0.5,
          delay: s.range(0.15, 0.4),
        });
      }
    }

    // Ядро вспышки
    for (const boom of booms) {
      const age = t - boom;
      if (age < 0 || age > 0.8) continue;
      const k = age / 0.8;
      light(s, 0, 0, lerp(30, impactOnly ? 90 : 130, ease.outCubic(k)), impactOnly ? "255,255,255" : "255,170,90", (1 - k) ** 2 * 0.8);
      if (impactOnly && age < 0.35) {
        // Комиксовый удар: рваная звезда и линии скорости
        const q = age / 0.35;
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        s.alpha(1 - q);
        ctx.fillStyle = "rgba(255,250,220,0.9)";
        ctx.scale(0.6 + q * 0.6, 0.6 + q * 0.6);
        let seed = boom * 1000;
        ctx.fill(starPath(12, 70, 26, 0, () => ((seed = (seed * 9301 + 49297) % 233280), seed / 233280)));
        ctx.restore();
        ctx.save();
        s.alpha((1 - q) * 0.9);
        ctx.strokeStyle = "rgb(255,255,255)";
        ctx.lineWidth = 2.5;
        ctx.lineCap = "round";
        for (let i = 0; i < 16; i++) {
          const angle = (i / 16) * TAU + 0.2;
          const r0 = 60 + q * 70;
          ctx.beginPath();
          ctx.moveTo(Math.cos(angle) * r0, Math.sin(angle) * r0);
          ctx.lineTo(Math.cos(angle) * (r0 + 40), Math.sin(angle) * (r0 + 40));
          ctx.stroke();
        }
        ctx.restore();
      }
    }
  },
};

// ---------- Полиция: мигалки ----------

const police: SceneDef = {
  id: "police",
  glow: "#7fa8ff",
  dur: 3.2,
  draw(s) {
    const { ctx, t } = s;
    // Мигаем не чаще трёх раз в секунду, без резких стробоскопов
    const phase = (t * 2.6) % 1;
    const redOn = 0.5 + 0.5 * Math.cos(phase * TAU);
    const blueOn = 1 - redOn;
    const turn = t * 3.4;

    // Лучи вращаются и проходят по всей панели
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const [rgb, offset, power] of [
      ["255,50,70", 0, redOn],
      ["60,110,255", Math.PI, blueOn],
    ] as const) {
      const angle = turn + offset;
      const length = 520;
      ctx.save();
      ctx.rotate(angle);
      const gradient = ctx.createLinearGradient(0, 0, length, 0);
      gradient.addColorStop(0, rgba(rgb, 0.4 * (0.4 + power * 0.6)));
      gradient.addColorStop(1, rgba(rgb, 0));
      s.alpha(1);
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(length, -90);
      ctx.lineTo(length, 90);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    // Сама мигалка
    const bar = new Path2D();
    bar.roundRect(-70, -16, 140, 32, 14);
    neon(s, bar, { rgb: "200,210,230", width: 1.6, glow: 4, fill: "rgba(20,22,30,0.92)", core: 0.3 });
    const left = new Path2D();
    left.roundRect(-64, -11, 60, 22, 9);
    const right = new Path2D();
    right.roundRect(4, -11, 60, 22, 9);
    neon(s, left, { rgb: "255,70,90", width: 1.6, glow: 14, fill: rgba("255,40,60", 0.35 + redOn * 0.6), core: redOn * 0.8 });
    neon(s, right, { rgb: "90,140,255", width: 1.6, glow: 14, fill: rgba("50,100,255", 0.35 + blueOn * 0.6), core: blueOn * 0.8 });
    light(s, -34, 0, 70 + redOn * 50, "255,60,80", 0.5 * redOn + 0.15);
    light(s, 34, 0, 70 + blueOn * 50, "70,120,255", 0.5 * blueOn + 0.15);
  },
};

// ---------- Тюрьма: решётка ----------

const prison: SceneDef = {
  id: "prison",
  glow: "#c9d3e0",
  dur: 3,
  draw(s) {
    const { ctx, t } = s;
    const bars = 7;
    // Луч прожектора сверху
    const sway = Math.sin(t * 0.9) * 0.25;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.rotate(sway);
    const beam = ctx.createLinearGradient(0, -130, 0, 110);
    beam.addColorStop(0, "rgba(230,235,255,0.35)");
    beam.addColorStop(1, "rgba(230,235,255,0)");
    s.alpha(1);
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(-10, -130);
    ctx.lineTo(10, -130);
    ctx.lineTo(80, 110);
    ctx.lineTo(-80, 110);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    let landed = 0;
    for (let i = 0; i < bars; i++) {
      const start = 0.1 + i * 0.05;
      const k = seg(t, start, start + 0.45);
      // Падение с отскоком
      const drop = k < 1 ? ease.inCubic(k) : 1;
      const bounce = k >= 1 ? wobble(t, start + 0.45, 4, 9) * 8 : 0;
      const y = lerp(-260, 0, drop) - Math.abs(bounce);
      if (k >= 1) landed++;
      const x = -78 + (156 / (bars - 1)) * i;
      const bar = new Path2D();
      bar.roundRect(x - 4.5, -100 + y, 9, 200, 4.5);
      neon(s, bar, {
        rgb: "200,212,230",
        width: 1.6,
        glow: 8,
        fill: hgrad(s, x - 4.5, x + 4.5, [
          [0, "rgba(60,68,82,0.95)"],
          [0.4, "rgba(170,182,200,0.95)"],
          [1, "rgba(40,46,58,0.95)"],
        ]),
        core: 0.3,
      });
    }
    if (landed === bars && !s.state.slam) {
      s.state.slam = true;
      s.impact(0.8);
      s.particles.burst(18, 0, 100, { kind: Kind.Smoke, speed: [30, 90], angle: -Math.PI / 2, spread: 1.4, lifeRange: [0.9, 1.5], r: 8, r2: 28, rgb: "180,180,190", a: 0.3, drag: 1.5 }, s.rnd);
      s.particles.burst(16, 0, 100, { kind: Kind.Spark, speed: [120, 320], angle: -Math.PI / 2, spread: 1.2, lifeRange: [0.2, 0.5], r: 1.2, rgb: "255,230,180", g: 500 }, s.rnd);
    }
    // Поперечины
    const cross = clamp01(seg(t, 0.55, 0.85));
    if (cross > 0) {
      for (const y of [-70, 70]) {
        const rail = new Path2D();
        rail.roundRect(-90 * cross, y - 5, 180 * cross, 10, 4);
        neon(s, rail, { rgb: "190,200,220", width: 1.4, glow: 6, fill: "rgba(70,78,92,0.95)", core: 0.25 });
      }
    }
  },
};

// ---------- Кровь ----------

const DROP = "M 0 -14 C 4 -6 9 0 9 6 C 9 12 5 16 0 16 C -5 16 -9 12 -9 6 C -9 0 -4 -6 0 -14 Z";

const blood: SceneDef = {
  id: "blood",
  glow: "#ff3b4e",
  dur: 3.2,
  setup(s) {
    s.state.drops = [0.2, 0.75, 1.3].map((start, index) => ({
      start,
      x: [-14, 22, -36][index]!,
      landed: false,
    }));
    s.state.drips = Array.from({ length: 5 }, (_, index) => ({
      x: -70 + index * 34 + s.range(-8, 8),
      speed: s.range(0.5, 1),
      length: s.range(30, 90),
    }));
    s.state.splats = [] as Array<{ x: number; t: number }>;
  },
  draw(s) {
    const { ctx, t } = s;
    const surface = 74;

    // Потёки сверху
    for (const drip of s.state.drips as Array<{ x: number; speed: number; length: number }>) {
      const k = ease.outCubic(seg(t, 0, 2.6 / drip.speed));
      const bottom = -110 + drip.length * k;
      ctx.save();
      s.alpha(0.9);
      ctx.fillStyle = vgrad(s, -110, bottom + 8, [
        [0, "rgba(120,0,16,0.95)"],
        [1, "rgba(200,16,40,0.95)"],
      ]);
      ctx.beginPath();
      ctx.moveTo(drip.x - 4, -112);
      ctx.lineTo(drip.x + 4, -112);
      ctx.quadraticCurveTo(drip.x + 1.6, -100, drip.x + 1.6, bottom - 6);
      ctx.bezierCurveTo(drip.x + 5, bottom - 3, drip.x + 5, bottom + 5, drip.x, bottom + 5);
      ctx.bezierCurveTo(drip.x - 5, bottom + 5, drip.x - 5, bottom - 3, drip.x - 1.6, bottom - 6);
      ctx.quadraticCurveTo(drip.x - 1.6, -100, drip.x - 4, -112);
      ctx.closePath();
      s.glow("rgb(255,30,50)", 6);
      ctx.fill();
      ctx.restore();
    }

    // Капли падают и разбиваются
    for (const drop of s.state.drops as Array<{ start: number; x: number; landed: boolean }>) {
      const age = t - drop.start;
      if (age < 0) continue;
      const fall = Math.min(1, (age / 0.55) ** 2);
      const y = lerp(-90, surface - 14, fall);
      if (fall < 1) {
        ctx.save();
        ctx.translate(drop.x, y);
        ctx.scale(1, 1 + fall * 0.35);
        neon(s, DROP, {
          rgb: "255,60,80",
          width: 1.4,
          glow: 10,
          fill: rgrad(s, -3, -2, 1, 16, [
            [0, "rgba(255,120,130,1)"],
            [0.4, "rgba(200,10,36,1)"],
            [1, "rgba(110,0,14,1)"],
          ]),
          core: 0.25,
        });
        ctx.restore();
      } else if (!drop.landed) {
        drop.landed = true;
        s.state.splats.push({ x: drop.x, t });
        s.impact(0.25);
        s.particles.burst(14, drop.x, surface, { kind: Kind.Dot, speed: [60, 170], angle: -Math.PI / 2, spread: 1.2, lifeRange: [0.35, 0.7], r: 2.2, r2: 1.2, rgb: "230,20,45", g: 520, a: 0.9 }, s.rnd);
      }
    }

    // Лужицы и кольца брызг
    for (const splat of s.state.splats as Array<{ x: number; t: number }>) {
      const age = t - splat.t;
      const grow = ease.outCubic(seg(age, 0, 0.6));
      ctx.save();
      s.alpha(0.9);
      ctx.fillStyle = rgrad(s, splat.x, surface, 0, 26, [
        [0, "rgba(170,8,30,0.95)"],
        [1, "rgba(90,0,12,0.6)"],
      ]);
      ctx.beginPath();
      ctx.ellipse(splat.x, surface, 26 * grow, 6 * grow, 0, 0, TAU);
      ctx.fill();
      if (age < 0.5) {
        const k = age / 0.5;
        s.alpha(1 - k);
        ctx.strokeStyle = "rgb(255,70,90)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.ellipse(splat.x, surface, 12 + k * 40, 3 + k * 9, 0, 0, TAU);
        ctx.stroke();
      }
      ctx.restore();
    }
  },
};

// ---------- Череп ----------

const SKULL_HEAD =
  "M 0 -72 C 42 -72 64 -44 64 -8 C 64 12 56 24 46 30 L 44 46 C 44 52 38 56 32 56 L -32 56 C -38 56 -44 52 -44 46 L -46 30 C -56 24 -64 12 -64 -8 C -64 -44 -42 -72 0 -72 Z";
const SKULL_JAW = "M -34 58 L 34 58 C 36 70 30 80 18 82 L -18 82 C -30 80 -36 70 -34 58 Z";
const SKULL_EYES =
  "M -42 0 C -42 -18 -30 -24 -18 -22 C -8 -20 -4 -10 -6 2 C -8 14 -18 18 -28 16 C -38 14 -42 10 -42 0 Z " +
  "M 42 0 C 42 -18 30 -24 18 -22 C 8 -20 4 -10 6 2 C 8 14 18 18 28 16 C 38 14 42 10 42 0 Z";
const SKULL_NOSE = "M 0 20 L -8 36 Q 0 40 8 36 Z";
const SKULL_TEETH = "M -24 44 V 56 M -16 44 V 56 M -8 44 V 56 M 0 44 V 56 M 8 44 V 56 M 16 44 V 56 M 24 44 V 56";
const SKULL_LOWER = "M -20 58 V 68 M -10 58 V 70 M 0 58 V 70 M 10 58 V 70 M 20 58 V 68";
const SKULL_CRACK = "M 18 -70 L 12 -54 L 20 -44 L 12 -32";

const skull: SceneDef = {
  id: "skull",
  glow: "#ff4d63",
  dur: 3.2,
  draw(s) {
    const { ctx, t } = s;
    const rise = ease.outCubic(seg(t, 0, 0.8));
    const float = Math.sin(t * 2) * 3;
    const laugh = t > 1.1 && t < 1.9 ? Math.abs(Math.sin((t - 1.1) * 16)) * 6 : 0;
    const eyes = ease.outCubic(seg(t, 0.55, 0.95));
    const flicker = 0.8 + 0.2 * Math.sin(t * 23) * Math.sin(t * 7);

    // Дым вокруг
    if (s.leaving < 0.5 && s.rnd() < 0.5) {
      s.particles.add({
        kind: Kind.Smoke,
        x: s.range(-60, 60),
        y: s.range(40, 90),
        vy: s.range(-40, -20),
        vx: s.range(-10, 10),
        life: s.range(1.4, 2.2),
        r: 10,
        r2: s.range(30, 46),
        rgb: "120,40,60",
        a: 0.22,
        wob: 14,
      });
    }

    ctx.save();
    ctx.translate(0, lerp(50, 0, rise) + float - 6);
    ctx.scale(0.92, 0.92);
    const bone = vgrad(s, -72, 82, [
      [0, "rgba(64,56,58,0.95)"],
      [1, "rgba(22,16,20,0.95)"],
    ]);
    neon(s, SKULL_HEAD, { rgb: "240,232,225", width: 2.2, glow: 10, fill: bone, draw: rise });
    ctx.save();
    ctx.translate(0, laugh);
    neon(s, SKULL_JAW, { rgb: "230,220,212", width: 2, glow: 8, fill: bone, draw: rise });
    neon(s, SKULL_LOWER, { rgb: "220,210,200", width: 1.2, glow: 3, core: 0.2, alpha: rise });
    ctx.restore();
    neon(s, SKULL_EYES, { rgb: "240,232,225", width: 1.8, glow: 6, fill: "rgba(6,2,4,0.96)", draw: rise });
    neon(s, SKULL_NOSE, { rgb: "240,232,225", width: 1.6, glow: 5, fill: "rgba(6,2,4,0.96)", draw: rise });
    neon(s, SKULL_TEETH, { rgb: "220,210,200", width: 1.2, glow: 3, core: 0.2, alpha: rise });
    neon(s, SKULL_CRACK, { rgb: "200,190,185", width: 1, glow: 2, core: 0, alpha: rise * 0.7 });
    // Огонь в глазницах
    light(s, -24, -2, 34 * eyes * flicker, "255,40,70", eyes);
    light(s, 24, -2, 34 * eyes * flicker, "255,40,70", eyes);
    light(s, -24, -2, 10 * eyes, "255,220,220", eyes);
    light(s, 24, -2, 10 * eyes, "255,220,220", eyes);
    ctx.restore();
  },
};

export const dangerScenes: SceneDef[] = [gun, knife, explosion, police, prison, blood, skull];
