import { expect, vi } from 'vitest';
import { Given, Then, When } from 'quickpickle';
import { of } from 'rxjs';
import { createNip05Verifier, createProfiles, type Nip05Status } from '@kernlize/core';
import { EventStore } from 'applesauce-core';
import { scratch, type CoreWorld } from './world.js';

const ADA = 'ada0'.repeat(16);
const BOB = 'b0b0'.repeat(16);

interface Nip05Scratch {
  asked: Array<{ url: string; init: RequestInit }>;
  answer: () => Promise<Response>;
  status?: Nip05Status;
}

const n = (world: CoreWorld): Nip05Scratch => scratch(world).nip05 as Nip05Scratch;

function domain(world: CoreWorld): (url: string, init: RequestInit) => Promise<Response> {
  return (url, init) => {
    n(world).asked.push({ url, init });
    return n(world).answer();
  };
}

Given('a domain {string} that lists {string} as ada\'s key and {string} as someone else\'s', (world: CoreWorld, _domain: string, ada: string, bob: string) => {
  scratch(world).nip05 = { asked: [], answer: async () => new Response(JSON.stringify({ names: { [ada]: ADA, [bob]: BOB } })) } satisfies Nip05Scratch;
});

const ANSWERS: Record<string, () => Promise<Response>> = {
  fails: () => Promise.reject(new TypeError('network')),
  'answers with an error': async () => new Response('gone', { status: 404 }),
  'answers with text': async () => new Response('hello'),
  'answers with too much text': async () => new Response('x'.repeat(1024 * 1024 + 1)),
  'answers with JSON that is not a list': async () => new Response('null'),
  'answers with names that are not names': async () => new Response(JSON.stringify({ names: 5 })),
  'answers with a broken body': async () => new Response(new ReadableStream({ start: (controller) => controller.error(new Error('cut off')) })),
};

Given(/^the domain (fails|answers with JSON that is not a list|answers with names that are not names|answers with an error|answers with text|answers with too much text|answers with a broken body)$/, (world: CoreWorld, answer: string) => {
  n(world).answer = ANSWERS[answer] as () => Promise<Response>;
});

When(/^the shell checks "([^"]*)" for ada( twice)?$/, async (world: CoreWorld, address: string, twice: string | undefined) => {
  const verify = createNip05Verifier({ fetch: domain(world), timeoutMs: 1000 });
  n(world).status = await verify(address, ADA);
  if (twice) n(world).status = await verify(address, ADA);
});

When('the shell checks {string} for the key {string}', async (world: CoreWorld, address: string, key: string) => {
  n(world).status = await createNip05Verifier({ fetch: domain(world) })(address, key);
});

Given("the browser's fetch is the domain", (world: CoreWorld) => {
  vi.stubGlobal('fetch', domain(world));
});

When('the profile service checks {string} for ada', async (world: CoreWorld, address: string) => {
  const profiles = createProfiles({ store: new EventStore(), load: () => of(), lookupRelays: () => [] });
  try {
    n(world).status = await profiles.verifyNip05(address, ADA);
  } finally {
    vi.unstubAllGlobals();
  }
});

Then('the address is {string}', (world: CoreWorld, status: string) => {
  expect(n(world).status).toBe(status);
});

Then('the domain was asked once for {string}', (world: CoreWorld, url: string) => {
  expect(n(world).asked.map((request) => request.url)).toEqual([url]);
});

Then('the request sent no credentials, followed no redirect and named no referrer', (world: CoreWorld) => {
  expect(n(world).asked[0]?.init).toMatchObject({ credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' });
  expect(n(world).asked[0]?.init.signal).toBeInstanceOf(AbortSignal);
});

Then('the domain was never asked', (world: CoreWorld) => {
  expect(n(world).asked).toEqual([]);
});
