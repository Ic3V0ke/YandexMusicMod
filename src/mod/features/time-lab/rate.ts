export type PlaybackRate = { rate: number; preservePitch: boolean };
type MediaClock = PlaybackRate & { defaultRate: number };
type Binding = { restore: MediaClock; disconnect: () => void };

export class MediaRateController {
  private readonly bindings = new Map<HTMLMediaElement, Binding>();
  private target: PlaybackRate | undefined;

  update(elements: readonly HTMLMediaElement[], target: PlaybackRate | undefined) {
    this.target = target;
    for (const [element, binding] of this.bindings) {
      if (target && elements.includes(element)) continue;
      binding.disconnect();
      this.bindings.delete(element);
      this.set(element, binding.restore);
    }
    if (!target) return;
    for (const element of elements) {
      if (!this.bindings.has(element)) {
        const sync = () => this.sync(element);
        const restore = { rate: element.playbackRate, defaultRate: element.defaultPlaybackRate, preservePitch: element.preservesPitch };
        element.addEventListener("loadstart", sync);
        element.addEventListener("ratechange", sync);
        this.bindings.set(element, { restore, disconnect: () => {
          element.removeEventListener("loadstart", sync);
          element.removeEventListener("ratechange", sync);
        } });
      }
      this.sync(element);
    }
  }

  private sync(element: HTMLMediaElement) {
    if (this.target) this.set(element, { ...this.target, defaultRate: this.target.rate });
  }

  private set(element: HTMLMediaElement, clock: MediaClock) {
    if ("preservesPitch" in element && element.preservesPitch !== clock.preservePitch) element.preservesPitch = clock.preservePitch;
    if (element.defaultPlaybackRate !== clock.defaultRate) element.defaultPlaybackRate = clock.defaultRate;
    if (element.playbackRate !== clock.rate) element.playbackRate = clock.rate;
  }
}
