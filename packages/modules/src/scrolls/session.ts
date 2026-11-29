import { EMPTY, Observable, type Subscription } from 'rxjs';
import type { NostrEvent } from '@napplet/core';
import type { FromScroll, ScrollDescriptor, ScrollEngine, ScrollLimits, ScrollParamValue, ScrollRequest, ScrollRequester, ScrollRun } from './types.js';

/**
 * What a scroll may use unless the caller says otherwise.
 *
 * @example
 * ```ts
 * runScroll(engine, scroll, {}, requester, { limits: { ...DEFAULT_SCROLL_LIMITS, runMs: 10_000 } });
 * ```
 */
export const DEFAULT_SCROLL_LIMITS: ScrollLimits = Object.freeze({
  callMs: 5000,
  runMs: 30_000,
  memoryBytes: 16 * 1024 * 1024,
  subscriptions: 64,
  handles: 100_000,
  eventsPerSubscription: 5000,
  relaysPerRequest: 8,
});

/** Options for {@link runScroll}. */
export interface RunScrollOptions {
  readonly limits?: Partial<ScrollLimits>;
  /** Record the requests without sending them: each is answered at once with no events. */
  readonly dryRun?: boolean;
}

interface Session {
  run: ScrollRun;
  readonly seen: Map<string, NostrEvent>;
  readonly subs: Map<number, Subscription>;
  watchdog?: ReturnType<typeof setTimeout>;
}

/**
 * Run a scroll and follow it: the events it displays, the requests it makes (the deterministic
 * filters its parameters produce), and how it ended. A scroll that displays an event it was never
 * given cannot add it; only delivered events are listed. Unsubscribing stops the scroll.
 *
 * @param createEngine - Where the scroll runs; a Worker engine can stop a call that never returns.
 * @param scroll - The scroll's bytes and parameters.
 * @param values - Parameter values by name.
 * @param requester - Answers each request with stored events, completing at EOSE.
 * @param options - Limits, and a dry run that sends nothing.
 * @returns The run as it grows; it completes once the scroll is done or failed.
 * @example
 * ```ts
 * runScroll(() => inlineScrollEngine(), scroll, { limit: 500 }, (request) => pool.request(relays, [request.filter]))
 *   .subscribe((run) => render(run.displayed));
 * ```
 */
export function runScroll(createEngine: () => ScrollEngine, scroll: Pick<ScrollDescriptor, 'bytes' | 'params'>, values: Readonly<Record<string, ScrollParamValue>>, requester: ScrollRequester, options: RunScrollOptions = {}): Observable<ScrollRun> {
  const limits: ScrollLimits = { ...DEFAULT_SCROLL_LIMITS, ...options.limits };
  return new Observable<ScrollRun>((subscriber) => {
    const engine = createEngine();
    const session: Session = { run: { state: 'running', displayed: [], requests: [], logs: [], received: 0 }, seen: new Map(), subs: new Map() };
    const update = (next: Partial<ScrollRun>): void => {
      session.run = Object.freeze({ ...session.run, ...next });
      subscriber.next(session.run);
    };
    const finish = (state: 'done' | 'failed', reason?: string): void => {
      if (session.run.state !== 'running') return;
      stop();
      update({ state, ...(reason ? { reason } : {}) });
      subscriber.complete();
    };
    const stop = (): void => {
      clearTimeout(session.watchdog);
      clearTimeout(deadline);
      for (const sub of session.subs.values()) sub.unsubscribe();
      session.subs.clear();
      engine.terminate();
    };
    const deliver = (request: ScrollRequest): void => {
      const source = options.dryRun ? EMPTY : requester(request);
      const sub = source.subscribe({
        next: (event) => {
          session.seen.set(event.id, event);
          session.run = Object.freeze({ ...session.run, received: session.run.received + 1 });
          engine.post({ type: 'event', sub: request.sub, event });
        },
        error: () => engine.post({ type: 'eose', sub: request.sub }),
        complete: () => engine.post({ type: 'eose', sub: request.sub }),
      });
      if (!sub.closed) session.subs.set(request.sub, sub);
    };
    const handle = (message: FromScroll): void => {
      if (session.run.state !== 'running') return;
      switch (message.type) {
        case 'busy':
          if (engine.canInterrupt) session.watchdog = setTimeout(() => finish('failed', 'unavailable:scroll-timeout'), limits.callMs);
          return;
        case 'idle':
          return clearTimeout(session.watchdog);
        case 'subscribe':
          update({ requests: [...session.run.requests, message.request] });
          return deliver(message.request);
        case 'close':
          session.subs.get(message.sub)?.unsubscribe();
          session.subs.delete(message.sub);
          return;
        case 'display': {
          const event = session.seen.get(message.id);
          if (event && !session.run.displayed.some((shown) => shown.id === event.id)) update({ displayed: [...session.run.displayed, event] });
          return;
        }
        case 'log':
          return update({ logs: [...session.run.logs, message.text] });
        case 'done':
          return finish('done');
        default:
          return finish('failed', message.reason);
      }
    };
    const deadline = setTimeout(() => finish('failed', 'unavailable:scroll-deadline'), limits.runMs);
    engine.onMessage(handle);
    subscriber.next(session.run);
    engine.post({ type: 'start', bytes: scroll.bytes, params: scroll.params, values, limits });
    return () => {
      if (session.run.state === 'running') stop();
    };
  });
}
