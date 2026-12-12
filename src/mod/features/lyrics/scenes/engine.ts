// Движок анимированных сцен к словам песни. Сцены рисуются на одном canvas позади текста.
// Каждая сцена рисует в своей системе координат: квадрат 200 x 200 с центром в (0, 0), ось y вниз.
// Движок сам масштабирует сцену под размер панели, плавно её показывает и убирает.

export const TAU = Math.PI * 2;

export const clamp01 = (value: number) => (value < 0 ? 0 : value > 1 ? 1 : value);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Доля пройденного отрезка [a, b] в момент t, от 0 до 1 */
export const seg = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));

export const ease = {
  outCubic: (t: number) => 1 - (1 - t) ** 3,
  inCubic: (t: number) => t * t * t,
  outQuint: (t: number) => 1 - (1 - t) ** 5,
  inOutSine: (t: number) => -(Math.cos(Math.PI * t) - 1) / 2,
  inOutCubic: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  outBack: (t: number, k = 1.70158) => 1 + (k + 1) * (t - 1) ** 3 + k * (t - 1) ** 2,
  outElastic: (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : 2 ** (-10 * t) * Math.sin(((t * 10 - 0.75) * TAU) / 3) + 1),
};

/** Затухающее колебание после события в момент t0: от 0, качается и успокаивается */
export function wobble(t: number, t0: number, frequency = 6, damping = 7) {
  if (t < t0) return 0;
  const x = t - t0;
  return Math.exp(-x * damping) * Math.sin(x * frequency * TAU);
}

/** Вспышка: резкий подъём за rise секунд и плавное затухание */
export function pulse(t: number, t0: number, rise = 0.04, fall = 0.3) {
  if (t < t0) return 0;
  const x = t - t0;
  if (x < rise) return x / rise;
  return Math.exp(-((x - rise) / fall) * 2.5);
}

/** Цвет "r,g,b" и прозрачность в строку rgba() */
export const rgba = (rgb: string, alpha: number) => `rgba(${rgb},${alpha < 0 ? 0 : alpha > 1 ? 1 : alpha})`;

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- Пути и спрайты ----------

const pathCache = new Map<string, Path2D>();
const lengthCache = new Map<string, number>();

export function path(d: string): Path2D {
  let cached = pathCache.get(d);
  if (!cached) {
    cached = new Path2D(d);
    pathCache.set(d, cached);
  }
  return cached;
}

/** Длина SVG-пути, нужна для эффекта прорисовки линии */
export function pathLength(d: string): number {
  let cached = lengthCache.get(d);
  if (cached === undefined) {
    try {
      const element = document.createElementNS("http://www.w3.org/2000/svg", "path");
      element.setAttribute("d", d);
      cached = element.getTotalLength();
    } catch {
      cached = 600;
    }
    if (!Number.isFinite(cached) || cached <= 0) cached = 600;
    lengthCache.set(d, cached);
  }
  return cached;
}

const spriteCache = new Map<string, HTMLCanvasElement>();

/** Мягкое светящееся пятно заданного цвета, рисуется быстрее градиента */
export function glowSprite(rgb: string, hard = false): HTMLCanvasElement {
  const key = rgb + (hard ? "|h" : "");
  let sprite = spriteCache.get(key);
  if (sprite) return sprite;

  sprite = document.createElement("canvas");
  sprite.width = sprite.height = 64;
  const ctx = sprite.getContext("2d")!;
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  if (hard) {
    gradient.addColorStop(0, `rgba(${rgb},1)`);
    gradient.addColorStop(0.45, `rgba(${rgb},0.9)`);
    gradient.addColorStop(0.7, `rgba(${rgb},0.25)`);
  } else {
    gradient.addColorStop(0, `rgba(${rgb},1)`);
    gradient.addColorStop(0.2, `rgba(${rgb},0.6)`);
    gradient.addColorStop(0.5, `rgba(${rgb},0.16)`);
  }
  gradient.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  spriteCache.set(key, sprite);
  return sprite;
}

