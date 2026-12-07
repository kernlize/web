import { EMPTY, firstValueFrom, lastValueFrom, NEVER, of, throwError, type Observable } from 'rxjs';
import { describe, expect, test, vi } from 'vitest';
import { finalizeEvent, generateSecretKey } from 'applesauce-core/helpers';
import type { NostrEvent, NostrFilter } from '@napplet/core';
import type { ApplesaucePool, KernelContext, RelayTier, RelayTiers } from '@kernlize/kernel';
import type { AppletStacks } from '../stacks/fetch.js';
import { STACK_FIND_TIMEOUT_MS, STACK_LIMIT, findStack, loadStacks, streamStacks } from '../stacks/fetch.js';
import { STACK_KIND, newestStacks, toAppletStack } from '../stacks/stack.js';
import { stacksModule } from './stacks.js';

const key = generateSecretKey();
const sign = (kind: number, tags: string[][], createdAt = 1_700_000_000): NostrEvent => finalizeEvent({ kind, tags, content: '', created_at: createdAt }, key) as NostrEvent;
const stack = (d: string, tags: string[][], createdAt = 1_700_000_000): NostrEvent => sign(STACK_KIND, [['d', d], ...tags], createdAt);

const PUBLISHER = sign(1, [], 0).pubkey;
const OTHER = 'd'.repeat(64);
const NAMED = `35129:${OTHER}:chat`;
const ROOT = `15129:${OTHER}:`;
const member = (ref: string, hint?: string): string[] => (hint === undefined ? ['a', ref] : ['a', ref, hint]);

const TIERS: Record<RelayTier, readonly string[]> = { discovery: ['wss://discovery.test'], apps: ['wss://apps.test'], outbox: ['wss://outbox.test'], super: ['wss://super.test'] };
const NOWHERE: Record<RelayTier, readonly string[]> = { discovery: [], apps: [], outbox: [], super: [] };

type Answer = (filters: NostrFilter[]) => Observable<NostrEvent>;

function tiers(map: Record<RelayTier, readonly string[]> = TIERS): RelayTiers {
  return { get: () => map } as unknown as RelayTiers;
}

function poolOf(answer: Answer, asked: { relays: string[]; filters: NostrFilter[] }[] = []): ApplesaucePool {
  return {
    request: (relays: string[], filters: NostrFilter[]) => {
      asked.push({ relays, filters });
      return answer(filters);
    },
  } as unknown as ApplesaucePool;
}

interface Setup {
  readonly api: AppletStacks;
  readonly asked: { relays: string[]; filters: NostrFilter[] }[];
  readonly stored: NostrEvent[];
  readonly apis: Record<string, unknown>;
}

function setup(answer: Answer = () => of(), map: Record<RelayTier, readonly string[]> = TIERS): Setup {
  const asked: Setup['asked'] = [];
  const stored: NostrEvent[] = [];
  const apis: Record<string, unknown> = {};
  const context = {
    pool: poolOf(answer, asked),
    eventStore: { add: (event: NostrEvent) => void stored.push(event) },
    find: (id: string) => apis[id],
    tiers: { get: () => map },
  } as unknown as KernelContext;
  const api = stacksModule().setup(context).api as AppletStacks;
  return { api, asked, stored, apis };
}

const stackOf = (event: NostrEvent) => {
  const read = toAppletStack(event);
  if (!read) throw new Error('the test event is not a stack');
  return read;
};

