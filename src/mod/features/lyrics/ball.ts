// Мячик-попрыгунчик: скачет по словам строки ровно в моменты, когда их поют.
// Положение мячика - чистая функция времени песни, поэтому перемотка и пауза не ломают траекторию.
// Рисуется на своём холсте поверх текста: объёмный шар с бликом и полосами, которые проворачиваются
// при качении, сплющивается при ударе о слово и вытягивается в полёте. Слово под ним пружинит (onLand).

export type BallWord = {
  el: HTMLElement;
  /** Время начала и конца слова, мс */
  start: number;
  end: number;
  loud: boolean;
  long: boolean;
  /** Цвет сцены, если к слову есть картинка: мячик на нём окрашивается в этот цвет */
  glow: string | null;
};

type Rgb = [number, number, number];

type Spot = { left: number; right: number; top: number; contact: number; width: number };

type Pose = {
  /** Нижняя точка шара */
  x: number;
  y: number;
  alpha: number;
  /** Слово, на котором стоит мячик, или -1 в полёте */
  ground: number;
  /** Куда летит (для подсветки места посадки) и доля пройденного пути */
  target: number;
  progress: number;
  /** Моменты удара и следующего прыжка, для сплющивания */
  landAt: number;
  takeoffAt: number;
};

type Spark = { x: number; y: number; vx: number; vy: number; age: number; life: number; r: number };
type Ripple = { x: number; y: number; age: number; life: number; size: number };
type TrailPoint = { x: number; y: number; at: number };

// Визуальная длительность прыжка ограничена, чтобы соседние слова не чередовали долгий полёт и рывок
const HOP_MIN_MS = 110;
const HOP_MAX_MS = 260;
const HOP_SHARE = 0.88;
// Пауза в голосе длиннее этого: мячик упрыгивает и возвращается к следующему слову
const LEAVE_SILENCE_MS = 1600;
const ENTER_MS = 650;
const EXIT_MS = 520;
const REST_AFTER_MS = 260;
// Касание: верх букв лежит примерно на этой доле высоты слова
const CONTACT_K = 0.24;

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

const BAND_A = greatCircle("z");
const BAND_B = greatCircle("x");

