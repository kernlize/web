import { expect } from 'vitest';
import { Given, Then, When } from 'quickpickle';
import { lastValueFrom, Observable } from 'rxjs';
import { PrivateKeySigner } from 'applesauce-signers';
import { decodeAddressPointer, decodeEventPointer } from 'applesauce-core/helpers';
import { parseNappletManifest } from '@kehto/nip/5d';
import { createRelayTiers, streamVersions, versionCoordinate, type AppletVersion } from '@kernlize/core';
import type { NostrEvent } from '@napplet/core';
import { k } from './kernl.js';
import { author, scratch, sha256Hex, signManifest, type CoreWorld } from './world.js';

interface VersionScratch {
  versions: readonly AppletVersion[];
  coordinate?: string | undefined;
  manifest?: NostrEvent;
}

const HASH = 'cd'.repeat(32);

function v(world: CoreWorld): VersionScratch {
  const store = scratch(world);
  store.versions ??= { versions: [] } satisfies VersionScratch;
  return store.versions as VersionScratch;
}

const pubkey = (): Promise<string> => author.getPublicKey();
const named = async (dTag: string): Promise<string> => `35129:${await pubkey()}:${dTag}`;

function pinned(at: number, tags: string[][], signer: PrivateKeySigner = author): Promise<NostrEvent> {
  return signer.signEvent({ kind: 5129, tags: [['x', HASH], ['R', 'relay'], ...tags], content: 'A pinned version.', created_at: at });
}

async function applet(dTag: string, at: number): Promise<NostrEvent> {
  return (await signManifest({ dTag, title: dTag, createdAt: at })).event;
}

const serve = (world: CoreWorld, events: NostrEvent[]): void => {
  scratch(world).pool.events = events;
};

Given('the fake pool serves applet {string} at {int} with pinned versions at {string} and an older copy at {int}', async (world: CoreWorld, dTag: string, at: number, pins: string, older: number) => {
  const coordinate = await named(dTag);
  const versions = await Promise.all(pins.split(',').map((pin) => pinned(Number(pin), [['a', coordinate]])));
  serve(world, [await applet(dTag, older), ...versions, await applet(dTag, at)]);
});

Given('the fake pool serves applet {string} at {int} and pinned versions of it signed by someone else, forged, of {string}, rooted at {string} at {int} and the same one twice at {int}', async (world: CoreWorld, dTag: string, at: number, other: string, rooted: string, rootAt: number, twiceAt: number) => {
  const coordinate = await named(dTag);
  const stranger = new PrivateKeySigner();
  const forged = { ...(JSON.parse(JSON.stringify(await pinned(1, [['a', coordinate]]))) as NostrEvent), created_at: 7 };
  const twice = await pinned(twiceAt, [['a', coordinate]]);
  serve(world, [await applet(dTag, at), await applet(other, 8), await pinned(9, [['a', coordinate]], stranger), forged, await pinned(3, [['a', await named(other)]]), await pinned(rootAt, [['A', await named(rooted)]]), twice, twice]);
});

Given('the pool also serves a pinned version at {int} derived from {string} in the line rooted at {string}', async (world: CoreWorld, at: number, parent: string, root: string) => {
  scratch(world).pool.events = [...scratch(world).pool.events, await pinned(at, [['a', await named(parent)], ['A', await named(root)]])];
});

Given('the fake pool serves applet {string} at {int} with a pinned version at {int} from commit {string}', async (world: CoreWorld, dTag: string, at: number, pin: number, commit: string) => {
  serve(world, [await applet(dTag, at), await pinned(pin, [['a', await named(dTag)], ['source', 'https://git.example/chat'], ['source-commit', commit]])]);
});

Given('the fake pool serves only pinned versions of applet {string} at {string} and a broken manifest', async (world: CoreWorld, dTag: string, pins: string) => {
  const coordinate = await named(dTag);
  const versions = await Promise.all(pins.split(',').map((pin) => pinned(Number(pin), [['a', coordinate]])));
  const broken = await author.signEvent({ kind: 5129, tags: [['a', coordinate]], content: '', created_at: 9 });
  serve(world, [...versions, broken]);
});

Given('the fake pool serves a root applet at {int} with a pinned version at {int}', async (world: CoreWorld, at: number, pin: number) => {
  const html = '<!doctype html><title>root</title>';
  const root = await author.signEvent({ kind: 15129, tags: [['x', sha256Hex(html)], ['R', 'relay']], content: 'A root applet.', created_at: at });
  serve(world, [root, await pinned(pin, [['A', `15129:${root.pubkey}:`]])]);
});

Given('the fake pool streams applet {string} at {int}, then fails', async (world: CoreWorld, dTag: string, at: number) => {
  const event = await applet(dTag, at);
  const pool = scratch(world).pool;
  pool.request = (() =>
    new Observable<NostrEvent>((observer) => {
      observer.next(event);
      observer.error(new Error('relay closed'));
    })) as typeof pool.request;
});

