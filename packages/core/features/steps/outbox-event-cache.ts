import { EventStore } from 'applesauce-core';
import { normalizeRelayUrl } from 'applesauce-core/helpers';
import { RelayGroup, type RelayReqMessage } from 'applesauce-relay';
import { BehaviorSubject, merge, Observable, Subject } from 'rxjs';
import type { ApprovalSignal, RelayEventResult, ServiceHandler, ServiceRuntimeContext } from '@kehto/runtime';
import type { NappletMessage, NostrFilter } from '@napplet/core';
import { createAskChannel, createKernlServices, createRelayTiers, type OutboxCacheBacking } from '@kernlize/kernel';
import { Given, Then, When } from 'quickpickle';
import { expect } from 'vitest';
import { allowAllSigning, createFakePool, MemoryStorage, signEvent, type CoreWorld, type ReqMessage } from './world.js';

const OBSERVER = 'first-user';
const FIRST = 'wss://nos.lol';
const SECOND = 'wss://relay.routstr.com';
const WINDOW = 'tree-window';
const ROOT = 'tree';
const TREE: NostrFilter = { kinds: [31971], '#A': [ROOT] };
type Event = Awaited<ReturnType<typeof signEvent>>;
function state(storage = new MemoryStorage(), outboxCache?: OutboxCacheBacking, observer: string | null = OBSERVER, fallback: string[] = []) {
  const mode = { observable: false };
  const connect = (url: string, value?: object) => ({ url, authentications$: value && { value },
    req: (filters: NostrFilter[]) => pool.req([url.replace(/\/$/, '')], filters as never) as Observable<RelayReqMessage> });
  const relays = new Map([FIRST, SECOND].map((relay) => [normalizeRelayUrl(relay), connect(normalizeRelayUrl(relay), {})]));
  const pool = Object.assign(createFakePool(), { relays, group(urls: string[]) {
    if (mode.observable) return new RelayGroup(new Subject());
    return { relays: urls.flatMap((url) => relays.get(normalizeRelayUrl(url)) ?? []) };
  } });
  const sent: NappletMessage[] = [];
  const timeline: string[] = [];
  let onSend: ((response: NappletMessage) => void) | undefined;
  let authorize: () => Promise<boolean> = async () => true;
  let artifact: string | undefined = 'first-artifact';
  const identity = new BehaviorSubject(observer);
  const req = pool.req.bind(pool);
  pool.req = (...args) => {
    timeline.push(...(args[0] as string[]));
    return req(...args);
  };
  const service = createKernlServices({
    pool,
    tiers: createRelayTiers(storage, { super: fallback }),
    eventStore: new EventStore(),
    cacheOutboxReads: true,
    auth: { getSigner: () => null, getUserPubkey: () => identity.value },
    identityChanges$: identity,
    consent: allowAllSigning,
    host: { storage, outboxCacheStorage: storage, ...(outboxCache ? { outboxCache } : {}), notify() {}, openLink() {} },
    asks: createAskChannel({ host: {} }),
    appletOf: () => undefined,
    shortcuts: { isFocused: () => true },
    resolveIdentity: () => artifact ? { dTag: 'test-tree', aggregateHash: artifact } : null,
  }).registry.outbox as ServiceHandler;
  service.onRegistered?.({
    authorizeOperation: async (_window, _operation, _requirements, execute) => (await authorize())
      ? { status: 'executed', value: await execute(new AbortController().signal as ApprovalSignal) }
      : { status: 'denied' },
  } as ServiceRuntimeContext);
  return {
    service, pool, sent, timeline, storage, connect, mode,
    onSendWith(next: typeof onSend) { onSend = next; },
    authorizeWith(fn: typeof authorize) { authorize = fn; },
    swapArtifact() { artifact = 'other-artifact'; },
    swapIdentity() { identity.next('other-user'); },
    send(message: NappletMessage) {
      service.handleMessage(WINDOW, message, (response) => {
        timeline.push(response.type);
        sent.push(response);
        onSend?.(response);
      });
    },
  };
}

interface Fixture {
  current: ReturnType<typeof state>;
  event: Event;
  relays: string[];
  filter: NostrFilter;
  pushed?: Subject<ReqMessage>;
  held?: Subject<void>;
}