// ---------- Частицы ----------

export const Kind = {
  /** Светящаяся точка */
  Dot: 0,
  /** Искра: светящийся штрих по направлению движения */
  Spark: 1,
  /** Дым или туман: большое мягкое пятно, обычное смешивание */
  Smoke: 2,
  /** Расходящееся кольцо */
  Ring: 3,
  /** Плоский прямоугольник, крутится */
  Shard: 4,
} as const;
export type Kind = (typeof Kind)[keyof typeof Kind];

export type Particle = {
  kind: Kind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Ускорение вниз, ед/с² */
  g: number;
  /** Сопротивление: доля скорости, теряемая за секунду */
  drag: number;
  life: number;
  age: number;
  /** Размер в начале и в конце жизни */
  r: number;
  r2: number;
  rgb: string;
  a: number;
  rot: number;
  vr: number;
  /** Колебание вбок: амплитуда и частота */
  wob: number;
  wf: number;
  /** Для осколков: ширина и высота */
  w: number;
  h: number;
  /** Задержка появления, с */
  delay: number;
};

export class Particles {
  list: Particle[] = [];

  add(p: Partial<Particle> & { x: number; y: number }) {
    if (this.list.length > 600) return;
    this.list.push({
      kind: Kind.Dot,
      vx: 0,
      vy: 0,
      g: 0,
      drag: 0,
      life: 1,
      age: 0,
      r: 2,
      r2: p.r ?? 2,
      rgb: "255,255,255",
      a: 1,
      rot: 0,
      vr: 0,
      wob: 0,
      wf: 1,
      w: 6,
      h: 3,
      delay: 0,
      ...p,
    });
  }

  /** Разлёт частиц из точки во все стороны или в секторе angle ± spread */
  burst(
    count: number,
    x: number,
    y: number,
    o: Partial<Particle> & { speed: [number, number]; angle?: number; spread?: number; lifeRange?: [number, number] },
    rnd: () => number,
  ) {
    const angle = o.angle ?? 0;
    const spread = o.spread ?? Math.PI;
    for (let i = 0; i < count; i++) {
      const direction = angle + (rnd() * 2 - 1) * spread;
      const speed = lerp(o.speed[0], o.speed[1], rnd());
      const life = o.lifeRange ? lerp(o.lifeRange[0], o.lifeRange[1], rnd()) : (o.life ?? 1);
      this.add({
        ...o,
        x,
        y,
        vx: Math.cos(direction) * speed,
        vy: Math.sin(direction) * speed,
        life,
        rot: rnd() * TAU,
      });
    }
  }

  update(dt: number) {
    const list = this.list;
    let write = 0;
    for (let i = 0; i < list.length; i++) {
      const p = list[i]!;
      if (p.delay > 0) {
        p.delay -= dt;
        list[write++] = p;
        continue;
      }
      p.age += dt;
      if (p.age >= p.life) continue;
      const damping = Math.exp(-p.drag * dt);
      p.vx *= damping;
      p.vy = p.vy * damping + p.g * dt;
      p.x += p.vx * dt + (p.wob ? Math.cos(p.age * p.wf * TAU + p.rot) * p.wob * dt : 0);
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      list[write++] = p;
    }
    list.length = write;
  }

