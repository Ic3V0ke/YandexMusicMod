import { MIN_RATE, MAX_RATE } from "../time-lab/profile";

export function sessionRate(rate?: number): number {
  return typeof rate === "number" && rate >= MIN_RATE && rate <= MAX_RATE ? rate : 1;
}

export const SEEK_THRESHOLD_SEC = 0.75;
export const SESSION_HEARTBEAT_MS = 2000;
export const PAUSE_TIMEOUT_MS = 10 * 60 * 1000;
export const RECONNECT_TIMEOUT_MS = 15000;

export function clockOffsetFromExchange(t0: number, t1: number, t2: number, t3: number): number | null {
  if (![t0, t1, t2, t3].every(Number.isFinite) || t3 < t0 || t2 < t1) return null;
  return (t1 - t0 + (t2 - t3)) / 2;
}

export function remotePosition(params: {
  position: number;
  sentAt: number;
  playing: boolean;
  rate?: number;
  remoteClockOffset: number | null;
  now: number;
  duration?: number;
}): number {
  const { position, sentAt, playing, remoteClockOffset, now } = params;
  const safePosition = Number.isFinite(position) ? Math.max(0, position) : 0;
  if (!playing || remoteClockOffset === null || !Number.isFinite(sentAt)) {
    return clampPosition(safePosition, params.duration);
  }
  const elapsed = Math.max(0, Math.min(10, (now - (sentAt - remoteClockOffset)) / 1000));
  return clampPosition(safePosition + elapsed * sessionRate(params.rate), params.duration);
}

export function needsSeek(currentPosition: number, targetPosition: number): boolean {
  return Math.abs(currentPosition - targetPosition) >= SEEK_THRESHOLD_SEC;
}

export function hasUnexpectedSeek(params: {
  previousPosition: number;
  currentPosition: number;
  elapsedMs: number;
  playing: boolean;
  rate?: number;
}): boolean {
  const expected = params.previousPosition + (params.playing ? Math.max(0, params.elapsedMs) / 1000 * sessionRate(params.rate) : 0);
  return Math.abs(params.currentPosition - expected) > 2.5;
}

function clampPosition(position: number, duration?: number): number {
  const max = duration && Number.isFinite(duration) && duration > 0 ? duration : Number.POSITIVE_INFINITY;
  return Math.min(position, max);
}