const worlds = new WeakMap<CoreWorld, Fixture>();
const fixture = (world: CoreWorld): Fixture => worlds.get(world)!;
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 10));
const relayList = (relays: string) => relays.split(',').map((url) => url.trim());
const results = (s: Fixture): RelayEventResult[] => s.current.sent.flatMap((m) => m.type === 'outbox.event' && 'result' in m ? [m.result as RelayEventResult] : []);

function subscribe(s: Fixture, options: { filters?: NostrFilter; relays?: string[]; authors?: string[]; subId?: string } = {}): void {
  const { filters = s.filter, relays = s.relays, authors, subId = 'live' } = options;
  s.current.send({ type: 'outbox.subscribe', subId, filters, options: { relays, authors } } as NappletMessage);
}

function clear(s: Fixture): void {
  s.current.send({ type: 'outbox.close', subId: 'live' } as NappletMessage);
  s.current.sent.length = 0;
  s.current.timeline.length = 0;
  s.current.pool.events = [];
}

async function observe(world: CoreWorld, observation: Pick<Fixture, 'event' | 'relays' | 'filter'>, observer: string | null = OBSERVER, authenticated = false): Promise<void> {
  const current = state(new MemoryStorage(), undefined, observer);
  const s = { current, ...observation };
  if (authenticated) current.pool.relays.set(normalizeRelayUrl(FIRST), current.connect(normalizeRelayUrl(FIRST), { [OBSERVER]: {} }));
  worlds.set(world, s);
  current.pool.events = [s.event];
  subscribe(s);
  await settle();
  current.service.onUnregistered?.();
  s.current = state(current.storage, undefined, observer);
}

Given('a previously observed Outbox tree event on {string}', async (world: CoreWorld, relay: string) => {
  const event = await signEvent({ kind: 31971, tags: [['A', ROOT], ['d', 'problem']] });
  await observe(world, { event, relays: [relay], filter: TREE });
});

When('its applet subscribes to the tree on {string}', async (world: CoreWorld, relays: string) => {
  const s = fixture(world);
  subscribe(s, { relays: relayList(relays) });
  await settle();
});

Then('the cached tree event is sent before opening the two approved relays', (world: CoreWorld) => {
  const s = fixture(world);
  expect(s.current.timeline).toEqual(['outbox.event', FIRST, SECOND]);
  expect(results(s).map(({ event, sidecar }) => ({ id: event.id, hints: sidecar?.relayHints }))).toEqual([{ id: s.event.id, hints: [FIRST] }]);
});

Then('a live copy from the same relay does not repeat the event', async (world: CoreWorld) => {
  const s = fixture(world);
  clear(s);
  s.current.pool.events = [s.event];
  subscribe(s);
  await settle();
  expect(results(s)).toHaveLength(1);
});

Then('a live copy from another approved relay adds its observed hint', async (world: CoreWorld) => {
  const s = fixture(world);
  clear(s);
  s.current.pool.extra = [{ type: 'EVENT', from: SECOND, id: 'sub', event: s.event }];
  // The fake emits extra messages to each connection, so scope the extra emission to the actual relay.
  const req = s.current.pool.req.bind(s.current.pool);
  s.current.pool.req = (...args) => {
    s.current.pool.extra = (args[0] as string[]).includes(SECOND) ? [{ type: 'EVENT', from: SECOND, id: 'sub', event: s.event }] : [];
    return req(...args);
  };
  subscribe(s, { relays: [FIRST, SECOND] });
  await settle();
  expect(results(s).map((result) => result.sidecar?.relayHints)).toEqual([[FIRST], [FIRST, SECOND]]);
});

When(/^an Outbox read changes its (.+)$/u, async (world: CoreWorld, boundary: string) => {
  const s = fixture(world);
  if (boundary === 'relay plan') s.relays = [SECOND];
  if (boundary === 'filter author') s.filter = { ...TREE, authors: ['f'.repeat(64)] };
  if (boundary === 'filter tag') s.filter = { ...TREE, '#A': ['a different tree'] };
  if (boundary === 'firewall answer') s.current.authorizeWith(async () => false);
  if (boundary === 'subscription close' || boundary === 'window teardown' || boundary === 'permission revocation' || boundary === 'capability revocation') {
    const approval = Promise.withResolvers<boolean>();
    s.current.authorizeWith(() => approval.promise);
    subscribe(s);
    await settle();
    if (boundary === 'subscription close') clear(s);
    if (boundary === 'window teardown') s.current.service.onWindowDestroyed?.(WINDOW);
    if (boundary === 'capability revocation') {
      s.current.service.onCapabilityRevoked?.(WINDOW, 'outbox:write');
      s.current.service.onCapabilityRevoked?.(WINDOW, 'outbox:read');
      s.current.service.onCapabilityRevoked?.(WINDOW, null);
    }
    if (boundary === 'permission revocation') s.current.service.onPermissionRevoked?.(WINDOW);
    approval.resolve(true);
  } else if (boundary === 'routed author') subscribe(s, { authors: ['f'.repeat(64)] });
  else subscribe(s);
  await settle();
  if (['firewall answer', 'subscription close', 'window teardown', 'permission revocation', 'capability revocation'].includes(boundary)) expect(s.current.timeline.filter((entry) => entry.startsWith('wss:'))).toEqual([]);
});