describe('toAppletStack', () => {
  test('reads a signed set, its title, its description and its publisher', () => {
    const event = stack('mesh', [['title', '  Rocket Stack  '], ['description', '  Seven applets  '], member(NAMED)]);
    const read = stackOf(event);
    expect(read).toMatchObject({ id: `${PUBLISHER}:mesh`, identifier: 'mesh', title: 'Rocket Stack', description: 'Seven applets', publisher: PUBLISHER, publishedAt: 1_700_000_000 });
    expect(Object.isFrozen(read)).toBe(true);
  });

  test('takes the name tag when the title is missing or blank, and the d when neither says anything', () => {
    expect(stackOf(sign(STACK_KIND, [['d', 'mesh'], ['name', ' By name '], ['description', '   ']])).title).toBe('By name');
    expect(stackOf(sign(STACK_KIND, [['d', 'mesh'], ['name', '   ']])).title).toBe('mesh');
    expect(stackOf(sign(STACK_KIND, [['d', 'plain']])).title).toBe('plain');
    expect(stackOf(sign(STACK_KIND, [['d', 'mesh'], ['name', 'By name']])).description).toBe('');
  });

  test('ignores anything that is not a signed set with a d', () => {
    const good = stack('mesh', []);
    const tampered: NostrEvent = { id: good.id, pubkey: good.pubkey, kind: good.kind, created_at: good.created_at, tags: good.tags, content: 'tampered', sig: good.sig };
    expect(toAppletStack(sign(35129, [['d', 'mesh']]))).toBeUndefined();
    expect(toAppletStack(tampered)).toBeUndefined();
    expect(toAppletStack(sign(STACK_KIND, [['title', 'No id']]))).toBeUndefined();
    expect(toAppletStack(sign(STACK_KIND, [['d', '']]))).toBeUndefined();
  });

  test('reads a tags as members, and nothing else', () => {
    const event = stack('mesh', [
      member(NAMED),
      member(NAMED),
      member(ROOT),
      ['a', `30023:${OTHER}:post`],
      ['a'],
      ['a', '35129::lonely'],
      ['a', '35129:nothex:nope'],
      member(`35129:${OTHER}:a:b`),
      member(`35129:${OTHER}:hinted`, 'wss://hint.test'),
      member(`35129:${OTHER}:blank`, '   '),
    ]);
    const read = stackOf(event);
    expect(read.members.map((entry) => entry.ref)).toEqual([NAMED, ROOT, `35129:${OTHER}:a:b`, `35129:${OTHER}:hinted`, `35129:${OTHER}:blank`]);
    expect(read.members[0]).toEqual({ ref: NAMED, catalogId: `nip5d:35129:${OTHER}:chat`, pubkey: OTHER, identifier: 'chat', eventKind: 35129, relays: [], start: false });
    expect(read.members[1]).toMatchObject({ catalogId: `nip5d:15129:${OTHER}`, identifier: '', eventKind: 15129, relays: [] });
    expect(read.members[2]).toMatchObject({ identifier: 'a:b', catalogId: `nip5d:35129:${OTHER}:a:b` });
    expect(read.members[3]).toMatchObject({ relays: ['wss://hint.test'] });
    expect(read.members[4]).toMatchObject({ relays: [] });
    expect(Object.isFrozen(read.members)).toBe(true);
  });

  test('marks the applets its start tags name, and ignores markers that name none', () => {
    const event = stack('mesh', [member(NAMED), member(ROOT), ['start', NAMED], ['start', `35129:${OTHER}:not-a-member`], ['start'], ['start', '']]);
    expect(stackOf(event).members.map((entry) => [entry.ref, entry.start])).toEqual([[NAMED, true], [ROOT, false]]);
  });
});

describe('newestStacks', () => {
  test('keeps one stack per address, newest first, and drops the ones with no applet left', () => {
    const older = stackOf(stack('mesh', [member(NAMED)], 100));
    const newer = stackOf(stack('mesh', [member(NAMED), member(ROOT)], 200));
    const sameTime = stackOf(stack('mesh', [member(NAMED)], 200));
    const other = stackOf(stack('other', [member(NAMED)], 300));
    const emptied = stackOf(stack('gone', [], 400));
    const kept = newestStacks([older, newer, sameTime, emptied, other]);
    expect(kept.map((entry) => [entry.identifier, entry.publishedAt, entry.members.length])).toEqual([
      ['other', 300, 1],
      ['mesh', 200, 2],
    ]);
    expect(Object.isFrozen(kept)).toBe(true);
  });
});

describe('loadStacks and streamStacks', () => {
  test('asks the applet then the public relays for sets, and lists one per address', async () => {
    const events = [stack('mesh', [member(NAMED)]), stack('mesh', [member(ROOT)], 1_600_000_000), stack('gone', [], 1_700_000_200), stack('other', [member(NAMED)], 1_700_000_100), sign(1, [], 0)];
    const { api, asked } = setup(() => of(...events));
    expect((await api.load({ emitMs: 0, settleMs: 1000 })).map((entry) => entry.identifier)).toEqual(['other', 'mesh']);
    expect(asked[0]).toEqual({ relays: ['wss://apps.test', 'wss://super.test'], filters: [{ kinds: [STACK_KIND], limit: STACK_LIMIT }] });
    expect((await api.load({ limit: 5, emitMs: 0 })).map((entry) => entry.identifier)).toEqual(['other', 'mesh']);
    expect(asked[1]?.filters).toEqual([{ kinds: [STACK_KIND], limit: 5 }]);
  });

  test('reads without a cache module, which is the same as an empty one', async () => {
    const asked: Setup['asked'] = [];
    const found = await loadStacks(poolOf(() => of(stack('mesh', [member(NAMED)])), asked), tiers(), { emitMs: 0, settleMs: 1000 });
    expect(found.map((entry) => entry.identifier)).toEqual(['mesh']);
    expect(asked).toHaveLength(1);
  });

  test('lists what the cache module kept, and stores what the relays send', async () => {
    const cached = stack('mesh', [member(NAMED)], 1_700_000_100);
    const live = stack('other', [member(ROOT)]);
    const { api, apis, stored } = setup(() => of(live));
    const cacheRequest = vi.fn(async () => [cached]);
    apis.cache = { cacheRequest };
    const found = await api.load({ emitMs: 0, settleMs: 1000 });
    expect(found.map((entry) => entry.identifier)).toEqual(['mesh', 'other']);
    expect(cacheRequest).toHaveBeenCalledWith([{ kinds: [STACK_KIND], limit: STACK_LIMIT }]);
    expect(stored.map((event) => event.id)).toEqual([live.id]);
  });

  test('a cache that fails contributes nothing', async () => {
    const { api, apis } = setup(() => of(stack('mesh', [member(NAMED)])));
    apis.cache = { cacheRequest: vi.fn(async () => Promise.reject(new Error('cache broken'))) };
    await expect(api.load({ emitMs: 0, settleMs: 1000 })).resolves.toMatchObject([{ identifier: 'mesh' }]);
  });

  test('a relay that fails contributes nothing', async () => {
    const { api } = setup(() => throwError(() => new Error('relay down')));
    await expect(api.load({ emitMs: 0 })).resolves.toEqual([]);
  });

  test('says it has nothing yet when no relay answers', async () => {
    const { api } = setup(() => NEVER);
    await expect(firstValueFrom(api.stream({ settleMs: 0 }))).resolves.toEqual([]);
  });

  test('bounds a relay that never finishes with its own timeout', async () => {
    const found = await lastValueFrom(streamStacks(poolOf(() => EMPTY), tiers(), { timeoutMs: 10, emitMs: 0, settleMs: 0 }));
    expect(found).toEqual([]);
  });
});

