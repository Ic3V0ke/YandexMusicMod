// Пословный тайминг строк. У большинства песен время есть только у строки целиком, поэтому время строки
// делится между словами пропорционально числу слогов. Если в LRC есть пословные метки, берутся они.

import type { LyricLine } from "./lrc";

export type WordTiming = {
  /** Слово как в тексте, со знаками препинания */
  text: string;
  /** Начало и конец звучания, мс */
  start: number;
  end: number;
  /** Подпевка в скобках: "(Что?)" */
  adlib: boolean;
  syllables: number;
};

export type TimedLine = {
  words: WordTiming[];
  /** true - время взято из пословных меток источника, false - расчёт по слогам */
  exact: boolean;
};

// Параметры подобраны по 26 песням с эталонной пословной разметкой (Deezer): ошибка начала слова
// в среднем около нуля, то есть подсветка в целом не спешит и не отстаёт.
// Средняя длительность слога, если строка не растянута
const SYLLABLE_MS = 165;
// Пауза на запятой и подобных знаках, в слогах
const COMMA_PAUSE = 0.6;
// Последнее слово строки обычно тянется: добавляем ему веса, в слогах
const LAST_WORD_HOLD = 0.5;
const MIN_WORD_MS = 110;
// Голос вступает в среднем через 150 мс после метки строки
const LEAD_IN_MS = 150;
// Какую часть времени до следующей строки занимает пение
const SUNG_SHARE = 1;
// Строка не растягивается дольше, чем во столько раз медленнее обычного темпа
const MAX_STRETCH = 2.4;
const LAST_LINE_MS = 6000;
const MAX_LINE_MS = 15000;
const LOCAL_TEMPO_RADIUS = 2;

const VOWEL_GROUPS = /[aeiouy]+/g;
const CYRILLIC_VOWELS = /[аеёиоуыэюяіїєөүұә]/g;
const CYRILLIC = /[а-яёіїєөүұә]/i;
const LETTERS = /[^\p{L}\p{N}]+/gu;
const SHORT_RUSSIAN_WORDS = new Set([
  "а",
  "бы",
  "в",
  "во",
  "до",
  "же",
  "за",
  "и",
  "из",
  "к",
  "ли",
  "мы",
  "на",
  "не",
  "но",
  "о",
  "об",
  "от",
  "по",
  "с",
  "со",
  "ты",
  "у",
  "я",
]);

/** Слово без знаков, в нижнем регистре и с "е" вместо "ё". По нему подбираются эффекты */
export function normalizeWord(word: string): string {
  return word.toLowerCase().replace(/ё/g, "е").replace(LETTERS, "");
}

export function countSyllables(word: string): number {
  const core = normalizeWord(word);
  if (!core) return 0;
  // Числа произносятся долго: "2024" - это несколько слов
  if (/^\d+$/.test(core)) return Math.min(6, core.length + 1);

  if (CYRILLIC.test(core)) {
    const parts = word
      .toLowerCase()
      .replace(/ё/g, "е")
      .split(/[-‐‑‒–—]/);
    const vowels = parts.map((part) => part.match(CYRILLIC_VOWELS)?.length ?? 0);
    // В певчих повторах "а-а-а" и "м-м-м" каждый отделённый дефисом кусок звучит отдельно
    const count = parts.length > 1 ? vowels.reduce((sum, count) => sum + Math.max(1, count), 0) : (vowels[0] ?? 0);
    return Math.max(1, count);
  }

  let count = core.match(VOWEL_GROUPS)?.length ?? 0;
  // Немая "e" в английском: make, fire, time. В little и table конечное -le даёт отдельный слог
  if (count > 1 && /^[a-z]+$/.test(core) && /[^aeiouy]e$/.test(core) && !/[^aeiouy]le$/.test(core)) count--;
  return Math.max(1, count);
}

/** Вес слова при переносе ритма: короткие русские служебные слова обычно не занимают целую ноту */
export function timingWeight(word: string): number {
  const syllables = Math.max(1, countSyllables(word));
  const core = normalizeWord(word);
  if (CYRILLIC.test(core) && SHORT_RUSSIAN_WORDS.has(core)) return Math.min(syllables, core.length <= 2 ? 0.45 : 0.65);
  return syllables;
}

type Token = { text: string; adlib: boolean; pauseAfter: number };

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let depth = 0;

  for (const raw of text.split(/\s+/)) {
    if (!raw) continue;
    const opens = (raw.match(/[([]/g) ?? []).length;
    const closes = (raw.match(/[)\]]/g) ?? []).length;
    const adlib = depth > 0 || opens > 0;
    depth = Math.max(0, depth + opens - closes);

    // Отдельно стоящие знаки ("-", "—", "...") приклеиваем к предыдущему слову
    if (!normalizeWord(raw)) {
      const previous = tokens[tokens.length - 1];
      if (previous) {
        previous.text += " " + raw;
        previous.pauseAfter = Math.max(previous.pauseAfter, COMMA_PAUSE);
        continue;
      }
    }

    tokens.push({ text: raw, adlib, pauseAfter: /[,;:…]$|[-–—]$|\.{2,}$/.test(raw) ? COMMA_PAUSE : 0 });
  }

  return tokens;
}

