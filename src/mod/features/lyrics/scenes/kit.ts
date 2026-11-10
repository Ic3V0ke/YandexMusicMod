// Общие приёмы рисования для сцен: неоновый контур, блики, лучи, зеркальное отражение

import { TAU, clamp01, glowSprite, path, pathLength, rgba, type SceneApi } from "./engine";

export type NeonOptions = {
  /** Цвет линии и свечения, "r,g,b" */
  rgb: string;
  width?: number;
  /** Сила свечения в единицах сцены */
  glow?: number;
  fill?: string | CanvasGradient | null;
  /** Яркость белой середины линии, 0..1 */
  core?: number;
  alpha?: number;
  /** Прорисовка линии от 0 до 1 (только для пути, заданного строкой) */
  draw?: number;
  evenodd?: boolean;
};

/** Неоновый контур: заливка, светящаяся линия и горячая белая середина */
export function neon(s: SceneApi, shape: string | Path2D, o: NeonOptions) {
  const ctx = s.ctx;
  const p = typeof shape === "string" ? path(shape) : shape;
  const drawK = o.draw ?? 1;
  const alpha = o.alpha ?? 1;

  ctx.save();
  if (o.fill && drawK > 0.4) {
    s.alpha(alpha * clamp01((drawK - 0.4) / 0.6));
    ctx.fillStyle = o.fill;
    if (o.evenodd) ctx.fill(p, "evenodd");
    else ctx.fill(p);
  }

  s.alpha(alpha);
  if (drawK < 1 && typeof shape === "string") {
    const length = pathLength(shape);
    ctx.setLineDash([length * drawK, length + 1]);
  }
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const width = o.width ?? 2.2;
  ctx.lineWidth = width;
  ctx.strokeStyle = `rgb(${o.rgb})`;
  s.glow(`rgb(${o.rgb})`, o.glow ?? 9);
  ctx.stroke(p);

  const core = o.core ?? 0.65;
  if (core > 0) {
    s.noGlow();
    ctx.strokeStyle = `rgba(255,255,255,${core})`;
    ctx.lineWidth = width * 0.38;
    ctx.stroke(p);
  }
  ctx.restore();
}

/** Простая светящаяся линия по точкам */
export function line(s: SceneApi, points: number[], rgb: string, width = 2, glow = 8, alpha = 1) {
  const ctx = s.ctx;
  if (points.length < 4) return;
  ctx.save();
  s.alpha(alpha);
  ctx.beginPath();
  ctx.moveTo(points[0]!, points[1]!);
  for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i]!, points[i + 1]!);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = width;
  ctx.strokeStyle = `rgb(${rgb})`;
  s.glow(`rgb(${rgb})`, glow);
  ctx.stroke();
  ctx.restore();
}

/** Мягкое световое пятно */
export function light(s: SceneApi, x: number, y: number, radius: number, rgb: string, alpha = 1, additive = true) {
  if (alpha <= 0.003 || radius <= 0) return;
  const ctx = s.ctx;
  const previous = ctx.globalCompositeOperation;
  if (additive) ctx.globalCompositeOperation = "lighter";
  s.alpha(alpha);
  ctx.drawImage(glowSprite(rgb), x - radius, y - radius, radius * 2, radius * 2);
  ctx.globalCompositeOperation = previous;
  s.alpha(1);
}

/** Четырёхлучевой блик, как отблеск на бриллианте */
export function sparkle(s: SceneApi, x: number, y: number, size: number, alpha = 1, rgb = "255,255,255", rotation = 0) {
  if (alpha <= 0.01 || size <= 0) return;
  const ctx = s.ctx;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.globalCompositeOperation = "lighter";
  s.alpha(alpha);
  const thin = size * 0.12;
  ctx.fillStyle = `rgb(${rgb})`;
  ctx.beginPath();
  ctx.moveTo(0, -size);
  ctx.quadraticCurveTo(thin, -thin, size, 0);
  ctx.quadraticCurveTo(thin, thin, 0, size);
  ctx.quadraticCurveTo(-thin, thin, -size, 0);
  ctx.quadraticCurveTo(-thin, -thin, 0, -size);
  ctx.fill();
  ctx.drawImage(glowSprite(rgb), -size * 0.9, -size * 0.9, size * 1.8, size * 1.8);
  ctx.restore();
}

