import { EventStore } from 'applesauce-core';
import type { NappletMessage, NostrEvent, NostrFilter } from '@napplet/core';
import type { ApprovalSignal, ServiceHandler, ServiceRuntimeContext } from '@kehto/runtime';
import { createKernlServices, createRelayTiers, OUTBOX_RELAY_LOOKUP_MS } from '@kernlize/kernel';
import { Given, Then, When } from 'quickpickle';
import { filter as filterMessages } from 'rxjs';
import { expect } from 'vitest';
import { allowAllSigning, author, createFakePool, MemoryStorage, signEvent, type CoreWorld, type FakePool } from './world.js';

const SHELL_RELAY = 'wss://nos.lol';
const WINDOW = 'tree-window';
const PROBLEM = 'problem';
/** Slack over the shell's own budget for steps that are about order, not about a clock. */
const SLACK_MS = 1_000;

interface Fixture {
  readonly pool: FakePool;
  readonly service: ServiceHandler;
  readonly sent: NappletMessage[];
  /** The relays each Outbox subscription was planned onto, in order. */
  readonly planned: string[][];
  readonly author: string;
  readonly treeEvent: NostrEvent;
  readonly filter: NostrFilter;
  /** When the applet subscribed, and when the first relay was asked; both are what "before" means here. */
  started: number;
  plannedAt?: number;
}

const worlds = new WeakMap<CoreWorld, Fixture>();

function fixture(world: CoreWorld): Fixture {
  const existing = worlds.get(world);
  if (!existing) throw new Error('no Outbox planning fixture for this scenario');
  return existing;
}

/** One spelling per relay: the plan keeps the tier's spelling, a NIP-65 list arrives normalized. */
const spelling = (relay: string) => relay.replace(/\/$/, '');
const received = (f: Fixture) => f.sent.flatMap((message) => message.type === 'outbox.event' && 'result' in message ? [message.result.event] : []);

/** The shell's Outbox service over a fake relay pool, with the real identity providers behind it. */
async function plan(world: CoreWorld, options: { lateList?: number; relayList?: string } = {}): Promise<void> {
  const storage = new MemoryStorage();
  const pool = createFakePool();
  pool.requestDelayMs = options.lateList ?? 0;
  const authorPubkey = await author.getPublicKey();
  const coordinate = `31971:${authorPubkey}:${PROBLEM}`;
  const filter: NostrFilter = { kinds: [31971], '#A': [coordinate] };
  const treeEvent = await signEvent({ kind: 31971, tags: [['A', coordinate], ['d', PROBLEM]] });
  const relayList = options.relayList === undefined
    ? []
    : [await author.signEvent({ kind: 10002, tags: [['r', options.relayList]], content: '', created_at: 1_700_000_000 })];
  pool.events = [...relayList, treeEvent];
  const planned: string[][] = [];
  const req = pool.req.bind(pool);
  pool.req = (relays, filters) => {
    planned.push([...(relays as string[])]);
    return req(relays, filters).pipe(filterMessages((message) => message.type !== 'EVENT' || message.event.kind === treeEvent.kind));
  };
  const sent: NappletMessage[] = [];
  const service = createKernlServices({
    pool,
    tiers: createRelayTiers(storage, { super: [SHELL_RELAY] }),
    eventStore: new EventStore(),
    cacheOutboxReads: true,
    auth: { getSigner: () => null, getUserPubkey: () => null },
    consent: allowAllSigning,
    host: { storage, outboxCacheStorage: storage, notify() {}, openLink() {} },
    shortcuts: { isFocused: () => true },
    resolveIdentity: () => ({ dTag: 'test-tree', aggregateHash: 'artifact' }),
  }).registry.outbox as ServiceHandler;
  service.onRegistered?.({
    authorizeOperation: async (_window, _operation, _requirements, execute) => ({ status: 'executed', value: await execute(new AbortController().signal as ApprovalSignal) }),
  } as ServiceRuntimeContext);
  worlds.set(world, { pool, service, sent, planned, author: authorPubkey, treeEvent, filter, started: Date.now() });
}

/** Wait for something the shell reaches asynchronously, bounded so a hang fails the step rather than the run. */
async function settleUntil(condition: () => boolean): Promise<void> {
  const deadline = Date.now() + OUTBOX_RELAY_LOOKUP_MS + SLACK_MS;
  while (!condition() && Date.now() < deadline) await new Promise<void>((resolve) => setTimeout(resolve, 10));
}

Given('an author whose relay list answers after {int} seconds', async (world: CoreWorld, seconds: number) => {
  await plan(world, { lateList: seconds * 1_000, relayList: 'wss://author.example.com' });
});

Given('an author whose relay list names {string}', async (world: CoreWorld, relay: string) => {
  await plan(world, { relayList: relay });
});

Given('an author with no relay list', async (world: CoreWorld) => {
  await plan(world);
});

When("the applet subscribes to that author's tree", async (world: CoreWorld) => {
  const f = fixture(world);
  f.started = Date.now();
  f.service.handleMessage(WINDOW, {
    type: 'outbox.subscribe',
    subId: 'live',
    filters: [f.filter],
    options: { authors: [f.author], timeoutMs: 8_000 },
  } as NappletMessage, (response) => f.sent.push(response));
  await settleUntil(() => f.planned.length > 0);
  f.plannedAt = Date.now();
});

Then('the read is planned onto {string} before the list arrives', (world: CoreWorld, relay: string) => {
  const f = fixture(world);
  expect(f.planned.map((relays) => relays.map(spelling))).toEqual([[spelling(relay)]]);
  // The list answers after requestDelayMs; the read must not have waited for it.
  expect((f.plannedAt ?? Infinity) - f.started).toBeLessThan(f.pool.requestDelayMs);
});

Then('the read is planned onto {string}', (world: CoreWorld, relay: string) => {
  expect(fixture(world).planned.map((relays) => relays.map(spelling))).toEqual([[spelling(relay)]]);
});

Then('the applet receives the tree event', async (world: CoreWorld) => {
  const f = fixture(world);
  await settleUntil(() => received(f).length > 0);
  expect(received(f).map((event) => event.id)).toEqual([f.treeEvent.id]);
});