Then('no cached Outbox event is sent', (world: CoreWorld) => {
  expect(results(fixture(world))).toEqual([]);
});

Given('{string} holds back the end of its stored events', (world: CoreWorld, relay: string) => {
  const s = fixture(world);
  const req = s.current.pool.req.bind(s.current.pool);
  s.held = new Subject<void>();
  const release = s.held;
  s.current.pool.req = (...args) => new Observable<ReqMessage>((observer) => {
    const upstream = (req(...args) as Observable<ReqMessage>).subscribe((message) => {
      if (message.type === 'EOSE' && message.from === relay) release.subscribe(() => observer.next(message));
      else observer.next(message);
    });
    return () => upstream.unsubscribe();
  }) as ReturnType<typeof req>;
});

When('the held relay ends its stored events', async (world: CoreWorld) => {
  fixture(world).held?.next();
  await settle();
});

Then('the applet has had no answer to its query', (world: CoreWorld) => {
  expect(fixture(world).current.sent).toEqual([]);
});

When('its applet queries the tree on {string}', async (world: CoreWorld, relays: string) => {
  const s = fixture(world);
  s.current.send({ type: 'outbox.query', id: 'query', filters: s.filter, options: { relays: relayList(relays), timeoutMs: 80 } } as NappletMessage);
  await settle();
});

Then('the one-shot query answers only after the approved relays, with the cached event and its observed hint', async (world: CoreWorld) => {
  const s = fixture(world);
  await expect.poll(() => s.current.sent).toEqual([{ type: 'outbox.query.result', id: 'query', events: [{ event: JSON.parse(JSON.stringify(s.event)), sidecar: { relayHints: [FIRST] } }] }]);
  expect(s.current.timeline).toEqual([FIRST, SECOND, 'outbox.query.result']);
});

When("its applet explicitly subscribes to the author's deletion", async (world: CoreWorld) => {
  const s = fixture(world);
  const deletion = await signEvent({ kind: 5, tags: [['a', `31971:${s.event.pubkey}:problem`]], created_at: s.event.created_at + 1 });
  s.current.pool.events = [deletion];
  subscribe(s, { filters: { kinds: [5], '#a': [`31971:${s.event.pubkey}:problem`] } });
  await settle();
  expect(results(s).map(({ event }) => event.id)).toEqual([deletion.id]);
  s.current.service.onUnregistered?.();
  s.current = state(s.current.storage);
});

Given(/^an Outbox relay sent (.+)$/u, async (world: CoreWorld, eventType: string) => {
  const relay = eventType === "a private relay's tree event" ? 'wss://private.example' : FIRST;
  const kinds: Record<string, number> = {
    'a draft on a public relay': 31234,
    'a gift wrap on a public relay': 1059,
    'a private group message on a public relay': 9,
    'a note from a relay once authenticated': 1,
  };
  const kind = kinds[eventType] ?? 31971;
  const event = await signEvent({ kind, tags: [['A', eventType === 'a nonmatching public event' ? 'another-tree' : ROOT]] });
  const candidate = eventType === 'an invalid signature' ? { ...event, sig: '00'.repeat(64) } : event;
  await observe(world, { event: candidate, relays: [relay], filter: { ...TREE, kinds: [kind] } }, OBSERVER, eventType === 'a note from a relay once authenticated');
});

When('its applet subscribes to the same Outbox filters and relay again', async (world: CoreWorld) => {
  subscribe(fixture(world));
  await settle();
});