function exactTiming(line: LyricLine, lineEnd: number): TimedLine | null {
  const items = line.wordTimes;
  if (!items || items.length === 0) return null;

  const words: WordTiming[] = items.map((item, index) => {
    const next = items[index + 1]?.t ?? lineEnd;
    const fallbackEnd = Math.max(item.t + 1, next);
    const end = item.end && item.end > item.t ? item.end : fallbackEnd;
    return {
      text: item.text,
      start: item.t,
      end,
      adlib: /^[([]/.test(item.text),
      syllables: Math.max(1, countSyllables(item.text)),
    };
  });

  return { words, exact: true };
}

type LineEstimate = { timed: TimedLine; span: number; totalWeight: number };

function estimateLine(line: LyricLine, nextStart: number | null, tempoHint?: number): LineEstimate {
  const available = Math.min(MAX_LINE_MS, Math.max(400, (nextStart ?? line.t + LAST_LINE_MS) - line.t));
  const lineEnd = line.t + available;

  const exact = exactTiming(line, lineEnd);
  if (exact) return { timed: exact, span: 0, totalWeight: 0 };

  const tokens = tokenize(line.text);
  if (tokens.length === 0) return { timed: { words: [], exact: false }, span: 0, totalWeight: 0 };

  const syllables = tokens.map((token) => Math.max(1, countSyllables(token.text)));
  const weights = tokens.map(
    (token, index) => timingWeight(token.text) + (index === tokens.length - 1 ? LAST_WORD_HOLD : 0),
  );
  // Последняя пауза не нужна: после строки и так тишина до следующей
  const pauses = tokens.map((token, index) => (index < tokens.length - 1 ? token.pauseAfter : 0));
  const totalWeight = weights.reduce((a, b) => a + b, 0) + pauses.reduce((a, b) => a + b, 0);

  // Голос вступает чуть позже метки строки
  const leadIn = Math.min(LEAD_IN_MS, available * 0.06);
  const room = available - leadIn;

  const natural = totalWeight * SYLLABLE_MS;
  const sung = room * SUNG_SHARE;
  const preferred = tempoHint === undefined ? natural + (sung - natural) * 0.8 : totalWeight * tempoHint;
  // Темп соседних строк сглаживает случайные провалы, но слова никогда не выходят на следующую строку
  const span = Math.min(sung, natural * MAX_STRETCH, Math.max(Math.min(natural, sung), preferred));
  const unit = span / totalWeight;

  const words: WordTiming[] = [];
  let cursor = line.t + leadIn;
  tokens.forEach((token, index) => {
    const duration = weights[index]! * unit;
    const start = cursor;
    // Минимальная длительность не должна накрывать начало следующего быстрого слова
    const end = Math.min(start + duration, start + Math.max(MIN_WORD_MS, duration * 0.94));
    words.push({ text: token.text, start, end, adlib: token.adlib, syllables: syllables[index]! });
    cursor += duration + pauses[index]! * unit;
  });

  return { timed: { words, exact: false }, span, totalWeight };
}

/**
 * Время каждого слова строки.
 * nextStart - начало следующей строки или конец трека; null, если неизвестно
 */
export function timeLine(line: LyricLine, nextStart: number | null): TimedLine {
  return estimateLine(line, nextStart).timed;
}

/** Раскладка всего текста: темп оценивается по соседним строкам внутри одной вокальной части */
export function timeLines(lines: LyricLine[], durationMs: number): TimedLine[] {
  const nextStarts = lines.map((line, index) => lines[index + 1]?.t ?? (durationMs > line.t ? durationMs : null));
  const initial = lines.map((line, index) => estimateLine(line, nextStarts[index]!));

  return initial.map((estimate, index) => {
    if (estimate.timed.exact || estimate.totalWeight <= 0) return estimate.timed;

    const observed: number[] = [];
    const add = (lineIndex: number) => {
      const item = initial[lineIndex]!;
      if (!item.timed.exact && item.totalWeight > 0) observed.push(item.span / item.totalWeight);
    };
    add(index);
    for (const direction of [-1, 1]) {
      for (let step = 1; step <= LOCAL_TEMPO_RADIUS; step++) {
        const lineIndex = index + direction * step;
        if (lineIndex < 0 || lineIndex >= lines.length || !lines[lineIndex]!.text) break;
        add(lineIndex);
      }
    }
    observed.sort((a, b) => a - b);
    const middle = Math.floor(observed.length / 2);
    const tempoHint = observed.length % 2 ? observed[middle]! : (observed[middle - 1]! + observed[middle]!) / 2;
    return estimateLine(lines[index]!, nextStarts[index]!, tempoHint).timed;
  });
}
