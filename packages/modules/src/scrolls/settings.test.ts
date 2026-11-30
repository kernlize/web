import { describe, expect, test } from 'vitest';
import type { StorageLike } from '@kernlize/kernel';
import { createScrollSettings, DEFAULT_SCROLL_RELAYS, type ScrollLookup } from './settings.js';

function memory(initial: Record<string, string> = {}): StorageLike & { readonly items: Map<string, string> } {
  const items = new Map(Object.entries(initial));
  return { items, getItem: (key) => items.get(key) ?? null, setItem: (key, value) => void items.set(key, value), removeItem: (key) => void items.delete(key) };
}

const KEY = 'kernl:scrolls:lookup:v1';

describe('createScrollSettings', () => {
  test('starts from the default relays with the outbox on', () => {
    expect(createScrollSettings(memory()).get()).toEqual({ relays: DEFAULT_SCROLL_RELAYS, outbox: true });
  });

  test('reads what was saved, dropping anything that is not a relay', () => {
    const storage = memory({ [KEY]: JSON.stringify({ relays: ['wss://a.com', 'https://web.com', 7], outbox: false }) });
    expect(createScrollSettings(storage).get()).toEqual({ relays: ['wss://a.com'], outbox: false });
  });

  test('adds, removes and switches, saving each change and replaying it', () => {
    const storage = memory({ [KEY]: JSON.stringify({ relays: [] }) });
    const settings = createScrollSettings(storage);
    const seen: ScrollLookup[] = [];
    settings.changes$.subscribe((value) => void seen.push(value));
    settings.add('wss://a.com');
    settings.add('wss://a.com');
    settings.add('ws://b.com');
    settings.remove('wss://a.com');
    settings.setOutbox(false);
    expect(settings.get()).toEqual({ relays: ['ws://b.com'], outbox: false });
    expect(JSON.parse(storage.items.get(KEY) ?? '')).toEqual({ relays: ['ws://b.com'], outbox: false });
    expect(seen.map((value) => value.relays.length)).toEqual([0, 1, 2, 1, 1]);
  });

  test('refuses a relay that is not a ws(s) address', () => {
    expect(() => createScrollSettings(memory()).add('https://a.com')).toThrow('invalid:relay-url');
  });
});
