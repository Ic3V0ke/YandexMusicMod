// Примерное время строк для текста без таймкодов.
// Строки раскладываются по длительности трека пропорционально числу слогов, между частями песни - пауза.
// Пользователь может нажать на строку, которую сейчас поют: это якорь, и время остальных строк
// пересчитывается между якорями. Якоря запоминаются для трека.

import type { LyricLine } from "./lrc";
import { countSyllables } from "./words";

const STORAGE_PREFIX = "ymMod.lyrics.anchors.";
const MAX_STORED_TRACKS = 300;

// Параметры подобраны по 24 песням, где есть и обычный текст, и эталонное время строк.
// Без отметок пользователя ошибка в среднем около 5 с, после двух нажатий на строки - около 2,5 с.
// Вес строки: слоги плюс вдох после строки
const LINE_BREATH = 4;
// Пауза между частями песни (пустая строка в тексте), в тех же единицах
const SECTION_GAP = 6;

export type Anchor = { index: number; t: number };

const sectionLabel = /^(?:\[(?:verse|chorus|pre.chorus|intro|outro|bridge|hook|instrumental|куплет|припев|бридж|вступление|проигрыш|аутро)(?:[\s\d.:–—-].*)?\])$/iu;

/** Genius-style headings are structural cues, not words that were sung. */
export function plainVocalLines(lines: string[]): string[] {
  return lines.map(line => sectionLabel.test(line.trim()) ? "" : line.trim());
}

export function canEstimateUntimedLyrics(lines: string[], durationMs: number, anchors: Anchor[] = []): boolean {
  const sung = lines.filter(line => /[\p{L}\p{N}]/u.test(line));
  if (!Number.isFinite(durationMs) || durationMs < 8_000 || durationMs > 3600_000 || sung.length < 2 || sung.length > 650) return false;
  if (anchors.some(anchor => Number.isInteger(anchor.index) && anchor.index >= 0 && anchor.index < lines.length &&
      !!lines[anchor.index]?.trim() && anchor.t >= 0 && anchor.t < durationMs)) return true;
  if (sung.length < 4 || durationMs < 30_000) return false;
  const [start, end] = vocalRange(durationMs);
  const units = sung.reduce((sum, line) => sum + lineWeight(line), 0);
  const millisecondsPerUnit = (end - start) / units;
  // A fragment, broken text, or implausibly dense transcription isn't a vocal clock.
  return millisecondsPerUnit >= 50 && millisecondsPerUnit <= 650;
}

function lineWeight(text: string): number {
  if (!text.trim()) return SECTION_GAP;
  const syllables = text
    .split(/\s+/)
    .filter(Boolean)
    .reduce((sum, word) => sum + countSyllables(word), 0);
  return Math.max(3, syllables) + LINE_BREATH;
}

/** Где в треке примерно поют: короткое вступление и концовка без слов */
function vocalRange(durationMs: number): [number, number] {
  const intro = Math.min(20000, Math.max(3000, durationMs * 0.04));
  const outro = Math.min(20000, Math.max(2000, durationMs * 0.03));
  return [intro, Math.max(intro + 10000, durationMs - outro)];
}

/**
 * Время строк. lines - строки обычного текста (пустая строка - граница части песни).
 * Возвращает строки в формате синхронизированного текста: первой идёт пустая строка вступления.
 */
export function estimateTimes(lines: string[], durationMs: number, anchors: Anchor[]): LyricLine[] {
  const count = lines.length;
  const weights = lines.map((line, i) => line || (i > 0 && lines[i - 1]) ? lineWeight(line) : 0);
  const starts = new Array<number>(count);
  const [vocalStart, vocalEnd] = vocalRange(durationMs);

  // Опорные точки: начало пения, якоря пользователя, конец пения. Якорь может стоять и на последней строке
  const points: Anchor[] = [{ index: 0, t: vocalStart }];
  for (const anchor of [...anchors].sort((a, b) => a.index - b.index)) {
    if (!Number.isInteger(anchor.index) || anchor.index < 0 || anchor.index >= count || !Number.isFinite(anchor.t) || anchor.t < 0 || anchor.t >= durationMs || !lines[anchor.index]?.trim()) continue;
    const last = points[points.length - 1]!;
    if (anchor.index === last.index) {
      points[points.length - 1] = anchor;
      continue;
    }
    // Якоря, противоречащие порядку строк, пропускаем
    if (anchor.t <= last.t) continue;
    points.push(anchor);
  }

  // Между двумя опорными точками время делится по весам строк
  const weightBetween = (from: number, to: number) => {
    let sum = 0;
    for (let i = from; i < to; i++) sum += weights[i]!;
    return sum;
  };

  for (let p = 0; p < points.length; p++) {
    const from = points[p]!;
    const to = points[p + 1];
    let unit: number;
    let end: number;
    if (to) {
      unit = (to.t - from.t) / Math.max(1, weightBetween(from.index, to.index));
      end = to.index;
    } else {
      // После последней отметки оставшиеся строки растягиваются до конца пения
      // (по замерам это точнее, чем продолжать темп предыдущего участка)
      unit = (Math.min(durationMs, Math.max(from.t + 1000, vocalEnd)) - from.t) / Math.max(1, weightBetween(from.index, count));
      end = count;
    }
    let cursor = from.t;
    for (let i = from.index; i < end; i++) {
      starts[i] = cursor;
      cursor += weights[i]! * Math.max(0, unit);
    }
  }

  const result: LyricLine[] = [{ t: 0, text: "" }];
  lines.forEach((text, index) => {
    const t = Math.max(result[result.length - 1]!.t + 1, Math.round(starts[index] ?? 0));
    result.push({ t, text: text.trim() ? text : "" });
  });
  return result;
}

export function loadAnchors(trackId: string): Anchor[] {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + trackId);
    const parsed = raw ? JSON.parse(raw) : null;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => Number.isInteger(item?.index) && Number.isFinite(item?.t))
      .map((item) => ({ index: item.index, t: item.t }));
  } catch {
    return [];
  }
}

export function saveAnchors(trackId: string, anchors: Anchor[]) {
  try {
    localStorage.setItem(STORAGE_PREFIX + trackId, JSON.stringify(anchors));
    // Не копим якоря бесконечно: самые старые треки забываем
    const keys = Object.keys(localStorage).filter((key) => key.startsWith(STORAGE_PREFIX));
    if (keys.length > MAX_STORED_TRACKS) {
      for (const key of keys.slice(0, keys.length - MAX_STORED_TRACKS)) localStorage.removeItem(key);
    }
  } catch {}
}

/** Новый якорь заменяет старые рядом с ним: те, что теперь противоречат порядку строк */
export function addAnchor(anchors: Anchor[], anchor: Anchor): Anchor[] {
  const kept = anchors.filter(
    (item) =>
      item.index !== anchor.index &&
      !(item.index < anchor.index && item.t >= anchor.t) &&
      !(item.index > anchor.index && item.t <= anchor.t),
  );
  return [...kept, anchor].sort((a, b) => a.index - b.index).slice(-12);
}
