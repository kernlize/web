import { lastValueFrom, NEVER, Observable, of, throwError, toArray } from 'rxjs';
import { describe, expect, test, vi } from 'vitest';
import { addSeenRelay } from 'applesauce-core/helpers';
import { neventEncode, noteEncode, npubEncode } from 'applesauce-core/helpers';
import type { NostrEvent, NostrFilter } from '@napplet/core';
import { BUILT_IN_STORE_SHA256 } from './built-in.js';
import { SCROLL_KIND } from './event.js';
import { browseScrolls, builtInStoreScroll, createScrollRequester, resolveScroll, scrollPointer, type ScrollNetwork } from './lookup.js';
import type { ScrollRequest } from './types.js';

const WASM = btoa(String.fromCharCode(0, 0x61, 0x73, 0x6d, 1, 0, 0, 0));
const key = (char: string): string => char.repeat(64);

const scrollEvent = (id: string, createdAt: number, extra: Partial<NostrEvent> = {}): NostrEvent => ({
  id,
  pubkey: key('c'),
  kind: SCROLL_KIND,
  created_at: createdAt,
  tags: [['name', `scroll ${id.slice(0, 1)}`]],
  content: WASM,
  sig: '',
  ...extra,
});

const relayList = (pubkey: string, tags: string[][]): NostrEvent => ({ id: key('9'), pubkey, kind: 10002, created_at: 1, tags, content: '', sig: '' });

interface Fake {
  readonly network: ScrollNetwork;
  readonly asked: { relays: string[]; filters: NostrFilter[] }[];
  readonly added: NostrEvent[];
  readonly loaded: { kind: number; pubkey: string }[];
}

function fake(answer: (relays: string[]) => Observable<NostrEvent> = () => of(), held: { events?: NostrEvent[]; lists?: NostrEvent[] } = {}, extra: Partial<ScrollNetwork> = {}): Fake {
  const asked: Fake['asked'] = [];
  const added: NostrEvent[] = [];
  const loaded: Fake['loaded'] = [];
  const network: ScrollNetwork = {
    pool: {
      request: ((relays: string[], filters: NostrFilter[]) => {
        asked.push({ relays, filters });
        return answer(relays);
      }) as unknown as ScrollNetwork['pool']['request'],
    },
    store: {
      add: (event) => void added.push(event),
      getReplaceable: (kind, pubkey) => held.lists?.find((list) => list.kind === kind && list.pubkey === pubkey),
      getEvent: (id) => held.events?.find((event) => event.id === id),
    },
    loadReplaceable: async (pointer) => void loaded.push(pointer),
    ...extra,
  };
  return { network, asked, added, loaded };
}

const request = (filter: NostrFilter, relays: string[] = []): ScrollRequest => ({ sub: 1, step: 1, filter, relays });

describe('builtInStoreScroll', () => {
  test('is the store wasm, with its params and hash', () => {
    const scroll = builtInStoreScroll();
    expect(scroll).toMatchObject({ id: 'built-in:store', name: 'kernl store', builtIn: true, sha256: BUILT_IN_STORE_SHA256, relays: [], createdAt: 0 });
    expect(scroll.params.map((param) => param.name)).toEqual(['limit', 'publishers']);
    expect([...scroll.bytes.slice(0, 4)]).toEqual([0, 0x61, 0x73, 0x6d]);
    expect(scroll.size).toBe(scroll.bytes.length);
  });
});