function normalize(v: Vec): Vec {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

// Наклон, под которым полосы видны красиво, и ось вращения: в основном вертикальная,
// чтобы полосы бежали по лицу шара слева направо и уходили за край
const TILT_AXIS = normalize([1, 0.4, 0.2]);
const TILT_ANGLE = 0.9;
const SPIN_AXIS = normalize([0.25, 0.85, 0.45]);

function rotate(v: Vec, k: Vec, angle: number): Vec {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const dot = k[0] * v[0] + k[1] * v[1] + k[2] * v[2];
  return [
    v[0] * c + (k[1] * v[2] - k[2] * v[1]) * s + k[0] * dot * (1 - c),
    v[1] * c + (k[2] * v[0] - k[0] * v[2]) * s + k[1] * dot * (1 - c),
    v[2] * c + (k[0] * v[1] - k[1] * v[0]) * s + k[2] * dot * (1 - c),
  ];
}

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
  private width = 0;
  private height = 0;

  /** Сила эффекта: 0.7 спокойно, 1 обычно, 1.35 ярко */
  power = 1;
  private base: Rgb = [235, 235, 245];
  private tint: Rgb = [235, 235, 245];

  private words: BallWord[] = [];
  private spots: Array<Spot | null> = [];
  private origin = { x: 0, y: 0 };
  private fontPx = 32;

  private lastLanded: HTMLElement | null = null;
  private sparks: Spark[] = [];
  private ripples: Ripple[] = [];
  private trail: TrailPoint[] = [];
  private lastNow = 0;
  private lastPose: { x: number; y: number } | null = null;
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
    }
    this.dpr = dpr;
    this.width = width;
    this.height = height;
  }

  setColor(color: string) {
    const rgb = parseColor(color);
    // Совсем светлый цвет (обложка не задала оттенок) - перламутровый шар с лёгким холодным отливом
    const light = (rgb[0] + rgb[1] + rgb[2]) / 3 > 236;
    this.base = light ? [226, 228, 255] : rgb;
  }

  /** Сброс следа и вспышек (перемотка, новый текст) */
  reset() {
    this.trail = [];
    this.sparks = [];
    this.ripples = [];
    this.lastPose = null;
    this.lastLanded = null;
  }

  clear() {
    this.reset();
    this.words = [];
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
    clip: DOMRect,
    origin: DOMRect,
    playing: boolean,
    now: number,
  ) {
    const dt = this.lastNow ? clamp(now - this.lastNow, 0, 100) : 16;
    this.lastNow = now;
    this.words = words;
    this.spots = new Array(words.length).fill(null);
    this.origin = { x: origin.left, y: origin.top };
    this.fontPx = fontPx;

    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.clearDirty();

    const pose = this.pose(timeMs);
    const r = fontPx * 0.24 * (this.power > 1.2 ? 1.08 : this.power < 0.8 ? 0.9 : 1);

    // Удар о новое слово: вспышка, волна и пружина у слова
    if (pose && pose.ground >= 0) {
      const word = words[pose.ground]!;
      if (word.el !== this.lastLanded) {
        this.lastLanded = word.el;
        if (playing && timeMs - word.start < 160) this.land(pose, word, r);
      }
    }

    // Цвет плавно переходит к цвету сцены слова и обратно
    const current = pose ? words[pose.ground >= 0 ? pose.ground : pose.target] : undefined;
    const goal = current?.glow ? mix(parseColor(current.glow), WHITE, 0.15) : this.base;
    this.tint = mix(this.tint, goal, 1 - Math.exp(-dt / 140));

    // Скачок положения (перемотка, смена строки целиком): след не тянем через весь экран
    if (pose && this.lastPose && Math.hypot(pose.x - this.lastPose.x, pose.y - this.lastPose.y) > fontPx * 3)
      this.trail = [];
    this.lastPose = pose ? { x: pose.x, y: pose.y } : null;

    ctx.save();
    ctx.beginPath();
    ctx.rect(clip.left - origin.left, clip.top - origin.top, clip.width, clip.height);
    ctx.clip();

    this.drawRipples(dt);
    if (pose) {
      this.drawContactLight(pose, r);
      this.drawTrail(pose, r, now);
      this.drawBall(pose, r, timeMs);
    } else {
      this.trail = [];
    }
    this.drawSparks(dt);
    ctx.restore();

    return this.sparks.length > 0 || this.ripples.length > 0 || this.trail.length > 1;
  }

  // ---------- Траектория ----------

  private spot(index: number): Spot | null {
    const cached = this.spots[index];
    if (cached) return cached;
    const word = this.words[index];
    if (!word) return null;
    const rect = word.el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return null;
    const left = rect.left - this.origin.x;
    const top = rect.top - this.origin.y;
    const spot = { left, right: left + rect.width, top, contact: top + rect.height * CONTACT_K, width: rect.width };
    this.spots[index] = spot;
    return spot;
  }

  /** Где мячик встаёт на слово и докуда докатывается, пока слово звучит */
  private rollRange(index: number): [number, number] {
    const spot = this.spot(index)!;
    const word = this.words[index]!;
    const center = (spot.left + spot.right) / 2;
    if (word.long) return [spot.left + spot.width * 0.26, spot.left + spot.width * 0.74];
    const roll = Math.min(spot.width * 0.12, this.fontPx * 0.18);
    return [center - roll, center + roll];
  }

  private pose(t: number): Pose | null {
    const words = this.words;
    const n = words.length;
    if (n === 0) return null;
    let i = -1;
    while (i + 1 < n && words[i + 1]!.start <= t) i++;

    if (i < 0) return this.enter(0, t);

    const cur = words[i]!;
    const next = words[i + 1];
    if (!this.spot(i)) return next ? this.enter(i + 1, t) : null;
    const [rollFrom, rollTo] = this.rollRange(i);
    const contact = this.spot(i)!.contact;
    const silence = next ? next.start - Math.max(cur.end, cur.start) : Infinity;

    if (next && silence <= LEAVE_SILENCE_MS && this.spot(i + 1)) {
      const gap = next.start - cur.start;
      const hop = Math.min(gap, clamp(gap * HOP_SHARE, HOP_MIN_MS, HOP_MAX_MS));
      const takeoff = next.start - hop;
      if (t < takeoff) {
        const rollEnd = cur.long ? Math.min(takeoff, cur.end) : takeoff;
        const k = smooth(clamp((t - cur.start) / Math.max(1, rollEnd - cur.start), 0, 1));
        return {
          x: lerp(rollFrom, rollTo, k),
          y: contact,
          alpha: 1,
          ground: i,
          target: i + 1,
          progress: 0,
          landAt: cur.start,
          takeoffAt: takeoff,
        };
      }
      const [landX] = this.rollRange(i + 1);
      const u = clamp((t - takeoff) / hop, 0, 1);
      return this.arc(rollTo, contact, landX, this.spot(i + 1)!.contact, u, hop, i + 1);
    }

    // Долгая пауза или конец текста: мячик дослушивает слово, упрыгивает и возвращается к следующему
    const rest = Math.max(cur.end, cur.start + 200) + REST_AFTER_MS;
    if (t < rest) {
      const k = smooth(clamp((t - cur.start) / Math.max(1, cur.end - cur.start), 0, 1));
      return {
        x: lerp(rollFrom, rollTo, k),
        y: contact,
        alpha: 1,
        ground: i,
        target: -1,
        progress: 0,
        landAt: cur.start,
        takeoffAt: rest,
      };
    }
    if (t < rest + EXIT_MS) {
      const u = (t - rest) / EXIT_MS;
      const pose = this.arc(rollTo, contact, rollTo + this.fontPx * 1.6, contact - this.fontPx * 0.5, u, EXIT_MS, -1);
      pose.alpha = 1 - smooth(u);
      return pose;
    }
    return next ? this.enter(i + 1, t) : null;
  }

  /** Падение сверху на слово, перед которым мячика не было */
  private enter(index: number, t: number): Pose | null {
    const word = this.words[index];
    if (!word || !this.spot(index)) return null;
    const left = word.start - t;
    if (left > ENTER_MS || left < 0) return null;
    const u = 1 - left / ENTER_MS;
    const [landX] = this.rollRange(index);
    const y = this.spot(index)!.contact;
    const fs = this.fontPx;
    const eased = smooth(u);
    return {
      x: lerp(landX - fs * 1.3, landX, eased),
      y: lerp(y - fs * 2.8, y, u * u),
      alpha: smooth(clamp(u * 2.5, 0, 1)),
      ground: -1,
      target: index,
      progress: u,
      landAt: 0,
      takeoffAt: 0,
    };
  }

  private arc(ax: number, ay: number, bx: number, by: number, u: number, hop: number, target: number): Pose {
    const fs = this.fontPx;
    const height = fs * clamp(0.45 + (hop / 1000) * 2 + (Math.abs(bx - ax) / fs) * 0.07, 0.5, 2.4) * this.power;
    const eased = smooth(u);
    return {
      x: lerp(ax, bx, eased),
      y: lerp(ay, by, eased) - height * 4 * u * (1 - u),
      alpha: 1,
      ground: -1,
      target,
      progress: u,
      landAt: 0,
      takeoffAt: 0,
    };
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

  private squashAt(pose: Pose, t: number) {
    if (pose.ground < 0) return 0;
    const word = this.words[pose.ground]!;
    const since = t - pose.landAt;
    const amplitude = (word.loud ? 0.42 : 0.32) * clamp(this.power, 0.6, 1.25);
    let squash = since >= 0 ? amplitude * Math.exp(-since / 70) * Math.cos((since / 1000) * Math.PI * 2 * 6.5) : 0;
    // Перед прыжком мячик чуть приседает
    const before = pose.takeoffAt - t;
    if (before >= 0 && before < 80) squash += 0.14 * Math.sin((1 - before / 80) * Math.PI);
    return squash;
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
    else this.ctx.clearRect(0, 0, this.width, this.height);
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
    } else if (pose.target >= 0 && this.spot(pose.target)) {
      const [landX] = this.rollRange(pose.target);
      const k = pose.progress * pose.progress;
      this.glowSpot(
        landX,
        this.spot(pose.target)!.contact + r * 0.2,
        r * (1.4 + k),
        r * 0.6,
        color,
        0.32 * k * pose.alpha,
      );
    }
    ctx.restore();
  }

  private drawTrail(pose: Pose, r: number, now: number) {
    const centerY = pose.y - r;
    this.trail.push({ x: pose.x, y: centerY, at: now });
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
    const squash = this.squashAt(pose, t);

    // Скорость для вытягивания в полёте
    let stretch = 0;
    let angle = 0;
    if (pose.ground < 0) {
      const ahead = this.pose(t + 12);
      if (ahead) {
        const vx = (ahead.x - pose.x) / 12;
        const vy = (ahead.y - pose.y) / 12;
        stretch = clamp((Math.hypot(vx, vy) / this.fontPx) * 6.5, 0, 0.3);
        angle = Math.atan2(vy, vx);
      }
    }

    ctx.save();
    ctx.globalAlpha = pose.alpha;
    ctx.translate(pose.x, pose.y);
    if (pose.ground >= 0) {
      // Сплющивание от точки касания
      ctx.scale(1 + squash * 0.8, 1 - squash);
      ctx.translate(0, -r);
    } else {
      ctx.translate(0, -r);
      ctx.rotate(angle);
      ctx.scale(1 + stretch, 1 - stretch * 0.55);
      ctx.rotate(-angle);
    }
    this.mark(pose.x, pose.y - r, r * 3.6);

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
    const spin = pose.x / r + pose.y / (r * 3);
    ctx.lineCap = "round";
    this.drawBand(BAND_A, r, spin, rgba(WHITE, 0.82), 0.24);
    this.drawBand(BAND_B, r, spin, rgba(mix(color, BLACK, 0.35), 0.75), 0.17);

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

  private drawBand(points: Vec[], r: number, spin: number, color: string, width: number) {
    const ctx = this.ctx;
    const baseAlpha = ctx.globalAlpha;
    ctx.strokeStyle = color;
    let previous: Vec | null = null;
    for (const point of points) {
      const p = rotate(rotate(point, TILT_AXIS, TILT_ANGLE), SPIN_AXIS, spin);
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