When('its applet queries the two relays with the cached event and a new tree event online', async (world: CoreWorld) => {
  const s = fixture(world);
  s.current.pool.events = [s.event, await signEvent({ kind: 31971, tags: [['A', ROOT], ['d', 'new-problem']] })];
  s.current.send({ type: 'outbox.query', id: 'query', filters: s.filter, options: { relays: [FIRST, SECOND], timeoutMs: 30 } } as NappletMessage);
});

Then("the query returns both events once and keeps the cached event's observed hint", async (world: CoreWorld) => {
  const s = fixture(world);
  const [cached, fresh] = s.current.pool.events;
  await expect.poll(() => s.current.sent).toEqual([{ type: 'outbox.query.result', id: 'query', events: [{ event: cached, sidecar: { relayHints: [FIRST] } }, { event: fresh, sidecar: { relayHints: [FIRST, SECOND] } }] }]);
  // The one-shot router has only plan-wide hints, so it cannot create an observation for the new event.
  clear(s);
  subscribe(s, { relays: [FIRST, SECOND] });
  await settle();
  expect(results(s).map(({ event }) => event.id)).toEqual([s.event.id]);
});

Given('Outbox storage cannot be read or written', async (world: CoreWorld) => {
  const storage = new MemoryStorage();
  const current = state(storage);
  const unavailable = () => { throw new Error('storage unavailable'); };
  storage.getItem = unavailable;
  storage.setItem = unavailable;
  const event = await signEvent({ kind: 31971, tags: [['A', ROOT]] });
  worlds.set(world, { current, event, relays: [FIRST], filter: TREE });
});

When('its applet subscribes with a matching event on a public relay', async (world: CoreWorld) => {
  const s = fixture(world);
  s.current.pool.events = [s.event];
  subscribe(s);
  await settle();
});

Then('live Outbox still sends the event', (world: CoreWorld) => {
  const s = fixture(world);
  expect(s.current.timeline).toEqual([FIRST, 'outbox.event']);
  expect(results(s).map(({ event }) => event.id)).toEqual([s.event.id]);
  s.current.service.onUnregistered?.();
});

When(/^its applet queries with a (filter limit|limit) of one and a newer event online$/u, async (world: CoreWorld, source: string) => {
  const s = fixture(world);
  s.current.pool.events = [await signEvent({ kind: 31971, tags: [['A', ROOT], ['d', 'new']], created_at: s.event.created_at + 1 })];
  s.current.send({ type: 'outbox.query', id: 'query', filters: source === 'filter limit' ? { ...s.filter, limit: 1 } : s.filter, options: { relays: s.relays, timeoutMs: 30, ...(source === 'limit' ? { limit: 1 } : {}) } } as NappletMessage);
});

Then('only the newer event is returned at the query deadline', async (world: CoreWorld) => {
  const s = fixture(world);
  await expect.poll(() => s.current.sent).toEqual([{ type: 'outbox.query.result', id: 'query', events: [{ event: s.current.pool.events[0], sidecar: { relayHints: [FIRST] } }] }]);
});

When('the applet opens two live reads and closes the first', async (world: CoreWorld) => {
  const s = fixture(world);
  const req = s.current.pool.req.bind(s.current.pool);
  const pushed = new Subject<ReqMessage>();
  s.pushed = pushed;
  s.current.pool.req = (...args) => merge(req(...args), pushed) as ReturnType<typeof req>;
  subscribe(s);
  subscribe(s, { subId: 'second' });
  await settle();
  clear(s);
});

Then('only the second read receives another live event', async (world: CoreWorld) => {
  const s = fixture(world);
  const event = await signEvent({ kind: 31971, tags: [['A', ROOT], ['d', 'another-event']] });
  s.pushed!.next({ type: 'EVENT', from: FIRST, id: 'relay-sub', event });
  await settle();
  expect(s.current.sent).toEqual([{ type: 'outbox.event', subId: 'second', result: { event, sidecar: { relayHints: [FIRST] } } }]);
  s.current.service.onUnregistered?.();
});

When('the applet closes its subscription while receiving the cached event', async (world: CoreWorld) => {
  const s = fixture(world);
  s.current.onSendWith((response) => {
    if (response.type === 'outbox.event') s.current.send({ type: 'outbox.close', subId: 'live' } as NappletMessage);
  });
  subscribe(s);
  await settle();
});

Then('the cached event is delivered but no relay is opened', (world: CoreWorld) => {
  expect(fixture(world).current.timeline).toEqual(['outbox.event', 'outbox.closed']);
});

