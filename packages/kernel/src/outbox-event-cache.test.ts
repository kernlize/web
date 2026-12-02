import { createRelayEventResult as result, type RelayEventResult } from '@kehto/runtime';
import { finalizeEvent } from 'applesauce-core/helpers';
import { describe, expect, it, vi } from 'vitest';
import { createOutboxEventCache } from './outbox-event-cache.js';
import type { OutboxCacheBacking, OutboxCacheRecord } from './types.js';

const FILTER = { kinds: [31971] };
const KEY = Uint8Array.from({ length: 32 }, () => 1);
function sign(kind = 31971, content = '', tags: string[][] = [], key = KEY) {
  return finalizeEvent({ kind, content, tags, created_at: 1234 }, key);
}

function store(raw: string | null = null) {
  const storage = { getItem: () => raw, setItem: (_key: string, value: string) => { raw = value; }, removeItem: () => { raw = null; } };
  return { storage, cache: createOutboxEventCache(storage) };
}

function replayIds(events: RelayEventResult[]): string[] {
  return events.map(({ event }) => event.id);
}

function open(cache: ReturnType<typeof createOutboxEventCache>, filters = [FILTER], authors?: string[]) {
  return cache.open(filters, authors)!;
}

describe('the shared Outbox event cache', () => {
  it('matches bounded filters and never guesses about unsupported filters', () => {
    const { cache } = store();
    const event = sign();
    cache.observe(event);
    expect(open(cache, [{ ...FILTER, limit: 0 }]).replay()).toEqual([]);
    expect(open(cache, [{ ...FILTER, since: 1234, until: 1234, limit: 1, ids: [event.id] }]).replay()).toEqual([result(JSON.parse(JSON.stringify(event)))]);
    expect(open(cache, [{ ...FILTER, until: 0 }]).replay()).toEqual([]);
    for (const filters of [[{ ...FILTER, search: 'a' }], [{ ...FILTER, limit: -1 }], Array(33).fill(FILTER)]) {
      expect(open(cache, filters)).toBeUndefined();
    }
    expect(open(cache, [FILTER], Array(257).fill(event.pubkey))).toBeUndefined();
    cache.persist();
  });

  it('rejects invalid signatures, oversized events and ephemeral kinds at write time', async () => {
    const { cache } = store();
    const observation = open(cache);
    const event = sign();
    cache.observe({ ...event, content: 'changed' });
    cache.observe(sign(31971, 'x'.repeat(18_000)));
    expect(observation.replay()).toEqual([]);
    const kinds = [5, 19999, 20000, 29999, 30000];
    const events = kinds.map((kind) => sign(kind));
    events.forEach(cache.observe);
    expect(replayIds(await open(cache, [{ kinds }]).replay()).sort()).toEqual([events[0]!.id, events[1]!.id, events[4]!.id].sort());
    cache.persist();
  });

  it('favors newest ids for per-filter and replay caps', async () => {
    const { cache } = store();
    const sameTime = [sign(31971, 'A'), sign(31971, 'B')];
    for (const event of sameTime) cache.observe(event);
    const [winner] = sameTime.map((event) => event.id).sort();
    expect(replayIds(await open(cache, [{ ...FILTER, limit: 1 }]).replay())).toEqual([winner]);
    for (let index = 0; index < 129; index++) cache.observe(sign(31971, `${index}`));
    expect(open(cache, [{ ...FILTER, limit: 256 }]).replay()).toHaveLength(128);
    cache.persist();
  });

  it('ignores invalid persisted data and keeps old signed events indefinitely', () => {
    const signed = sign();
    const row = { observed: Date.now(), event: signed };
    const candidates = [null, { ...row, event: sign(20000) }, { ...row, event: { ...signed, content: 'changed' } }, { ...row, observed: 'invalid' }, { ...row, observed: 0 }];
    const { cache } = store(JSON.stringify(candidates));
    expect(open(cache).replay()).toEqual([result(JSON.parse(JSON.stringify(signed)))]);
    expect(open(store('{}').cache).replay()).toEqual([]);
    expect(open(store('x'.repeat(256_001)).cache).replay()).toEqual([]);
    vi.useFakeTimers();
    try {
      vi.advanceTimersByTime(30 * 24 * 60 * 60 * 1_000);
      expect(open(cache).replay()).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

it('keeps observations in memory when the host offers no session backing', () => {
  const cache = createOutboxEventCache();
  const event = sign();
  cache.observe(event);
  expect(open(cache).replay()).toHaveLength(1);
  cache.persist();
  expect(open(createOutboxEventCache()).replay()).toEqual([]);
});

it('limits async replay by filter and globally without visiting a zero-limit backing', async () => {
  const records = Array.from({ length: 130 }, (_, index) => ({ event: sign(31971, `${index}`) })).sort((a, b) => a.event.id.localeCompare(b.event.id));
  const visit = vi.fn(async (visitor: Parameters<OutboxCacheBacking['visit']>[0]) => {
    for (const record of records) {
      if (!visitor(record)) break;
    }
  });
  const cache = createOutboxEventCache(undefined, { visit, async observe() {}, close() {} });
  expect(await open(cache, [{ ...FILTER, limit: 0 }]).replay()).toEqual([]);
  expect(visit).not.toHaveBeenCalled();
  expect(replayIds(await open(cache, [{ ...FILTER, limit: 1 }]).replay())).toEqual([records[0]!.event.id]);
  expect(await open(cache, [FILTER], ['f'.repeat(64)]).replay()).toEqual([]);
  expect(await open(cache, [{ ...FILTER, until: 0 }]).replay()).toEqual([]);
  expect(await open(cache, [{ ...FILTER, limit: 1 }, FILTER]).replay()).toHaveLength(128);
});

it.each(['read', 'write'])('falls back to memory after a durable %s failure', async (operation) => {
  const records: OutboxCacheRecord[] = [];
  const unavailable = async () => { throw new DOMException('quota exceeded', 'QuotaExceededError'); };
  const backing: OutboxCacheBacking = {
    visit: operation === 'read' ? unavailable : async (visitor) => { records.every(visitor); },
    observe: operation === 'write' ? unavailable : async (event) => { records.push({ event }); },
    close() {},
  };
  const cache = createOutboxEventCache(undefined, backing);
  const sub = open(cache);
  const event = sign();
  expect(await sub.replay()).toEqual([]);
  cache.observe(event);
  await vi.waitFor(async () => expect(replayIds(await sub.replay())).toEqual([event.id]));
  expect(records).toEqual([]);
});
