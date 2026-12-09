import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import type { OutboxCacheBacking } from '@kernlize/kernel';
import { After, Given, Then, When } from 'quickpickle';
import { expect, vi } from 'vitest';
import { createIndexedDbOutboxCache } from '../../../../apps/web/src/shell/outbox-indexeddb.js';
import { signEvent, type CoreWorld } from './world.js';

const OBSERVER = 'first-user';
const FIRST = 'wss://nos.lol';
const SECOND = 'wss://relay.routstr.com';
type Event = Awaited<ReturnType<typeof signEvent>>;

interface BrowserFixture {
  factory: IDBFactory;
  first: OutboxCacheBacking;
  second: OutboxCacheBacking;
  oldest: Event;
  next?: Event;
  newest?: Event;
}

const browserWorlds = new WeakMap<CoreWorld, BrowserFixture>();
const browser = (world: CoreWorld): BrowserFixture => browserWorlds.get(world)!;

After((world: CoreWorld) => {
  const s = browserWorlds.get(world);
  if (!s) return;
  s.first.close();
  s.second.close();
  vi.unstubAllGlobals();
});

async function replayFrom(cache: OutboxCacheBacking): Promise<string[]> {
  const seen: string[] = [];
  await cache.visit(({ event, relays }) => {
    expect(relays).toEqual([FIRST]);
    seen.push(event.id);
    return true;
  });
  return seen;
}

async function browserFixture(world: CoreWorld, budget?: number): Promise<BrowserFixture> {
  vi.stubGlobal('IDBKeyRange', IDBKeyRange);
  const factory = new IDBFactory();
  const first = createIndexedDbOutboxCache(factory, 'first-tab', budget);
  const second = createIndexedDbOutboxCache(factory, 'second-tab', budget);
  const oldest = await signEvent({ kind: 31971, created_at: 1, content: '🟠'.repeat(100) });
  const s = { factory, first, second, oldest };
  browserWorlds.set(world, s);
  return s;
}

Given('a browser Outbox cache has a public tree observation from weeks ago', async (world: CoreWorld) => {
  const s = await browserFixture(world);
  await s.first.observe(s.oldest, FIRST, OBSERVER);
});

When('the same tab reopens its Outbox cache', (world: CoreWorld) => {
  const s = browser(world);
  s.first.close();
  s.first = createIndexedDbOutboxCache(s.factory, 'first-tab');
});

Then('the old tree event still replays on its observed relay', async (world: CoreWorld) => {
  const s = browser(world);
  expect(await replayFrom(s.first)).toEqual([s.oldest.id]);
});

Then('another tab cannot replay the observation', async (world: CoreWorld) => {
  const s = browser(world);
  expect(await replayFrom(s.second)).toEqual([]);
});

Given('two tabs have filled their shared Outbox byte budget with multibyte events', async (world: CoreWorld) => {
  const s = await browserFixture(world, 2_000);
  s.next = await signEvent({ kind: 31971, created_at: 3, content: '🟠'.repeat(100) });
  await s.first.observe(s.oldest, FIRST, OBSERVER);
  await s.second.observe(s.next, FIRST, OBSERVER);
  expect(await replayFrom(s.first)).toEqual([s.oldest.id]);
  expect(await replayFrom(s.second)).toEqual([s.next.id]);
});

When('the first tab observes its old event again and the second tab observes one more event', async (world: CoreWorld) => {
  const s = browser(world);
  s.newest = await signEvent({ kind: 31971, created_at: 2, content: '🟠'.repeat(100) });
  await s.first.observe(s.oldest, FIRST, OBSERVER);
  expect(await replayFrom(s.second)).toEqual([s.next!.id]);
  await s.second.observe(s.newest, FIRST, OBSERVER);
});

Then('only the least recently observed event is evicted from the shared byte budget', async (world: CoreWorld) => {
  const s = browser(world);
  expect(await replayFrom(s.first)).toEqual([s.oldest.id]);
  expect(await replayFrom(s.second)).toEqual([s.newest!.id]);
});

Given('the browser Outbox cache observed an oversized record and one event from two relays', async (world: CoreWorld) => {
  const s = await browserFixture(world, 1_000);
  const oversized = await signEvent({ kind: 31971, content: '🟠'.repeat(300) });
  await s.first.observe(oversized, FIRST, OBSERVER);
  await s.first.observe(s.oldest, FIRST, OBSERVER);
  await s.first.observe(s.oldest, SECOND, OBSERVER);
});

Then('only the eligible event remains in the cache with both observed relay hints', async (world: CoreWorld) => {
  const s = browser(world);
  const seen = new Map<string, readonly string[]>();
  await s.first.visit(({ event, relays }) => {
    seen.set(event.id, relays);
    return true;
  });
  expect(seen).toEqual(new Map([[s.oldest.id, [FIRST, SECOND]]]));
});

Then('browser schema changes release the cache connection', async (world: CoreWorld) => {
  const s = browser(world);
  await new Promise<void>((resolve, reject) => {
    const upgrade = s.factory.open('kernl-outbox-events', 3);
    upgrade.onerror = () => reject(upgrade.error);
    upgrade.onsuccess = () => {
      upgrade.result.close();
      resolve();
    };
  });
  await expect(s.first.visit(() => false)).rejects.toMatchObject({ name: 'InvalidStateError' });
  s.first.close();
  await expect(s.first.visit(() => false)).rejects.toThrow('unavailable:outbox-cache-closed');
});

Given("the same browser tab observed an event on different relays for two identities", async (world: CoreWorld) => {
  const s = await browserFixture(world);
  await s.first.observe(s.oldest, FIRST, OBSERVER);
  await s.first.observe(s.oldest, SECOND, 'other-user');
});

Then('the browser keeps a separate relay list for each identity', async (world: CoreWorld) => {
  const seen = new Map<string | undefined, readonly string[]>();
  await browser(world).first.visit(({ identity, relays }) => {
    seen.set(identity, relays);
    return true;
  });
  expect(seen).toEqual(new Map([[OBSERVER, [FIRST]], ['other-user', [SECOND]]]));
});

Given('the old browser Outbox cache has an observation without an identity', async (world: CoreWorld) => {
  const s = await browserFixture(world);
  await new Promise<void>((resolve, reject) => {
    const request = s.factory.open('kernl-outbox-events', 1);
    request.onupgradeneeded = () => {
      const rows = request.result.createObjectStore('events', { keyPath: ['tab', 'event.id'] });
      rows.add({ tab: 'first-tab', event: s.oldest, relays: [FIRST] });
      request.result.createObjectStore('state');
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      request.result.close();
      resolve();
    };
  });
});

Then('the unscoped observation is not available', async (world: CoreWorld) => {
  const s = browser(world);
  await s.first.observe(s.oldest, FIRST);
  expect(await replayFrom(s.first)).toEqual([]);
});
