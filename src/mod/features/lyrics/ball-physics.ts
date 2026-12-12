import type { BallPose } from "./ball-motion";

const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const ease = (x: number) => {
  const u = clamp(x);
  return u * u * u * (10 + u * (-15 + u * 6));
};
const pulse = (x: number) => {
  const u = clamp(x);
  return 64 * (u * (1 - u)) ** 3;
};

function compression(impact: number, power: number) {
  return clamp((.085 + impact * .98) * power, .125, .275);
}

/** Secondary motion only. All intervals and contacts are expressed in media milliseconds. */
export function ballPhysics(pose: BallPose, time: number, font: number, power = 1) {
  const feel = clamp(power, .78, 1.16);
  const strike = compression(pose.impact ?? .12, feel);
  const nextStrike = compression(pose.nextImpact ?? .12, feel);

  if (pose.ground >= 0) {
    const age = Math.max(0, time - pose.landAt);
    const wait = pose.takeoffAt - pose.landAt;
    const recovery = Math.min(155, wait * .70);
    const phase = recovery > 0 ? clamp(age / recovery) : 0;
    const recoil = (1 - ease(phase)) * Math.cos(Math.PI * 1.53 * phase);
    const prep = Math.min(94, wait * .56);
    const brace = prep > 0 ? ease(1 - (pose.takeoffAt - time) / prep) : 0;
    const deform = strike * recoil * (1 - brace) + nextStrike * brace;
    const reboundMs = Math.min(128, wait - 65);
    const lift = reboundMs >= 55
      ? font * Math.min(.13, strike * .58) * pulse((age - Math.min(30, reboundMs * .22)) / reboundMs)
      : 0;
    return { vertical: 1 - deform, axial: 1, angle: 0, lift };
  }

  const duration = Math.max(1, pose.landAt - pose.takeoffAt);
  const age = clamp(pose.progress) * duration;
  const left = duration - age;
  const load = strike * (1 - ease(age / Math.min(96, duration * .41)))
    + nextStrike * ease(1 - left / Math.min(54, duration * .26));
  const pace = Math.hypot(pose.vx, pose.vy) / font;
  const up = pulse((age - duration * .035) / (duration * .465));
  const down = pulse((age - duration * .58) / (duration * .37));
  const impulse = .45 + .55 * ease(pace * 96);
  const axial = 1 + feel * impulse * (.30 * up + .095 * down);
  return { vertical: 1 - load, axial, angle: Math.atan2(pose.vy, pose.vx), lift: 0 };
}
