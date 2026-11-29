import { lastValueFrom, type Observable, of, throwError, toArray } from 'rxjs';
import { describe, expect, test } from 'vitest';
import { finalizeEvent, generateSecretKey } from 'applesauce-core/helpers';
import type { NostrEvent } from '@napplet/core';
import { builtInStoreScroll } from '../scrolls/lookup.js';
import type { ScrollRun, ScrollsApi } from '../scrolls/types.js';
import { listingScroll, streamScrollListing, type CatalogListing, type ScrollListingOptions } from './scroll-listing.js';

const key = generateSecretKey();
const sign = (kind: number, tags: string[][], content = ''): NostrEvent => finalizeEvent({ kind, tags, content, created_at: 1_700_000_000 }, key) as NostrEvent;
const manifest = (dTag: string): NostrEvent => sign(35129, [['d', dTag], ['x', 'ab'.repeat(32)], ['title', dTag], ['R', 'relay']], 'An applet.');

const run = (displayed: NostrEvent[], extra: Partial<ScrollRun> = {}): ScrollRun => ({ state: 'done', displayed, requests: [], logs: [], received: displayed.length, ...extra });

function listing(scrolls: Pick<ScrollsApi, 'scrollFor' | 'run'>, extra: Partial<ScrollListingOptions> = {}): Promise<CatalogListing[]> {
  const options: ScrollListingOptions = { scrolls, slot: 'store', values: () => ({ limit: 1 }), baseRelays: () => ['wss://a.com'], hints: () => ['wss://hint.com'], emitMs: 0, ...extra };
  return lastValueFrom(streamScrollListing(options).pipe(toArray()));
}

const scrollsRunning = (runs: Observable<ScrollRun>): Pick<ScrollsApi, 'scrollFor' | 'run'> => ({ scrollFor: async () => builtInStoreScroll(), run: () => runs });

describe('listingScroll', () => {
  test('keeps the fields the store shows', () => {
    const scroll = builtInStoreScroll();
    expect(listingScroll(scroll)).toEqual({ id: scroll.id, name: scroll.name, builtIn: true, pubkey: '', size: scroll.size, sha256: scroll.sha256 });
  });
});

describe('streamScrollListing', () => {
  test('lists the applets displayed, minus those withdrawn and those that do not verify', async () => {
    const kept = manifest('kept');
    const gone = manifest('gone');
    // A plain copy: the signer marks events it signed as verified, and a forgery must not carry that mark.
    const forged = { ...(JSON.parse(JSON.stringify(manifest('forged'))) as NostrEvent), sig: '0'.repeat(128) };
    const withdrawal = sign(5, [['e', gone.id]]);
    const note = sign(1, []);
    const lists = await listing(scrollsRunning(of(run([kept, gone, forged]), run([kept, gone, forged, withdrawal, note]))));
    const last = lists.at(-1) as CatalogListing;
    expect(last.entries.map((entry) => entry.title)).toEqual(['kept']);
    expect(last.entries[0]?.address).toMatch(/^naddr1/);
    expect(last).toMatchObject({ state: 'done', ignored: 1, received: 5 });
    expect(last).not.toHaveProperty('reason');
  });

  test('carries a failed run’s reason', async () => {
    const lists = await listing(scrollsRunning(of(run([], { state: 'failed', reason: 'unavailable:scroll-trap' }))));
    expect(lists.at(-1)).toMatchObject({ state: 'failed', reason: 'unavailable:scroll-trap', scroll: { id: 'built-in:store' } });
  });

  test('a run that errors ends failed, naming its scroll', async () => {
    const lists = await listing(scrollsRunning(throwError(() => new Error('denied:scroll'))));
    expect(lists).toEqual([{ entries: [], state: 'running', requests: [], received: 0, ignored: 0 }, { entries: [], scroll: listingScroll(builtInStoreScroll()), state: 'failed', reason: 'denied:scroll', requests: [], received: 0, ignored: 0 }]);
  });

  test('a lookup that fails ends failed with the slot’s choice, or with no scroll', async () => {
    const chosen = listingScroll(builtInStoreScroll());
    const rejecting = { scrollFor: () => Promise.reject(new Error('boom')), run: () => of() };
    expect(await listing(rejecting, { chosen: () => chosen })).toEqual([{ entries: [], scroll: chosen, state: 'running', requests: [], received: 0, ignored: 0 }, { entries: [], scroll: chosen, state: 'failed', reason: 'unavailable:scroll-failed', requests: [], received: 0, ignored: 0 }]);
    const throwingText = { scrollFor: () => Promise.reject('not an error'), run: () => of() };
    expect(await listing(throwingText)).toEqual([{ entries: [], state: 'running', requests: [], received: 0, ignored: 0 }, { entries: [], state: 'failed', reason: 'unavailable:scroll-failed', requests: [], received: 0, ignored: 0 }]);
  });
});
