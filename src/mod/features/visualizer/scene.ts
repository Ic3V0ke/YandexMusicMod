// Отрисовка на «Моей волне»: светящиеся волны частот снизу (бас в центре под кнопкой, верхи по краям)
// и живое кольцо вокруг кнопки плея. Всё в одном canvas за текстом и плеером
import { BANDS, type SpectrumFrame } from "./spectrum";
import { mixRgb as mix, type Rgb } from "~/mod/features/immersive-player/color";

export type Power = "soft" | "juicy" | "hard";

export interface SceneLayout {
  /** Размер canvas в css пикселях */
  width: number;
  height: number;
  /** Центр волн по горизонтали */
  centerX: number;
  /** Кнопка плея: центр и радиус, если она есть */
  button: { x: number; y: number; r: number } | null;
}

export interface SceneOptions {
  waves: boolean;
  ring: boolean;
  power: Power;
}

const POWER: Record<Power, { amp: number; punch: number; sparks: number; shake: number }> = {
  soft: { amp: 0.72, punch: 0.45, sparks: 0, shake: 0 },
  juicy: { amp: 1, punch: 1, sparks: 5, shake: 0 },
  hard: { amp: 1.28, punch: 1.65, sparks: 9, shake: 3.2 },
};

interface Shock {
  r: number;
  speed: number;
  alpha: number;
  width: number;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  decay: number;
  size: number;
}

const TAU = Math.PI * 2;
const BASS_SPREAD = Array.from({ length: BANDS }, (_, index) => Math.exp(-index / 5));
const WAVE_FALLOFF = Array.from({ length: BANDS }, (_, index) => 1 - Math.pow(index / (BANDS - 1), 2.4) * 0.4);