describe('createScrollRequester', () => {
  test('sends a request that names relays only there, and keeps what it gets', async () => {
    const event = scrollEvent(key('1'), 1);
    const { network, asked, added, loaded } = fake(() => of(event));
    const base = vi.fn(() => ['wss://base.com']);
    const events = await lastValueFrom(createScrollRequester(network, base)(request({ kinds: [1], authors: [key('a')] }, ['wss://named.com'])).pipe(toArray()));
    expect(events).toEqual([event]);
    expect(asked).toEqual([{ relays: ['wss://named.com'], filters: [{ kinds: [1], authors: [key('a')] }] }]);
    expect(added).toEqual([event]);
    expect(base).not.toHaveBeenCalled();
    expect(loaded).toEqual([]);
  });

  test('adds the authors’ write relays and the tagged keys’ read relays to the base', async () => {
    const lists = [
      relayList(key('a'), [['r', 'wss://write.com', 'write'], ['r', 'wss://read-a.com', 'read'], ['r', 'wss://both.com']]),
      relayList(key('b'), [['r', 'wss://inbox.com', 'read'], ['r', 'wss://out-b.com', 'write']]),
    ];
    const { network, asked, loaded } = fake(() => of(), { lists });
    await lastValueFrom(createScrollRequester(network, () => ['wss://base.com/', 'wss://both.com/'])(request({ kinds: [1], authors: [key('a'), key('d')], '#p': [key('b')] })), { defaultValue: undefined });
    expect(loaded).toEqual([{ kind: 10002, pubkey: key('a') }, { kind: 10002, pubkey: key('d') }, { kind: 10002, pubkey: key('b') }]);
    expect(asked[0]?.relays).toEqual(['wss://base.com/', 'wss://both.com/', 'wss://write.com/', 'wss://inbox.com/']);
  });

  test('reads the read relays of `#P` keys as it does `#p`', async () => {
    const lists = [relayList(key('c'), [['r', 'wss://upper.com', 'read']])];
    const { network, asked } = fake(() => of(), { lists });
    await lastValueFrom(createScrollRequester(network, () => ['wss://base.com/'])(request({ kinds: [1], '#P': [key('c')] })), { defaultValue: undefined });
    expect(asked[0]?.relays).toEqual(['wss://base.com/', 'wss://upper.com/']);
  });

  test('goes ahead with the base relays when relay lists do not arrive in time', async () => {
    const { network, asked } = fake(() => of());
    const slow = { ...network, loadReplaceable: () => new Promise<void>(() => undefined), outboxLookupMs: 5 };
    await lastValueFrom(createScrollRequester(slow, () => ['wss://base.com/'])(request({ kinds: [1], authors: [key('a')] })), { defaultValue: undefined });
    expect(asked[0]?.relays).toEqual(['wss://base.com/']);
  });

  test('looks up at most 20 authors', async () => {
    const authors = Array.from({ length: 25 }, (_, index) => index.toString(16).padStart(64, '0'));
    const { network, loaded } = fake();
    await lastValueFrom(createScrollRequester(network, () => ['wss://base.com'])(request({ authors })), { defaultValue: undefined });
    expect(loaded).toHaveLength(20);
  });

  test('asks no relay when there are none, and reads the cache first', async () => {
    const cachedEvent = scrollEvent(key('2'), 2);
    const cache = vi.fn(async () => [cachedEvent]);
    const { network, asked } = fake(() => of(), {}, { cache });
    const events = await lastValueFrom(createScrollRequester(network, () => [])(request({ kinds: [1] })).pipe(toArray()));
    expect(events).toEqual([cachedEvent]);
    expect(cache).toHaveBeenCalledWith([{ kinds: [1] }]);
    expect(asked).toEqual([]);
  });

  test('a cache that fails and a relay that errors give nothing', async () => {
    const { network } = fake(() => throwError(() => new Error('down')), {}, { cache: () => Promise.reject(new Error('broken')) });
    const events = await lastValueFrom(createScrollRequester(network, () => ['wss://base.com'])(request({ kinds: [1] })).pipe(toArray()));
    expect(events).toEqual([]);
  });

  test('stops asking a relay that never finishes after timeoutMs', async () => {
    const { network } = fake(() => NEVER, {}, { timeoutMs: 5 });
    const events = await lastValueFrom(createScrollRequester(network, () => ['wss://slow.com'])(request({ kinds: [1] }, ['wss://slow.com'])).pipe(toArray()));
    expect(events).toEqual([]);
  });
});

describe('browseScrolls', () => {
  test('lists the built-in first, then newest first, once each, skipping what is not a scroll', async () => {
    const older = scrollEvent(key('1'), 1);
    const newer = scrollEvent(key('2'), 5);
    addSeenRelay(newer, 'wss://seen.com');
    const broken = scrollEvent(key('3'), 9, { content: btoa('nope') });
    const { network, asked } = fake(() => of(older, newer, older, broken));
    const lists = await lastValueFrom(browseScrolls(network, ['wss://scrolls.com']).pipe(toArray()));
    expect(lists[0]?.map((scroll) => scroll.id)).toEqual(['built-in:store']);
    const last = lists.at(-1) ?? [];
    expect(last.map((scroll) => scroll.id)).toEqual(['built-in:store', key('2'), key('1')]);
    expect(last[1]?.relays).toEqual(['wss://seen.com']);
    expect(last[2]?.relays).toEqual([]);
    expect(asked).toEqual([{ relays: ['wss://scrolls.com'], filters: [{ kinds: [SCROLL_KIND], limit: 200 }] }]);
  });
});

