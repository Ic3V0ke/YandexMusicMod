// Подбор подходящей записи LRCLIB для трека Яндекс Музыки

export type MatchInfo = {
  title: string;
  version: string;
  artists: string[];
  album: string;
  durationSec: number;
  language?: string;
};

export type Candidate = {
  trackName: string;
  artistName: string;
  albumName?: string | null | undefined;
  duration: number;
  syncedLyrics?: string | null | undefined;
};

const TRANSLIT: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m",
  н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sch",
  ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
};

// Слова, которые меняют версию трека. У ремикса и оригинала тайминги текста различаются
const VARIANT_KEYWORDS: Array<[string, RegExp]> = [
  ["remix", /remix|ремикс/],
  ["live", /\blive\b|концерт|вживую/],
  ["acoustic", /acoustic|акустик/],
  ["instrumental", /instrumental|инструментал|караоке|karaoke/],
  ["slowed", /\bslow(?:ed| motion)\b|замедлен/],
  ["speed-up", /\bsped up\b|\bspeed up\b|\bnightcore\b|ускорен/],
  ["reverb", /\breverb\b|реверб/],
  ["radio-edit", /\bradio edit\b|радиоверсия/],
  ["demo", /\bdemo\b|демоверсия/],
  ["cover", /\bcover\b|кавер|tribute/],
];

export function normalize(value: string): string {
  return value
    .normalize("NFC")
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function transliterate(value: string): string {
  return Array.from(value)
    .map((char) => TRANSLIT[char] ?? char)
    .join("");
}

function tokens(value: string): string[] {
  return value.split(" ").filter((token) => token.length > 0);
}

function jaccard(a: string, b: string): number {
  const first = new Set(tokens(a));
  const second = new Set(tokens(b));
  if (first.size === 0 || second.size === 0) return 0;
  let shared = 0;
  for (const token of first) if (second.has(token)) shared++;
  return shared / (first.size + second.size - shared);
}

/** Название без примечаний в скобках и приписок вроде feat. и Remastered */
function cleanTitle(title: string): string {
  return title
    .replace(
      /\s*[([][^)\]]*(?:\b(?:feat|ft|featuring|with|prod|from|remaster|remastered|deluxe|official|version)\b|radio edit|original mix|при уч|совместно|из к\/ф|из фильма|ремастер|версия)[^)\]]*[)\]]/gi,
      "",
    )
    .replace(/\s+[-–—]\s+(?:remaster(?:ed)?(?:\s+\d{4})?|\d{4}\s+remaster(?:ed)?|radio edit|single version|original mix|album version)\s*$/i, "")
    .replace(/\s+(?:feat\.?|ft\.?|featuring)\s+.*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Варианты названия от самого точного к самому общему */
export function titleVariants(info: MatchInfo): string[] {
  const full = info.version ? `${info.title} (${info.version})` : info.title;
  const clean = cleanTitle(info.title);
  const beforeDash = clean.split(/\s+[-–—/]\s+/)[0] ?? clean;

  const unique: string[] = [];
  for (const variant of [full, clean, beforeDash]) {
    const trimmed = variant.trim();
    if (trimmed && !unique.includes(trimmed)) unique.push(trimmed);
  }
  return unique;
}

function variantFlags(text: string): Set<string> {
  const normalized = normalize(text);
  const flags = new Set<string>();
  for (const [name, pattern] of VARIANT_KEYWORDS) if (pattern.test(normalized)) flags.add(name);
  return flags;
}

function editionNotes(info: MatchInfo): string[] {
  const titleNotes = [...info.title.matchAll(/\(([^)]+)\)|\[([^\]]+)\]/g)].map((match) => match[1] ?? match[2]!);
  const suffix = info.title.split(/\s+[-–—]\s+/).slice(1);
  return [info.version, ...titleNotes, ...suffix].map(normalize).filter((part) => {
    if (!variantFlags(part).size) return false;
    return tokens(part).length > 1 && !/^(?:speed up|sped up|radio edit|slow motion)$/.test(part);
  });
}

function similarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const [shorter, longer] = a.length <= b.length ? [a, b] : [b, a];
  if (shorter.length >= 3 && (` ${longer} `.includes(` ${shorter} `) || longer.startsWith(shorter + " "))) return 0.75;
  return jaccard(a, b);
}

function titleScore(info: MatchInfo, candidate: Candidate): number {
  const candidateTitle = normalize(candidate.trackName);
  const candidateLatin = transliterate(candidateTitle);
  let best = 0;
  for (const variant of titleVariants(info)) {
    const normalized = normalize(variant);
    // В LRCLIB русские названия иногда записаны латиницей
    best = Math.max(best, similarity(normalized, candidateTitle), similarity(transliterate(normalized), candidateLatin) * 0.9);
  }
  // Название целиком может содержать версию, а у кандидата её нет (и наоборот)
  best = Math.max(best, similarity(normalize(cleanTitle(info.title)), normalize(cleanTitle(candidate.trackName))));
  return best;
}

function artistScore(info: MatchInfo, candidate: Candidate): number {
  const candidateArtist = normalize(candidate.artistName);
  if (!candidateArtist || info.artists.length === 0) return 0.5;
  const candidateLatin = transliterate(candidateArtist);

  let best = 0;
  for (const artist of info.artists) {
    const normalized = normalize(artist);
    if (!normalized) continue;
    const latin = transliterate(normalized);

    if (normalized === candidateArtist || latin === candidateLatin) return 1;
    if ((" " + candidateArtist + " ").includes(" " + normalized + " ") ||
        (" " + candidateLatin + " ").includes(" " + latin + " ")) best = Math.max(best, 0.85);
    else best = Math.max(best, jaccard(normalized, candidateArtist), jaccard(latin, candidateLatin));
  }
  return best;
}

function durationScore(info: MatchInfo, candidate: Candidate): number {
  if (!info.durationSec || !candidate.duration) return 0.5;
  const diff = Math.abs(info.durationSec - candidate.duration);
  if (diff <= 2) return 1;
  if (diff <= 5) return 0.7;
  if (diff <= 10) return 0.3;
  if (diff <= 15) return 0.1;
  return -1;
}

/** Оценка кандидата. null, если запись явно не подходит */
export function scoreCandidate(info: MatchInfo, candidate: Candidate): number | null {
  const title = titleScore(info, candidate);
  const artist = artistScore(info, candidate);
  const duration = durationScore(info, candidate);

  if (title < 0.66 || artist < 0.52 || duration < 0) return null;

  let score = title * 0.45 + artist * 0.3 + duration * 0.2;
  if (info.album && candidate.albumName && normalize(info.album) === normalize(candidate.albumName)) score += 0.05;

  const wanted = variantFlags(`${info.title} ${info.version}`);
  const found = variantFlags(`${candidate.trackName} ${candidate.albumName ?? ""}`);
  if ([...wanted].some((flag) => !found.has(flag)) || [...found].some((flag) => !wanted.has(flag))) return null;
  const edition = " " + normalize(`${candidate.trackName} ${candidate.albumName ?? ""}`) + " ";
  if (editionNotes(info).some((part) => !edition.includes(" " + part + " "))) return null;

  return score;
}

/** Лучший подходящий кандидат или null */
export function pickBest<T extends Candidate>(info: MatchInfo, candidates: T[]): T | null {
  let best: T | null = null;
  let bestScore = -Infinity;
  let bestDiff = Infinity;

  for (const candidate of candidates) {
    const score = scoreCandidate(info, candidate);
    if (score === null) continue;

    const diff = info.durationSec && candidate.duration ? Math.abs(info.durationSec - candidate.duration) : 0;
    const exact = diff <= 2 && artistScore(info, candidate) >= 0.6;
    if (score < 0.65 && !(exact && score >= 0.5)) continue;

    if (score > bestScore + 1e-6 || (Math.abs(score - bestScore) <= 1e-6 &&
      (diff < bestDiff || (diff === bestDiff && !!candidate.syncedLyrics && !best?.syncedLyrics)))) {
      best = candidate;
      bestScore = score;
      bestDiff = diff;
    }
  }

  return best;
}
