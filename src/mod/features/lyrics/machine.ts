import { checkStatus, http } from "./sources/http";

export type MachineTranslation = {
  provider: "Google" | "Bing";
  lines: string[];
};

const GOOGLE_URL = "https://translate.googleapis.com/translate_a/single";
const BING_PAGE = "https://www.bing.com/translator";
const BING_URL = "https://www.bing.com/ttranslatev3";
const MAX_CHUNK_CHARS = 1800;
const MAX_CHUNK_LINES = 25;

function chunks(lines: string[]): string[][] {
  const result: string[][] = [];
  let current: string[] = [];
  let length = 0;
  for (const line of lines) {
    if (current.length && (length + line.length + 1 > MAX_CHUNK_CHARS || current.length >= MAX_CHUNK_LINES)) {
      result.push(current);
      current = [];
      length = 0;
    }
    current.push(line);
    length += line.length + 1;
  }
  if (current.length) result.push(current);
  return result;
}

function translatedLines(raw: string, expected: number): string[] | null {
  const lines = raw
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => line.trim());
  return lines.length === expected && lines.every(Boolean) ? lines : null;
}

async function googleChunk(lines: string[]): Promise<string[]> {
  const params = new URLSearchParams({
    client: "dict-chrome-ex",
    sl: "auto",
    tl: "ru",
    dt: "t",
    q: lines.join("\n"),
  });
  const response = await http({ url: `${GOOGLE_URL}?${params}`, timeoutMs: 8000 });
  if (!checkStatus(response, "Google Translate")) throw new Error("Google Translate не принял запрос");
  const data = response.data;
  const text = Array.isArray(data?.[0])
    ? data[0].map((part: any) => (typeof part?.[0] === "string" ? part[0] : "")).join("")
    : "";
  const translated = translatedLines(text, lines.length);
  if (!translated) throw new Error("Google Translate изменил разбиение строк");
  return translated;
}

async function google(lines: string[]): Promise<string[]> {
  const result: string[] = [];
  for (const chunk of chunks(lines)) result.push(...(await googleChunk(chunk)));
  return result;
}

type BingSession = {
  key: string;
  token: string;
  ig: string;
  iid: string;
  expiresAt: number;
};

let bingSession: BingSession | null = null;
let bingPending: Promise<BingSession> | null = null;

async function loadBingSession(): Promise<BingSession> {
  const response = await http({ url: BING_PAGE, timeoutMs: 8000 });
  if (!checkStatus(response, "Bing Translator")) throw new Error("Bing Translator не открыл страницу");
  const html = typeof response.data === "string" ? response.data : "";
  const abuse = /params_AbusePreventionHelper\s*=\s*\[(\d+),"([^"]+)",(\d+)\]/.exec(html);
  const ig = /IG:"([^"]+)"/.exec(html)?.[1];
  if (!abuse || !ig) throw new Error("Bing Translator изменил параметры авторизации");
  const lifetime = Math.max(300000, Number(abuse[3]) || 3600000);
  return {
    key: abuse[1]!,
    token: abuse[2]!,
    ig,
    iid: /data-iid="([^"]+)"/.exec(html)?.[1] ?? "translator.5023",
    expiresAt: Date.now() + lifetime - 60000,
  };
}

async function getBingSession(): Promise<BingSession> {
  if (bingSession && bingSession.expiresAt > Date.now()) return bingSession;
  bingPending ??= loadBingSession()
    .then((session) => {
      bingSession = session;
      return session;
    })
    .finally(() => {
      bingPending = null;
    });
  return bingPending;
}

async function bingRequest(lines: string[], retry = true): Promise<string[]> {
  const session = await getBingSession();
  const data = new URLSearchParams({
    fromLang: "auto-detect",
    to: "ru",
    text: lines.join("\n"),
    token: session.token,
    key: session.key,
  });
  const params = new URLSearchParams({ isVertical: "1", IG: session.ig, IID: session.iid });
  const response = await http({
    url: `${BING_URL}?${params}`,
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    data: data.toString(),
    timeoutMs: 8000,
  });
  if (retry && [400, 401, 403].includes(response.status)) {
    bingSession = null;
    return bingRequest(lines, false);
  }
  if (!checkStatus(response, "Bing Translator")) throw new Error("Bing Translator не принял запрос");
  const text = response.data?.[0]?.translations?.[0]?.text;
  if (typeof text !== "string") throw new Error("Bing Translator вернул пустой ответ");
  const translated = translatedLines(text, lines.length);
  if (!translated) throw new BingLineSplitError();
  return translated;
}

class BingLineSplitError extends Error {}

async function bingChunk(lines: string[]): Promise<string[]> {
  try {
    return await bingRequest(lines);
  } catch (error) {
    if (lines.length === 1 || !(error instanceof BingLineSplitError)) throw error;
    const result = new Array<string>(lines.length);
    let next = 0;
    const workers = Array.from({ length: Math.min(3, lines.length) }, async () => {
      while (next < lines.length) {
        const index = next++;
        result[index] = (await bingRequest([lines[index]!]))[0]!;
      }
    });
    await Promise.all(workers);
    return result;
  }
}

async function bing(lines: string[]): Promise<string[]> {
  const result: string[] = [];
  for (const chunk of chunks(lines)) result.push(...(await bingChunk(chunk)));
  return result;
}

export async function machineTranslate(lines: string[]): Promise<MachineTranslation> {
  try {
    return { provider: "Google", lines: await google(lines) };
  } catch {
    return { provider: "Bing", lines: await bing(lines) };
  }
}