/** Звезда с заданным числом лучей */
export function starPath(points: number, outer: number, inner: number, rotation = -Math.PI / 2, jitter?: () => number) {
  const p = new Path2D();
  for (let i = 0; i < points * 2; i++) {
    const radius = i % 2 === 0 ? outer * (jitter ? 0.6 + jitter() * 0.6 : 1) : inner;
    const angle = rotation + (i / (points * 2)) * TAU;
    if (i === 0) p.moveTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
    else p.lineTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
  }
  p.closePath();
  return p;
}

/** Линейный градиент сверху вниз */
export function vgrad(s: SceneApi, y0: number, y1: number, stops: Array<[number, string]>) {
  const gradient = s.ctx.createLinearGradient(0, y0, 0, y1);
  for (const [offset, color] of stops) gradient.addColorStop(offset, color);
  return gradient;
}

export function hgrad(s: SceneApi, x0: number, x1: number, stops: Array<[number, string]>) {
  const gradient = s.ctx.createLinearGradient(x0, 0, x1, 0);
  for (const [offset, color] of stops) gradient.addColorStop(offset, color);
  return gradient;
}

export function rgrad(s: SceneApi, x: number, y: number, r0: number, r1: number, stops: Array<[number, string]>, fx = x, fy = y) {
  const gradient = s.ctx.createRadialGradient(fx, fy, r0, x, y, r1);
  for (const [offset, color] of stops) gradient.addColorStop(offset, color);
  return gradient;
}

