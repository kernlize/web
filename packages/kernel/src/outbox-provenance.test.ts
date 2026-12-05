import { finalizeEvent } from 'applesauce-core/helpers';
import { of, Subject } from 'rxjs';
import type { GroupReqMessage } from 'applesauce-relay';
import { expect, it, vi } from 'vitest';
import { createObservedOutboxRelayPool } from './applesauce/relay-backend.js';
import type { ApplesaucePool } from './applesauce/relay-hooks.js';

const RELAY = 'wss://nos.lol';
const signed = finalizeEvent({ kind: 1, created_at: 1, content: '', tags: [] }, new Uint8Array(32).fill(1));
const delivery = { type: 'EVENT', from: RELAY, id: 'live', event: signed } as const;

it.each(['unknown capability', 'dynamic liveness'] as const)('leaves live delivery in place when provenance is unavailable: %s', (reason) => {
  const req = vi.fn(() => of(delivery));
  const group = vi.fn();
  const pool = {
    req, relays: new Map([[RELAY, { url: RELAY }]]),
    ...(reason === 'dynamic liveness' ? { group, liveness: [{}] } : {}),
  } as unknown as ApplesaucePool;
  const { relayPool, sourceOf } = createObservedOutboxRelayPool(pool);
  relayPool.subscribe([{ kinds: [1] }], [RELAY], (item) => {
    expect(item).toBe(signed);
    expect(sourceOf(signed)).toBeUndefined();
  });
  expect(req).toHaveBeenCalledOnce();
  expect(group).not.toHaveBeenCalled();
});

it('snapshots authentication per delivery before the router verifies it', () => {
  const messages = new Subject<GroupReqMessage>();
  const authentications$ = { value: {} };
  const pool = { group: () => ({ relays: [{ url: RELAY, authentications$ }], req: () => messages }) } as unknown as ApplesaucePool;
  const { relayPool, sourceOf } = createObservedOutboxRelayPool(pool);
  const received = vi.fn();
  const first = relayPool.subscribe([{ kinds: [1] }], [RELAY], received);
  messages.next(delivery);
  authentications$.value = { attempted: true };
  const second = relayPool.subscribe([{ kinds: [1] }], [RELAY], received);
  messages.next(delivery);
  expect(received).toHaveBeenCalledTimes(2);
  expect(sourceOf(received.mock.calls[0]![0])).toBe(RELAY);
  expect(sourceOf(received.mock.calls[1]![0])).toBeUndefined();
  first.unsubscribe();
  second.unsubscribe();
});

it('ignores throwing authentication telemetry without losing the live event', () => {
  const connection = { url: RELAY, get authentications$(): never { throw new Error('unavailable'); } };
  const pool = { group: () => ({ relays: [connection], req: () => of(delivery) }) } as unknown as ApplesaucePool;
  const { relayPool, sourceOf } = createObservedOutboxRelayPool(pool);
  const received = vi.fn();
  relayPool.subscribe([{ kinds: [1] }], [RELAY], received);
  expect(received).toHaveBeenCalledWith(signed);
  expect(sourceOf(signed)).toBeUndefined();
});
