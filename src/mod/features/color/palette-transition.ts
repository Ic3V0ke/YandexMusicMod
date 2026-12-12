import type { Rgb } from "../immersive-player/color";
import { interpolateColor } from "./interpolation";

export const DEFAULT_PALETTE_TRANSITION_MS = 1500;
export type ColorPalette<Role extends string> = Record<Role, Rgb>;

type Transition<Role extends string> = {
  startedAt: number;
  duration: number;
  channels: Record<Role, (progress: number) => Rgb>;
};

/** Platform-independent timing. The caller publishes each sample to all of its renderers. */
export class PaletteTransition<Role extends string> {
  private readonly roles: Role[];
  private target: ColorPalette<Role>;
  private segment: Transition<Role> | null = null;

  constructor(private current: ColorPalette<Role>) {
    this.roles = Object.keys(current) as Role[];
    this.target = current;
  }

  get colors(): ColorPalette<Role> {
    return this.current;
  }

  get active(): boolean {
    return this.segment !== null;
  }

  retarget(next: ColorPalette<Role>, now: number, duration = DEFAULT_PALETTE_TRANSITION_MS): boolean {
    const sameTarget = this.roles.every((role) => {
      const previous = this.target[role];
      const color = next[role];
      return previous.r === color.r && previous.g === color.g && previous.b === color.b;
    });
    if (sameTarget && (duration > 0 || !this.segment)) return false;
    this.target = next;
    if (duration <= 0) {
      this.finish();
      return true;
    }

    const channels = {} as Transition<Role>["channels"];
    for (const role of this.roles) channels[role] = interpolateColor(this.current[role], next[role]);
    this.segment = { startedAt: now, duration, channels };
    return true;
  }

  advance(now: number): boolean {
    const segment = this.segment;
    if (!segment || now <= segment.startedAt) return false;
    const time = (now - segment.startedAt) / segment.duration;
    if (time >= 1) {
      this.finish();
    } else {
      const progress = time * time * (3 - 2 * time);
      const colors = {} as ColorPalette<Role>;
      for (const role of this.roles) colors[role] = segment.channels[role](progress);
      this.current = colors;
    }
    return true;
  }

  finish(): void {
    this.current = this.target;
    this.segment = null;
  }
}
