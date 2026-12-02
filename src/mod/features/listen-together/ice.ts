const OPEN_RELAY_HOST = "staticauth.openrelay.metered.ca";
const OPEN_RELAY_PUBLIC_SECRET = "openrelayprojectsecret";
const CREDENTIAL_TTL_SEC = 24 * 60 * 60;

export type TogetherIceConfig = RTCConfiguration & { sdpSemantics: "unified-plan" };

export async function createIceConfig(now = Date.now()): Promise<TogetherIceConfig> {
  const expiresAt = Math.floor(now / 1000) + CREDENTIAL_TTL_SEC;
  const username = `${expiresAt}:ymmod`;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(OPEN_RELAY_PUBLIC_SECRET),
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(username));
  const credential = btoa(String.fromCharCode(...new Uint8Array(signature)));

  return {
    iceServers: [
      {
        urls: ["stun:stun.l.google.com:19302", `stun:${OPEN_RELAY_HOST}:80`],
      },
      {
        urls: [
          `turn:${OPEN_RELAY_HOST}:80`,
          `turn:${OPEN_RELAY_HOST}:443?transport=tcp`,
          `turns:${OPEN_RELAY_HOST}:443?transport=tcp`,
        ],
        username,
        credential,
      },
    ],
    sdpSemantics: "unified-plan",
  };
}