  draw(ctx: CanvasRenderingContext2D, fade: number) {
    for (const p of this.list) {
      if (p.delay > 0) continue;
      const k = p.age / p.life;
      const r = lerp(p.r, p.r2, k);
      // Мягкое появление и затухание к концу жизни
      const alpha = p.a * fade * Math.min(1, k * 8) * (1 - k * k);
      if (alpha <= 0.003 || r <= 0) continue;

      switch (p.kind) {
        case Kind.Dot: {
          ctx.globalCompositeOperation = "lighter";
          ctx.globalAlpha = alpha;
          const size = r * 4;
          ctx.drawImage(glowSprite(p.rgb), p.x - size / 2, p.y - size / 2, size, size);
          break;
        }
        case Kind.Spark: {
          ctx.globalCompositeOperation = "lighter";
          ctx.globalAlpha = alpha;
          ctx.strokeStyle = `rgb(${p.rgb})`;
          ctx.lineWidth = r;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035);
          ctx.stroke();
          break;
        }
        case Kind.Smoke: {
          ctx.globalCompositeOperation = "source-over";
          ctx.globalAlpha = alpha;
          const size = r * 2.4;
          ctx.drawImage(glowSprite(p.rgb), p.x - size / 2, p.y - size / 2, size, size);
          break;
        }
        case Kind.Ring: {
          ctx.globalCompositeOperation = "lighter";
          ctx.globalAlpha = alpha;
          ctx.strokeStyle = `rgb(${p.rgb})`;
          ctx.lineWidth = Math.max(0.4, p.w * (1 - k));
          ctx.beginPath();
          ctx.arc(p.x, p.y, r, 0, TAU);
          ctx.stroke();
          break;
        }
        case Kind.Shard: {
          ctx.globalCompositeOperation = "source-over";
          ctx.globalAlpha = alpha;
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          // Плоский кусочек переворачивается в воздухе
          ctx.scale(1, Math.cos(p.age * 7 + p.rot));
          ctx.fillStyle = `rgb(${p.rgb})`;
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          ctx.restore();
          break;
        }
      }
    }
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = fade;
  }
}

// ---------- Сцены ----------

export type SceneApi = {
  ctx: CanvasRenderingContext2D;
  /** Секунды с момента появления */
  t: number;
  dt: number;
  /** Длительность основной части сцены, с */
  dur: number;
  /** Общая прозрачность: появление и исчезновение */
  fade: number;
  /** 0..1, насколько сцена уже уходит */
  leaving: number;
  /** Сила эффектов: 0.6 спокойно, 1 норм, 1.4 угар */
  power: number;
  /** Вариант сцены, например "sunset" для солнца */
  variant: string;
  /** Повторные срабатывания того же слова: моменты времени t */
  hits: number[];
  rnd: () => number;
  /** Случайное число в диапазоне */
  range: (min: number, max: number) => number;
  particles: Particles;
  /** Границы всего холста в координатах сцены */
  bounds: { l: number; r: number; t: number; b: number };
  /** Пикселей холста на единицу сцены, для shadowBlur */
  unit: number;
  state: Record<string, any>;
  /** Установить прозрачность с учётом появления сцены */
  alpha: (value: number) => void;
  /** Свечение: размытие тени в единицах сцены */
  glow: (color: string, blur: number) => void;
  noGlow: () => void;
  /** Толчок текста: выстрел, взрыв, удар баса */
  impact: (strength: number) => void;
  /** Вспышка света на весь холст */
  flash: (rgb: string, strength: number, radius?: number, x?: number, y?: number) => void;
};

export type SceneDef = {
  id: string;
  /** Цвет подсветки слова, которое вызвало сцену */
  glow: string;
  /** Длительность основной части, с. По умолчанию 3 */
  dur?: number;
  /** Сцена сама управляет масштабом появления, движок только меняет прозрачность */
  fixed?: boolean;
  setup?: (s: SceneApi) => void;
  draw: (s: SceneApi) => void;
};

type Instance = {
  def: SceneDef;
  /** Время сцены в секундах. Идёт быстрее реального, если картинки сменяют друг друга часто */
  clock: number;
  rate: number;
  dur: number;
  /** Длительность ухода. Вытесненная новой картинкой сцена уходит быстрее */
  leave: number;
  variant: string;
  hits: number[];
  state: Record<string, any>;
  particles: Particles;
  rnd: () => number;
  lastT: number;
  ready: boolean;
};

type Flash = { rgb: string; strength: number; radius: number; x: number; y: number; born: number };