describe('scrollPointer', () => {
  test('reads a hex id, lower-cased', () => {
    expect(scrollPointer(`  ${'A'.repeat(64)} `)).toEqual({ id: key('a') });
  });

  test('reads a nevent with relays and author, with or without nostr:', () => {
    const nevent = neventEncode({ id: key('1'), relays: ['wss://hint.com'], author: key('c') });
    expect(scrollPointer(nevent)).toEqual({ id: key('1'), relays: ['wss://hint.com'], author: key('c') });
    expect(scrollPointer(`nostr:${nevent}`)).toEqual({ id: key('1'), relays: ['wss://hint.com'], author: key('c') });
  });

  test('reads a note and a nevent without hints', () => {
    expect(scrollPointer(noteEncode(key('1')))).toEqual({ id: key('1'), relays: [] });
    expect(scrollPointer(neventEncode({ id: key('2') }))).toEqual({ id: key('2'), relays: [] });
  });

  test('is undefined for anything else', () => {
    expect(scrollPointer('garbage')).toBeUndefined();
    expect(scrollPointer(npubEncode(key('c')))).toBeUndefined();
  });
});

describe('resolveScroll', () => {
  const lookup = { relays: ['wss://scrolls.com'], outbox: true };

  test('reads a scroll the store holds without asking a relay', async () => {
    const held = scrollEvent(key('1'), 1);
    const { network, asked } = fake(() => of(), { events: [held] });
    expect((await resolveScroll(network, { id: key('1'), relays: ['wss://hint.com'] }, lookup)).relays).toEqual(['wss://hint.com']);
    expect((await resolveScroll(network, { id: key('1') }, lookup)).relays).toEqual([]);
    addSeenRelay(held, 'wss://seen.com');
    expect((await resolveScroll(network, { id: key('1') }, lookup)).relays).toEqual(['wss://seen.com']);
    expect(asked).toEqual([]);
  });

  test('asks the scroll relays, the hints and the author’s outbox, never the cache', async () => {
    const found = scrollEvent(key('1'), 1);
    const cache = vi.fn(async () => []);
    const lists = [relayList(key('c'), [['r', 'wss://out.com', 'write']])];
    const { network, asked, loaded } = fake(() => of(found), { lists }, { cache });
    const scroll = await resolveScroll(network, { id: key('1'), relays: ['wss://hint.com'], author: key('c') }, lookup);
    expect(scroll.relays).toEqual(['wss://scrolls.com', 'wss://hint.com', 'wss://out.com/']);
    expect(asked).toEqual([{ relays: ['wss://scrolls.com', 'wss://hint.com', 'wss://out.com/'], filters: [{ ids: [key('1')], limit: 1 }] }]);
    expect(loaded).toEqual([{ kind: 10002, pubkey: key('c') }]);
    expect(cache).not.toHaveBeenCalled();
  });

  test('leaves the outbox out when the switch is off or the author unknown', async () => {
    const found = scrollEvent(key('1'), 1);
    addSeenRelay(found, 'wss://seen.com');
    const { network, asked, loaded } = fake(() => of(found));
    expect((await resolveScroll(network, { id: key('1'), author: key('c') }, { ...lookup, outbox: false })).relays).toEqual(['wss://seen.com']);
    await resolveScroll(network, { id: key('1') }, lookup);
    expect(loaded).toEqual([]);
    expect(asked.map((call) => call.relays)).toEqual([['wss://scrolls.com'], ['wss://scrolls.com']]);
  });

  test('rejects unavailable:scroll-not-found when no relay has it', async () => {
    const { network } = fake();
    await expect(resolveScroll(network, { id: key('1') }, lookup)).rejects.toThrow('unavailable:scroll-not-found');
  });

  test('rejects an event that is not a scroll', async () => {
    const { network } = fake(() => of(scrollEvent(key('1'), 1, { kind: 1 })));
    await expect(resolveScroll(network, { id: key('1') }, lookup)).rejects.toThrow('invalid:scroll-kind');
  });
});
