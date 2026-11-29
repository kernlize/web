import { NEVER, Observable, Subject, throwError } from 'rxjs';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { NostrEvent } from '@napplet/core';
import { DEFAULT_SCROLL_LIMITS, runScroll, type RunScrollOptions } from './session.js';
import type { FromScroll, ScrollEngine, ScrollRequest, ScrollRequester, ScrollRun, ToScroll } from './types.js';

interface FakeEngine {
  readonly engine: ScrollEngine;
  readonly posted: ToScroll[];
  readonly terminate: ReturnType<typeof vi.fn>;
  emit(message: FromScroll): void;
}

function fakeEngine(canInterrupt: boolean): FakeEngine {
  const posted: ToScroll[] = [];
  const terminate = vi.fn();
  let listener: (message: FromScroll) => void = () => {};
  const engine: ScrollEngine = { canInterrupt, post: (message) => void posted.push(message), onMessage: (next) => void (listener = next), terminate };
  return { engine, posted, terminate, emit: (message) => listener(message) };
}

const SCROLL = { bytes: Uint8Array.of(0), params: [] };
const event = (id: string): NostrEvent => ({ id, pubkey: 'c'.repeat(64), kind: 1, created_at: 1, tags: [], content: '', sig: '' });
const request = (sub: number): ScrollRequest => ({ sub, step: 1, filter: { kinds: [1] }, relays: [] });