describe('findStack', () => {
  const address = { pubkey: PUBLISHER, identifier: 'mesh' };

  test('asks one address, on the relays a link names before the shell’s own, and answers with the newest set', async () => {
    const asked: Setup['asked'] = [];
    const older = stack('mesh', [member(NAMED)], 100);
    const newer = stack('mesh', [member(NAMED), member(ROOT)], 200);
    const found = await findStack(poolOf(() => of(older, newer), asked), tiers(), { ...address, relays: ['wss://apps.test', 'wss://hint.test'] });
    expect(found?.publishedAt).toBe(200);
    expect(asked[0]).toEqual({
      relays: ['wss://apps.test', 'wss://hint.test', 'wss://super.test'],
      filters: [{ kinds: [STACK_KIND], authors: [PUBLISHER], '#d': ['mesh'], limit: 1 }],
    });
  });

  test('answers undefined when the address holds nothing, or something else', async () => {
    await expect(findStack(poolOf(() => of()), tiers(), address)).resolves.toBeUndefined();
    await expect(findStack(poolOf(() => of(stack('other', [member(NAMED)]))), tiers(), address)).resolves.toBeUndefined();
    await expect(findStack(poolOf(() => of(sign(1, [], 0))), tiers(), address)).resolves.toBeUndefined();
  });

  test('answers undefined without asking when there is nowhere to ask', async () => {
    const asked: Setup['asked'] = [];
    await expect(findStack(poolOf(() => of(stack('mesh', [member(NAMED)])), asked), tiers(NOWHERE), address)).resolves.toBeUndefined();
    expect(asked).toEqual([]);
  });

  test('survives a relay that fails, and keeps what arrives when asked to', async () => {
    const stored: NostrEvent[] = [];
    const event = stack('mesh', [member(NAMED)]);
    await expect(findStack(poolOf(() => throwError(() => new Error('relay down'))), tiers(), { ...address, relays: ['wss://hint.test'] }, { timeoutMs: 10 })).resolves.toBeUndefined();
    const found = await findStack(poolOf(() => of(event)), tiers(), address, { store: { add: (next) => void stored.push(next) } });
    expect(found?.id).toBe(`${PUBLISHER}:mesh`);
    expect(stored.map((next) => next.id)).toEqual([event.id]);
    expect(STACK_FIND_TIMEOUT_MS).toBe(10_000);
  });
});

describe('stacksModule', () => {
  const address = { pubkey: PUBLISHER, identifier: 'mesh' };

  test('is the stacks module', () => {
    expect(stacksModule().id).toBe('stacks');
  });

  test('finds a stack by its address through the pool and the cache module', async () => {
    const live = stack('mesh', [member(NAMED)]);
    const cached = stack('mesh', [member(NAMED)], 1_700_000_100);
    const { api, asked, apis, stored } = setup(() => of(live));
    apis.cache = { cacheRequest: vi.fn(async () => [cached]) };
    await expect(api.find({ ...address, relays: ['wss://hint.test'] })).resolves.toMatchObject({ id: `${PUBLISHER}:mesh`, publishedAt: 1_700_000_100 });
    expect(asked[0]?.relays).toEqual(['wss://hint.test', 'wss://apps.test', 'wss://super.test']);
    expect(stored.map((next) => next.id)).toEqual([live.id]);
  });

  test('finds nothing through a cache that fails, or over tiers with no relay', async () => {
    const { api, apis, asked } = setup(() => of(), NOWHERE);
    apis.cache = { cacheRequest: vi.fn(async () => Promise.reject(new Error('cache broken'))) };
    await expect(api.find(address)).resolves.toBeUndefined();
    expect(asked).toEqual([]);
  });

  test('streams the same list it loads', async () => {
    const { api } = setup(() => of(stack('mesh', [member(NAMED)])));
    await expect(firstValueFrom(api.stream({ emitMs: 0, settleMs: 1000 }))).resolves.toMatchObject([{ identifier: 'mesh' }]);
  });
});
