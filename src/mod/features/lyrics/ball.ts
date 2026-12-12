import { ballPhysics } from "./ball-physics";
import { BallMotion, type BallPose } from "./ball-motion";

// Мячик-попрыгунчик: скачет по словам строки ровно в моменты, когда их поют.
// Положение мячика - чистая функция времени песни, поэтому перемотка и пауза не ломают траекторию.
// Рисуется на своём холсте поверх текста: объёмный шар с бликом и полосами, которые проворачиваются
// при качении, сплющивается при ударе о слово и вытягивается в полёте. Слово под ним пружинит (onLand).

export type BallWord = {
  el: HTMLElement;
  /** Медиавремя приземления, мс */
  start: number;
  loud: boolean;
  /** Цвет сцены, если к слову есть картинка: мячик на нём окрашивается в этот цвет */
  glow: string | null;
};

type Rgb = [number, number, number];

export type BallSpot = { left: number; contact: number; width: number };
export type BallViewport = { left: number; top: number; width: number; height: number };

type Pose = BallPose;

type Spark = { x: number; y: number; vx: number; vy: number; age: number; life: number; r: number };
type Ripple = { x: number; y: number; age: number; life: number; size: number };
type TrailPoint = { x: number; y: number; at: number };

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const smooth = (k: number) => k * k * (3 - 2 * k);

// ---------- Цвета ----------

const colorCache = new Map<string, Rgb>();
let colorCtx: CanvasRenderingContext2D | null = null;

function parseColor(value: string): Rgb {
  const cached = colorCache.get(value);
  if (cached) return cached;
  colorCtx ??= document.createElement("canvas").getContext("2d");
  let rgb: Rgb = [255, 255, 255];
  if (colorCtx) {
    colorCtx.fillStyle = "#ffffff";
    colorCtx.fillStyle = value;
    const normalized = String(colorCtx.fillStyle);
    if (normalized.startsWith("#")) {
      rgb = [
        parseInt(normalized.slice(1, 3), 16),
        parseInt(normalized.slice(3, 5), 16),
        parseInt(normalized.slice(5, 7), 16),
      ];
    } else {
      const parts = normalized.match(/[\d.]+/g);
      if (parts && parts.length >= 3) rgb = [Number(parts[0]), Number(parts[1]), Number(parts[2])];
    }
  }
  colorCache.set(value, rgb);
  if (colorCache.size > 128) {
    const oldest = colorCache.keys().next().value;
    if (oldest !== undefined) colorCache.delete(oldest);
  }
  return rgb;
}

const rgba = (c: Rgb, a: number) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;
const mix = (a: Rgb, b: Rgb, k: number): Rgb => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];

// ---------- Полосы на шаре: две окружности на сфере, которые вращаются в 3D ----------

type Vec = [number, number, number];
const BAND_POINTS = 44;

function greatCircle(axis: "z" | "x"): Vec[] {
  const points: Vec[] = [];
  for (let i = 0; i <= BAND_POINTS; i++) {
    const a = (i / BAND_POINTS) * Math.PI * 2;
    points.push(axis === "z" ? [Math.cos(a), Math.sin(a), 0] : [0, Math.cos(a), Math.sin(a)]);
  }
  return points;
}

