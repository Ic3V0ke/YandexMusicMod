import type { TogetherProfile } from "./types";

const CODE_BODY = /^[A-F0-9]{24}$/;

export function normalizeFriendCode(value: string): string | null {
  const body = value.trim().toUpperCase().replace(/^YM-?/, "").replaceAll("-", "");
  if (!CODE_BODY.test(body)) return null;
  return `YM-${body.match(/.{6}/g)!.join("-")}`;
}

export function codeToPeerId(code: string): string {
  const normalized = normalizeFriendCode(code);
  if (!normalized) throw new Error("Некорректный код друга");
  return `ymmod-${normalized.slice(3).replaceAll("-", "").toLowerCase()}`;
}

export function peerIdToCode(peerId: string): string | null {
  if (!peerId.startsWith("ymmod-")) return null;
  return normalizeFriendCode(peerId.slice(6));
}

export function createFriendCode(randomValues?: Uint8Array): string {
  const bytes = randomValues ?? crypto.getRandomValues(new Uint8Array(12));
  if (bytes.length !== 12) throw new Error("Для кода нужно ровно 12 байт");
  const body = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return normalizeFriendCode(body)!;
}

export function cleanProfileName(value: unknown, fallback = "Слушатель"): string {
  if (typeof value !== "string") return fallback;
  return (
    value
      .replace(/[\x00-\x1f\x7f]/g, "")
      .trim()
      .slice(0, 32) || fallback
  );
}

export function createProfile(name = "Слушатель"): TogetherProfile {
  return { code: createFriendCode(), name: cleanProfileName(name) };
}

export function createId(): string {
  return crypto.getRandomValues(new Uint32Array(4)).join("-");
}
