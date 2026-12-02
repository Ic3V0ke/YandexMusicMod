import { createId, normalizeFriendCode } from "./identity";
import { isWireMessage, type WireMessage } from "./types";

export type RelayEnvelope = {
  v: 1;
  id: string;
  from: string;
  sentAt: number;
  iv: string;
  data: string;
};

const MAX_MESSAGE_AGE_MS = 5 * 60 * 1000;
const keyCache = new Map<string, Promise<CryptoKey>>();

function authenticationData(sender: string, id: string, sentAt: number): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(`${sender}:${id}:${sentAt}`);
}

export function relayTopic(code: string): string {
  const normalized = normalizeFriendCode(code);
  if (!normalized) throw new Error("Некорректный код получателя");
  return `yandex-music-mod/listen-together/v1/${normalized.slice(3).replaceAll("-", "").toLowerCase()}`;
}

export async function encryptRelayMessage(
  recipientCode: string,
  senderCode: string,
  message: WireMessage,
): Promise<RelayEnvelope> {
  const recipient = normalizeFriendCode(recipientCode);
  const sender = normalizeFriendCode(senderCode);
  if (!recipient || !sender) throw new Error("Некорректный код участника");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await relayKey(recipient);
  const id = createId();
  const sentAt = Date.now();
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: authenticationData(sender, id, sentAt) },
    key,
    new TextEncoder().encode(JSON.stringify(message)),
  );
  return {
    v: 1,
    id,
    from: sender,
    sentAt,
    iv: bytesToBase64(iv),
    data: bytesToBase64(new Uint8Array(data)),
  };
}

export async function decryptRelayMessage(ownCode: string, envelope: RelayEnvelope): Promise<WireMessage | null> {
  if (envelope.v !== 1 || !normalizeFriendCode(envelope.from) || typeof envelope.data !== "string") return null;
  if (!Number.isFinite(envelope.sentAt) || Math.abs(Date.now() - envelope.sentAt) > MAX_MESSAGE_AGE_MS) return null;
  try {
    const key = await relayKey(ownCode);
    const decrypted = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: base64ToBytes(envelope.iv),
        additionalData: authenticationData(envelope.from, envelope.id, envelope.sentAt),
      },
      key,
      base64ToBytes(envelope.data),
    );
    const message: unknown = JSON.parse(new TextDecoder().decode(decrypted));
    return isWireMessage(message) ? message : null;
  } catch {
    return null;
  }
}

function relayKey(code: string): Promise<CryptoKey> {
  const normalized = normalizeFriendCode(code);
  if (!normalized) return Promise.reject(new Error("Некорректный код шифрования"));
  let cached = keyCache.get(normalized);
  if (!cached) {
    cached = crypto.subtle
      .digest("SHA-256", new TextEncoder().encode(`listen-together-relay-v1:${normalized}`))
      .then((digest) => crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]));
    keyCache.set(normalized, cached);
  }
  return cached;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}
