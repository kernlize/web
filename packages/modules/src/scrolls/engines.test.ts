import { describe, expect, test, vi } from 'vitest';
import { BUILT_IN_STORE_WASM } from './built-in.js';
import { inlineScrollEngine, workerScrollEngine, type ScrollWorker } from './engines.js';
import { DEFAULT_SCROLL_LIMITS } from './session.js';
import type { FromScroll } from './types.js';

const bytes = Uint8Array.from(atob(BUILT_IN_STORE_WASM), (char) => char.charCodeAt(0));

describe('inlineScrollEngine', () => {
  test('runs the scroll on this thread, in later tasks', async () => {
    const engine = inlineScrollEngine();
    const seen: FromScroll[] = [];
    engine.onMessage((message) => void seen.push(message));
    engine.post({ type: 'start', bytes, params: [], values: {}, limits: DEFAULT_SCROLL_LIMITS });
    expect(engine.canInterrupt).toBe(false);
    expect(seen).toEqual([]);
    await vi.waitFor(() => expect(seen.filter((message) => message.type === 'subscribe')).toHaveLength(2));
  });

  test('delivers nothing once terminated', async () => {
    const engine = inlineScrollEngine();
    const seen: FromScroll[] = [];
    engine.onMessage((message) => void seen.push(message));
    engine.post({ type: 'start', bytes, params: [], values: {}, limits: DEFAULT_SCROLL_LIMITS });
    engine.terminate();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(seen).toEqual([]);
  });
});

describe('workerScrollEngine', () => {
  test('talks to the worker it creates and terminates it', () => {
    let listener: ((event: { readonly data: FromScroll }) => void) | undefined;
    const worker: ScrollWorker = { postMessage: vi.fn(), addEventListener: vi.fn((_type, next) => void (listener = next)), terminate: vi.fn() };
    const create = vi.fn(() => worker);
    const engine = workerScrollEngine(create);
    expect(create).toHaveBeenCalledTimes(1);
    expect(engine.canInterrupt).toBe(true);
    const seen: FromScroll[] = [];
    engine.onMessage((message) => void seen.push(message));
    listener?.({ data: { type: 'done' } });
    expect(seen).toEqual([{ type: 'done' }]);
    engine.post({ type: 'eose', sub: 1 });
    expect(worker.postMessage).toHaveBeenCalledWith({ type: 'eose', sub: 1 });
    engine.terminate();
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });
});