When('the first subscription is approved and a second subscription is denied', async (world: CoreWorld) => {
  const s = fixture(world);
  subscribe(s);
  await settle();
  s.current.authorizeWith(async () => false);
  subscribe(s, { subId: 'denied' });
  await settle();
});

Then('the cache is sent only to the approved subscription', (world: CoreWorld) => {
  const s = fixture(world);
  expect(s.current.timeline).toEqual(['outbox.event', FIRST, 'outbox.closed']);
  expect(results(s).map(({ event }) => event.id)).toEqual([s.event.id]);
});

When('its applet queries with a limit of one and another event at the same time', async (world: CoreWorld) => {
  const s = fixture(world);
  s.current.pool.events = [await signEvent({ kind: 31971, tags: [['A', ROOT], ['d', 'new']], created_at: s.event.created_at })];
  s.current.send({ type: 'outbox.query', id: 'query', filters: s.filter, options: { relays: s.relays, timeoutMs: 30, limit: 1 } } as NappletMessage);
});

Then('the lower event id is returned at the query deadline', async (world: CoreWorld) => {
  const s = fixture(world);
  const winner = [s.event.id, s.current.pool.events[0]!.id].sort()[0];
  await expect.poll(() => s.current.sent).toMatchObject([{ type: 'outbox.query.result', id: 'query', events: [{ event: { id: winner } }] }]);
});

When('its applet looks up the event by id', (world: CoreWorld) => {
  const s = fixture(world);
  s.current.pool.events = [s.event];
  s.current.send({ type: 'outbox.getEvent', id: 'by-id', eventId: s.event.id, options: { relays: s.relays, timeoutMs: 25 } } as NappletMessage);
});

Then('that id lookup contacts the relay normally', async (world: CoreWorld) => {
  const s = fixture(world);
  await expect.poll(() => s.current.sent).toMatchObject([{ type: 'outbox.getEvent.result', id: 'by-id', result: { event: { id: s.event.id } } }]);
  expect(s.current.timeline).toEqual([FIRST, 'outbox.getEvent.result']);
});

When(/^a different applet subscribes (after the shell changes|without changing) identity$/u, async (world: CoreWorld, transition: string) => {
  const s = fixture(world);
  s.current.swapArtifact();
  if (transition === 'after the shell changes') s.current.swapIdentity();
  subscribe(s);
  await settle();
});

Given('a signed public note received while signed out', async (world: CoreWorld) => {
  const event = await signEvent({ kind: 1 });
  await observe(world, { event, relays: [FIRST], filter: { kinds: [1] } }, null);
});

When('its applet subscribes after signing in', async (world: CoreWorld) => {
  const s = fixture(world);
  s.current.swapIdentity();
  subscribe(s);
  await settle();
});

Given('a live Outbox subscription filtered by the relay returned a signed note', async (world: CoreWorld) => {
  const event = await signEvent({ kind: 1, content: 'search match' });
  const filter = { kinds: [1], search: 'match' } as NostrFilter;
  await observe(world, { event, relays: [FIRST], filter });
});

When('its applet subscribes to notes on {string}', async (world: CoreWorld, relay: string) => {
  const s = fixture(world);
  clear(s);
  subscribe(s, { filters: { kinds: [1] }, relays: [relay] });
  await settle();
});

Then('the cached note is sent with its observed relay hint', (world: CoreWorld) => {
  const s = fixture(world);
  expect(s.current.timeline).toEqual(['outbox.event', FIRST]);
  expect(results(s)).toMatchObject([{ event: { id: s.event.id }, sidecar: { relayHints: [FIRST] } }]);
});

Given('a one-shot Outbox query returned a signed profile', async (world: CoreWorld) => {
  const event = await signEvent({ kind: 0, content: '{"name":"Live profile"}' });
  const current = state();
  const s = { current, event, relays: [FIRST], filter: { kinds: [0] } };
  worlds.set(world, s);
  current.pool.events = [event];
  current.send({ type: 'outbox.query', id: 'initial', filters: s.filter, options: { relays: s.relays } } as NappletMessage);
  await expect.poll(() => current.sent).toMatchObject([{ type: 'outbox.query.result', id: 'initial', events: [{ event: { id: event.id } }] }]);
  clear(s);
});

