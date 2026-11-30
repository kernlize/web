import { describe, expect, test } from 'vitest';
import type { NostrEvent } from '@napplet/core';
import { encodeParams } from './params.js';
import type { ScrollParam, ScrollParamType } from './types.js';

const param = (name: string, type: ScrollParamType, extra: Partial<ScrollParam> = {}): ScrollParam => ({ name, description: '', type, required: false, ...extra });
const event = { id: 'e'.repeat(64), pubkey: 'c'.repeat(64), kind: 7, created_at: 1, tags: [], content: '', sig: '' } as NostrEvent;
const never = (): number => {
  throw new Error('not an event');
};

describe('encodeParams', () => {
  test('encodes each type after its presence byte, little-endian', () => {
    const params = [param('key', 'public_key'), param('target', 'event', { kinds: [7] }), param('n', 'number'), param('at', 'timestamp'), param('s', 'string'), param('relay', 'relay'), param('absent', 'number')];
    const handles: NostrEvent[] = [];
    const bytes = encodeParams(params, { key: 'ab'.repeat(32), target: event, n: -1, at: 258, s: 'hé', relay: 'wss://r' }, (given) => handles.push(given) + 41);
    expect(handles).toEqual([event]);
    expect([...bytes]).toEqual([
      1, ...Array.from({ length: 32 }, () => 0xab),
      1, 42, 0, 0, 0,
      1, 0xff, 0xff, 0xff, 0xff,
      1, 2, 1, 0, 0,
      1, 3, 0, 0, 0, 0x68, 0xc3, 0xa9,
      1, 7, 0, 0, 0, ...new TextEncoder().encode('wss://r'),
      0,
    ]);
  });

  test('takes an event of any kind when the parameter names none', () => {
    expect([...encodeParams([param('target', 'event')], { target: event }, () => 5)]).toEqual([1, 5, 0, 0, 0]);
  });

  test('refuses a missing required parameter before anything runs', () => {
    expect(() => encodeParams([param('me', 'public_key', { required: true })], {}, never)).toThrow('invalid:scroll-param-missing:me');
  });

  test.each([
    ['a key that is not hex', param('key', 'public_key'), 'not hex', 'invalid:scroll-param:key'],
    ['a key that is not text', param('key', 'public_key'), 1, 'invalid:scroll-param:key'],
    ['an event that is not an event', param('target', 'event'), 'id', 'invalid:scroll-param:target'],
    ['an event of the wrong kind', param('target', 'event', { kinds: [1] }), event, 'invalid:scroll-param-kind:target'],
    ['a number that is text', param('n', 'number'), '1', 'invalid:scroll-param:n'],
    ['a number that is not whole', param('at', 'timestamp'), 1.5, 'invalid:scroll-param:at'],
    ['text that is a number', param('s', 'string'), 1, 'invalid:scroll-param:s'],
  ])('refuses %s', (_name, given, value, reason) => {
    expect(() => encodeParams([given], { [given.name]: value }, never)).toThrow(reason);
  });
});
