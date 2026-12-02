import { beforeEach, describe, expect, test } from "bun:test";
import {
  cleanProfileName,
  codeToPeerId,
  createFriendCode,
  normalizeFriendCode,
  peerIdToCode,
} from "../src/mod/features/listen-together/identity";
import { createIceConfig } from "../src/mod/features/listen-together/ice";
import { invitationText, resetInvitationBags } from "../src/mod/features/listen-together/phrases";
import { decryptRelayMessage, encryptRelayMessage, relayTopic } from "../src/mod/features/listen-together/relay-crypto";
import {
  clockOffsetFromExchange,
  hasUnexpectedSeek,
  needsSeek,
  remotePosition,
  SEEK_THRESHOLD_SEC,
} from "../src/mod/features/listen-together/sync";

const bytes = Uint8Array.from({ length: 12 }, (_, index) => index * 11 + 3);

beforeEach(() => resetInvitationBags());

describe("listen together identity", () => {
  test("creates and normalizes unguessable friend codes", () => {
    const code = createFriendCode(bytes);
    expect(code).toBe("YM-030E19-242F3A-45505B-66717C");
    expect(normalizeFriendCode(code.toLowerCase().replaceAll("-", ""))).toBe(code);
    expect(peerIdToCode(codeToPeerId(code))).toBe(code);
  });

  test("rejects malformed codes and cleans display names", () => {
    expect(normalizeFriendCode("YM-1234")).toBeNull();
    expect(normalizeFriendCode("hello-world")).toBeNull();
    expect(cleanProfileName("  Алексей\n\u0000  ")).toBe("Алексей");
    expect(cleanProfileName("   ")).toBe("Слушатель");
  });
});

describe("listen together clock synchronization", () => {
  test("calculates remote clock offset and rejects impossible exchanges", () => {
    expect(clockOffsetFromExchange(1000, 1100, 1102, 1004)).toBe(99);
    expect(clockOffsetFromExchange(1000, 900, 1102, 1004)).toBe(-1);
    expect(clockOffsetFromExchange(1004, 1100, 1102, 1000)).toBeNull();
    expect(clockOffsetFromExchange(1000, 1102, 1100, 1004)).toBeNull();
  });

  test("advances playing position using synchronized clocks", () => {
    expect(
      remotePosition({
        position: 40,
        sentAt: 11000,
        playing: true,
        remoteClockOffset: 1000,
        now: 12500,
        duration: 200,
      }),
    ).toBe(42.5);
    expect(
      remotePosition({
        position: 40,
        sentAt: 11000,
        playing: false,
        remoteClockOffset: 1000,
        now: 12500,
        duration: 200,
      }),
    ).toBe(40);
    expect(
      remotePosition({
        position: 199,
        sentAt: 11000,
        playing: true,
        remoteClockOffset: 1000,
        now: 12500,
        duration: 200,
      }),
    ).toBe(200);
  });

  test("does not seek for small drift and detects manual seeks", () => {
    expect(needsSeek(10, 10 + SEEK_THRESHOLD_SEC - 0.01)).toBeFalse();
    expect(needsSeek(10, 10 + SEEK_THRESHOLD_SEC)).toBeTrue();
    expect(
      hasUnexpectedSeek({ previousPosition: 10, currentPosition: 12.4, elapsedMs: 2000, playing: true }),
    ).toBeFalse();
    expect(hasUnexpectedSeek({ previousPosition: 10, currentPosition: 40, elapsedMs: 2000, playing: true })).toBeTrue();
  });
});

describe("listen together encrypted relay", () => {
  test("round-trips messages and rejects tampering or the wrong recipient", async () => {
    const sender = createFriendCode(new Uint8Array(12).fill(17));
    const recipient = createFriendCode(new Uint8Array(12).fill(29));
    const stranger = createFriendCode(new Uint8Array(12).fill(43));
    const envelope = await encryptRelayMessage(recipient, sender, { v: 1, type: "friend-rejected" });

    expect(await decryptRelayMessage(recipient, envelope)).toEqual({ v: 1, type: "friend-rejected" });
    expect(await decryptRelayMessage(stranger, envelope)).toBeNull();
    expect(await decryptRelayMessage(recipient, { ...envelope, from: stranger })).toBeNull();
    expect(await decryptRelayMessage(recipient, { ...envelope, sentAt: envelope.sentAt + 1000 })).toBeNull();
    expect(await decryptRelayMessage(recipient, { ...envelope, data: envelope.data.slice(0, -4) + "AAAA" })).toBeNull();
    expect(await decryptRelayMessage(recipient, { ...envelope, sentAt: Date.now() - 6 * 60 * 1000 })).toBeNull();
    expect(relayTopic(recipient)).not.toContain(sender);
  });
});

describe("listen together ICE configuration", () => {
  test("creates time-limited Open Relay credentials and firewall-friendly routes", async () => {
    const now = 1700000000000;
    const config = await createIceConfig(now);
    const turn = config.iceServers?.[1];
    expect(turn?.username).toBe(`${Math.floor(now / 1000) + 86400}:ymmod`);
    expect(turn?.credential).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(String(turn?.urls)).toContain("turns:staticauth.openrelay.metered.ca:443?transport=tcp");
    expect(String(config.iceServers?.[0]?.urls)).toContain("stun:stun.l.google.com:19302");
  });
});

describe("listen together invitation phrases", () => {
  test("uses regular text by default and inserts the local friend name", () => {
    const text = invitationText("Алексей", false, () => 0.5);
    expect(text).toContain("Алексей");
    expect(text).not.toContain("{name}");
  });

  test("does not repeat phrases until the whole set has been shown", () => {
    const regular = new Set(Array.from({ length: 10 }, () => invitationText("Друг", false, () => 0.42)));
    expect(regular.size).toBe(10);
    const profane = new Set(Array.from({ length: 10 }, () => invitationText("Друг", true, () => 0.42)));
    expect(profane.size).toBe(10);
  });
});
