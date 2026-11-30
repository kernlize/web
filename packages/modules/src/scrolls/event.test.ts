import { describe, expect, test } from 'vitest';
import type { NostrEvent } from '@napplet/core';
import { MAX_SCROLL_BYTES, parseScroll, SCROLL_KIND, tryParseScroll } from './event.js';
import published from './fixtures/published.json' with { type: 'json' };

const WASM = btoa(String.fromCharCode(0, 0x61, 0x73, 0x6d, 1, 0, 0, 0));
const scroll = (extra: Partial<NostrEvent> = {}): NostrEvent => ({
  id: 'e'.repeat(64),
  pubkey: 'c'.repeat(64),
  kind: SCROLL_KIND,
  created_at: 10,
  tags: [['name', 'Mine']],
  content: WASM,
  sig: '',
  ...extra,
});

describe('parseScroll', () => {
  test('reads the published scrolls', () => {
    const conformant = parseScroll(published.conformant as NostrEvent, ['wss://nos.lol']);
    expect(conformant.name).toBe('nostr-scrolls resonate example');
    expect(conformant.params.map((param) => [param.name, param.type, param.required])).toEqual([
      ['Target Event', 'event', true],
      ['Time Window', 'number', false],
      ['Limit', 'number', false],
    ]);
    expect(conformant).toMatchObject({ relays: ['wss://nos.lol'], builtIn: false, size: conformant.bytes.length });
    expect(conformant.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(parseScroll(published.unreplied as NostrEvent).icon).toMatch(/^https:/);
  });

  test('reads a minimal scroll with no description, icon or params', () => {
    const parsed = parseScroll(scroll());
    expect(parsed).toMatchObject({ id: 'e'.repeat(64), name: 'Mine', params: [], relays: [], size: 8, createdAt: 10 });
    expect(parsed).not.toHaveProperty('description');
    expect(parsed).not.toHaveProperty('icon');
  });

  test('reads event params with the kinds they accept', () => {
    const tags = [['name', 'Mine'], ['description', 'Does'], ['param', 'target', 'a note', 'event', 'required', '1, 7,x'], ['param', 'any', '', 'event', '', 'x'], ['param', 'n']];
    expect(() => parseScroll(scroll({ tags }))).toThrow('invalid:scroll-param-tag');
    const parsed = parseScroll(scroll({ tags: tags.slice(0, 4) }));
    expect(parsed.description).toBe('Does');
    expect(parsed.params).toEqual([
      { name: 'target', description: 'a note', type: 'event', required: true, kinds: [1, 7] },
      { name: 'any', description: '', type: 'event', required: false },
    ]);
    expect(parseScroll(scroll({ tags: [['name', 'Mine'], ['param', 'n', '', 'number', '', '1']] })).params[0]).not.toHaveProperty('kinds');
  });

  test.each([
    ['another kind', { kind: 1 }, 'invalid:scroll-kind'],
    ['no name', { tags: [['name', '']] }, 'invalid:scroll-name'],
    ['a param with no name', { tags: [['name', 'Mine'], ['param']] }, 'invalid:scroll-param-tag'],
    ['too large', { content: 'A'.repeat(Math.ceil(MAX_SCROLL_BYTES / 3) * 4 + 1) }, 'invalid:scroll-too-large'],
    ['not base64', { content: '!!!' }, 'invalid:scroll-content'],
    ['not wasm', { content: btoa('hello') }, 'invalid:scroll-not-wasm'],
  ])('refuses %s', (_name, extra, reason) => {
    expect(() => parseScroll(scroll(extra))).toThrow(reason);
    expect(tryParseScroll(scroll(extra))).toBeUndefined();
  });

  test('tryParseScroll returns the scroll when it parses', () => {
    expect(tryParseScroll(scroll(), ['wss://a'])?.relays).toEqual(['wss://a']);
    expect(tryParseScroll(scroll())?.relays).toEqual([]);
  });
});
