import { finalizeEvent } from 'applesauce-core/helpers';
import { EMPTY, of, Subject, throwError } from 'rxjs';
import { RelayGroup, type RelayReqMessage } from 'applesauce-relay';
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
  const messages = new Subject<RelayReqMessage>();
  const authentications$ = { value: {} };
  const direct = vi.fn(() => messages);
  const groupReq = vi.fn(() => of(delivery));
  const connection = { url: RELAY, authentications$, req: direct };
  const members = [connection];
  const pool = { group: () => ({ relays: members, req: groupReq }) } as unknown as ApplesaucePool;
  const { relayPool, sourceOf } = createObservedOutboxRelayPool(pool);
  const received = vi.fn();
  const first = relayPool.subscribe([{ kinds: [1] }], [RELAY], received);
  messages.next(delivery);
  members[0] = { ...connection, authentications$: { value: {} } };
  authentications$.value = { attempted: true };
  const next = finalizeEvent({ ...signed, content: 'second delivery' }, new Uint8Array(32).fill(1));
  messages.next({ ...delivery, event: next });
  expect(received).toHaveBeenCalledTimes(2);
  expect(direct).toHaveBeenCalledOnce();
  expect(groupReq).not.toHaveBeenCalled();
  expect(sourceOf(received.mock.calls[0]![0])).toBe(RELAY);
  expect(sourceOf(received.mock.calls[1]![0])).toBeUndefined();
  first.unsubscribe();
});

it('ignores throwing authentication telemetry without losing the live event', () => {
  const connection = { url: RELAY, req: () => of(delivery), get authentications$(): never { throw new Error('unavailable'); } };
  const pool = { group: () => ({ relays: [connection] }) } as unknown as ApplesaucePool;
  const { relayPool, sourceOf } = createObservedOutboxRelayPool(pool);
  const received = vi.fn();
  relayPool.subscribe([{ kinds: [1] }], [RELAY], received);
  expect(received).toHaveBeenCalledWith(signed);
  expect(sourceOf(signed)).toBeUndefined();
});

it.each(['group throws', 'membership throws', 'no member', 'no direct request', 'wrong URL', 'multiple URLs'] as const)('falls back once and does not attribute the delivery when %s', (mode) => {
  const req = vi.fn(() => of(delivery));
  const direct = vi.fn(() => of(delivery));
  const pool = { req, request: () => EMPTY, publish: async () => [], group() {
    if (mode === 'group throws') throw new Error('unsupported');
    if (mode === 'membership throws') return new RelayGroup(new Subject());
    if (mode === 'no member') return { relays: [] };
    if (mode === 'no direct request') return { relays: [{ url: RELAY }] };
    return { relays: [{ url: 'wss://other.example', req: direct }] };
  } } satisfies ApplesaucePool;
  const { relayPool, sourceOf } = createObservedOutboxRelayPool(pool);
  const received = vi.fn();
  relayPool.subscribe([{ kinds: [1] }], mode === 'multiple URLs' ? [RELAY, 'wss://other.example'] : [RELAY], received);
  expect(req).toHaveBeenCalledOnce();
  expect(direct).not.toHaveBeenCalled();
  expect(received).toHaveBeenCalledExactlyOnceWith(signed);
  expect(sourceOf(signed)).toBeUndefined();
});

it('settles a direct request error without starting a second request', () => {
  const req = vi.fn();
  const direct = vi.fn(() => throwError(() => new Error('relay down')));
  const pool = { req, group: () => ({ relays: [{ url: RELAY, req: direct }] }) } as unknown as ApplesaucePool;
  const { relayPool } = createObservedOutboxRelayPool(pool);
  const received = vi.fn();
  relayPool.subscribe([{ kinds: [1] }], [RELAY], received);
  expect(received).toHaveBeenCalledExactlyOnceWith('EOSE');
  expect(direct).toHaveBeenCalledOnce();
  expect(req).not.toHaveBeenCalled();
});
