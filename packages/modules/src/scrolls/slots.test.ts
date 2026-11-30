import { describe, expect, test } from 'vitest';
import type { StorageLike } from '@kernlize/kernel';
import { createScrollSlots, unfilledParams, type SlotChoice } from './slots.js';
import type { ScrollDescriptor, ScrollParam } from './types.js';

function memory(initial: Record<string, string> = {}): StorageLike & { readonly items: Map<string, string> } {
  const items = new Map(Object.entries(initial));
  return { items, getItem: (key) => items.get(key) ?? null, setItem: (key, value) => void items.set(key, value), removeItem: (key) => void items.delete(key) };
}

const KEY = 'kernl:scrolls:slots:v1';
const scroll = (builtIn: boolean): ScrollDescriptor => ({ id: 'e'.repeat(64), pubkey: 'c'.repeat(64), name: 'Follows only', params: [], size: 1, sha256: '', bytes: Uint8Array.of(), builtIn, relays: ['wss://a.com'], createdAt: 1 });

describe('createScrollSlots', () => {
  test('every slot runs the built-in until another is chosen', () => {
    expect(createScrollSlots(memory()).get('store')).toEqual({ kind: 'built-in' });
  });

  test('reads valid saved choices and falls back for anything else', () => {
    const saved = {
      store: { kind: 'event', id: 'x', pubkey: 'y', name: 'n', relays: [] },
      a: null,
      b: 'text',
      c: { kind: 'event', id: 'x', pubkey: 'y', name: 'n' },
      d: { kind: 'built-in' },
      e: { kind: 'other' },
    };
    const slots = createScrollSlots(memory({ [KEY]: JSON.stringify(saved) }));
    expect(slots.get('store')).toEqual(saved.store);
    for (const slot of ['a', 'b', 'c', 'd', 'e']) expect(slots.get(slot)).toEqual({ kind: 'built-in' });
  });

  test('pins a published scroll by id, resets, and reports changes to its slot only', () => {
    const storage = memory();
    const slots = createScrollSlots(storage);
    const seen: SlotChoice[] = [];
    slots.changes('store').subscribe((choice) => void seen.push(choice));
    slots.use('store', scroll(false));
    slots.use('other', scroll(false));
    slots.use('store', scroll(true));
    slots.use('store', scroll(false));
    slots.reset('store');
    const pinned = { kind: 'event', id: 'e'.repeat(64), pubkey: 'c'.repeat(64), relays: ['wss://a.com'], name: 'Follows only' };
    expect(seen).toEqual([{ kind: 'built-in' }, pinned, { kind: 'built-in' }, pinned, { kind: 'built-in' }]);
    expect(JSON.parse(storage.items.get(KEY) ?? '')).toEqual({ store: { kind: 'built-in' }, other: pinned });
  });
});

describe('unfilledParams', () => {
  const param = (name: string, type: ScrollParam['type'], required: boolean): ScrollParam => ({ name, description: '', type, required });

  test('lists the required params a use cannot fill, in order', () => {
    const params = [param('me', 'public_key', true), param('target', 'event', true), param('limit', 'number', false), param('limit2', 'string', true)];
    expect(unfilledParams(params, { me: 'public_key', limit2: 'number' }).map((given) => given.name)).toEqual(['target', 'limit2']);
    expect(unfilledParams([], {})).toEqual([]);
  });
});
