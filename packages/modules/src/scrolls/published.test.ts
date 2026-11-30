import { lastValueFrom, of } from 'rxjs';
import { describe, expect, test } from 'vitest';
import type { NostrEvent } from '@napplet/core';
import { inlineScrollEngine } from './engines.js';
import { parseScroll } from './event.js';
import published from './fixtures/published.json' with { type: 'json' };
import { runScroll } from './session.js';
import type { ScrollRequester, ScrollRun } from './types.js';

const note = (id: string, pubkey: string, kind: number, createdAt: number, tags: string[][] = []): NostrEvent => ({ id: id.repeat(64), pubkey: pubkey.repeat(64), kind, created_at: createdAt, tags, content: '+', sig: '' });

const target = note('b', 'c', 1, 1_700_000_000);
const other = note('f', '1', 1, 1_700_000_200);
const like = note('d', 'e', 7, 1_700_000_100, [['e', target.id], ['p', target.pubkey]]);
const alsoLiked = note('2', 'e', 7, 1_700_000_300, [['e', other.id], ['p', other.pubkey]]);
const DAY = 86_400;

// The likers of the target, then what those likers also liked.
const requester: ScrollRequester = (request) => (request.step === 1 ? of(like) : of(alsoLiked));

function resonate(): Promise<ScrollRun> {
  const scroll = parseScroll(published.conformant as NostrEvent);
  return lastValueFrom(runScroll(() => inlineScrollEngine(), scroll, { 'Target Event': target, 'Time Window': 7, Limit: 20 }, requester));
}

describe('a published scroll on the current ABI', () => {
  test('runs with an event param, asks for its likers, then what they liked around it', async () => {
    const run = await resonate();
    expect(run.state).toBe('done');
    expect(run.logs).toEqual(['resonate: loading target event']);
    expect(run.requests.map((request) => request.step)).toEqual([1, 2]);
    const [likers, liked] = run.requests.map((request) => request.filter as Record<string, unknown>);
    expect(likers).toMatchObject({ kinds: [6, 7] });
    expect(likers?.['#e']).toHaveLength(1);
    expect(likers?.['#p']).toHaveLength(1);
    expect(liked).toEqual({ authors: [like.pubkey], kinds: [6, 7], limit: 20, since: target.created_at - 7 * DAY, until: target.created_at + 7 * DAY });
    expect(run.displayed).toEqual([alsoLiked]);
    expect(run.received).toBe(2);
  });

  // NIP-5C String Convention: hex ids and pubkeys are the exception, a bare 64-character string.
  // host.ts writes event_get_id_hex and event_get_pubkey_hex length-prefixed, so this scroll's
  // `#e` reads "@\0\0\0" and the first 60 hex characters. Remove `.fails` once the host is fixed.
  test('tags its first request with the target’s id and author', async () => {
    const [likers] = (await resonate()).requests;
    expect(likers?.filter).toEqual({ kinds: [6, 7], '#e': [target.id], '#p': [target.pubkey] });
  });
});