function normalize(v: Vec): Vec {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

// Наклон, под которым полосы видны красиво, и ось вращения: в основном вертикальная,
// чтобы полосы бежали по лицу шара слева направо и уходили за край
const TILT_AXIS = normalize([1, 0.4, 0.2]);
const TILT_ANGLE = 0.9;
const SPIN_AXIS = normalize([0.25, 0.85, 0.45]);

function rotate(v: Vec, k: Vec, c: number, s: number): Vec {
  const dot = k[0] * v[0] + k[1] * v[1] + k[2] * v[2];
  return [
    v[0] * c + (k[1] * v[2] - k[2] * v[1]) * s + k[0] * dot * (1 - c),
    v[1] * c + (k[2] * v[0] - k[0] * v[2]) * s + k[1] * dot * (1 - c),
    v[2] * c + (k[0] * v[1] - k[1] * v[0]) * s + k[2] * dot * (1 - c),
  ];
}

const tiltedBand = (axis: "z" | "x") => greatCircle(axis)
  .map(point => rotate(point, TILT_AXIS, Math.cos(TILT_ANGLE), Math.sin(TILT_ANGLE)));
const BAND_A = tiltedBand("z");
const BAND_B = tiltedBand("x");

/**
 * Слово пружинит под мячиком: проседает и сплющивается, отскакивает выше и затухает в несколько качаний.
 * Анимируются свойства translate и scale, чтобы не мешать transform из CSS.
 * Кадры - затухающие колебания: вниз со сплющиванием, вверх с вытягиванием, и так тише и тише
 */
export function springWord(element: HTMLElement, amount: number, delay = 0) {
  const a = amount;
  const step = (offset: number, y: number, sx: number, sy: number) => ({
    offset,
    translate: `0 ${(y * a).toFixed(3)}em`,
    scale: `${(1 + sx * a).toFixed(3)} ${(1 + sy * a).toFixed(3)}`,
    easing: "cubic-bezier(.33,0,.4,1)",
  });
  return element.animate(
    [
      step(0, 0, 0, 0),
      step(0.12, 0.15, 0.09, -0.14),
      step(0.3, -0.1, -0.035, 0.075),
      step(0.48, 0.045, 0.02, -0.03),
      step(0.66, -0.018, -0.008, 0.012),
      step(0.82, 0.006, 0, 0),
      step(1, 0, 0, 0),
    ],
    // composite "add": пружины складываются, слово не дёргается, если его толкнули ещё до того, как оно успокоилось
    { duration: 680, delay, fill: "none", composite: "add" },
  );
}

export class WordBall {
  readonly canvas = document.createElement("canvas");
  private readonly ctx: CanvasRenderingContext2D;
  private dpr = 1;

  /** Сила эффекта: 0.7 спокойно, 1 обычно, 1.35 ярко */
  power = 1;
  private base: Rgb = [235, 235, 245];
  private tint: Rgb = [235, 235, 245];

  private words: BallWord[] = [];
  private spots: ReadonlyMap<HTMLElement, BallSpot | null> = new Map();
  private viewportY = 0;
  private lastScrollY: number | null = null;
  private lastTimeMs: number | null = null;
  private lastPlaying = false;
  private lastViewport: BallViewport | null = null;
  private forceDraw = true;
  private fontPx = 32;
  private motion: BallMotion | null = null;
  private motionPower = 1;

  private lastLanded: HTMLElement | null = null;
  private sparks: Spark[] = [];
  private ripples: Ripple[] = [];
  private trail: TrailPoint[] = [];
  private lastNow = 0;
  private lastPose: { x: number; y: number } | null = null;
  private lastFrameWasResting = false;
  private dirty: [number, number, number, number] | null = null;

  constructor(private readonly onLand: (element: HTMLElement, loud: boolean) => void) {
    this.canvas.className = "ymml-ball";
    this.canvas.setAttribute("aria-hidden", "true");
    this.ctx = this.canvas.getContext("2d")!;
  }

  setSize(width: number, height: number) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(width * dpr));
    const h = Math.max(1, Math.round(height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h || this.dpr !== dpr) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.dirty = null;
      this.forceDraw = true;
    }
    this.dpr = dpr;
  }

  setColor(color: string) {
    const rgb = parseColor(color);
    // Совсем светлый цвет (обложка не задала оттенок) - перламутровый шар с лёгким холодным отливом
    const light = (rgb[0] + rgb[1] + rgb[2]) / 3 > 236;
    this.base = light ? [226, 228, 255] : rgb;
    this.forceDraw = true;
  }

  /** Сброс следа и вспышек (перемотка, новый текст) */
  reset() {
    this.trail = [];
    this.sparks = [];
    this.ripples = [];
    this.lastPose = null;
    this.lastFrameWasResting = false;
    this.lastLanded = null;
    this.lastTimeMs = null;
    this.lastScrollY = null;
    this.lastNow = 0;
    this.forceDraw = true;
  }

  clear() {
    this.reset();
    this.words = [];
    this.motion = null;
    this.spots = new Map();
    this.lastViewport = null;
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.dirty = null;
  }

  /**
   * Кадр. words - слова по порядку: последнее слово прошлой строки, слова текущей, первое слово следующей.
   * clip - область текста относительно холста. Возвращает true, пока идут вспышки и мячику нужен частый кадр
   */
  update(
    timeMs: number,
    words: BallWord[],
    fontPx: number,
    clip: BallViewport,
    spots: ReadonlyMap<HTMLElement, BallSpot | null>,
    scrollY: number,
    playing: boolean,
    now: number,
  ) {
    if (!playing && !this.lastPlaying && !this.forceDraw && timeMs === this.lastTimeMs &&
        words === this.words && spots === this.spots && clip === this.lastViewport && scrollY === this.lastScrollY) return false;
    const redraw = this.forceDraw || clip !== this.lastViewport || scrollY !== this.lastScrollY ||
      words !== this.words || spots !== this.spots || this.fontPx !== fontPx || this.motionPower !== this.power;
    const previousTime = this.lastTimeMs;
    this.lastTimeMs = timeMs;
    const dt = playing ? (this.lastPlaying && this.lastNow ? clamp(now - this.lastNow, 0, 100) : 0) : 0;
    this.lastNow = now;
    this.lastPlaying = playing;
    this.lastViewport = clip;
    this.forceDraw = false;
    if (!this.motion || this.words !== words || this.spots !== spots || this.fontPx !== fontPx || this.motionPower !== this.power) {
      this.motion = new BallMotion(words.flatMap((word, i) => {
        const spot = spots.get(word.el);
        return spot ? [{ at: word.start, x: spot.left + spot.width / 2, y: spot.contact, width: spot.width, word: i }] : [];
      }), fontPx, this.power);
      this.motionPower = this.power;
    }
    this.words = words;
    this.spots = spots;
    if (this.lastScrollY !== null && scrollY !== this.lastScrollY) {
      const dy = this.lastScrollY - scrollY;
      for (const effect of this.trail) effect.y += dy;
      for (const effect of this.ripples) effect.y += dy;
      for (const effect of this.sparks) effect.y += dy;
      if (this.lastPose) this.lastPose.y += dy;
    }
    this.lastScrollY = scrollY;
    this.viewportY = clip.top - scrollY;
    this.fontPx = fontPx;

    const pose = this.pose(timeMs);
    const r = fontPx * 0.24 * (this.power > 1.2 ? 1.08 : this.power < 0.8 ? 0.9 : 1);

    // Detect a timestamp crossing even when a fast word is already taking off on the next display frame.
    const contact = this.motion.contactAt(timeMs);
    const word = contact && words[contact.word];
    if (word && contact && word.el !== this.lastLanded) {
      this.lastLanded = word.el;
      if (playing && previousTime !== null && previousTime < contact.at && timeMs - contact.at < 160) {
        const impact = this.pose(contact.at);
        if (impact) this.land(impact, word, r);
      }
    }

    // Цвет плавно переходит к цвету сцены слова и обратно
    const current = pose ? words[pose.ground >= 0 ? pose.ground : pose.target] : undefined;
    const goal = current?.glow ? mix(parseColor(current.glow), WHITE, 0.15) : this.base;
    const tintSettled = this.tint.every((part, channel) => Math.round(part) === Math.round(goal[channel]!));
    const resting = !!pose && pose.ground >= 0 && timeMs - pose.landAt >= 165 && pose.takeoffAt - timeMs > 95 &&
      !this.sparks.length && !this.ripples.length && !this.trail.length && tintSettled;
    if (resting && this.lastFrameWasResting && !redraw && this.lastPose?.x === pose.x && this.lastPose.y === pose.y) return false;
    this.lastFrameWasResting = resting;
    this.tint = playing ? mix(this.tint, goal, 1 - Math.exp(-dt / 140)) : goal;

    // Скачок положения (перемотка, смена строки целиком): след не тянем через весь экран
    if (pose && this.lastPose && Math.hypot(pose.x - this.lastPose.x, pose.y - this.lastPose.y) > fontPx * 3)
      this.trail = [];
    this.lastPose = pose ? { x: pose.x, y: pose.y } : null;

    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.clearDirty();
    ctx.save();
    ctx.beginPath();
    ctx.rect(clip.left, clip.top, clip.width, clip.height);
    ctx.clip();

    this.drawRipples(dt);
    if (pose) {
      this.drawContactLight(pose, r);
      this.drawTrail(pose, r, timeMs, playing);
      this.drawBall(pose, r, timeMs);
    } else {
      this.trail = [];
    }
    this.drawSparks(dt);
    ctx.restore();

    return playing && (this.sparks.length > 0 || this.ripples.length > 0 || this.trail.length > 1);
  }

  // ---------- Траектория ----------

  private spot(index: number) {
    const word = this.words[index];
    const spot = word && this.spots.get(word.el);
    return spot ? { ...spot, contact: spot.contact + this.viewportY } : null;
  }

  private pose(t: number): Pose | null {
    const pose = this.motion?.sample(t);
    if (pose) pose.y += this.viewportY;
    return pose ?? null;
  }

  // ---------- Эффекты ----------

  private land(pose: Pose, word: BallWord, r: number) {
    const power = this.power * (word.loud ? 1.5 : 1);
    const fs = this.fontPx;
    this.ripples.push({ x: pose.x, y: pose.y, age: 0, life: 440, size: r * (word.loud ? 4.2 : 3.2) });
    const count = Math.round((word.loud ? 11 : 5) * this.power);
    for (let k = 0; k < count; k++) {
      const angle = -Math.PI / 2 + (Math.random() * 2 - 1) * 1.15;
      const speed = (0.06 + Math.random() * 0.12) * (fs / 38) * power;
      this.sparks.push({
        x: pose.x + (Math.random() * 2 - 1) * r * 0.6,
        y: pose.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        age: 0,
        life: 380 + Math.random() * 260,
        r: fs * (0.028 + Math.random() * 0.03),
      });
    }
    this.onLand(word.el, word.loud);
  }

  // ---------- Рисование ----------

  private mark(x: number, y: number, radius: number) {
    const d = this.dirty;
    if (!d) this.dirty = [x - radius, y - radius, x + radius, y + radius];
    else {
      d[0] = Math.min(d[0], x - radius);
      d[1] = Math.min(d[1], y - radius);
      d[2] = Math.max(d[2], x + radius);
      d[3] = Math.max(d[3], y + radius);
    }
  }

  private clearDirty() {
    const d = this.dirty;
    if (d) this.ctx.clearRect(d[0] - 2, d[1] - 2, d[2] - d[0] + 4, d[3] - d[1] + 4);
    this.dirty = null;
  }

  private glowSpot(x: number, y: number, rx: number, ry: number, color: Rgb, alpha: number) {
    if (alpha <= 0.005) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, ry / rx);
    const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    gradient.addColorStop(0, rgba(color, alpha));
    gradient.addColorStop(0.45, rgba(color, alpha * 0.35));
    gradient.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    this.mark(x, y, rx);
  }

  /** Свет от мячика на букве под ним и на месте будущей посадки */
  private drawContactLight(pose: Pose, r: number) {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const color = mix(this.tint, WHITE, 0.35);
    if (pose.ground >= 0) {
      this.glowSpot(pose.x, pose.y + r * 0.2, r * 2.6, r * 1.1, color, 0.42 * pose.alpha);
    } else {
      const anchor = pose.target >= 0 ? this.spot(pose.target) : null;
      const k = pose.progress * pose.progress;
      if (anchor) this.glowSpot(
        anchor.left + anchor.width / 2,
        anchor.contact + r * 0.2,
        r * (1.4 + k),
        r * 0.6,
        color,
        0.32 * k * pose.alpha,
      );
    }
    ctx.restore();
  }

  private drawTrail(pose: Pose, r: number, now: number, playing: boolean) {
    const centerY = pose.y - r;
    const tail = this.trail.at(-1);
    if (playing && (!tail || now - tail.at >= 9)) this.trail.push({ x: pose.x, y: centerY, at: now });
    while (this.trail.length && now - this.trail[0]!.at > 150) this.trail.shift();
    if (pose.ground >= 0 || this.trail.length < 2) return;

    const ctx = this.ctx;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const point of this.trail) {
      const k = 1 - (now - point.at) / 150;
      const radius = r * (0.25 + 0.6 * k);
      const gradient = ctx.createRadialGradient(point.x, point.y, 0, point.x, point.y, radius);
      gradient.addColorStop(0, rgba(this.tint, 0.22 * k * pose.alpha));
      gradient.addColorStop(1, rgba(this.tint, 0));
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
      ctx.fill();
      this.mark(point.x, point.y, radius);
    }
    ctx.restore();
  }

  private drawBall(pose: Pose, r: number, t: number) {
    const ctx = this.ctx;
    const color = this.tint;
    const { vertical, axial, angle, lift } = ballPhysics(pose, t, this.fontPx, this.power);
    const sin = Math.sin(angle), cos = Math.cos(angle);
    // Area-preserving directional stretch composed with vertical squash.
    const stretch = axial - 1 / axial;
    const a = (1 / axial + stretch * cos * cos) / vertical;
    const b = stretch * sin * cos * vertical;
    const c = stretch * sin * cos / vertical;
    const d = (1 / axial + stretch * sin * sin) * vertical;
    // The bottom of the ellipse stays planted at the media contact point.
    const centerY = pose.y - lift - r * Math.hypot(b, d);
    ctx.save();
    ctx.globalAlpha = pose.alpha;
    ctx.translate(pose.x, centerY);
    ctx.transform(a, b, c, d, 0, 0);
    this.mark(pose.x, centerY, r * 3.6);

    // Ореол
    ctx.globalCompositeOperation = "lighter";
    const halo = ctx.createRadialGradient(0, 0, r * 0.7, 0, 0, r * 2.1);
    halo.addColorStop(0, rgba(color, 0.32));
    halo.addColorStop(0.5, rgba(color, 0.1));
    halo.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, 0, r * 2.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = "source-over";

    // Тело: свет сверху слева, тень снизу справа
    const body = ctx.createRadialGradient(-r * 0.35, -r * 0.42, r * 0.05, 0, 0, r * 1.02);
    body.addColorStop(0, rgba(mix(color, WHITE, 0.72), 1));
    body.addColorStop(0.45, rgba(color, 1));
    body.addColorStop(1, rgba(mix(color, BLACK, 0.62), 1));
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    // Полосы проворачиваются, как у настоящего катящегося мяча
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.clip();
    const spin = pose.x / r + (pose.y - this.viewportY) / (r * 3);
    const cosine = Math.cos(spin), sine = Math.sin(spin);
    ctx.lineCap = "round";
    this.drawBand(BAND_A, r, cosine, sine, rgba(WHITE, 0.82), 0.24);
    this.drawBand(BAND_B, r, cosine, sine, rgba(mix(color, BLACK, 0.35), 0.75), 0.17);

    // Объём поверх полос: затемнение к краю
    const shade = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.2, 0, 0, r * 1.05);
    shade.addColorStop(0, "rgba(255,255,255,0.12)");
    shade.addColorStop(0.55, "rgba(0,0,0,0)");
    shade.addColorStop(1, "rgba(0,0,0,0.5)");
    ctx.fillStyle = shade;
    ctx.fillRect(-r, -r, r * 2, r * 2);
    ctx.restore();

    // Отражённый свет снизу и блик сверху
    ctx.globalCompositeOperation = "lighter";
    ctx.strokeStyle = rgba(mix(color, WHITE, 0.4), 0.55);
    ctx.lineWidth = r * 0.12;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.9, Math.PI * 0.1, Math.PI * 0.75);
    ctx.stroke();
    ctx.save();
    ctx.translate(-r * 0.36, -r * 0.42);
    ctx.rotate(-0.6);
    ctx.scale(1, 0.62);
    const glint = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 0.42);
    glint.addColorStop(0, "rgba(255,255,255,0.95)");
    glint.addColorStop(0.35, "rgba(255,255,255,0.55)");
    glint.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = glint;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.42, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    ctx.beginPath();
    ctx.arc(r * 0.42, -r * 0.38, r * 0.07, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawBand(points: Vec[], r: number, cosine: number, sine: number, color: string, width: number) {
    const ctx = this.ctx;
    const baseAlpha = ctx.globalAlpha;
    ctx.strokeStyle = color;
    let previous: Vec | null = null;
    for (const point of points) {
      const p = rotate(point, SPIN_AXIS, cosine, sine);
      if (previous && previous[2] > -0.05 && p[2] > -0.05) {
        // У края шара полоса тоньше и гаснет: она уходит на обратную сторону
        const depth = clamp((previous[2] + p[2]) / 2, 0, 1);
        ctx.globalAlpha = baseAlpha * clamp(depth * 3, 0, 1);
        ctx.lineWidth = r * width * (0.35 + 0.65 * depth);
        ctx.beginPath();
        ctx.moveTo(previous[0] * r, previous[1] * r);
        ctx.lineTo(p[0] * r, p[1] * r);
        ctx.stroke();
      }
      previous = p;
    }
    ctx.globalAlpha = baseAlpha;
  }

  private drawRipples(dt: number) {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    this.ripples = this.ripples.filter((ripple) => (ripple.age += dt) < ripple.life);
    for (const ripple of this.ripples) {
      const k = ripple.age / ripple.life;
      const size = ripple.size * (0.3 + 0.7 * (1 - (1 - k) ** 3));
      ctx.strokeStyle = rgba(mix(this.tint, WHITE, 0.3), 0.7 * (1 - k));
      ctx.lineWidth = this.fontPx * 0.05 * (1 - k) + 0.5;
      ctx.beginPath();
      ctx.ellipse(ripple.x, ripple.y, size, size * 0.26, 0, 0, Math.PI * 2);
      ctx.stroke();
      this.mark(ripple.x, ripple.y, size + 4);
    }
    ctx.restore();
  }

  private drawSparks(dt: number) {
    const ctx = this.ctx;
    const gravity = 0.0009 * (this.fontPx / 38);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    this.sparks = this.sparks.filter((spark) => (spark.age += dt) < spark.life);
    for (const spark of this.sparks) {
      spark.vy += gravity * dt;
      spark.x += spark.vx * dt;
      spark.y += spark.vy * dt;
      const k = spark.age / spark.life;
      const radius = spark.r * (1 - k * 0.6);
      const gradient = ctx.createRadialGradient(spark.x, spark.y, 0, spark.x, spark.y, radius * 2.4);
      gradient.addColorStop(0, rgba(WHITE, 0.95 * (1 - k)));
      gradient.addColorStop(0.35, rgba(this.tint, 0.7 * (1 - k)));
      gradient.addColorStop(1, rgba(this.tint, 0));
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(spark.x, spark.y, radius * 2.4, 0, Math.PI * 2);
      ctx.fill();
      this.mark(spark.x, spark.y, radius * 2.4);
    }
    ctx.restore();
  }
}
