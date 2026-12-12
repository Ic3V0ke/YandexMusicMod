export class TransientError extends Error {
  constructor(message: string, readonly retryAfterMs?: number) {
    super(message);
    this.name = "TransientError";
  }
}

export type RequestContext = { signal: AbortSignal; priority: () => number };

type Job = { start: () => void; priority: () => number; order: number };
const waiting: Job[] = [];
const LIMIT = 4;
let active = 0;
let order = 0;

function drain() {
  while (active < LIMIT && waiting.length) {
    waiting.sort((a, b) => b.priority() - a.priority() || a.order - b.order);
    waiting.shift()!.start();
  }
}

/** Unstarted jobs can be cancelled. IPC calls keep their slot until their actual timeout or result. */
export function scheduleRequest<T>(run: () => Promise<T>, context?: RequestContext): Promise<T> {
  const signal = context?.signal;
  return new Promise<T>((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }

    const job: Job = {
      order: order++,
      priority: context?.priority ?? (() => 1),
      start: () => {
        signal?.removeEventListener("abort", cancelQueued);
        ++active;
        void Promise.resolve().then(() => {
          signal?.throwIfAborted();
          return run();
        }).then((result) => {
          if (signal?.aborted) reject(signal.reason);
          else resolve(result);
        }, reject).finally(() => {
          --active;
          drain();
        });
      },
    };
    function cancelQueued() {
      const index = waiting.indexOf(job);
      if (index >= 0) waiting.splice(index, 1);
      reject(signal?.reason);
    }
    waiting.push(job);
    signal?.addEventListener("abort", cancelQueued, { once: true });
    drain();
  });
}

export function delayRequest(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", cancel);
      resolve();
    }, ms);
    function cancel() {
      clearTimeout(timer);
      reject(signal?.reason);
    }
    signal?.addEventListener("abort", cancel, { once: true });
  });
}