function rgba(c: Rgb, a: number) {
  return `rgba(${c.r | 0},${c.g | 0},${c.b | 0},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
}

function sample(values: Float32Array, index: number) {
  const i = Math.max(0, Math.min(values.length - 1, index));
  const lo = Math.floor(i);
  const hi = Math.min(values.length - 1, lo + 1);
  const t = i - lo;
  return values[lo]! * (1 - t) + values[hi]! * t;
}

export class VibeScene {
  private ctx: CanvasRenderingContext2D;
  private colorA: Rgb;
  private colorB: Rgb;
  private shocks: Shock[] = [];
  private sparks: Spark[] = [];
  private heights = new Float32Array(BANDS);
  private smoothBuffer = new Float32Array(BANDS);
  private points = new Float32Array((BANDS * 2 - 1) * 2);
  private edgeFade: { width: number; gradient: CanvasGradient } | null = null;
  /** 0 на паузе, 1 когда играет: плавный переход между спокойным и живым видом */
  private activity = 0;

  constructor(canvas: HTMLCanvasElement, a: Rgb, b: Rgb) {
    this.ctx = canvas.getContext("2d", { alpha: true })!;
    this.colorA = a;
    this.colorB = b;
  }

  setColors(a: Rgb, b: Rgb) {
    this.colorA = a;
    this.colorB = b;
  }

  /** Вспышка при нажатии на плей или паузу */
  burst(layout: SceneLayout) {
    const button = layout.button;
    if (!button) return;
    this.shocks.push({ r: button.r + 4, speed: 260, alpha: 0.75, width: 3 });
    this.shocks.push({ r: button.r, speed: 170, alpha: 0.45, width: 2 });
    for (let i = 0; i < 16; i++) {
      const angle = (i / 16) * TAU + Math.random() * 0.25;
      const speed = 150 + Math.random() * 130;
      this.sparks.push({
        x: button.x + Math.cos(angle) * (button.r + 6),
        y: button.y + Math.sin(angle) * (button.r + 6),
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 1,
        decay: 1.7 + Math.random() * 0.8,
        size: 1.4 + Math.random() * 1.6,
      });
    }
  }

  draw(frame: SpectrumFrame, layout: SceneLayout, options: SceneOptions, playing: boolean, t: number, dt: number, dpr: number) {
    const { ctx } = this;
    const power = POWER[options.power];

    const wantActivity = playing && frame.active ? 1 : 0;
    this.activity += (wantActivity - this.activity) * (1 - Math.exp(-dt * (wantActivity ? 4 : 1.8)));

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, layout.width, layout.height);

    // Удар бочки
    if (frame.kick > 0 && this.activity > 0.5) {
      if (layout.button && options.ring) {
        this.shocks.push({ r: layout.button.r + 6, speed: 180 + 170 * frame.kick, alpha: 0.5 * frame.kick, width: 2.4 });
      }
      if (options.waves && power.sparks > 0 && frame.kick > 0.6) this.kickSparks(layout, power.sparks, frame.kick);
    }

    if (options.waves) {
      ctx.save();
      if (power.shake > 0 && frame.punch > 0.15) {
        const s = power.shake * frame.punch * this.activity;
        ctx.translate(Math.sin(t * 83) * s, Math.cos(t * 71) * s * 0.6);
      }
      this.drawFloorGlow(frame, layout, power.punch);
      this.drawWaves(frame, layout, power, t);
      ctx.restore();
      this.fadeEdges(layout);
    }

    this.drawSparks(dt);

    if (options.ring && layout.button) {
      this.drawShocks(layout.button, dt);
      this.drawRing(frame, layout.button, power, t);
    } else {
      this.shocks.length = 0;
    }
  }

  // ---------- Волны ----------

  private drawFloorGlow(frame: SpectrumFrame, layout: SceneLayout, punch: number) {
    const { ctx } = this;
    const { width, height, centerX } = layout;
    const a = this.activity;
    const strength = (0.08 + frame.bass * 0.28 + frame.punch * 0.22 * punch) * a + 0.05 * (1 - a);
    const radius = Math.max(width, height) * (0.38 + frame.bass * 0.22 + frame.punch * 0.12 * punch);
    const glow = ctx.createRadialGradient(centerX, height + radius * 0.25, 0, centerX, height + radius * 0.25, radius);
    glow.addColorStop(0, rgba(this.colorA, strength));
    glow.addColorStop(0.45, rgba(mix(this.colorA, this.colorB, 0.5), strength * 0.45));
    glow.addColorStop(1, rgba(this.colorB, 0));
    ctx.globalCompositeOperation = "lighter";
    ctx.fillStyle = glow;
    const top = Math.max(0, height - radius * 0.75);
    const left = Math.max(0, centerX - radius);
    const right = Math.min(width, centerX + radius);
    ctx.fillRect(left, top, right - left, height - top);
  }

  private drawWaves(frame: SpectrumFrame, layout: SceneLayout, power: (typeof POWER)[Power], t: number) {
    const { ctx } = this;
    const { width, height } = layout;
    const a = this.activity;
    const idle = 1 - a;
    const amp = height * 0.34 * power.amp * (1 + frame.punch * 0.2 * power.punch);
    const middle = mix(this.colorA, this.colorB, 0.5);

    const layers = [
      { values: frame.slow, gain: 1.3, shift: 0, phase: 0.4, color: this.colorB, fill: 0.12, line: 0, lineAlpha: 0 },
      { values: frame.bands, gain: 1.04, shift: 1.5, phase: 1.7, color: middle, fill: 0.15, line: 1.3, lineAlpha: 0.4 },
      { values: frame.bands, gain: 0.84, shift: 0, phase: 3.1, color: this.colorA, fill: 0.2, line: 2.2, lineAlpha: 0.95 },
    ];

    ctx.globalCompositeOperation = "lighter";

    for (const layer of layers) {
      for (let i = 0; i < BANDS; i++) {
        const value = sample(layer.values, i + layer.shift) * layer.gain;
        // Бас у центра раздувается на ударах
        const kickSwell = 1 + frame.punch * power.punch * 0.95 * BASS_SPREAD[i]!;
        const edge = WAVE_FALLOFF[i]!;
        const ripple = Math.sin(i * 0.48 - t * 2.4 + layer.phase) * (0.015 + frame.energy * 0.05);
        const calm = (0.03 + 0.018 * Math.sin(i * 0.33 + t * 0.9 + layer.phase)) * idle;
        this.heights[i] = Math.max(0, (value * kickSwell * edge + ripple) * a + calm) * amp;
      }
      this.smoothHeights();
      // Мягкий потолок: громкий бас упирается в него плавно, а не залезает на название трека
      const ceiling = height * 0.56;
      for (let i = 0; i < BANDS; i++) this.heights[i] = ceiling * Math.tanh(this.heights[i]! / ceiling);

      const path = this.buildCurve(layout);

      const fill = new Path2D(path);
      fill.lineTo(width + 2, height + 2);
      fill.lineTo(-2, height + 2);
      fill.closePath();
      const gradient = ctx.createLinearGradient(0, height - amp * 1.15, 0, height);
      gradient.addColorStop(0, rgba(layer.color, layer.fill * (0.6 + a * 0.4)));
      gradient.addColorStop(1, rgba(layer.color, layer.fill * 0.18));
      ctx.fillStyle = gradient;
      ctx.fill(fill);

      if (layer.line > 0) {
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        // Мягкое свечение толстой линией и чёткий гребень поверх, без дорогого shadowBlur
        ctx.strokeStyle = rgba(layer.color, layer.lineAlpha * 0.16 * (0.5 + a * 0.5));
        ctx.lineWidth = layer.line * 5;
        ctx.stroke(path);
        ctx.strokeStyle = rgba(mix(layer.color, { r: 255, g: 255, b: 255 }, 0.25), layer.lineAlpha * (0.45 + a * 0.55));
        ctx.lineWidth = layer.line;
        ctx.stroke(path);
      }
    }
  }

  /** Два прохода сглаживания соседних полос: волна, а не колючий спектр */
  private smoothHeights() {
    const h = this.heights;
    const tmp = this.smoothBuffer;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < BANDS; i++) {
        const left = h[i === 0 ? 1 : i - 1]!; // в центре зеркально: слева от баса тот же бас
        const right = h[Math.min(BANDS - 1, i + 1)]!;
        tmp[i] = (left + h[i]! * 2 + right) / 4;
      }
      h.set(tmp);
    }
  }

  /** Плавная кривая через полосы: слева верхи, в центре бас, справа снова верхи */
  private buildCurve(layout: SceneLayout): Path2D {
    const { width, height, centerX } = layout;
    const left = centerX;
    const right = width - centerX;
    const pts = this.points;
    let n = 0;

    for (let i = BANDS - 1; i >= 1; i--) {
      pts[n++] = centerX - (i / (BANDS - 1)) * left;
      pts[n++] = height - this.heights[i]!;
    }
    for (let i = 0; i < BANDS; i++) {
      pts[n++] = centerX + (i / (BANDS - 1)) * right;
      pts[n++] = height - this.heights[i]!;
    }

    const count = n / 2;
    const path = new Path2D();
    path.moveTo(pts[0]!, pts[1]!);
    for (let k = 1; k < count - 1; k++) {
      const x = pts[k * 2]!;
      const y = pts[k * 2 + 1]!;
      path.quadraticCurveTo(x, y, (x + pts[k * 2 + 2]!) / 2, (y + pts[k * 2 + 3]!) / 2);
    }
    path.lineTo(pts[n - 2]!, pts[n - 1]!);
    return path;
  }

  /** Края волн растворяются, чтобы не было резкого обрыва у колеса и меню */
  private fadeEdges({ width, height }: SceneLayout) {
    const { ctx } = this;
    if (this.edgeFade?.width !== width) {
      const gradient = ctx.createLinearGradient(0, 0, width, 0);
      gradient.addColorStop(0, "#000");
      gradient.addColorStop(0.1, "transparent");
      gradient.addColorStop(0.9, "transparent");
      gradient.addColorStop(1, "#000");
      this.edgeFade = { width, gradient };
    }
    // Угасание то же, а середину холста больше не нужно повторно смешивать.
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = this.edgeFade.gradient;
    ctx.fillRect(0, 0, width * 0.1, height);
    ctx.fillRect(width * 0.9, 0, width * 0.1, height);
    ctx.globalCompositeOperation = "source-over";
  }

  private kickSparks(layout: SceneLayout, count: number, strength: number) {
    const { centerX, height } = layout;
    const crest = height - this.heights[0]!;
    for (let i = 0; i < count; i++) {
      const spread = (Math.random() - 0.5) * 1.4;
      const speed = 120 + Math.random() * 180 * strength;
      this.sparks.push({
        x: centerX + (Math.random() - 0.5) * 80,
        y: crest + Math.random() * 20,
        vx: Math.sin(spread) * speed,
        vy: -Math.cos(spread) * speed,
        life: 1,
        decay: 1.1 + Math.random() * 0.9,
        size: 1.2 + Math.random() * 1.8,
      });
    }
    if (this.sparks.length > 160) this.sparks.splice(0, this.sparks.length - 160);
  }

  private drawSparks(dt: number) {
    if (this.sparks.length === 0) return;
    const { ctx } = this;
    ctx.globalCompositeOperation = "lighter";
    const drag = Math.exp(-dt * 2.4);
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i]!;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vx *= drag;
      s.vy = s.vy * drag + 30 * dt;
      s.life -= s.decay * dt;
      if (s.life <= 0) {
        this.sparks.splice(i, 1);
        continue;
      }
      ctx.fillStyle = rgba(mix(this.colorA, { r: 255, g: 255, b: 255 }, 0.35), s.life * 0.9);
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.size * (0.6 + s.life * 0.4), 0, TAU);
      ctx.fill();
    }
    ctx.globalCompositeOperation = "source-over";
  }

  // ---------- Кольцо вокруг кнопки ----------

  private drawShocks(button: { x: number; y: number; r: number }, dt: number) {
    if (this.shocks.length === 0) return;
    const { ctx } = this;
    ctx.globalCompositeOperation = "lighter";
    for (let i = this.shocks.length - 1; i >= 0; i--) {
      const shock = this.shocks[i]!;
      shock.r += shock.speed * dt;
      shock.speed *= Math.exp(-dt * 1.6);
      shock.alpha *= Math.exp(-dt * 3.4);
      if (shock.alpha < 0.015 || shock.r > button.r + 220) {
        this.shocks.splice(i, 1);
        continue;
      }
      ctx.strokeStyle = rgba(this.colorA, shock.alpha);
      ctx.lineWidth = shock.width * (0.4 + shock.alpha);
      ctx.beginPath();
      ctx.arc(button.x, button.y, shock.r, 0, TAU);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = "source-over";
  }

  private drawRing(frame: SpectrumFrame, button: { x: number; y: number; r: number }, power: (typeof POWER)[Power], t: number) {
    const { ctx } = this;
    const a = this.activity;
    const idle = 1 - a;
    const base = button.r + 7;
    const pulse = (frame.bass * 2 + frame.punch * 1.8 * power.punch) * a;
    const swing = Math.min(7, button.r * 0.2) * power.amp * (1 + frame.punch * 0.2);

    // На паузе кольцо дышит двойным ударом, как сердце: зовёт нажать
    const beat = (() => {
      const phase = (t % 2.6) / 2.6;
      const bump = (center: number, width: number) => Math.exp(-Math.pow((phase - center) / width, 2));
      return bump(0.1, 0.035) + 0.6 * bump(0.22, 0.035);
    })();

    ctx.globalCompositeOperation = "lighter";

    // Ореол
    const haloRadius = base + 30 + frame.punch * 24 * power.punch + beat * 8 * idle;
    const halo = ctx.createRadialGradient(button.x, button.y, button.r * 0.7, button.x, button.y, haloRadius);
    halo.addColorStop(0, rgba(this.colorA, (0.2 + frame.bass * 0.35) * a + (0.08 + beat * 0.12) * idle));
    halo.addColorStop(1, rgba(this.colorA, 0));
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(button.x, button.y, haloRadius, 0, TAU);
    ctx.fill();

    const contour = (energy: number, phase: number, color: Rgb, alpha: number, width: number, offset: number) => {
      const breathing = (beat * 3 + .6 * Math.sin(t * 1.3 + phase)) * idle;
      const radius = base + offset + pulse + Math.min(swing, energy * swing) * a + breathing;
      const path = new Path2D();
      path.arc(button.x, button.y, radius, 0, TAU);
      ctx.strokeStyle = rgba(color, alpha * 0.22);
      ctx.lineWidth = width * 4;
      ctx.stroke(path);
      ctx.strokeStyle = rgba(color, alpha);
      ctx.lineWidth = width;
      ctx.stroke(path);
    };

    const slowBass = (sample(frame.slow, 1) + sample(frame.slow, 5) + sample(frame.slow, 9)) / 3;
    contour(slowBass * 1.35, 0, this.colorB, 0.42 + 0.2 * a, 1.2, 5);
    contour(frame.bass * .65 + frame.energy * .35, Math.PI / 3,
      mix(this.colorA, { r: 255, g: 255, b: 255 }, 0.15), 0.6 + 0.35 * a, 2, 0);

    // Орбита из точек: вспыхивает на верхах
    const dots = 42;
    const orbit = base + 27 + frame.punch * 15 * power.punch + beat * 3 * idle;
    const marks = new Path2D();
    const accents = new Path2D();
    const light = 0.18 + frame.high * 0.55 * a + 0.1 * idle;
    for (let i = 0; i < dots; i++) {
      const angle = (i / dots) * TAU + t * 0.28;
      const isAccent = i % 6 === 0;
      const target = isAccent ? accents : marks;
      const size = (0.9 + frame.high * 1.6 * a) * (isAccent ? 1.7 : 1);
      const x = button.x + Math.cos(angle) * orbit;
      const y = button.y + Math.sin(angle) * orbit;
      target.moveTo(x + size, y);
      target.arc(x, y, size, 0, TAU);
    }
    ctx.fillStyle = rgba(this.colorA, light * 0.7);
    ctx.fill(marks);
    ctx.fillStyle = rgba(this.colorA, light);
    ctx.fill(accents);

    ctx.globalCompositeOperation = "source-over";
  }
}