const ENTER_S = 0.32;
const LEAVE_S = 0.6;
const QUICK_LEAVE_S = 0.3;
const MAX_LIVE = 2;
// Сцены всегда идут чуть быстрее своей "натуральной" длины, а в плотном тексте (рэп) ускоряются,
// чтобы главное действие успело случиться до следующей картинки
const BASE_RATE = 1.15;
const MAX_RATE = 2.2;

export type PlayOptions = {
  /** Сколько секунд есть у сцены до следующей картинки */
  slot?: number;
};

export type StageLayout = {
  /** Размер холста, css px */
  width: number;
  height: number;
  /** Центр основной сцены и её размер, css px */
  x: number;
  y: number;
  size: number;
};

export class SceneStage {
  readonly canvas = document.createElement("canvas");
  private readonly ctx: CanvasRenderingContext2D;
  private live: Instance[] = [];
  private flashes: Flash[] = [];
  private raf = 0;
  private dpr = 1;
  private layout: StageLayout = { width: 0, height: 0, x: 0, y: 0, size: 240 };
  private seed = 1;
  private lastNow = 0;
  private paused = false;

  power = 1;
  onImpact: ((strength: number) => void) | null = null;

  constructor(private readonly registry: Map<string, SceneDef>) {
    this.canvas.className = "ymml-stage";
    this.canvas.setAttribute("aria-hidden", "true");
    this.ctx = this.canvas.getContext("2d")!;
  }

  setLayout(layout: StageLayout) {
    this.layout = layout;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const width = Math.max(1, Math.round(layout.width * dpr));
    const height = Math.max(1, Math.round(layout.height * dpr));
    if (this.canvas.width !== width || this.canvas.height !== height || this.dpr !== dpr) {
      this.dpr = dpr;
      this.canvas.width = width;
      this.canvas.height = height;
      this.canvas.style.width = `${layout.width}px`;
      this.canvas.style.height = `${layout.height}px`;
    }
  }

  /** Запустить сцену. Если она уже идёт, сцена получает повторный удар и живёт дольше */
  play(id: string, variant = "", options: PlayOptions = {}) {
    const def = this.registry.get(id);
    if (!def || this.layout.width === 0) return;

    const now = performance.now();
    const natural = (def.dur ?? 3) * (this.power > 1.2 ? 1.1 : 1);
    const slot = options.slot && options.slot > 0 ? options.slot : Infinity;
    const rate = Math.min(MAX_RATE, Math.max(BASE_RATE, (natural * 0.7) / slot));

    const running = this.live.find((item) => item.def.id === id && item.variant === variant);
    if (running && running.clock < running.dur + 0.1) {
      running.hits.push(running.clock);
      running.dur = Math.max(running.dur, running.clock + 1.6);
      running.rate = Math.max(running.rate, rate);
      return;
    }

    // Старые сцены сразу уступают место новой и быстро уходят, а не копятся друг на друге
    for (const item of this.live) {
      item.dur = Math.min(item.dur, Math.max(item.clock, Math.min(item.dur, ENTER_S)));
      item.leave = Math.min(item.leave, QUICK_LEAVE_S);
    }
    while (this.live.length >= MAX_LIVE) this.live.shift();

    const rnd = mulberry32((this.seed = (this.seed * 1103515245 + 12345) >>> 0) ^ (now | 0));
    this.live.push({
      def,
      clock: 0,
      rate,
      dur: natural,
      leave: LEAVE_S,
      variant,
      hits: [],
      state: {},
      particles: new Particles(),
      rnd,
      lastT: 0,
      ready: false,
    });
    this.start();
  }

  clear() {
    this.live = [];
    this.flashes = [];
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  isBusy() {
    return this.live.length > 0;
  }

  setPaused(paused: boolean) {
    if (paused === this.paused) return;
    this.paused = paused;
    if (paused) {
      if (this.raf) cancelAnimationFrame(this.raf);
      this.raf = 0;
    } else if (this.live.length || this.flashes.length) this.start();
  }

  private start() {
    if (this.raf || this.paused) return;
    this.lastNow = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  private frame = (now: number) => {
    this.raf = 0;
    const ctx = this.ctx;
    const { width, height } = this.canvas;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.clearRect(0, 0, width, height);

    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastNow) / 1000));
    this.lastNow = now;