function follow(fake: FakeEngine, requester: ScrollRequester = () => NEVER, options?: RunScrollOptions): { runs: ScrollRun[]; stop(): void; completed(): boolean } {
  const runs: ScrollRun[] = [];
  let completed = false;
  const subscription = runScroll(() => fake.engine, SCROLL, { a: 1 }, requester, options).subscribe({ next: (run) => void runs.push(run), complete: () => void (completed = true) });
  return { runs, stop: () => subscription.unsubscribe(), completed: () => completed };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('runScroll limits', () => {
  test('starts the engine with the scroll, its values and the limits', () => {
    const fake = fakeEngine(false);
    const { runs } = follow(fake, undefined, { limits: { runMs: 5 } });
    expect(runs).toEqual([{ state: 'running', displayed: [], requests: [], logs: [], received: 0 }]);
    expect(fake.posted).toEqual([{ type: 'start', bytes: SCROLL.bytes, params: [], values: { a: 1 }, limits: { ...DEFAULT_SCROLL_LIMITS, runMs: 5 } }]);
  });

  test('stops a call that runs past callMs on an engine that can interrupt it', () => {
    vi.useFakeTimers();
    const fake = fakeEngine(true);
    const { runs, completed } = follow(fake, undefined, { limits: { callMs: 50 } });
    fake.emit({ type: 'busy' });
    vi.advanceTimersByTime(49);
    expect(runs.at(-1)?.state).toBe('running');
    vi.advanceTimersByTime(1);
    expect(runs.at(-1)).toMatchObject({ state: 'failed', reason: 'unavailable:scroll-timeout' });
    expect(completed()).toBe(true);
    expect(fake.terminate).toHaveBeenCalledTimes(1);
  });

  test('a call that returns in time clears the watchdog', () => {
    vi.useFakeTimers();
    const fake = fakeEngine(true);
    const { runs } = follow(fake, undefined, { limits: { callMs: 50 } });
    fake.emit({ type: 'busy' });
    fake.emit({ type: 'idle' });
    vi.advanceTimersByTime(100);
    expect(runs.at(-1)?.state).toBe('running');
  });

  test('sets no watchdog on an engine that cannot interrupt', () => {
    vi.useFakeTimers();
    const fake = fakeEngine(false);
    const { runs } = follow(fake, undefined, { limits: { callMs: 50 } });
    fake.emit({ type: 'busy' });
    vi.advanceTimersByTime(100);
    expect(runs.at(-1)?.state).toBe('running');
  });

  test('a watchdog left from an earlier call changes nothing once the run is done', () => {
    vi.useFakeTimers();
    const fake = fakeEngine(true);
    const { runs } = follow(fake, undefined, { limits: { callMs: 50 } });
    fake.emit({ type: 'busy' });
    fake.emit({ type: 'busy' });
    fake.emit({ type: 'done' });
    vi.advanceTimersByTime(100);
    expect(runs.at(-1)).toEqual({ state: 'done', displayed: [], requests: [], logs: [], received: 0 });
  });

  test('fails a run past runMs', () => {
    vi.useFakeTimers();
    const fake = fakeEngine(false);
    const { runs } = follow(fake, undefined, { limits: { runMs: 1000 } });
    vi.advanceTimersByTime(1000);
    expect(runs.at(-1)).toMatchObject({ state: 'failed', reason: 'unavailable:scroll-deadline' });
    expect(fake.terminate).toHaveBeenCalled();
  });

});

describe('runScroll messages', () => {
  test('records requests, delivers events and lists only delivered events once', () => {
    const fake = fakeEngine(false);
    const source = new Subject<NostrEvent>();
    const { runs } = follow(fake, () => source);
    fake.emit({ type: 'subscribe', request: request(2) });
    source.next(event('1'));
    source.next(event('2'));
    fake.emit({ type: 'display', id: '1' });
    fake.emit({ type: 'display', id: '1' });
    fake.emit({ type: 'display', id: 'never-delivered' });
    fake.emit({ type: 'log', text: 'hi' });
    source.complete();
    fake.emit({ type: 'done' });
    expect(fake.posted.slice(1)).toEqual([{ type: 'event', sub: 2, event: event('1') }, { type: 'event', sub: 2, event: event('2') }, { type: 'eose', sub: 2 }]);
    expect(runs.at(-1)).toEqual({ state: 'done', displayed: [event('1')], requests: [request(2)], logs: ['hi'], received: 2 });
  });

  test('answers a request that errors with EOSE', () => {
    const fake = fakeEngine(false);
    follow(fake, () => throwError(() => new Error('relay down')));
    fake.emit({ type: 'subscribe', request: request(2) });
    expect(fake.posted.at(-1)).toEqual({ type: 'eose', sub: 2 });
  });

  test('a dry run asks nothing and answers every request with EOSE', () => {
    const fake = fakeEngine(false);
    const requester = vi.fn<ScrollRequester>(() => NEVER);
    const { runs } = follow(fake, requester, { dryRun: true });
    fake.emit({ type: 'subscribe', request: request(2) });
    expect(requester).not.toHaveBeenCalled();
    expect(fake.posted.at(-1)).toEqual({ type: 'eose', sub: 2 });
    expect(runs.at(-1)?.requests).toEqual([request(2)]);
  });

  test('a close the scroll sends ends its request', () => {
    const fake = fakeEngine(false);
    const unsubscribed = vi.fn();
    follow(fake, () => new Observable<NostrEvent>(() => unsubscribed));
    fake.emit({ type: 'subscribe', request: request(2) });
    fake.emit({ type: 'close', sub: 2 });
    fake.emit({ type: 'close', sub: 7 });
    expect(unsubscribed).toHaveBeenCalledTimes(1);
  });

  test('fails with the reason the scroll gave, and ignores what comes after', () => {
    const fake = fakeEngine(false);
    const unsubscribed = vi.fn();
    const { runs, completed } = follow(fake, () => new Observable<NostrEvent>(() => unsubscribed));
    fake.emit({ type: 'subscribe', request: request(2) });
    fake.emit({ type: 'failed', reason: 'invalid:scroll-handle' });
    fake.emit({ type: 'log', text: 'late' });
    fake.emit({ type: 'done' });
    expect(runs.at(-1)).toMatchObject({ state: 'failed', reason: 'invalid:scroll-handle', logs: [] });
    expect(completed()).toBe(true);
    expect(unsubscribed).toHaveBeenCalled();
  });

  test('unsubscribing mid-run stops the engine and its requests', () => {
    const fake = fakeEngine(false);
    const unsubscribed = vi.fn();
    const { stop } = follow(fake, () => new Observable<NostrEvent>(() => unsubscribed));
    fake.emit({ type: 'subscribe', request: request(2) });
    stop();
    expect(fake.terminate).toHaveBeenCalledTimes(1);
    expect(unsubscribed).toHaveBeenCalled();
  });

  test('unsubscribing after the run ended stops nothing twice', () => {
    const fake = fakeEngine(false);
    const { stop } = follow(fake);
    fake.emit({ type: 'done' });
    stop();
    expect(fake.terminate).toHaveBeenCalledTimes(1);
  });
});
