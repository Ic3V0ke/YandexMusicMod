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

const VOWEL_GROUPS = /[aeiouyаеёиоуыэюяіїєөүұә]+/g;
const LETTERS = /[^\p{L}\p{N}]+/gu;

/** Слово без знаков, в нижнем регистре и с "е" вместо "ё". По нему подбираются эффекты */
export function normalizeWord(word: string): string {
  return word.toLowerCase().replace(/ё/g, "е").replace(LETTERS, "");
}

export function countSyllables(word: string): number {
  const core = normalizeWord(word);
  if (!core) return 0;
  // Числа произносятся долго: "2024" - это несколько слов
  if (/^\d+$/.test(core)) return Math.min(6, core.length + 1);

  let count = core.match(VOWEL_GROUPS)?.length ?? 0;
  // Немая "e" в английском: make, fire, time
  if (count > 1 && /^[a-z]+$/.test(core) && /[^aeiouy]e$/.test(core)) count--;
  return Math.max(1, count);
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
    const end = item.end && item.end > item.t ? item.end : Math.max(item.t + MIN_WORD_MS, next);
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

/**
 * Время каждого слова строки.
 * nextStart - начало следующей строки или конец трека; null, если неизвестно
 */
export function timeLine(line: LyricLine, nextStart: number | null): TimedLine {
  const available = Math.min(MAX_LINE_MS, Math.max(400, (nextStart ?? line.t + LAST_LINE_MS) - line.t));
  const lineEnd = line.t + available;

  const exact = exactTiming(line, lineEnd);
  if (exact) return exact;

  const tokens = tokenize(line.text);
  if (tokens.length === 0) return { words: [], exact: false };

  const syllables = tokens.map((token) => Math.max(1, countSyllables(token.text)));
  const weights = syllables.map((count, index) => count + (index === tokens.length - 1 ? LAST_WORD_HOLD : 0));
  // Последняя пауза не нужна: после строки и так тишина до следующей
  const pauses = tokens.map((token, index) => (index < tokens.length - 1 ? token.pauseAfter : 0));
  const totalWeight = weights.reduce((a, b) => a + b, 0) + pauses.reduce((a, b) => a + b, 0);

  // Голос вступает чуть позже метки строки
  const leadIn = Math.min(LEAD_IN_MS, available * 0.06);
  const room = available - leadIn;

  // Сколько времени строка реально поётся. Певец обычно заполняет почти всё время до следующей строки,
  // но если после строки проигрыш, растягивать её на весь проигрыш нельзя
  const natural = totalWeight * SYLLABLE_MS;
  const sung = room * SUNG_SHARE;
  const span = natural >= sung ? sung : Math.min(sung, natural * MAX_STRETCH, natural + (sung - natural) * 0.8);
  const unit = span / totalWeight;

  const words: WordTiming[] = [];
  let cursor = line.t + leadIn;
  tokens.forEach((token, index) => {
    const duration = weights[index]! * unit;
    const start = cursor;
    // Небольшой зазор между словами, чтобы подсветка "переступала" со слова на слово
    const end = start + Math.max(MIN_WORD_MS, duration * 0.94);
    words.push({ text: token.text, start, end, adlib: token.adlib, syllables: syllables[index]! });
    cursor += duration + pauses[index]! * unit;
  });

  return { words, exact: false };
}
