import { lastValueFrom, type Observable, of, toArray } from 'rxjs';
import { describe, expect, test, vi } from 'vitest';
import type { NostrEvent, NostrFilter } from '@napplet/core';
import type { KernelContext, RelayTier } from '@kernlize/kernel';
import { SCROLL_KIND } from '../scrolls/event.js';
import { DEFAULT_SCROLL_RELAYS } from '../scrolls/settings.js';
import type { ScrollEngine, ScrollsApi } from '../scrolls/types.js';
import { scrollsModule, type ScrollsModuleOptions } from './scrolls.js';

const WASM = btoa(String.fromCharCode(0, 0x61, 0x73, 0x6d, 1, 0, 0, 0));
const TIERS: Record<RelayTier, readonly string[]> = { discovery: ['wss://discovery.com'], apps: ['wss://apps.com'], outbox: ['wss://outbox.com'], super: ['wss://super.com'] };
const scrollEvent: NostrEvent = { id: 'e'.repeat(64), pubkey: 'c'.repeat(64), kind: SCROLL_KIND, created_at: 5, tags: [['name', 'Mine']], content: WASM, sig: '' };

interface Setup {
  readonly api: ScrollsApi;
  readonly asked: { relays: string[]; filters: NostrFilter[] }[];
  readonly apis: Record<string, unknown>;
}

function setup(options?: ScrollsModuleOptions, answer: (filters: NostrFilter[]) => Observable<NostrEvent> = () => of(), held: NostrEvent[] = []): Setup {
  const items = new Map<string, string>();
  const asked: Setup['asked'] = [];
  const apis: Record<string, unknown> = {};
  const context = {
    storage: { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value), removeItem: (key: string) => void items.delete(key) },
    pool: {
      request: (relays: string[], filters: NostrFilter[]) => {
        asked.push({ relays, filters });
        return answer(filters);
      },
    },
    eventStore: { add: () => undefined, getReplaceable: () => undefined, getEvent: (id: string) => held.find((event) => event.id === id) },
    loadReplaceable: async () => undefined,
    find: (id: string) => apis[id],
    tiers: { get: () => TIERS },
  } as unknown as KernelContext;
  const module = options ? scrollsModule(options) : scrollsModule();
  const api = module.setup(context).api as ScrollsApi;
  return { api, asked, apis };
}

describe('scrollsModule', () => {
  test('is the scrolls module, with the built-in, settings and slots', () => {
    const { api } = setup();
    expect(scrollsModule().id).toBe('scrolls');
    expect(api.builtIn().id).toBe('built-in:store');
    expect(api.settings.get().relays).toEqual(DEFAULT_SCROLL_RELAYS);
    expect(api.slots.get('store')).toEqual({ kind: 'built-in' });
  });

  test('browses the scroll relays, with what the cache module holds', async () => {
    const { api, asked, apis } = setup(undefined, () => of(scrollEvent));
    const withoutCache = await lastValueFrom(api.browse());
    expect(withoutCache.map((scroll) => scroll.id)).toEqual(['built-in:store', scrollEvent.id]);
    expect(asked[0]?.relays).toEqual([...DEFAULT_SCROLL_RELAYS]);
    const cached = { ...scrollEvent, id: 'f'.repeat(64) };
    apis.cache = { cacheRequest: vi.fn(async () => [cached]) };
    api.settings.remove('wss://nos.lol');
    const withCache = await lastValueFrom(api.browse());
    expect(withCache.map((scroll) => scroll.id)).toEqual(['built-in:store', scrollEvent.id, cached.id]);
    expect(asked[1]?.relays).toEqual(['wss://relay.napplet.soy', 'wss://relay.primal.net']);
  });

  test('resolves a scroll address, and refuses what is not one', async () => {
    const { api, asked } = setup(undefined, () => of(scrollEvent));
    await expect(api.resolve('follows')).rejects.toThrow('invalid:scroll-address');
    expect((await api.resolve(scrollEvent.id)).name).toBe('Mine');
    expect(asked[0]?.filters).toEqual([{ ids: [scrollEvent.id], limit: 1 }]);
  });

  test('finds the scroll a slot points at: the built-in, or the pinned event', async () => {
    const { api } = setup(undefined, () => of(), [scrollEvent]);
    expect((await api.scrollFor('store')).builtIn).toBe(true);
    api.slots.use('store', await api.resolve(scrollEvent.id));
    expect(await api.scrollFor('store')).toMatchObject({ id: scrollEvent.id, builtIn: false });
  });

  test('runs a scroll on this thread, asking the kernel’s tier for its kinds', async () => {
    const { api, asked } = setup();
    const run = await lastValueFrom(api.run(api.builtIn(), { limit: 5 }));
    expect(run.state).toBe('done');
    expect(asked.map((call) => call.relays)).toEqual([['wss://apps.com'], ['wss://super.com', 'wss://outbox.com']]);
    expect(asked[0]?.filters).toEqual([{ kinds: [35129, 15129], limit: 5 }]);
  });

  test('runs with the caller’s relays and limits, or as a dry run', async () => {
    const { api, asked } = setup({ limits: { relaysPerRequest: 1 } });
    await lastValueFrom(api.run(api.builtIn(), {}, { baseRelays: () => ['wss://mine.com'], limits: { runMs: 10_000 } }));
    expect(asked.map((call) => call.relays)).toEqual([['wss://mine.com'], ['wss://mine.com']]);
    const dry = await lastValueFrom(api.run(api.builtIn(), {}, { dryRun: true }));
    expect(dry.requests).toHaveLength(2);
    expect(asked).toHaveLength(2);
  });

  test('runs on the engine it was given', async () => {
    const posted: unknown[] = [];
    let listener: Parameters<ScrollEngine['onMessage']>[0] = () => {};
    const engine: ScrollEngine = { canInterrupt: true, post: (message) => void posted.push(message), onMessage: (next) => void (listener = next), terminate: vi.fn() };
    const { api } = setup({ engine: () => engine });
    const runs = lastValueFrom(api.run(api.builtIn(), {}).pipe(toArray()));
    listener({ type: 'done' });
    expect((await runs).at(-1)?.state).toBe('done');
    expect(posted).toMatchObject([{ type: 'start', limits: { relaysPerRequest: 8 } }]);
  });
});
