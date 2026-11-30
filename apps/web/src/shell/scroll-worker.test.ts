import { afterEach, describe, expect, test, vi } from 'vitest';
import { builtInStoreScroll, DEFAULT_SCROLL_LIMITS } from '@kernlize/modules/scrolls';
import { startScrollWorker, type ScrollWorkerScope } from './scroll-worker';

const start = { type: 'start', bytes: builtInStoreScroll().bytes, params: [], values: {}, limits: DEFAULT_SCROLL_LIMITS };

interface FakeScope extends ScrollWorkerScope {
  readonly posted: unknown[];
  deliver(data: unknown): void;
}

function fakeScope(): FakeScope {
  const posted: unknown[] = [];
  let listener: (event: { readonly data: unknown }) => void = () => {};
  return {
    posted,
    postMessage: (message) => void posted.push(message),
    addEventListener: (_type, next) => void (listener = next),
    deliver: (data) => listener({ data }),
  };
}

const subscribes = (posted: readonly unknown[]): unknown[] => posted.filter((message) => (message as { type: string }).type === 'subscribe');

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('startScrollWorker', () => {
  test('serves scrolls over the scope it is given', async () => {
    const scope = fakeScope();
    startScrollWorker(scope);
    scope.deliver(start);
    await vi.waitFor(() => expect(subscribes(scope.posted)).toHaveLength(2));
  });
});

describe('the scroll worker module', () => {
  test('only exports when imported outside a worker', async () => {
    const addEventListener = vi.fn();
    vi.stubGlobal('addEventListener', addEventListener);
    await import('./scroll-worker');
    expect(addEventListener).not.toHaveBeenCalled();
  });

  test('serves at once when loaded in a worker’s global scope', async () => {
    const scope = fakeScope();
    // globalThis stands in for the worker's scope: instanceof WorkerGlobalScope holds for it alone.
    class WorkerGlobalScope {
      static [Symbol.hasInstance](value: unknown): boolean {
        return value === globalThis;
      }
    }
    vi.stubGlobal('WorkerGlobalScope', WorkerGlobalScope);
    vi.stubGlobal('postMessage', scope.postMessage);
    vi.stubGlobal('addEventListener', scope.addEventListener);
    await import('./scroll-worker');
    scope.deliver(start);
    await vi.waitFor(() => expect(subscribes(scope.posted)).toHaveLength(2));
  });

  test('stays idle in a scope that cannot post', async () => {
    class WorkerGlobalScope {
      static [Symbol.hasInstance](value: unknown): boolean {
        return value === globalThis;
      }
    }
    const addEventListener = vi.fn();
    vi.stubGlobal('WorkerGlobalScope', WorkerGlobalScope);
    vi.stubGlobal('addEventListener', addEventListener);
    await import('./scroll-worker');
    expect(addEventListener).not.toHaveBeenCalled();
  });
});
