import { readFileSync } from 'node:fs';
import { firstValueFrom, NEVER, type Observable, of } from 'rxjs';
import { describe, expect, test, vi } from 'vitest';
import { finalizeEvent, generateSecretKey } from 'applesauce-core/helpers';
import type { NostrEvent, NostrFilter } from '@napplet/core';
import type { KernelContext, RelayTier } from '@kernlize/kernel';
import type { CatalogListing } from '../catalog/scroll-listing.js';
import type { AppletCatalog } from '../catalog/types.js';
import { parseScroll } from '../scrolls/event.js';
import { builtInStoreScroll } from '../scrolls/lookup.js';
import type { ScrollsApi } from '../scrolls/types.js';
import { catalogModule } from './catalog.js';
import { scrollsModule } from './scrolls.js';

const TIERS: Record<RelayTier, readonly string[]> = { discovery: [], apps: ['wss://apps.com'], outbox: [], super: ['wss://super.com'] };
const key = generateSecretKey();
const sign = (kind: number, tags: string[][], content = '', createdAt = 1_700_000_000): NostrEvent => finalizeEvent({ kind, tags, content, created_at: createdAt }, key) as NostrEvent;
const manifest = (dTag: string, createdAt = 1_700_000_000): NostrEvent => sign(35129, [['d', dTag], ['x', 'ab'.repeat(32)], ['title', dTag], ['R', 'relay']], 'An applet.', createdAt);

const writingBytes = readFileSync(new URL('../../../../scrolls/dist/writing.wasm', import.meta.url));
const writingEvent = sign(1227, [['name', 'Writing'], ['description', 'Applets tagged writing.'], ['param', 'limit', 'how many applets to ask for', 'number', '']], writingBytes.toString('base64'));

type Answer = (filters: NostrFilter[]) => Observable<NostrEvent>;

interface Setup {
  readonly catalog: AppletCatalog;
  readonly scrolls?: ScrollsApi;
  readonly asked: NostrFilter[][];
  readonly apis: Record<string, unknown>;
}

function setup(withScrolls: boolean, answer: Answer = () => of(), me?: string): Setup {
  const items = new Map<string, string>();
  const asked: NostrFilter[][] = [];
  const apis: Record<string, unknown> = {};
  const context = {
    storage: { getItem: (name: string) => items.get(name) ?? null, setItem: (name: string, value: string) => void items.set(name, value), removeItem: (name: string) => void items.delete(name) },
    pool: {
      request: (_relays: string[], filters: NostrFilter[]) => {
        asked.push(filters);
        return answer(filters);
      },
    },
    eventStore: { add: () => undefined, getReplaceable: () => undefined, getEvent: (id: string) => (id === writingEvent.id ? writingEvent : undefined) },
    loadReplaceable: async () => undefined,
    find: (id: string) => apis[id],
    tiers: { get: () => TIERS },
    identity: { pubkey: () => me },
  } as unknown as KernelContext;
  if (withScrolls) apis.scrolls = scrollsModule().setup(context).api;
  const catalog = catalogModule().setup(context).api as AppletCatalog;
  return { catalog, scrolls: apis.scrolls as ScrollsApi | undefined, asked, apis };
}

const applets: Answer = (filters) => (filters[0]?.kinds?.includes(35129) ? of(manifest('chat'), sign(1, [], 'a note')) : of());

function follow(listings: Observable<CatalogListing>): CatalogListing[] {
  const seen: CatalogListing[] = [];
  listings.subscribe((listing) => void seen.push(listing));
  return seen;
}

