import { describe, expect, test } from 'vitest';
import { STORE_FILLS, fitText, looksLikeScrollAddress, matchScrolls, requestSteps, scrollFailureText, scrollSize, shortHash } from './scrolls';

describe('shell scroll words', () => {
  test('fit', () => {
    expect(fitText([])).toBeUndefined();
    expect(fitText([{ name: 'target', description: '', type: 'event', required: true }])).toBe('Needs a note to run, which the store cannot give.');
    expect(fitText([{ name: 'other', description: '', type: 'public_key', required: true }])).toBe('Needs an identity to run, which the store cannot give.');
    expect(STORE_FILLS.me).toBe('public_key');
  });

  test.each([
    ['unavailable:scroll-timeout', 'F stopped: it worked past 5 s.'],
    ['unavailable:scroll-deadline', 'F stopped: it ran past 30 s.'],
    ['unavailable:scroll-memory', 'F stopped: it used too much memory.'],
    ['unavailable:scroll-not-found', 'F could not be found on your scroll relays.'],
    ['invalid:scroll-no-run', 'F is not a working scroll: it has no run.'],
    ['invalid:scroll-param-missing:me', 'F needs something the store cannot give.'],
    ['invalid:scroll-not-wasm', 'F is not a working scroll.'],
    ['unavailable:scroll-trap', 'F stopped.'],
  ])('failure %s', (reason, text) => {
    expect(scrollFailureText('F', reason)).toBe(text);
  });

  test('size and hash', () => {
    expect(scrollSize(2298)).toBe('2.3 kB');
    expect(shortHash('6ec5f9261998196e74f492a3d1fb8b47c7a5cc54df2e8d572990be02a9c18fb1')).toBe('6ec5…8fb1');
  });

  test('requests by step', () => {
    expect(
      requestSteps([
        { sub: 1, step: 1, filter: { kinds: [3] }, relays: [] },
        { sub: 2, step: 2, filter: { kinds: [35129] }, relays: ['wss://a'] },
        { sub: 3, step: 2, filter: { kinds: [5] }, relays: ['wss://a', 'wss://b'] },
      ]),
    ).toEqual([
      { step: 1, relays: [], filters: ['{"kinds":[3]}'] },
      { step: 2, relays: ['wss://a', 'wss://b'], filters: ['{"kinds":[35129]}', '{"kinds":[5]}'] },
    ]);
  });

  test('search and addresses', () => {
    const scrolls = [{ name: 'Follows only', description: 'Applets from people you follow.' }, { name: 'Writing' }];
    expect(matchScrolls(scrolls, '  ')).toBe(scrolls);
    expect(matchScrolls(scrolls, 'people').map((scroll) => scroll.name)).toEqual(['Follows only']);
    expect(matchScrolls(scrolls, 'writ').map((scroll) => scroll.name)).toEqual(['Writing']);
    expect(looksLikeScrollAddress('nevent1qqsvh4se5xykhlyeda2qljxe7jeyyyc4gvvml5xeek5sf7hfujdrnuq')).toBe(true);
    expect(looksLikeScrollAddress(`nostr:${'a'.repeat(64)}`)).toBe(true);
    expect(looksLikeScrollAddress('follows')).toBe(false);
  });
});
