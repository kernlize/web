import { serveScroll } from '@kernlize/modules/scrolls';

/** The worker's global scope, as much of it as a scroll host uses. */
export interface ScrollWorkerScope {
  postMessage(message: unknown): void;
  addEventListener(type: 'message', listener: (event: { readonly data: unknown }) => void): void;
}

/**
 * Serve scrolls from a dedicated worker's scope: the scroll runs here, and the shell can stop it
 * by terminating the worker. The worker has no relay of its own; the shell answers every request.
 *
 * @param scope - The worker's global scope.
 * @example
 * ```ts
 * startScrollWorker(self);
 * ```
 */
export function startScrollWorker(scope: ScrollWorkerScope): void {
  serveScroll({
    post: (message) => scope.postMessage(message),
    onMessage: (listener) => scope.addEventListener('message', (event) => listener(event.data as Parameters<typeof listener>[0])),
  });
}

// Loaded as a module Worker, this file serves at once; imported anywhere else it only exports.
function isScrollWorkerScope(scope: object): scope is ScrollWorkerScope {
  return 'postMessage' in scope && typeof scope.postMessage === 'function' && 'addEventListener' in scope && typeof scope.addEventListener === 'function';
}

const workerScope = (globalThis as { WorkerGlobalScope?: abstract new () => unknown }).WorkerGlobalScope;
if (workerScope && globalThis instanceof workerScope && isScrollWorkerScope(globalThis)) startScrollWorker(globalThis);
