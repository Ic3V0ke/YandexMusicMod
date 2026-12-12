type FollowScroll = { from: number; to: number; since: number; duration: number; slope: number };

export function planFollowScroll(from: number, to: number, now: number, velocity = 0): FollowScroll {
  const gap = to - from;
  const duration = Math.min(440, 220 + Math.sqrt(Math.abs(gap)) * 7);
  // Hermite interpolation retains incoming speed in the same direction. Clamp
  // the tangent for a monotonic landing with no overshoot or endless pixel tail.
  const slope = gap ? Math.max(0, Math.min(2.4, velocity * duration / gap)) : 0;
  return { from, to, since: now, duration, slope };
}

export function sampleFollowScroll(run: FollowScroll, now: number) {
  const t = Math.min(1, Math.max(0, (now - run.since) / run.duration));
  const d = run.to - run.from;
  const phase = t * (run.slope + t * (3 - 2 * run.slope + t * (run.slope - 2)));
  const velocity = d / run.duration * (run.slope + t * (6 - 4 * run.slope + t * (3 * run.slope - 6)));
  return t === 1 ? { position: run.to, velocity: 0, ended: true }
    : { position: run.from + d * phase, velocity, ended: false };
}
