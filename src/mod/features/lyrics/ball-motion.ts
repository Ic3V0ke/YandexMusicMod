// Contacts are immutable media timestamps. Each sample can be computed without previous frames.
export type Contact = { at: number; x: number; y: number; word: number; width?: number };
type Point = { x: number; y: number };
type Flight = {
  from: Point; to: Point; start: number; stop: number; height: number; word: number;
  vx0: number; vx1: number; impact0: number; impact1: number; lean: number;
  roll: number; rollStart: number;
};
export type BallPose = Point & {
  alpha: number; ground: number; target: number; progress: number;
  landAt: number; takeoffAt: number; vx: number; vy: number; impact?: number; nextImpact?: number;
};
export const bound = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const lerp = (a: number, b: number, u: number) => a + (b - a) * u;

/** Match the ballistic segment with finite acceleration at the two contacts. */
function flightTime(u: number, edge: number): [position: number, velocity: number] {
  if (u >= edge && u <= 1 - edge) return [u, 1];
  const first = u < edge;
  const s = (first ? u : 1 - u) / edge;
  const position = edge * s ** 3 * (6 - 8 * s + 3 * s * s);
  return [first ? position : 1 - position, s * s * (18 - 32 * s + 15 * s * s)];
}

function flightPose(f: Flight, time: number): BallPose {
  const span = f.stop - f.start;
  const u = bound((time - f.start) / span, 0, 1);
  const dx = f.to.x - f.from.x;
  const dy = f.to.y - f.from.y;
  const speed = f.vx0 * span;
  const endSpeed = f.vx1 * span;
  const x = f.from.x + dx * u * u * (3 - 2 * u) + u * (1 - u) * (speed * (1 - u) - endSpeed * u);
  const vx = (6 * dx * u * (1 - u) + speed * (1 - u) * (1 - 3 * u) + endSpeed * u * (3 * u - 2)) / span;
  const [p, verticalSpeed] = flightTime(u, bound(19 / span, .055, .23));
  const asymmetry = 1 + f.lean * (p - .5);
  const arc = 4 * p * (1 - p) * asymmetry;
  const arcVelocity = 4 * ((1 - 2 * p) * asymmetry + f.lean * p * (1 - p));
  return {
    x, y: lerp(f.from.y, f.to.y, p * p * (3 - 2 * p)) - f.height * arc,
    vx, vy: (dy * 6 * p * (1 - p) - f.height * arcVelocity) * verticalSpeed / span,
    ground: -1, target: f.word, progress: u, landAt: f.stop, takeoffAt: f.start, alpha: 1,
    impact: f.impact0, nextImpact: f.impact1,
  };
}

export function planFlight(a: Contact, b: Contact, font: number, power = 1): Flight | null {
  const interval = b.at - a.at;
  if (interval <= 0) return null;
  const dx = Math.abs(b.x - a.x) / font, dy = Math.abs(b.y - a.y) / font;
  const span = Math.min(interval, bound(460 + dx * 23 + dy * 18, 455, 745));
  const speed = bound(Math.sqrt(span / 215), .42, 1.14);
  const lift = font * bound(.30 + .083 * dx + .16 * dy + span * .00068, .38, 1.58) * speed;
  const height = lift * bound(.83 + power * .17, .9, 1.11);
  const lean = bound((b.y - a.y) / (font * 5), -.22, .22);
  const start = b.at - span;
  const still = start - a.at;
  // The old ball rolled over a word before taking off. Keep the centre at
  // the actual onset and borrow only the last part of the grounded interval.
  const roll = still >= 70 && dx > .55 ? Math.sign(b.x-a.x) *
    Math.min((a.width ?? font) * .17, font * .28, Math.abs(b.x-a.x) * .12) : 0;
  const rollStart = Math.max(a.at + 22,start - bound(still * .68, 70, 145));
  return { from: {x:a.x+roll,y:a.y}, to: b, start, stop: b.at, word: b.word, height, lean,
    roll, rollStart, vx0: 0, vx1: 0, impact0: .105, impact1: bound(4 * height / span / font, .085, .19) };
}

export class BallMotion {
  readonly anchors: Contact[] = [];
  private readonly legs: Array<Flight | null> = [];
  private readonly entrance: Flight | null;

  constructor(contacts: Contact[], font: number, power: number) {
    for (let i = 0; i < contacts.length;) {
      const first = contacts[i++]!;
      let last = first, x = first.x, y = first.y, count = 1;
      while (contacts[i]?.at === first.at) {
        last = contacts[i++]!;
        x += last.x; y += last.y; count++;
      }
      this.anchors.push(count === 1 ? first : { ...last, x: x / count, y: y / count });
    }
    const first = this.anchors[0];
    this.entrance = first ? planFlight(
      { ...first, at: first.at - 510, x: first.x - font * 1.1, y: first.y - font * .72 }, first, font, power,
    ) : null;
    for (let i = 0; i + 1 < this.anchors.length; i++) {
      this.legs.push(planFlight(this.anchors[i]!, this.anchors[i + 1]!, font, power));
    }
    for (let i = 0; i < this.legs.length; i++) {
      const flight = this.legs[i];
      const previous = i === 0 ? this.entrance : this.legs[i - 1];
      if (!flight || !previous) continue;
      if (flight.start - previous.stop <= 1) {
        flight.impact0 = previous.impact1;
        const before = (previous.to.x - previous.from.x) / (previous.stop - previous.start);
        const after = (flight.to.x - flight.from.x) / (flight.stop - flight.start);
        const sameRow = Math.abs(previous.to.y - previous.from.y) < font * .44 && Math.abs(flight.to.y - flight.from.y) < font * .44;
        if (sameRow && before * after > 0) {
          previous.vx1 = flight.vx0 = Math.sign(before) * Math.min(Math.abs(before), Math.abs(after)) * .9;
        }
      } else {
        flight.impact0 = .065;
      }
    }
  }

  contactAt(t: number): Contact | undefined {
    return this.anchors[this.locate(t)];
  }

  private locate(t: number) {
    let lo = 0, hi = this.anchors.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.anchors[mid]!.at <= t) lo = mid + 1;
      else hi = mid;
    }
    return lo - 1;
  }

  sample(t: number): BallPose | null {
    const entrance = this.entrance;
    if (!entrance) return null;
    const i = this.locate(t);
    if (i < 0) {
      const pose = flightPose(entrance, t);
      pose.alpha = .76 + .24 * bound((t - entrance.start) / 170, 0, 1);
      return pose;
    }
    const anchor = this.anchors[i]!;
    const next = this.legs[i];
    if (next && t > next.start) return flightPose(next, t);
    const previous = i === 0 ? entrance : this.legs[i - 1];
    const rollDuration = next?.roll ? next.start-next.rollStart : 1;
    const u = next?.roll ? bound((t-next.rollStart)/rollDuration,0,1) : 0;
    const roll = (next?.roll ?? 0) * u ** 3 * (10 + u * (-15 + u * 6));
    const rollSpeed = (next?.roll ?? 0) * 30 * u ** 2 * (1-u) ** 2 / rollDuration;
    return { x: anchor.x + roll, y: anchor.y, alpha: 1, ground: anchor.word, target: anchor.word, progress: 0,
      landAt: anchor.at, takeoffAt: next?.start ?? Infinity, vx: next?.start === t ? next.vx0 : (rollSpeed || 0), vy: 0,
      impact: previous?.impact1 ?? .11, nextImpact: next?.impact0 };
  }
}
