import { readFileSync } from 'node:fs';
import { expect } from 'vitest';
import { Given, Then, When } from 'quickpickle';
import { firstValueFrom, filter, lastValueFrom } from 'rxjs';
import type { NostrEvent } from 'applesauce-core/helpers';
import { builtInStoreScroll, unfilledParams, type CatalogListing, type ScrollDescriptor, type ScrollRun } from '@kernlize/modules';
import { createKernl, previewPreset, shippedSamples, type PreviewPreset, type ShippedSamples } from '@kernlize/preset';

// What the store fills by name, as the shell's Scrolls tab checks it.
const STORE_FILLS = { me: 'public_key', limit: 'number', publishers: 'string' } as const;

type Shell = ReturnType<typeof createKernl<PreviewPreset['modules']>>;

interface ScrollWorld {
  preview: PreviewPreset;
  kernl?: Shell;
  owner: string;
  storeListing?: CatalogListing;
  scrolls?: readonly ScrollDescriptor[];
  dryRun?: ScrollRun;
}

const shipped = JSON.parse(readFileSync(new URL('../../../../scrolls/shipped/scrolls.json', import.meta.url), 'utf8')) as { scrolls: NostrEvent[] };

function shell(world: ScrollWorld): Shell {
  if (!world.kernl) throw new Error('compose a shell first');
  return world.kernl;
}

async function scrollNamed(world: ScrollWorld, name: string): Promise<ScrollDescriptor> {
  const all = await lastValueFrom(shell(world).scrolls.browse());
  const found = all.find((scroll) => scroll.name === name);
  if (!found) throw new Error(`no scroll named ${name}`);
  return found;
}

Given('a preview of the shipped samples with the shipped sample scrolls on its relays', (world: ScrollWorld) => {
  world.kernl?.destroy();
  const samples = new URL('../../../../applets/samples/shipped/', import.meta.url);
  const listing = JSON.parse(readFileSync(new URL('samples.json', samples), 'utf8')) as ShippedSamples;
  const parts = shippedSamples(listing, async (file) => readFileSync(new URL(file, samples), 'utf8'));
  world.preview = previewPreset({ ...parts, seed: [...parts.seed, ...shipped.scrolls] });
});

Given('the store\'s slot points at a scroll no relay has', (world: ScrollWorld) => {
  shell(world).scrolls.slots.use('store', { ...builtInStoreScroll(), id: 'f'.repeat(64), pubkey: 'e'.repeat(64), name: 'Gone', relays: [], builtIn: false });
});

When('the store is listed', async (world: ScrollWorld) => {
  world.storeListing = await firstValueFrom(shell(world).catalog.listing({ emitMs: 0 }).pipe(filter((listing) => listing.state !== 'running')));
});

When('the scrolls are browsed', async (world: ScrollWorld) => {
  world.scrolls = await lastValueFrom(shell(world).scrolls.browse());
});

When('the person uses {string} for the store', async (world: ScrollWorld, name: string) => {
  shell(world).scrolls.slots.use('store', await scrollNamed(world, name));
});

When('the person goes back to the built-in', (world: ScrollWorld) => {
  shell(world).scrolls.slots.reset('store');
});

When('{string} is run without the network', async (world: ScrollWorld, name: string) => {
  const scroll = await scrollNamed(world, name);
  world.dryRun = await lastValueFrom(shell(world).scrolls.run(scroll, { me: world.owner, limit: 500 }, { dryRun: true }));
});

Then('the store shows {string}', (world: ScrollWorld, titles: string) => {
  expect(world.storeListing?.entries.map((entry) => entry.title).sort().join(', ')).toBe(titles);
});

Then('the store shows nothing', (world: ScrollWorld) => {
  expect(world.storeListing?.entries).toEqual([]);
});

Then('the store was listed by the built-in {string}', (world: ScrollWorld, name: string) => {
  expect(world.storeListing?.scroll).toMatchObject({ name, builtIn: true });
});

Then('the store was listed by {string}', (world: ScrollWorld, name: string) => {
  expect(world.storeListing?.scroll).toMatchObject({ name, builtIn: false });
});

Then('the scroll asked for {string}', (world: ScrollWorld, filters: string) => {
  expect(world.storeListing?.requests.map((request) => JSON.stringify(request.filter)).join(' | ')).toBe(filters);
});

Then('the scrolls listed are {string} in some order after the built-in', (world: ScrollWorld, names: string) => {
  const [first, ...rest] = world.scrolls?.map((scroll) => scroll.name) ?? [];
  const [builtIn, ...published] = names.split(', ');
  expect(first).toBe(builtIn);
  expect(rest.sort()).toEqual(published.sort());
});

Then('{string} fits the store', (world: ScrollWorld, name: string) => {
  const scroll = world.scrolls?.find((found) => found.name === name) as ScrollDescriptor;
  expect(unfilledParams(scroll.params, STORE_FILLS)).toEqual([]);
});

Then('its first request asks for the person\'s follow list', (world: ScrollWorld) => {
  expect(world.dryRun?.state).toBe('done');
  expect(world.dryRun?.requests.map((request) => request.filter)).toEqual([{ kinds: [3], authors: [world.owner], limit: 1 }]);
  expect(world.dryRun?.received).toBe(0);
});

Then('the listing failed with {string}', (world: ScrollWorld, reason: string) => {
  expect(world.storeListing).toMatchObject({ state: 'failed', reason });
});
