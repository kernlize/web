import { Subject } from 'rxjs';
import type { OutboxCacheBacking } from './types.js';
import { createRelayEventResultWithHints, type RelayEventResult, type ServiceRuntimeContext } from '@kehto/runtime';
import type { OutboxRelayPlan, StreamingOutboxRouter } from '@kehto/services';
import { finalizeEvent } from 'applesauce-core/helpers';
import type { NappletMessage } from '@napplet/core';
import { expect, it, vi } from 'vitest';
import { createOutboxEventCache } from './outbox-event-cache.js';
import { createCachedOutboxService } from './outbox-reads.js';

const IDENTITY = 'observer';
const identityHooks = { getIdentity: () => IDENTITY, identityChanges$: undefined, sourceOf: () => 'wss://nos.lol' };

it('bounds deduplication state and ignores a callback that arrives after close', async () => {
  const relay = 'wss://nos.lol';
  const plan: OutboxRelayPlan = { relays: [relay], source: 'policy' };
  const send = vi.fn();
  const close = vi.fn();
  const event = finalizeEvent({ kind: 31971, content: '', tags: [], created_at: 1 }, new Uint8Array(32).fill(1));
  let deliver: ((event: RelayEventResult) => void) | undefined;
  const router = {
    async planRead() { return plan; },
    subscribeWithPlan(_filters, _plan, sink) {
      deliver = sink.event;
      return { close };
    },
  } satisfies Pick<StreamingOutboxRouter, 'planRead' | 'subscribeWithPlan'>;
  const cache = createOutboxEventCache({ getItem: () => null, setItem() {}, removeItem() {} });
  const service = createCachedOutboxService({ ...identityHooks, router: router as StreamingOutboxRouter, cache });
  const signal = new AbortController().signal;
  service.onRegistered?.({ authorizeOperation: async (_window, _operation, _requirements, execute) => ({ status: 'executed', value: await execute(signal) }) } as ServiceRuntimeContext);
  service.handleMessage('w', { type: 'outbox.subscribe', subId: 'tree', filters: [{ kinds: [31971] }] } as NappletMessage, send);
  await vi.waitFor(() => expect(deliver).toBeTypeOf('function'));
  const events = Array.from({ length: 513 }, (_, i) => finalizeEvent({ kind: 31971, content: String(i), tags: [], created_at: 1 }, new Uint8Array(32).fill(1)));
  for (const item of events) deliver!(createRelayEventResultWithHints(item, [relay]));
  expect(send).toHaveBeenCalledTimes(513);
  deliver!(createRelayEventResultWithHints(events[0]!, [relay]));
  expect(send).toHaveBeenCalledTimes(513);
  deliver!(createRelayEventResultWithHints(events[512]!, [relay]));
  expect(send).toHaveBeenCalledTimes(514);
  service.handleMessage('w', { type: 'outbox.close', subId: 'tree' } as NappletMessage, send);
  deliver!(createRelayEventResultWithHints(event, [relay]));
  expect(close).toHaveBeenCalledOnce();
  expect(send).toHaveBeenCalledTimes(515);
  service.onUnregistered?.();
});

it.each(['unsupported limited filter', 'empty cache', 'policy denied'] as const)('preserves the relay response for %s', async (reason) => {
  const plan: OutboxRelayPlan = { relays: ['wss://nos.lol'], source: 'policy' };
  const tree = { kinds: [31971] };
  const cache = createOutboxEventCache();
  const cached = finalizeEvent({ kind: 31971, content: '', tags: [], created_at: 1 }, new Uint8Array(32).fill(1));
  if (reason !== 'empty cache') cache.open([tree], plan, undefined, IDENTITY)!.observe(createRelayEventResultWithHints(cached, plan.relays), plan.relays[0]);
  const reply = reason === 'policy denied' ? { events: [], error: 'policy denied' as const } : { events: [], incomplete: true };
  const router = { async planRead() { return plan; }, async queryWithPlan() { return reply; } };
  const service = createCachedOutboxService({ ...identityHooks, router: router as StreamingOutboxRouter, cache });
  const signal = new AbortController().signal;
  service.onRegistered?.({ authorizeOperation: async (_win, _op, _req, execute) => ({ status: 'executed', value: await execute(signal) }) } as ServiceRuntimeContext);
  const send = vi.fn();
  const filters = reason === 'unsupported limited filter' ? [{ ...tree, limit: 1 }, { search: 'tree' }] : [tree];
  service.handleMessage('w', { type: 'outbox.query', id: 'q', filters } as NappletMessage, send);
  await vi.waitFor(() => expect(send).toHaveBeenCalledWith({ type: 'outbox.query.result', id: 'q', ...reply }));
});