/** Блик, пробегающий по фигуре: светлая полоса внутри пути */
export function sheen(s: SceneApi, shape: Path2D, k: number, x0: number, x1: number, height = 200, alpha = 0.55) {
  if (k <= 0 || k >= 1) return;
  const ctx = s.ctx;
  ctx.save();
  ctx.clip(shape);
  ctx.globalCompositeOperation = "lighter";
  s.alpha(alpha * Math.sin(k * Math.PI));
  const x = x0 + (x1 - x0) * k;
  const gradient = ctx.createLinearGradient(x - 18, 0, x + 18, 0);
  gradient.addColorStop(0, "rgba(255,255,255,0)");
  gradient.addColorStop(0.5, "rgba(255,255,255,1)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = gradient;
  ctx.transform(1, 0, -0.45, 1, 0, 0);
  ctx.fillRect(x - 40, -height, 80, height * 2);
  ctx.restore();
}

/** Лучи из точки: веер мягких полос */
export function rays(
  s: SceneApi,
  x: number,
  y: number,
  count: number,
  length: number,
  width: number,
  rotation: number,
  rgb: string,
  alpha: number,
  from = 0,
  to = TAU,
) {
  const ctx = s.ctx;
  ctx.save();
  ctx.translate(x, y);
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < count; i++) {
    const angle = from + ((to - from) * (i + 0.5)) / count + rotation;
    const k = 0.6 + 0.4 * Math.sin(i * 2.7 + rotation * 3);
    ctx.save();
    ctx.rotate(angle);
    const gradient = ctx.createLinearGradient(0, 0, length * k, 0);
    gradient.addColorStop(0, rgba(rgb, alpha));
    gradient.addColorStop(1, rgba(rgb, 0));
    s.alpha(1);
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.moveTo(0, -width * 0.15);
    ctx.lineTo(length * k, -width);
    ctx.lineTo(length * k, width);
    ctx.lineTo(0, width * 0.15);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

/** Ломаная молнии методом смещения середины */
export function boltPoints(x0: number, y0: number, x1: number, y1: number, rnd: () => number, roughness = 0.3, depth = 6) {
  let points: Array<[number, number]> = [
    [x0, y0],
    [x1, y1],
  ];
  let offset = Math.hypot(x1 - x0, y1 - y0) * roughness;
  for (let d = 0; d < depth; d++) {
    const next: Array<[number, number]> = [points[0]!];
    for (let i = 0; i < points.length - 1; i++) {
      const [ax, ay] = points[i]!;
      const [bx, by] = points[i + 1]!;
      const nx = -(by - ay);
      const ny = bx - ax;
      const length = Math.hypot(nx, ny) || 1;
      const shift = (rnd() * 2 - 1) * offset;
      next.push([(ax + bx) / 2 + (nx / length) * shift, (ay + by) / 2 + (ny / length) * shift]);
      next.push([bx, by]);
    }
    points = next;
    offset *= 0.52;
  }
  return points.flat();
}

/** Точки облака для fill: набор кругов */
export function cloud(s: SceneApi, x: number, y: number, scale: number, rgb: string, alpha: number, puffs: number[][]) {
  const ctx = s.ctx;
  ctx.save();
  s.alpha(alpha);
  for (const [px, py, r] of puffs) {
    const radius = r! * scale * 1.6;
    ctx.drawImage(glowSprite(rgb, true), x + px! * scale - radius, y + py! * scale - radius, radius * 2, radius * 2);
  }
  ctx.restore();
}

/** Круглое "окно" со своей картинкой внутри: раскрывается как диафрагма */
export function portal(s: SceneApi, radius: number, open: number, rgb: string, inside: () => void) {
  const ctx = s.ctx;
  const r = radius * open;
  if (r <= 0.5) return;
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.clip();
  inside();
  // Края окна темнее, чтобы картинка была объёмной
  const vignette = ctx.createRadialGradient(0, 0, r * 0.55, 0, 0, r);
  vignette.addColorStop(0, "rgba(0,0,0,0)");
  vignette.addColorStop(1, "rgba(0,0,0,0.55)");
  s.alpha(1);
  ctx.fillStyle = vignette;
  ctx.fillRect(-r, -r, r * 2, r * 2);
  ctx.restore();

  const ring = new Path2D();
  ring.arc(0, 0, r, 0, TAU);
  neon(s, ring, { rgb, width: 2, glow: 12, core: 0.5 });
}

/** Сердечко размером size (ширина около 2*size), центр в нуле */
export function heartPath(size: number) {
  const k = size / 10;
  const p = new Path2D();
  p.moveTo(0, 9 * k);
  p.bezierCurveTo(-3 * k, 6 * k, -10 * k, 1 * k, -10 * k, -4 * k);
  p.bezierCurveTo(-10 * k, -9 * k, -4 * k, -11 * k, 0, -6 * k);
  p.bezierCurveTo(4 * k, -11 * k, 10 * k, -9 * k, 10 * k, -4 * k);
  p.bezierCurveTo(10 * k, 1 * k, 3 * k, 6 * k, 0, 9 * k);
  p.closePath();
  return p;
}

/** Прямоугольник со скруглёнными углами */
export function roundRect(x: number, y: number, w: number, h: number, r: number) {
  const p = new Path2D();
  p.roundRect(x, y, w, h, r);
  return p;
}

/** Многоугольник по плоскому списку координат */
export function poly(points: number[], close = true) {
  const p = new Path2D();
  for (let i = 0; i < points.length; i += 2) {
    if (i === 0) p.moveTo(points[i]!, points[i + 1]!);
    else p.lineTo(points[i]!, points[i + 1]!);
  }
  if (close) p.closePath();
  return p;
}

/** Детерминированное псевдослучайное число 0..1 по набору целых: для шума, который меняется кадрами */
export function hash(a: number, b = 0, c = 0) {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export type TextOptions = {
  size: number;
  fill: string | CanvasGradient;
  weight?: number;
  /** Цвет свечения "r,g,b" и его сила */
  glow?: string;
  blur?: number;
  align?: CanvasTextAlign;
  alpha?: number;
  font?: string;
};

/** Светящаяся надпись. Размер в единицах сцены */
export function glowText(s: SceneApi, text: string, x: number, y: number, o: TextOptions) {
  const ctx = s.ctx;
  ctx.save();
  s.alpha(o.alpha ?? 1);
  ctx.font = `${o.weight ?? 900} ${o.size}px ${o.font ?? "system-ui, 'Segoe UI', sans-serif"}`;
  ctx.textAlign = o.align ?? "center";
  ctx.textBaseline = "middle";
  if (o.glow) s.glow(`rgb(${o.glow})`, o.blur ?? 10);
  ctx.fillStyle = o.fill;
  ctx.fillText(text, x, y);
  ctx.restore();
}

/** Сила повторных ударов того же слова: всплеск в моменты s.hits */
export function hitPulse(s: SceneApi, rise = 0.04, fall = 0.35) {
  let value = 0;
  for (const h of s.hits) {
    const x = s.t - h;
    if (x < 0) continue;
    value = Math.max(value, x < rise ? x / rise : Math.exp(-((x - rise) / fall) * 2.5));
  }
  return value;
}

/** Сколько частиц выпустить за кадр при заданной частоте в секунду */
export function rate(s: SceneApi, perSecond: number) {
  const exact = perSecond * s.dt * s.power;
  return Math.floor(exact) + (s.rnd() < exact % 1 ? 1 : 0);
}

/** Сцена ещё не начала уходить: можно выпускать новые частицы */
export const emitting = (s: SceneApi) => s.t < s.dur && s.leaving === 0;
