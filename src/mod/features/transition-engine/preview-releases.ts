// A preview release can block only another decode of that recording.
const key = (id: string | number | undefined) => id == null ? "" : String(id);

export class PreviewReleases {
  private pending = new Map<string, Promise<void>>();
  get busy() { return this.pending.size !== 0; }

  forTrack(track: string | number | undefined, finished?: (released: boolean) => void, waiting?: () => void) {
    const drain = this.pending.get(key(track));
    if (!drain) return;
    waiting?.();
    return new Promise<void>(resolve => {
      const timer = setTimeout(() => { finished?.(false); resolve(); }, 360);
      void drain.then(() => {
        clearTimeout(timer);
        resolve();
        finished?.(true);
      });
    });
  }

  retire(track: string | number, released: Promise<void>) {
    const id = key(track);
    // Ordinarily there is one preview. Keep any earlier release if teardown
    // and binding replacement momentarily overlap on the same recording.
    const before = this.pending.get(id);
    const drain = (before ? Promise.allSettled([before, released]).then(() => undefined) : released.catch(() => undefined));
    this.pending.set(id, drain);
    void drain.then(() => {
      if (this.pending.get(id) === drain) this.pending.delete(id);
    });
  }
}