it('closes a live relay that starts throwing after asynchronous cache replay', async () => {
  const plan: OutboxRelayPlan = { relays: ['wss://nos.lol'], source: 'policy' };
  const router = {
    async planRead() { return plan; },
    subscribeWithPlan() { throw new Error('relay unavailable'); },
  };
  const cache = createOutboxEventCache(undefined, { async visit() {}, async observe() {}, close() {} });
  const service = createCachedOutboxService({ ...identityHooks, router: router as unknown as StreamingOutboxRouter, cache });
  const signal = new AbortController().signal;
  service.onRegistered?.({ authorizeOperation: async (_win, _op, _req, execute) => ({ status: 'executed', value: await execute(signal) }) } as ServiceRuntimeContext);
  const send = vi.fn();
  service.handleMessage('w', { type: 'outbox.subscribe', subId: 'tree', filters: [{ kinds: [31971] }] } as NappletMessage, send);
  await vi.waitFor(() => expect(send).toHaveBeenCalledWith({ type: 'outbox.closed', subId: 'tree', reason: 'policy denied' }));
});

it('discards cached query results if approval is revoked during cache replay', async () => {
  const plan: OutboxRelayPlan = { relays: ['wss://nos.lol'], source: 'policy' };
  const controller = new AbortController();
  const live = { events: [], incomplete: true };
  const router = { async planRead() { return plan; }, async queryWithPlan() { return live; } };
  const cache = createOutboxEventCache(undefined, {
    async visit(visit) {
      const event = finalizeEvent({ kind: 31971, created_at: 1, tags: [], content: '' }, new Uint8Array(32).fill(1));
      visit({ event, relays: plan.relays, identity: IDENTITY });
      controller.abort();
    },
    async observe() {},
    close() {},
  });
  const service = createCachedOutboxService({ ...identityHooks, router: router as unknown as StreamingOutboxRouter, cache });
  service.onRegistered?.({ authorizeOperation: async (_win, _op, _req, execute) => ({ status: 'executed', value: await execute(controller.signal) }) } as ServiceRuntimeContext);
  const send = vi.fn();
  service.handleMessage('w', { type: 'outbox.query', id: 'q', filters: [{ kinds: [31971] }] } as NappletMessage, send);
  await vi.waitFor(() => expect(send).toHaveBeenCalledWith({ type: 'outbox.query.result', id: 'q', events: [], error: 'policy denied' }));
});

it('closes a relay if its first synchronous event closes the pending read', async () => {
  const plan: OutboxRelayPlan = { relays: ['wss://nos.lol'], source: 'policy' };
  const close = vi.fn();
  const event = finalizeEvent({ kind: 31971, content: '', tags: [], created_at: 1 }, new Uint8Array(32).fill(1));
  const router = {
    async planRead() { return plan; },
    subscribeWithPlan(_filters, _plan, sink) {
      sink.event(createRelayEventResultWithHints(event, plan.relays));
      return { close };
    },
  } satisfies Pick<StreamingOutboxRouter, 'planRead' | 'subscribeWithPlan'>;
  const service = createCachedOutboxService({ ...identityHooks, router: router as StreamingOutboxRouter, cache: createOutboxEventCache() });
  const signal = new AbortController().signal;
  service.onRegistered?.({ authorizeOperation: async (_win, _op, _req, execute) => ({ status: 'executed', value: await execute(signal) }) } as ServiceRuntimeContext);
  service.handleMessage('w', { type: 'outbox.subscribe', subId: 'tree', filters: [{ kinds: [31971] }] } as NappletMessage, (response) => {
    if (response.type === 'outbox.event') service.handleMessage('w', { type: 'outbox.close', subId: 'tree' } as NappletMessage, () => {});
  });
  await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
});

