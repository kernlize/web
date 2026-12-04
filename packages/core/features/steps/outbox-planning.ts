import { EventStore } from 'applesauce-core';
import type { NappletMessage, NostrEvent, NostrFilter } from '@napplet/core';
import type { ApprovalSignal, RelayEventResult, ServiceHandler, ServiceRuntimeContext } from '@kehto/runtime';
import { createAskChannel, createKernlServices, createRelayTiers, type IdentityProviders, type KernlServiceDeps, type RelayPermissions } from '@kernlize/kernel';
import { After, Given, Then, When } from 'quickpickle';
import { expect, vi } from 'vitest';
import { allowAllSigning, author, createFakePool, MemoryStorage, signEvent, type CoreWorld, type FakePool } from './world.js';

const SHELL_RELAY = 'wss://nos.lol';
const WINDOW = 'tree-window';

export function plannedOutbox(deps: Pick<KernlServiceDeps, 'pool' | 'tiers' | 'identity' | 'outboxRelayLookupMs'>): ServiceHandler {
  const storage = new MemoryStorage();
  const service = createKernlServices({
    ...deps,
    eventStore: new EventStore(),
    auth: { getSigner: () => null, getUserPubkey: () => null },
    consent: allowAllSigning,
    host: { storage, notify() {}, openLink() {} },
    asks: createAskChannel({ host: {} }),
    appletOf: () => undefined,
    shortcuts: { isFocused: () => true },
    resolveIdentity: () => ({ dTag: 'test-tree', aggregateHash: 'artifact' }),
  }).registry.outbox as ServiceHandler;
  service.onRegistered?.({
    authorizeOperation: async (_window, _operation, _requirements, execute) => ({ status: 'executed', value: await execute(new AbortController().signal as ApprovalSignal) }),
  } as ServiceRuntimeContext);
  return service;
}

export function subscribeToTree(service: ServiceHandler, event: NostrEvent, authors: string[], send: (response: NappletMessage) => void): void {
  const coordinate = event.tags.find(([name]) => name === 'A')?.[1] ?? '';
  const filter: NostrFilter = { kinds: [event.kind], '#A': [coordinate] };
  service.handleMessage(WINDOW, { type: 'outbox.subscribe', subId: 'live', filters: [filter], options: { authors } } as NappletMessage, send);
}

export function treeEvents(messages: readonly NappletMessage[]): NostrEvent[] {
  return messages.flatMap((message) => message.type === 'outbox.event' && 'result' in message ? [(message.result as RelayEventResult).event] : []);
}

interface Fixture {
  readonly pool: FakePool;
  readonly service: ServiceHandler;
  readonly sent: NappletMessage[];
  readonly authors: string[];
  readonly tree: NostrEvent;
  release?: () => void;
}

const worlds = new WeakMap<CoreWorld, Fixture>();
const fixture = (world: CoreWorld) => worlds.get(world)!;
const spelling = (relay: string) => relay.replace(/\/$/, '');
const plannedRelays = (f: Fixture) => f.pool.calls.filter((call) => call.method === 'req').flatMap((call) => call.relays.map(spelling));
const permissions = (url: string) => ({ [url]: { read: true, write: true } });

async function plan(world: CoreWorld, getRelays: IdentityProviders['getRelays'], otherAuthors: string[] = []): Promise<Fixture> {
  const pool = createFakePool();
  const pubkey = await author.getPublicKey();
  const tree = await signEvent({ kind: 31971, tags: [['A', `31971:${pubkey}:problem`], ['d', 'problem']] });
  pool.events = [tree];
  const service = plannedOutbox({
    pool,
    tiers: createRelayTiers(new MemoryStorage(), { super: [SHELL_RELAY], discovery: [], apps: [], outbox: [] }),
    identity: { getRelays },
    outboxRelayLookupMs: 20,
  });
  const current = { pool, service, sent: [], authors: [pubkey, ...otherAuthors], tree };
  worlds.set(world, current);
  return current;
}

After((world: CoreWorld) => {
  const current = worlds.get(world);
  current?.release?.();
  current?.service.onUnregistered?.();
});

Given('an author whose relay list has not answered yet', async (world: CoreWorld) => {
  const { promise, resolve } = Promise.withResolvers<RelayPermissions>();
  const current = await plan(world, () => promise);
  current.release = () => resolve(permissions('wss://late.example.com'));
});

Given('an author whose relay list names {string}', async (world: CoreWorld, relay: string) => {
  await plan(world, async () => permissions(relay));
});

Given('an author with no relay list', async (world: CoreWorld) => {
  await plan(world, async () => ({}));
});

Given('two authors, one whose relay-list lookup rejects and one whose list names {string}', async (world: CoreWorld, relay: string) => {
  const second = 'a'.repeat(64);
  await plan(world, async (pubkey) => {
    if (pubkey === second) return permissions(relay);
    throw new Error('lookup rejected');
  }, [second]);
});

When(/^the applet subscribes to (?:that author's tree|both authors' trees)$/, async (world: CoreWorld) => {
  const current = fixture(world);
  subscribeToTree(current.service, current.tree, current.authors, (message) => current.sent.push(message));
  await vi.waitFor(() => expect(plannedRelays(current).length).toBeGreaterThan(0), { interval: 5, timeout: 1_000 });
});

Then('the read is planned onto {string} before the list arrives', (world: CoreWorld, relay: string) => {
  const current = fixture(world);
  expect(plannedRelays(current)).toEqual([spelling(relay)]);
  current.release?.();
});

Then('the read is planned onto {string}', (world: CoreWorld, relay: string) => {
  expect(plannedRelays(fixture(world))).toEqual([spelling(relay)]);
});

Then('the read is planned across {string}', (world: CoreWorld, relays: string) => {
  expect(plannedRelays(fixture(world)).sort()).toEqual(relays.split(',').map(spelling).sort());
});

Then('the applet receives the tree event', async (world: CoreWorld) => {
  const current = fixture(world);
  await vi.waitFor(() => expect(new Set(treeEvents(current.sent).map((event) => event.id))).toEqual(new Set([current.tree.id])), { interval: 5, timeout: 1_000 });
});