describe('the catalogue with the scrolls module', () => {
  test('lists what the built-in store scroll displays, counting what is not an applet', async () => {
    const { catalog, asked } = setup(true, applets, 'c'.repeat(64));
    const seen = follow(catalog.listing({ emitMs: 0, publishers: ['d'.repeat(64)] }));
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe('done'));
    const last = seen.at(-1) as CatalogListing;
    expect(last.scroll).toMatchObject({ id: 'built-in:store', builtIn: true });
    expect(last.entries.map((entry) => entry.title)).toEqual(['chat']);
    expect(last).toMatchObject({ ignored: 1, received: 2 });
    expect(asked[0]).toEqual([{ kinds: [35129, 15129], limit: 500, authors: ['d'.repeat(64)] }]);
  });

  test('follows the store slot to the scroll the person picked', async () => {
    const { catalog, scrolls, asked } = setup(true, applets);
    const seen = follow(catalog.listing());
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe('done'));
    scrolls?.slots.use('store', parseScroll(writingEvent));
    await vi.waitFor(() => expect(seen.at(-1)).toMatchObject({ state: 'done', scroll: { name: 'Writing', builtIn: false } }));
    expect(seen.at(-1)?.entries.map((entry) => entry.title)).toEqual(['chat']);
    expect(asked.at(-2)).toEqual([{ kinds: [35129, 15129], '#t': ['writing'], limit: 500 }]);
  });

  test('ends the listing failed when the slot’s scroll cannot be found', async () => {
    const { catalog, scrolls } = setup(true);
    scrolls?.slots.use('store', { ...parseScroll(writingEvent), id: 'f'.repeat(64) });
    const seen = follow(catalog.listing({ emitMs: 0 }));
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe('failed'));
    const scroll = { id: 'f'.repeat(64), name: 'Writing', builtIn: false, pubkey: writingEvent.pubkey, size: 0, sha256: '' };
    expect(seen.at(-1)).toEqual({ entries: [], scroll, state: 'failed', reason: 'unavailable:scroll-not-found', requests: [], received: 0, ignored: 0 });
  });

  test('a failed lookup with the built-in in the slot names the built-in', async () => {
    const { catalog, apis } = setup(false);
    const builtIn = { kind: 'built-in' } as const;
    apis.scrolls = { builtIn: builtInStoreScroll, slots: { get: () => builtIn, changes: () => of(builtIn) }, scrollFor: () => Promise.reject(new Error('unavailable:scroll-gone')) } as unknown as ScrollsApi;
    const seen = follow(catalog.listing());
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe('failed'));
    expect(seen[0]).toMatchObject({ state: 'running', scroll: { name: 'kernl store', builtIn: true } });
    expect(seen.at(-1)?.scroll).toMatchObject({ name: 'kernl store', builtIn: true });
    expect(seen.at(-1)?.reason).toBe('unavailable:scroll-gone');
  });

  test('streams and loads entries only', async () => {
    const { catalog } = setup(true, applets);
    expect((await catalog.load({ emitMs: 0 })).map((entry) => entry.title)).toEqual(['chat']);
    expect((await catalog.load()).map((entry) => entry.title)).toEqual(['chat']);
    const first = await firstValueFrom(catalog.stream({ emitMs: 0 }));
    expect(first.map((entry) => entry.title)).toEqual(['chat']);
  });

  test('a stream with nothing yet says so after settleMs', async () => {
    const { catalog } = setup(true, () => NEVER);
    expect(await firstValueFrom(catalog.stream({ settleMs: 5, emitMs: 0 }))).toEqual([]);
    expect(await firstValueFrom(setup(true, () => NEVER).catalog.stream())).toEqual([]);
  }, 10_000);

  test('a stream whose scroll ends with nothing lists nothing at once', async () => {
    const { catalog } = setup(true);
    expect(await catalog.load({ settleMs: 60_000, emitMs: 0 })).toEqual([]);
  });
});

describe('the catalogue without the scrolls module', () => {
  test('lists the store’s relays directly, running then done', async () => {
    const { catalog } = setup(false, applets);
    const seen = follow(catalog.listing({ emitMs: 0 }));
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe('done'));
    expect(seen.map((listing) => listing.state)).toEqual(['running', 'done']);
    expect(seen.at(-1)).toMatchObject({ requests: [], received: 1, ignored: 0 });
    expect(seen.at(-1)?.entries.map((entry) => entry.title)).toEqual(['chat']);
  });

  test('a direct listing with nothing ends done and empty', async () => {
    const { catalog, apis } = setup(false);
    apis.cache = { cacheRequest: async () => [] };
    const seen = follow(catalog.listing());
    await vi.waitFor(() => expect(seen.at(-1)?.state).toBe('done'), { timeout: 5000 });
    expect(seen.at(-1)?.entries).toEqual([]);
  });

  test('streams and loads from the relays and the cache', async () => {
    const cached = manifest('notes', 1_700_000_100);
    const { catalog, apis } = setup(false, applets);
    expect((await catalog.load({ emitMs: 0 })).map((entry) => entry.title)).toEqual(['chat']);
    apis.cache = { cacheRequest: async () => [cached] };
    expect((await catalog.load({ emitMs: 0 })).map((entry) => entry.title)).toEqual(['notes', 'chat']);
    expect((await firstValueFrom(catalog.stream())).length).toBeGreaterThan(0);
  });
});
