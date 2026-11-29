import { afterEach, describe, expect, test, vi } from 'vitest';
import type { ScrollWorker } from '@kernlize/modules/scrolls';
import { createShellScrollEngine } from './scroll-engine';

afterEach(() => {
  vi.unstubAllGlobals();
});

const fakeWorker = (): ScrollWorker => ({ postMessage: vi.fn(), addEventListener: vi.fn(), terminate: vi.fn() });

describe('createShellScrollEngine', () => {
  test('runs scrolls on the worker it spawns, which it can stop', () => {
    const worker = fakeWorker();
    const engine = createShellScrollEngine(() => worker);
    expect(engine.canInterrupt).toBe(true);
    engine.post({ type: 'eose', sub: 1 });
    expect(worker.postMessage).toHaveBeenCalledWith({ type: 'eose', sub: 1 });
    engine.terminate();
    expect(worker.terminate).toHaveBeenCalled();
  });

  test('runs on this thread when no worker can be spawned', () => {
    expect(createShellScrollEngine(() => undefined).canInterrupt).toBe(false);
  });

  test('runs on this thread by default where the page has no Worker', () => {
    vi.stubGlobal('Worker', undefined);
    expect(createShellScrollEngine().canInterrupt).toBe(false);
  });

  test('spawns the shell’s own module worker by default', () => {
    const spawned: { url: URL; options: WorkerOptions }[] = [];
    class StubWorker {
      postMessage = vi.fn();
      addEventListener = vi.fn();
      terminate = vi.fn();
      constructor(url: URL, options: WorkerOptions) {
        spawned.push({ url, options });
      }
    }
    vi.stubGlobal('Worker', StubWorker);
    const engine = createShellScrollEngine();
    expect(engine.canInterrupt).toBe(true);
    expect(spawned).toHaveLength(1);
    expect(spawned[0]?.url.pathname).toMatch(/scroll-worker\.ts$/);
    expect(spawned[0]?.options).toEqual({ type: 'module' });
  });
});
