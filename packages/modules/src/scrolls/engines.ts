import { serveScroll } from './host.js';
import type { FromScroll, ScrollEngine, ToScroll } from './types.js';

/**
 * A scroll engine on this thread. Nothing can interrupt a call that never returns, so the
 * per-call limit is not enforced; use it where no Worker exists, such as tests and servers.
 *
 * @returns The engine.
 * @example
 * ```ts
 * runScroll(() => inlineScrollEngine(), scroll, {}, requester);
 * ```
 */
export function inlineScrollEngine(): ScrollEngine {
  const toHost: ((message: ToScroll) => void)[] = [];
  const toMain: ((message: FromScroll) => void)[] = [];
  let stopped = false;
  // Delivered in a later task, as postMessage would, so neither side re-enters the other.
  const send = <T>(listeners: ((message: T) => void)[], message: T): void => {
    queueMicrotask(() => {
      if (!stopped) for (const listener of listeners) listener(message);
    });
  };
  serveScroll({ post: (message) => send(toMain, message), onMessage: (listener) => void toHost.push(listener) });
  return {
    canInterrupt: false,
    post: (message) => send(toHost, message),
    onMessage: (listener) => void toMain.push(listener),
    terminate: () => void (stopped = true),
  };
}

/** The part of a Worker a scroll engine uses. */
export interface ScrollWorker {
  postMessage(message: ToScroll): void;
  addEventListener(type: 'message', listener: (event: { readonly data: FromScroll }) => void): void;
  terminate(): void;
}

/**
 * A scroll engine over a dedicated Worker running {@link serveScroll}. A call that runs past its
 * limit is stopped by terminating the worker; the worker has no network of its own.
 *
 * @param create - Starts a fresh worker, one per run.
 * @returns The engine.
 * @example
 * ```ts
 * workerScrollEngine(() => new Worker(new URL('./scroll-worker.js', import.meta.url), { type: 'module' }));
 * ```
 */
export function workerScrollEngine(create: () => ScrollWorker): ScrollEngine {
  const worker = create();
  return {
    canInterrupt: true,
    post: (message) => worker.postMessage(message),
    onMessage: (listener) => worker.addEventListener('message', (event) => listener(event.data)),
    terminate: () => worker.terminate(),
  };
}
