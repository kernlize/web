import { inlineScrollEngine, workerScrollEngine, type ScrollEngine, type ScrollWorker } from '@kernlize/modules/scrolls';

/**
 * Where the shell runs scrolls: a fresh module Worker per run, so a scroll stuck in a loop is
 * stopped by terminating it. Where the page has no Worker, on this thread.
 *
 * @param spawn - Starts the worker; the shell's own `scroll-worker.ts` by default.
 * @returns A new engine.
 * @example
 * ```ts
 * scrollsModule({ engine: () => createShellScrollEngine() });
 * ```
 */
export function createShellScrollEngine(spawn: () => ScrollWorker | undefined = spawnScrollWorker): ScrollEngine {
  const worker = spawn();
  return worker ? workerScrollEngine(() => worker) : inlineScrollEngine();
}

function spawnScrollWorker(): ScrollWorker | undefined {
  if (typeof Worker === 'undefined') return undefined;
  // A Worker is a ScrollWorker: it posts and receives the scroll messages and can be terminated.
  const worker: ScrollWorker = new Worker(new URL('./scroll-worker.ts', import.meta.url), { type: 'module' });
  return worker;
}