it('does not report a late relay failure after a pending read has closed', async () => {
  const plan: OutboxRelayPlan = { relays: ['wss://nos.lol'], source: 'policy' };
  const send = vi.fn();
  const message = { type: 'outbox.subscribe', subId: 'tree', filters: [{ kinds: [31971] }] } as NappletMessage;
  const close = { type: 'outbox.close', subId: 'tree' } as NappletMessage;
  const router = {
    async planRead() { return plan; },
    subscribeWithPlan() {
      service.handleMessage('w', close, send);
      throw new Error('relay unavailable');
    },
  };
  const cache = createOutboxEventCache(undefined, { async visit() {}, async observe() {}, close() {} });
  const service = createCachedOutboxService({ ...identityHooks, router: router as unknown as StreamingOutboxRouter, cache });
  const signal = new AbortController().signal;
  service.onRegistered?.({ authorizeOperation: async (_win, _op, _req, execute) => ({ status: 'executed', value: await execute(signal) }) } as ServiceRuntimeContext);
  service.handleMessage('w', message, send);
  await vi.waitFor(() => expect(send).toHaveBeenCalledOnce());
  expect(send).toHaveBeenCalledWith({ type: 'outbox.closed', subId: 'tree' });
});

it('does not deliver a denial that arrives after closing a pending read', async () => {
  const plan: OutboxRelayPlan = { relays: ['wss://nos.lol'], source: 'policy' };
  const router = { async planRead() { return plan; }, subscribeWithPlan: vi.fn() };
  const service = createCachedOutboxService({ ...identityHooks, router: router as unknown as StreamingOutboxRouter, cache: createOutboxEventCache() });
  const response = Promise.withResolvers<{ status: 'denied' }>();
  const authorizeOperation = vi.fn(() => response.promise);
  service.onRegistered?.({ authorizeOperation } as unknown as ServiceRuntimeContext);
  const send = vi.fn();
  service.handleMessage('w', { type: 'outbox.subscribe', subId: 'tree', filters: [{ kinds: [31971] }] } as NappletMessage, send);
  await vi.waitFor(() => expect(authorizeOperation).toHaveBeenCalledOnce());
  service.handleMessage('w', { type: 'outbox.close', subId: 'tree' } as NappletMessage, () => {});
  response.resolve({ status: 'denied' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(send).not.toHaveBeenCalled();
  expect(router.subscribeWithPlan).not.toHaveBeenCalled();
});

it.each(['before approval', 'before opening', 'during replay', 'on a late live event'] as const)('retire reads on an identity change %s', async (when) => {
  const plan: OutboxRelayPlan = { relays: ['wss://nos.lol'], source: 'policy' };
  const event = finalizeEvent({ kind: 31971, content: '', tags: [], created_at: 1 }, new Uint8Array(32).fill(1));
  const { resolve, promise } = Promise.withResolvers<void>();
  const { resolve: approve, promise: approval } = Promise.withResolvers<void>();
  const closed = vi.fn();
  const send = vi.fn();
  const changes = new Subject<string | null>();
  let identity = IDENTITY;
  const swap = () => { identity = 'other'; };
  let eventSink: ((result: RelayEventResult) => void) | undefined;
  const visit = vi.fn(async (visitor: Parameters<OutboxCacheBacking['visit']>[0]) => {
    visitor({ event, identity: IDENTITY, relays: plan.relays });
    await promise;
  });
  const cache = createOutboxEventCache(undefined, { visit, async observe() {}, close() {} });
  const router = {
    async planRead() { return plan; },
    subscribeWithPlan: vi.fn<NonNullable<StreamingOutboxRouter['subscribeWithPlan']>>((_filters, _plan, sink) => {
      eventSink = sink.event;
      return { close: closed };
    }),
  };
  const service = createCachedOutboxService({ ...identityHooks, router: router as unknown as StreamingOutboxRouter, cache, getIdentity: () => identity, identityChanges$: changes });
  const authorizeOperation = vi.fn(async (_w, _o, _r, execute) => {
    if (when === 'before approval') await approval;
    return { status: 'executed', value: await execute(new AbortController().signal) };
  });
  service.onRegistered?.({ authorizeOperation } as unknown as ServiceRuntimeContext);
  if (when !== 'before opening') resolve();
  service.handleMessage('w', { type: 'outbox.subscribe', subId: 'live', filters: [{ kinds: [31971] }] } as NappletMessage, (message) => {
    if (message.type === 'outbox.event' && when === 'during replay') swap();
    send(message);
  });
  if (when === 'before approval') {
    await vi.waitFor(() => expect(authorizeOperation).toHaveBeenCalledOnce());
    changes.next(IDENTITY);
    swap();
    changes.next(identity);
    approve();
  }
  if (when === 'before opening') {
    await vi.waitFor(() => expect(visit).toHaveBeenCalledOnce());
    swap();
    resolve();
  }
  if (when === 'on a late live event') {
    await vi.waitFor(() => expect(eventSink).toBeTypeOf('function'));
    swap();
    eventSink!(createRelayEventResultWithHints(event, plan.relays));
  }
  await vi.waitFor(() => expect(send).toHaveBeenLastCalledWith({ type: 'outbox.closed', subId: 'live', reason: 'policy denied' }));
  expect(send.mock.calls.filter(([message]) => message.type === 'outbox.closed')).toHaveLength(1);
  expect(closed).toHaveBeenCalledTimes(when === 'on a late live event' ? 1 : 0);
  service.onUnregistered?.();
  expect(changes.observed).toBe(false);
});

it.each(['after opening', 'while opening', 'on a late event without a notification', 'after the relay already closed'] as const)('releases the legacy transport exactly once when identity changes %s', (when) => {
  const changes = new Subject<string | null>();
  const close = vi.fn();
  const send = vi.fn();
  const event = finalizeEvent({ kind: 1, content: '', tags: [], created_at: 1 }, new Uint8Array(32).fill(1));
  const result = createRelayEventResultWithHints(event, ['wss://nos.lol']);
  let identity = IDENTITY;
  let live: ((result: RelayEventResult) => void) | undefined;
  const swap = () => { identity = 'other'; changes.next(identity); };
  const router = { subscribe: vi.fn<StreamingOutboxRouter['subscribe']>((_filters, _options, sink) => {
    live = sink.event;
    close.mockImplementation(() => sink.closed('relay list unavailable'));
    sink.event(result);
    if (when === 'while opening') swap();
    if (when === 'after the relay already closed') sink.closed('relay list unavailable');
    return { close };
  }) } as unknown as StreamingOutboxRouter;
  const service = createCachedOutboxService({ ...identityHooks, router, getIdentity: () => identity, identityChanges$: changes, cache: createOutboxEventCache() });
  service.onRegistered?.({} as ServiceRuntimeContext);
  service.handleMessage('w', { type: 'outbox.subscribe', subId: 'live', filters: [{ kinds: [1] }] } as NappletMessage, send);
  if (when === 'after opening' || when === 'after the relay already closed') swap();
  if (when === 'on a late event without a notification') identity = 'other';
  live!(result);
  service.onWindowDestroyed?.('w');
  service.onUnregistered?.();
  expect(close).toHaveBeenCalledOnce();
  expect(send.mock.calls.map(([message]) => message.type)).toEqual(['outbox.event', 'outbox.closed']);
  const reason = when === 'after the relay already closed' ? 'relay list unavailable' : 'policy denied';
  expect(send).toHaveBeenLastCalledWith({ type: 'outbox.closed', subId: 'live', reason });
});
