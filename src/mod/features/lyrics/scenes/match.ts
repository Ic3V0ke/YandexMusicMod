// Подбор сцены к слову. Слово приводится к основе (стемминг для русского и английского),
// поэтому сцена срабатывает на любые формы: "пистолет", "пистолетом", "пистолеты", "guns", "shooting".

import { LEXICON } from "./lexicon";

export type SceneMatch = {
  scene: string;
  variant: string;
  /** Насколько уверенно совпадение: точное слово сильнее корня */
  score: number;
};

// ---------- Стемминг ----------

// Русский: алгоритм Портера (Snowball)
const PERFECTIVE_GERUND = /((ив|ивши|ившись|ыв|ывши|ывшись)|((?<=[ая])(в|вши|вшись)))$/;
const REFLEXIVE = /(с[яь])$/;
const ADJECTIVE = /(ее|ие|ые|ое|ими|ыми|ей|ий|ый|ой|ем|им|ым|ом|его|ого|ему|ому|их|ых|ую|юю|ая|яя|ою|ею)$/;
const PARTICIPLE = /((ивш|ывш|ующ)|((?<=[ая])(ем|нн|вш|ющ|щ)))$/;
const VERB =
  /((ила|ыла|ена|ейте|уйте|ите|или|ыли|ей|уй|ил|ыл|им|ым|ен|ило|ыло|ено|ят|ует|уют|ит|ыт|ены|ить|ыть|ишь|ую|ю)|((?<=[ая])(ла|на|ете|йте|ли|й|л|ем|н|ло|но|ет|ют|ны|ть|ешь|нно)))$/;
const NOUN = /(а|ев|ов|ие|ье|е|иями|ями|ами|еи|ии|и|ией|ей|ой|ий|й|иям|ям|ием|ем|ам|ом|о|у|ах|иях|ях|ы|ь|ию|ью|ю|ия|ья|я)$/;
const RV = /^(.*?[аеиоуыэюя])(.*)$/;
const DERIVATIONAL = /[^аеиоуыэюя][аеиоуыэюя]+[^аеиоуыэюя]+[аеиоуыэюя].*(?<=о)сть?$/;

function stemRu(word: string): string {
  const match = RV.exec(word);
  if (!match) return word;
  const head = match[1]!;
  let rv = match[2]!;

  let next = rv.replace(PERFECTIVE_GERUND, "");
  if (next === rv) {
    rv = rv.replace(REFLEXIVE, "");
    next = rv.replace(ADJECTIVE, "");
    if (next !== rv) {
      rv = next.replace(PARTICIPLE, "");
    } else {
      next = rv.replace(VERB, "");
      rv = next === rv ? rv.replace(NOUN, "") : next;
    }
  } else {
    rv = next;
  }

  rv = rv.replace(/и$/, "");
  if (DERIVATIONAL.test(rv)) rv = rv.replace(/ость?$/, "");
  next = rv.replace(/ь$/, "");
  if (next === rv) rv = rv.replace(/(ейше|ейш)$/, "").replace(/нн$/, "н");
  else rv = next;
  return head + rv;
}

// Английский: облегчённый Портер, только окончания
function stemEn(word: string): string {
  if (word.length <= 3) return word;
  let w = word.replace(/'s$/, "");
  if (/ies$/.test(w) && w.length > 4) w = w.slice(0, -3) + "y";
  else if (/(ss|us)$/.test(w)) {
    // kiss, bus
  } else if (/(xes|ches|shes|sses)$/.test(w)) w = w.slice(0, -2);
  else if (/s$/.test(w)) w = w.slice(0, -1);

  if (/ing$/.test(w) && w.length > 5) {
    w = w.slice(0, -3);
    if (/([^lsz])\1$/.test(w)) w = w.slice(0, -1);
  } else if (/ed$/.test(w) && w.length > 4) {
    w = w.slice(0, -2);
    if (/([^lsz])\1$/.test(w)) w = w.slice(0, -1);
  }
  return w.replace(/e$/, "");
}

export function normalize(word: string): string {
  return word
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^\p{L}\p{N}'-]+/gu, "")
    .replace(/^[-']+|[-']+$/g, "");
}

export function stem(word: string): string {
  return /[а-я]/.test(word) ? stemRu(word) : stemEn(word);
}

// ---------- Индекс ----------

type Target = { scene: string; variant: string };

let exact: Map<string, Target> | null = null;
let stems: Map<string, Target> | null = null;
let roots: Array<{ root: string; target: Target }> = [];

function buildIndex() {
  exact = new Map();
  stems = new Map();
  roots = [];
  for (const entry of LEXICON) {
    const [scene, variant = ""] = entry.scene.split(":");
    const target: Target = { scene: scene!, variant };
    for (const raw of entry.words) {
      // "=слово" - только точная форма, без приведения к основе
      if (raw.startsWith("=")) {
        const word = normalize(raw.slice(1));
        if (!exact.has(word)) exact.set(word, target);
        continue;
      }
      // "~корень" - любое слово, содержащее корень: выстрел, застрелю, перестрелка
      if (raw.startsWith("~")) {
        roots.push({ root: normalize(raw.slice(1)), target });
        continue;
      }
      const word = normalize(raw);
      if (!exact.has(word)) exact.set(word, target);
      const key = stem(word);
      if (key.length >= 3 && !stems.has(key)) stems.set(key, target);
    }
  }
}

const cache = new Map<string, SceneMatch | null>();

export function matchScene(text: string): SceneMatch | null {
  const word = normalize(text);
  if (word.length < 2) return null;
  const cached = cache.get(word);
  if (cached !== undefined) return cached;
  if (!exact) buildIndex();

  let result: SceneMatch | null = null;
  const direct = exact!.get(word);
  if (direct) {
    result = { ...direct, score: 1 };
  } else {
    const key = stem(word);
    const byStem = key.length >= 3 ? stems!.get(key) : undefined;
    if (byStem) {
      result = { ...byStem, score: 0.9 };
    } else if (word.length >= 4) {
      const byRoot = roots.find((item) => word.includes(item.root));
      if (byRoot) result = { ...byRoot.target, score: 0.75 };
    }
  }

  if (cache.size > 4000) cache.clear();
  cache.set(word, result);
  return result;
}
