// Разбор LRC и обычного текста песни

export type LyricLine = {
  /** Время начала строки в миллисекундах */
  t: number;
  /** Текст строки. Пустая строка означает проигрыш или паузу */
  text: string;
  /** Пословные метки из расширенного LRC ("<00:12.34> слово"), если они есть в источнике */
  wordTimes?: Array<{ t: number; text: string; end?: number; spaceBefore?: boolean }>;
};

const LEADING_TIME_TAGS = /^(?:\s*\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\])+/;
const TIME_TAG = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const WORD_TAG = /<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/g;
// Строки вида "♪" и прочие маркеры инструментальных вставок
const INTERLUDE = /^[♪♫♬♩\s]*$/;
const OFFSET_TAG = /^\s*\[offset:\s*([+-]?\d+)\s*\]/im;

function tagToMs(minutes: string, seconds: string, fraction: string | undefined) {
  return (Number(minutes) * 60 + Number(seconds)) * 1000 + (fraction ? Number(fraction.padEnd(3, "0").slice(0, 3)) : 0);
}

/** Пословные метки расширенного LRC: "<00:12.10> Я <00:12.40> самый ...". undefined, если меток нет */
function parseWordTags(body: string, offset: number): LyricLine["wordTimes"] {
  const result: NonNullable<LyricLine["wordTimes"]> = [];
  const pattern = /<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>([^<]*)/g;
  let gap = false;
  for (const match of body.matchAll(pattern)) {
    if (!result.length && body.slice(0, match.index).trim()) return undefined;
    const raw = match[4]!;
    const text = raw.replace(/\s+/g, " ").trim();
    const time = Math.max(0, tagToMs(match[1]!, match[2]!, match[3]) - offset);
    const last = result.at(-1);
    if (last && time < last.t) return undefined;
    // Метка без текста после слова - время окончания этого слова
    if (!text) {
      if (last && time > last.t && last.end === undefined) last.end = time;
      gap ||= /\s/.test(raw);
      continue;
    }
    result.push({ t: time, text, spaceBefore: !!last && (gap || /^\s/.test(raw)) });
    gap = /\s$/.test(raw);
  }
  return result.length > 0 ? result : undefined;
}

/** Перевод LRC в массив строк. Если синхронизированных строк меньше двух, возвращает пустой массив */
export function parseLrc(raw: string): LyricLine[] {
  const parsed: LyricLine[] = [];
  const offset = Number(OFFSET_TAG.exec(raw)?.[1]) || 0;

  for (const rawLine of raw.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const lead = LEADING_TIME_TAGS.exec(rawLine);
    // Теги [ar:], [ti:], [offset:] и просто текст без времени пропускаем
    if (!lead) continue;

    const body = rawLine.slice(lead[0].length);
    const text = body.replace(WORD_TAG, "").replace(/\s+/g, " ").trim();
    const normalizedText = INTERLUDE.test(text) ? "" : text;
    const wordTimes = normalizedText ? parseWordTags(body, offset) : undefined;

    // Одна строка может иметь несколько меток времени: [00:10.00][00:50.00]текст
    for (const match of lead[0].matchAll(TIME_TAG)) {
      const minutes = Number(match[1]);
      const seconds = Number(match[2]);
      const fraction = match[3] ? Number(match[3].padEnd(3, "0").slice(0, 3)) : 0;
      const line: LyricLine = { t: Math.max(0, (minutes * 60 + seconds) * 1000 + fraction - offset), text: normalizedText };
      // Пословные метки привязаны к одному конкретному повтору строки
      if (wordTimes && lead[0].match(TIME_TAG)!.length === 1) line.wordTimes = wordTimes;
      parsed.push(line);
    }
  }

  parsed.sort((a, b) => a.t - b.t);

  // Убираем подряд идущие паузы и дубли
  const lines: LyricLine[] = [];
  for (const line of parsed) {
    const prev = lines[lines.length - 1];
    if (prev && prev.text === "" && line.text === "") continue;
    if (prev && prev.t === line.t && prev.text === line.text) continue;
    lines.push(line);
  }
  if (lines.filter((line) => line.text !== "").length < 2) return [];

  // Длинное вступление показываем как проигрыш
  if (lines[0]!.t >= 3000) lines.unshift({ t: 0, text: "" });

  return lines;
}

export function stripWordTags(raw: string): string {
  return raw.replace(WORD_TAG, "");
}

export function serializeLrc(lines: readonly LyricLine[]) {
  const stamp = (value: number) => {
    const ms = Math.max(0, Math.round(value));
    const minutes = String(Math.floor(ms / 60000)).padStart(2, "0");
    const seconds = String(Math.floor(ms / 1000) % 60).padStart(2, "0");
    return `${minutes}:${seconds}.${String(ms % 1000).padStart(3, "0")}`;
  };
  return lines.map(line => {
    const body = line.wordTimes?.map(word => `<${stamp(word.t)}>${word.spaceBefore ? " " : ""}${word.text}` +
      (word.end === undefined ? "" : `<${stamp(word.end)}>`)).join("") ?? line.text;
    return `[${stamp(line.t)}]${body}`;
  }).join("\n");
}

/** Обычный текст разбивается на строки, абзацы разделяются пустой строкой */
export function parsePlain(raw: string): string[] {
  const lines: string[] = [];

  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.replace(/\s+$/, "");
    if (line === "" && (lines.length === 0 || lines[lines.length - 1] === "")) continue;
    lines.push(line);
  }
  while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();

  return lines;
}

/** Индекс активной строки для заданного времени. -1, если ещё ни одна строка не началась */
export function findActiveLine(lines: LyricLine[], timeMs: number, hint = -1): number {
  if (lines.length === 0) return -1;

  // Быстрый путь: время почти всегда остаётся в той же строке или переходит в следующую
  if (hint >= 0 && hint < lines.length) {
    const start = lines[hint]!.t;
    const end = hint + 1 < lines.length ? lines[hint + 1]!.t : Infinity;
    if (timeMs >= start && timeMs < end) return hint;
    if (hint + 1 < lines.length && timeMs >= end) {
      const nextEnd = hint + 2 < lines.length ? lines[hint + 2]!.t : Infinity;
      if (timeMs < nextEnd) return hint + 1;
    }
  }

  let low = 0;
  let high = lines.length - 1;
  let result = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (lines[mid]!.t <= timeMs) {
      result = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return result;
}