Then('it receives the cached tree event before its relay opens', (world: CoreWorld) => {
  const s = fixture(world);
  expect(s.current.timeline).toEqual(['outbox.event', FIRST]);
  expect(results(s).map(({ event }) => event.id)).toEqual([s.event.id]);
});

Then('the deletion is delivered live but not cached and the tree event still replays', async (world: CoreWorld) => {
  const s = fixture(world);
  subscribe(s, { filters: { kinds: [5] } });
  await settle();
  expect(results(s)).toEqual([]);
  subscribe(s);
  await settle();
  expect(results(s).map(({ event }) => event.id)).toEqual([s.event.id]);
});

When('its applet queries with independently limited filters and an overall limit', async (world: CoreWorld) => {
  const s = fixture(world);
  const fresh = await signEvent({ kind: 31971, tags: [['A', ROOT]], created_at: s.event.created_at + 1 });
  const comment = await signEvent({ kind: 1111, tags: [], created_at: s.event.created_at - 1 });
  s.current.pool.events = [comment, fresh];
  const filters = [{ ...s.filter, limit: 1 }, { kinds: [1111], limit: 1 }];
  s.current.send({ type: 'outbox.query', id: 'query', filters, options: { relays: s.relays, timeoutMs: 30, limit: 2 } } as NappletMessage);
});

Then('the query returns the newest match from each limited filter', async (world: CoreWorld) => {
  const s = fixture(world);
  const ids = s.current.pool.events.map(({ id }) => id).reverse();
  await expect.poll(() => s.current.sent).toMatchObject([{ type: 'outbox.query.result', events: ids.map((id) => ({ event: { id } })) }]);
});

const pendingReplay = new WeakMap<CoreWorld, () => void>();

Given('an approved Outbox subscription is waiting for browser cache replay', async (world: CoreWorld) => {
  const event = await signEvent({ kind: 31971, tags: [['A', ROOT]] });
  let begin!: () => void;
  const started = new Promise<void>((resolve) => { begin = resolve; });
  const backing: OutboxCacheBacking = {
    visit: (visit) => new Promise<void>((resolve) => {
      pendingReplay.set(world, () => {
        visit({ event, relays: [FIRST], identity: OBSERVER });
        resolve();
      });
      begin();
    }),
    async observe() {},
    close() {},
  };
  const s = { current: state(new MemoryStorage(), backing), event, relays: [FIRST], filter: TREE };
  worlds.set(world, s);
  subscribe(s);
  await started;
});

When('the applet closes the subscription before the cache read finishes', async (world: CoreWorld) => {
  clear(fixture(world));
  pendingReplay.get(world)!();
  await settle();
});

When('the identity changes before the cache read finishes', async (world: CoreWorld) => {
  fixture(world).current.swapIdentity();
  pendingReplay.get(world)!();
  await settle();
  expect(fixture(world).current.sent).toEqual([{ type: 'outbox.closed', subId: 'live', reason: 'policy denied' }]);
});

Then('no relay subscription opens after the cache read finishes', (world: CoreWorld) => {
  expect(fixture(world).current.timeline.filter((entry) => entry.startsWith('wss:'))).toEqual([]);
});

When('its browser cache read does not finish in time', async (world: CoreWorld) => {
  await expect.poll(() => fixture(world).current.timeline).toContain(FIRST);
  pendingReplay.get(world)!();
  await settle();
});

Then('the live Outbox relay opens without cached events', (world: CoreWorld) => {
  const s = fixture(world);
  expect(s.current.timeline).toEqual([FIRST]);
  expect(results(s)).toEqual([]);
});

Given('invalid and out-of-plan records sit beside a signed browser Outbox observation', async (world: CoreWorld) => {
  const event = await signEvent({ kind: 31971, tags: [['A', ROOT]] });
  const draft = await signEvent({ kind: 31234, tags: [['A', ROOT]] });
  const unsigned = { ...event, content: 'changed' };
  const otherIdentity = await signEvent({ kind: 31971, tags: [['A', ROOT]], content: 'other identity' });
  const unscoped = await signEvent({ kind: 31971, tags: [['A', ROOT]], content: 'no identity' });
  const outOfPlan = await signEvent({ kind: 31971, tags: [['A', ROOT]], content: 'different relay' });
  const records = [
    { event: draft, relays: [FIRST], identity: OBSERVER },
    { event: unsigned, relays: [FIRST], identity: OBSERVER },
    { event: outOfPlan, relays: [SECOND, 'wss://private.example'], identity: OBSERVER },
    { event, relays: [FIRST, SECOND, FIRST], identity: OBSERVER },
    { event: otherIdentity, relays: [FIRST], identity: 'other-user' },
    { event: unscoped, relays: [FIRST] },
  ];
  const backing: OutboxCacheBacking = {
    async visit(visit) { records.every(visit); },
    async observe() {},
    close() {},
  };
  worlds.set(world, { current: state(new MemoryStorage(), backing), event, relays: [FIRST], filter: TREE });
});