Given('the fake pool streams applet {string} at {int} and never finishes', async (world: CoreWorld, dTag: string, at: number) => {
  const event = await applet(dTag, at);
  const pool = scratch(world).pool;
  pool.request = (() => new Observable<NostrEvent>((observer) => observer.next(event))) as typeof pool.request;
});

async function list(world: CoreWorld, coordinate: string, timeoutMs?: number): Promise<void> {
  const tiers = createRelayTiers(scratch(world).storage);
  v(world).versions = await lastValueFrom(streamVersions(scratch(world).pool, tiers, coordinate, { emitMs: 1, ...(timeoutMs === undefined ? {} : { timeoutMs }) }), { defaultValue: [] });
}

When('the versions of applet {string} are listed', async (world: CoreWorld, dTag: string) => {
  await list(world, await named(dTag));
});

When('the versions of applet {string} are listed waiting {int} ms', async (world: CoreWorld, dTag: string, timeoutMs: number) => {
  await list(world, await named(dTag), timeoutMs);
});

When('the versions of the root applet are listed', async (world: CoreWorld) => {
  await list(world, `15129:${await pubkey()}:`);
});

When('the versions of {string} are listed', async (world: CoreWorld, coordinate: string) => {
  await list(world, coordinate);
});

const describeVersions = (versions: readonly AppletVersion[]): string => versions.map((version) => `${version.latest ? 'latest' : 'pinned'}@${version.publishedAt}`).join(',');

Then('the versions are {string}', (world: CoreWorld, expected: string) => {
  expect(describeVersions(v(world).versions)).toBe(expected);
});

Then('there are no versions', (world: CoreWorld) => {
  expect(v(world).versions).toEqual([]);
});

Then('nobody was asked for versions', (world: CoreWorld) => {
  expect(scratch(world).pool.calls).toEqual([]);
});

Then("the latest version's address opens applet {string}", async (world: CoreWorld, dTag: string) => {
  const [latest] = v(world).versions;
  expect(decodeAddressPointer(latest?.address ?? '')).toMatchObject({ kind: 35129, pubkey: await pubkey(), identifier: dTag });
});

Then("every pinned version's address names its event", (world: CoreWorld) => {
  for (const version of v(world).versions.filter((found) => !found.latest)) {
    expect(decodeEventPointer(version.address)).toMatchObject({ id: version.id, kind: 5129 });
    expect(version.hash).toBe(HASH);
  }
});

Then('the versions were asked for applet {string} and the pinned versions naming it', async (world: CoreWorld, dTag: string) => {
  const coordinate = await named(dTag);
  const authors = [await pubkey()];
  expect(scratch(world).pool.calls[0]?.filters).toEqual([
    { kinds: [35129], authors, '#d': [dTag] },
    { kinds: [5129], authors, '#a': [coordinate] },
    { kinds: [5129], authors, '#A': [coordinate] },
  ]);
});

Then('the versions were asked for the root applet without a name', async (world: CoreWorld) => {
  expect(scratch(world).pool.calls[0]?.filters[0]).toEqual({ kinds: [15129], authors: [await pubkey()] });
});

Then('the pinned version names commit {string}', (world: CoreWorld, commit: string) => {
  expect(v(world).versions.find((version) => !version.latest)?.sourceCommit).toBe(commit);
  expect(v(world).versions.find((version) => version.latest)?.sourceCommit).toBeUndefined();
});

Given('a named {string} manifest', async (world: CoreWorld, dTag: string) => {
  v(world).manifest = await applet(dTag, 1);
});

Given('a pinned with parent {string} manifest', async (world: CoreWorld, dTag: string) => {
  v(world).manifest = await pinned(1, [['a', await named(dTag)]]);
});

Given('a pinned with root {string} manifest', async (world: CoreWorld, dTag: string) => {
  v(world).manifest = await pinned(1, [['A', await named(dTag)]]);
});

Given('a pinned naming no applet manifest', async (world: CoreWorld) => {
  v(world).manifest = await pinned(1, []);
});

Then('its version coordinate is the {string} applet', async (world: CoreWorld, dTag: string) => {
  expect(versionCoordinate(parseNappletManifest(v(world).manifest as NostrEvent))).toBe(await named(dTag));
});

Then('its version coordinate is none', (world: CoreWorld) => {
  expect(versionCoordinate(parseNappletManifest(v(world).manifest as NostrEvent))).toBeUndefined();
});

Given('the pool also serves a pinned version of {string} at {int}', async (world: CoreWorld, dTag: string, at: number) => {
  scratch(world).pool.events = [...scratch(world).pool.events, await pinned(at, [['a', await named(dTag)]])];
});

When('the shell lists the versions of applet {string}', async (world: CoreWorld, dTag: string) => {
  v(world).versions = await lastValueFrom(k(world).kernl.catalog.versions(await named(dTag)), { defaultValue: [] });
});

Then("the shell's event store holds every version", (world: CoreWorld) => {
  for (const version of v(world).versions) expect(k(world).kernl.eventStore.getEvent(version.id)).toBeDefined();
});
