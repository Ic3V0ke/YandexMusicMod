import { getSonata, seekTo } from "../stats/playback";
import { lyricAttachment } from "./media-identity";

type Value<T> = { value: T; onChange?: (listener: () => void) => (() => void) | void };
type Pair = { entity?: { data?: { meta?: { id?: string | number } } } };
type Deck = { currentAudioElement?: Value<HTMLMediaElement | null> };
type NativePlayer = Deck & { currentContextEntityPair?: Pair | null; crossOutMediaPlayer?: Deck | null };
type Sonata = {
  state?: {
    queueState?: { currentEntity?: Value<Pair | null>; nextEntity?: Value<Pair | null>; repeat?: Value<string> };
    currentMediaPlayer?: Value<NativePlayer | null>;
    playerState?: {
      status?: Value<string>;
      progress?: Value<{ position: number; duration: number }>;
    };
  };
};

export type LyricsClock = {
  position: number;
  playing: boolean;
  seeking: boolean;
  rate: number;
  media: HTMLMediaElement | null;
};

type Binding = { id: string; media: HTMLMediaElement; src: string };
let last: Binding | undefined;

function trackId(pair?: Pair | null) {
  return String(pair?.entity?.data?.meta?.id ?? "").split(":")[0];
}

function readMedia(media: HTMLMediaElement): LyricsClock | null {
  if (media.readyState < 1 || !Number.isFinite(media.currentTime)) return null;
  return {
    position: media.currentTime,
    playing: !media.paused && !media.ended && media.readyState >= 2 && !media.seeking,
    seeking: media.seeking,
    rate: media.playbackRate || 1,
    media,
  };
}

/** Follow the native current queue identity and its deck through the transition handoff. */
export function readLyricsClock(expectedId: string): LyricsClock | null {
  const sonata: Sonata | null = getSonata();
  const state = sonata?.state;
  if (trackId(state?.queueState?.currentEntity?.value) !== expectedId) return null;

  const player = state?.currentMediaPlayer?.value;
  const current = player?.currentAudioElement?.value;
  if (player && current) {
    const nativeTrack = trackId(player.currentContextEntityPair);
    if (nativeTrack && nativeTrack !== expectedId) {
      const outgoing = player.crossOutMediaPlayer?.currentAudioElement?.value;
      const owner = outgoing ? lyricAttachment(outgoing) : undefined;
      return outgoing && (owner ? owner.track === expectedId && owner.ready : last?.id === expectedId && last.media === outgoing)
        ? readMedia(outgoing) : null;
    }

    // The logical pair can update before a single-deck source is replaced.
    // Hold the new view empty of highlights until that element has the new media.
    const src = current.currentSrc;
    const owner = lyricAttachment(current);
    if (owner ? !owner.ready || owner.track !== expectedId
      : last?.media === current && last.id !== expectedId && last.src === src) return null;
    const clock = readMedia(current);
    if (clock) last = { id: expectedId, media: current, src };
    return clock;
  }

  const progress = state?.playerState?.progress?.value;
  if (!progress || !Number.isFinite(progress.position)) return null;
  // Some native player types publish only progress snapshots. They provide no
  // word animation clock, and are deliberately never extrapolated.
  return { position: progress.position, playing: state?.playerState?.status?.value === "playing",
    seeking: false, rate: 1, media: null };
}

export function seekLyrics(expectedId: string, seconds: number) {
  return trackId((getSonata() as Sonata | null)?.state?.queueState?.currentEntity?.value) === expectedId && seekTo(seconds);
}

export function lyricsPlaybackStarted() {
  const status = (getSonata() as Sonata | null)?.state?.playerState?.status?.value;
  return status === "playing";
}

export function watchLyricsQueue(onChange: () => void) {
  const state = (getSonata() as Sonata | null)?.state;
  const queue = state?.queueState;
  if (!queue?.currentEntity?.onChange) return null;
  const subscriptions = [queue.currentEntity, queue.nextEntity, queue.repeat, state?.playerState?.status]
    .map((item) => item?.onChange?.(onChange));
  return () => { for (const unsubscribe of subscriptions) unsubscribe?.(); };
}