Then('only the signed observation replays with its approved source hint', (world: CoreWorld) => {
  const s = fixture(world);
  expect(s.current.timeline).toEqual(['outbox.event', FIRST]);
  expect(results(s).map(({ event, sidecar }) => ({ id: event.id, hints: sidecar?.relayHints }))).toEqual([{ id: s.event.id, hints: [FIRST] }]);
});

Given(/^an open Outbox subscription with (.+)$/u, async (world: CoreWorld, connection: string) => {
  const legacy = connection === 'a legacy router';
  const current = state(undefined, undefined, undefined, legacy ? [FIRST] : []);
  const event = await signEvent({ kind: 1, content: 'live public note' });
  const url = normalizeRelayUrl(FIRST);
  const s = { current, event, filter: { kinds: [1] }, relays: [FIRST], pushed: new Subject<ReqMessage>() };
  worlds.set(world, s);
  const replaced = connection === 'an authenticated connection replaced in the pool';
  if (replaced || connection === 'a connection without authentication telemetry') current.pool.relays.set(url, current.connect(url, replaced ? { [OBSERVER]: {} } : undefined));
  if (legacy) current.service.onRegistered?.({} as ServiceRuntimeContext);
  current.mode.observable = connection === 'an observable-backed relay group';
  const req = current.pool.req.bind(current.pool);
  current.pool.req = (...args) => merge(req(...args), s.pushed) as ReturnType<typeof req>;
  if (legacy) current.send({ type: 'outbox.subscribe', subId: 'live', filters: s.filter } as NappletMessage);
  else subscribe(s);
  await expect.poll(() => s.pushed.observed).toBe(true);
  expect(current.pool.calls.filter(({ method }) => method === 'req')).toHaveLength(1);
  if (replaced) current.pool.relays.set(url, current.connect(url, {}));
});

When('its subscribed connection sends a public note', async (world: CoreWorld) => {
  const s = fixture(world);
  s.pushed!.next({ type: 'EVENT', from: normalizeRelayUrl(FIRST), id: 'live', event: s.event });
  await expect.poll(() => results(s).map(({ event }) => event.id)).toEqual([s.event.id]);
});

Then('the live note arrives but is not replayed by a later read', async (world: CoreWorld) => {
  const s = fixture(world);
  clear(s);
  subscribe(s);
  await settle();
  expect(results(s)).toEqual([]);
  s.current.service.onUnregistered?.();
});

When('the identity changes after the live relay opens', (world: CoreWorld) => {
  fixture(world).current.swapIdentity();
});

Then('the live relay is released and the subscription closes exactly once', async (world: CoreWorld) => {
  const s = fixture(world);
  expect(s.pushed?.observed).toBe(false);
  s.pushed!.next({ type: 'EVENT', from: FIRST, id: 'live', event: s.event });
  await settle();
  expect(s.current.sent).toEqual([{ type: 'outbox.closed', subId: 'live', reason: 'policy denied' }]);
  s.current.service.onUnregistered?.();
});

Given("a public note delivered on a mixed subscription matches no single filter's local bounds", async (world: CoreWorld) => {
  const current = state();
  const event = await signEvent({ kind: 1, content: 'match', tags: [['t', 'other']] });
  const s = { current, event, filter: { kinds: [1] }, relays: [FIRST] };
  worlds.set(world, s);
  current.pool.events = [event];
  const filters = [
    { kinds: [1], '#t': ['wanted'], search: 'match' },
    { kinds: [1], '#t': ['other'], authors: ['f'.repeat(64)] },
  ];
  current.send({ type: 'outbox.subscribe', subId: 'live', filters, options: { relays: [FIRST] } } as NappletMessage);
  await expect.poll(() => results(s).map(({ event }) => event.id)).toEqual([event.id]);
});
