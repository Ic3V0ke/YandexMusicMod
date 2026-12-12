export type SpringPoint = { value: number; velocity: number };
export type SpringConfig = { stiffness: number; damping: number; mass: number };

export const SPRINGS = {
  lens: { stiffness: 841, damping: 44.66, mass: 1 },
  press: { stiffness: 1050, damping: 56, mass: 1 },
  panel: { stiffness: 720, damping: 43, mass: .95 },
  cover: { stiffness: 670, damping: 42, mass: 1 },
} satisfies Record<string, SpringConfig>;

/** Exact damped-spring step. Retargeting keeps the current value and velocity. */
export function stepGlassSpring(point: SpringPoint, target: number, seconds: number, config: SpringConfig = SPRINGS.lens): SpringPoint {
  const frequencySquared = config.stiffness / config.mass;
  const decay = config.damping / (2 * config.mass);
  const discriminant = frequencySquared - decay * decay;
  const displacement = point.value - target;
  if (Math.abs(discriminant) < 1e-8) {
    const envelope = Math.exp(-decay * seconds);
    const slope = point.velocity + decay * displacement;
    const position = displacement + slope * seconds;
    return { value: target + envelope * position, velocity: envelope * (slope - decay * position) };
  }
  if (discriminant < 0) {
    const root = Math.sqrt(-discriminant);
    const slow = -decay + root;
    const fast = -decay - root;
    const first = (point.velocity - fast * displacement) / (slow - fast) * Math.exp(slow * seconds);
    const second = (displacement - (point.velocity - fast * displacement) / (slow - fast)) * Math.exp(fast * seconds);
    return { value: target + first + second, velocity: first * slow + second * fast };
  }
  const oscillation = Math.sqrt(discriminant);
  const wave = (point.velocity + decay * displacement) / oscillation;
  const angle = oscillation * seconds;
  const envelope = Math.exp(-decay * seconds);
  const position = displacement * Math.cos(angle) + wave * Math.sin(angle);
  const velocity = oscillation * (wave * Math.cos(angle) - displacement * Math.sin(angle));
  return { value: target + envelope * position, velocity: envelope * (velocity - decay * position) };
}