    for (const item of this.live) item.clock += dt * item.rate;
    this.live = this.live.filter((item) => item.clock < item.dur + item.leave);
    for (const item of this.live) this.drawInstance(item, now, dt * item.rate);
    this.drawFlashes(now);

    if (this.live.length > 0 || this.flashes.length > 0) this.raf = requestAnimationFrame(this.frame);
    else ctx.clearRect(0, 0, width, height);
  };

  private drawInstance(item: Instance, now: number, dt: number) {
    const ctx = this.ctx;
    const t = item.clock;
    const enter = ease.outCubic(seg(t, 0, ENTER_S));
    const leaving = ease.inOutSine(seg(t, item.dur, item.dur + item.leave));
    const fade = enter * (1 - leaving);

    const { x, y, size } = this.layout;
    const scaleIn = item.def.fixed ? 1 : lerp(0.86, 1, ease.outBack(seg(t, 0, ENTER_S * 1.3), 1.4)) * (1 + leaving * 0.06);
    const unitCss = (size / 200) * scaleIn;
    const unit = unitCss * this.dpr;

    ctx.setTransform(unit, 0, 0, unit, x * this.dpr, y * this.dpr);
    ctx.globalAlpha = fade;
    ctx.globalCompositeOperation = "source-over";
    ctx.shadowBlur = 0;
    ctx.shadowColor = "transparent";

    const api: SceneApi = {
      ctx,
      t,
      dt,
      dur: item.dur,
      fade,
      leaving,
      power: this.power,
      variant: item.variant,
      hits: item.hits,
      rnd: item.rnd,
      range: (min, max) => min + (max - min) * item.rnd(),
      particles: item.particles,
      bounds: {
        l: -x / unitCss,
        r: (this.layout.width - x) / unitCss,
        t: -y / unitCss,
        b: (this.layout.height - y) / unitCss,
      },
      unit,
      state: item.state,
      alpha: (value) => {
        ctx.globalAlpha = Math.max(0, Math.min(1, value * fade));
      },
      glow: (color, blur) => {
        ctx.shadowColor = color;
        ctx.shadowBlur = blur * unit;
      },
      noGlow: () => {
        ctx.shadowBlur = 0;
        ctx.shadowColor = "transparent";
      },
      impact: (strength) => {
        if (item.ready) this.onImpact?.(strength * this.power);
      },
      flash: (rgb, strength, radius = 160, fx = 0, fy = 0) => {
        if (this.flashes.length < 8) {
          this.flashes.push({
            rgb,
            strength: strength * Math.min(1.2, this.power),
            radius: radius * unitCss,
            x: x + fx * unitCss,
            y: y + fy * unitCss,
            born: now,
          });
        }
      },
    };

    try {
      if (!item.ready) {
        item.def.setup?.(api);
        item.ready = true;
      }
      ctx.save();
      item.def.draw(api);
      ctx.restore();
      ctx.shadowBlur = 0;
      item.particles.update(dt);
      item.particles.draw(ctx, fade);
    } catch (error) {
      console.warn("[lyrics] scene", item.def.id, error);
      item.dur = 0;
    }
    item.lastT = t;
  }

  private drawFlashes(now: number) {
    if (this.flashes.length === 0) return;
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalCompositeOperation = "lighter";
    this.flashes = this.flashes.filter((flash) => {
      const age = (now - flash.born) / 1000;
      const alpha = flash.strength * pulse(age, 0, 0.03, 0.22);
      if (age > 0.9) return false;
      ctx.globalAlpha = Math.min(1, alpha);
      const size = flash.radius * 2;
      ctx.drawImage(glowSprite(flash.rgb), flash.x - size / 2, flash.y - size / 2, size, size);
      return true;
    });
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
  }
}
