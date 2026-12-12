type Attachment = { track: string; ready: boolean };
const attached = new WeakMap<HTMLMediaElement, Attachment>();

const lyricsMedia = {
  claim(media: HTMLMediaElement, id: unknown) {
    const track = typeof id === "string" || typeof id === "number" ? String(id).split(":")[0] ?? "" : "";
    const claim = { track, ready: false };
    attached.set(media, claim);
    return () => {
      if (attached.get(media) === claim) claim.ready = true;
    };
  },
};

declare global {
  interface Window { __yavibeLyricsMedia?: typeof lyricsMedia }
}

if (typeof window !== "undefined") window.__yavibeLyricsMedia = lyricsMedia;

export function lyricAttachment(media: HTMLMediaElement) {
  return attached.get(media);
}
