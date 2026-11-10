/** Склонение по числу: plural(1, "трек", "трека", "треков") */
export function plural(n: number, one: string, few: string, many: string): string {
  const abs = Math.abs(Math.round(n));
  const mod10 = abs % 10;
  const mod100 = abs % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

/** "12 ч 34 мин", "34 мин" или "45 сек" */
export function formatDuration(totalSec: number): string {
  const sec = Math.max(0, Math.round(totalSec));
  const hours = Math.floor(sec / 3600);
  const minutes = Math.floor((sec % 3600) / 60);

  if (hours > 0) return minutes > 0 ? `${hours} ч ${minutes} мин` : `${hours} ч`;
  if (minutes > 0) return `${minutes} мин`;
  return `${sec} сек`;
}

export const MONTH_NAMES = [
  "Январь",
  "Февраль",
  "Март",
  "Апрель",
  "Май",
  "Июнь",
  "Июль",
  "Август",
  "Сентябрь",
  "Октябрь",
  "Ноябрь",
  "Декабрь",
];

/** "4 часа", "32 часа", "45 минут" */
export function formatHoursLong(totalSec: number): string {
  const hours = Math.floor(totalSec / 3600);
  if (hours >= 1) return `${hours} ${plural(hours, "час", "часа", "часов")}`;
  const minutes = Math.max(1, Math.round(totalSec / 60));
  return `${minutes} ${plural(minutes, "минута", "минуты", "минут")}`;
}

export function formatPlays(count: number): string {
  const n = Math.round(count);
  return `${n.toLocaleString("ru-RU")} ${plural(n, "прослушивание", "прослушивания", "прослушиваний")}`;
}

export function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}
