// Conservative consistency check. Compare actual displayed timing text, not the
// provider's separate plain-text metadata, and keep repeated sections in order.
export function compareRecordingText(a: string, b: string): "agree" | "conflict" | "unknown" {
  const tokens = (s: string) => s
    .replace(/^\s*\[(?:verse|chorus|bridge|intro|outro|куплет|припев)[^\]]*\]\s*$/gimu, "")
    .normalize("NFC").toLowerCase().replace(/ё/g,"е")
    .match(/[\p{L}\p{M}\p{N}]+/gu)?.slice(0,640) ?? [];
  const left=tokens(a), right=tokens(b);
  if (Math.min(left.length,right.length)<24) return "unknown";
  const distinct = new Set(left);
  if (distinct.size<12 || new Set(right).size<12) return "unknown";
  const dp=new Uint16Array(right.length+1);
  for(const token of left){
    let diagonal=0;
    for(let i=1;i<=right.length;i++){
      const before=dp[i]!;
      dp[i]=token===right[i-1]?diagonal+1:Math.max(dp[i-1]!,before);
      diagonal=before;
    }
  }
  const both=dp[right.length]!;
  if(both/Math.min(left.length,right.length)>=.79 && both/Math.max(left.length,right.length)>=.64) return "agree";
  if(both/Math.min(left.length,right.length)<.62 || both/Math.max(left.length,right.length)<.42) return "conflict";
  return "unknown";
}

type TimedText = { t: number; text: string; wordTimes?: readonly { t: number }[] };

/** Text can match exactly across versions with different musical clocks. */
export function compareRecordingTiming(authority: readonly TimedText[], candidate: readonly TimedText[]):
  "agree" | "conflict" | "unknown" {
  const unique = (lines: readonly TimedText[]) => {
    const byText = new Map<string, number>();
    for (const line of lines) {
      const t = line.wordTimes?.[0]?.t ?? line.t;
      const key = line.text.normalize("NFC").toLowerCase().replace(/ё/g, "е")
        .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
      if (key.length < 9 || !Number.isFinite(t) || t < 0) continue;
      byText.set(key, byText.has(key) ? -1 : t);
    }
    return byText;
  };
  const expected = unique(authority);
  const anchors = [...unique(candidate)].flatMap(([key, at]) => {
    const reference = expected.get(key);
    return reference === undefined || reference < 0 || at < 0 ? [] : [{ reference, delta: at - reference }];
  }).sort((a, b) => a.reference - b.reference);
  const span = (anchors.at(-1)?.reference ?? 0) - (anchors[0]?.reference ?? 0);
  if (anchors.length < 4 || span < 20_000) return "unknown";
  const median = (a: number[]) => {
    a.sort((x, y) => x - y);
    const i = a.length >> 1;
    return a.length % 2 ? a[i]! : (a[i]! + a[i - 1]!) / 2;
  };
  const midpoint = anchors[0]!.reference + span * .5;
  const early = anchors.filter(a => a.reference < midpoint);
  const late = anchors.filter(a => a.reference >= midpoint);
  if (early.length >= 2 && late.length >= 2 &&
      Math.abs(median(early.map(a => a.delta)) - median(late.map(a => a.delta))) > 3100) return "conflict";
  const absolute = anchors.map(a => Math.abs(a.delta));
  const large = absolute.filter(delta => delta > 2700).length;
  if (median(absolute) > 3200 || large >= Math.ceil(anchors.length * .6)) return "conflict";
  return anchors.filter(a => Math.abs(a.delta) < 1600).length >= Math.ceil(anchors.length * .8) ? "agree" : "unknown";
}
