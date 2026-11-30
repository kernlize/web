import { describe, expect, it, vi } from 'vitest';
import type { StorageLike } from '@kernlize/kernel';
import { DEFAULT_NOTIFICATION_PREFERENCES, DEVICE_PREFERENCES_KEY, createPreferenceStore, identityPreferencesKey } from './preferences.js';

function memory(initial: Record<string, string> = {}): StorageLike & { held: Map<string, string> } {
  const held = new Map(Object.entries(initial));
  return { held, getItem: (key) => held.get(key) ?? null, setItem: (key, value) => void held.set(key, value), removeItem: (key) => void held.delete(key) };
}

const IDENTITY = { doNotDisturb: true, urgentBreaksThrough: false, showSealedText: true, groupBy: 'kind', foldRepeats: false, sources: { 'p:notes': { enabled: true, allowedHash: 'h', label: 'Notes', kindLabels: { reminders: 'Reminders' }, kinds: { reminders: { list: true, popup: false, outside: false } } } } };

describe('createPreferenceStore', () => {
  it('starts on the defaults, and writes nothing of an identity while nobody is signed in', () => {
    const storage = memory();
    const store = createPreferenceStore({ storage });
    expect(store.get()).toEqual(DEFAULT_NOTIFICATION_PREFERENCES);
    store.update((current) => ({ ...current, layout: 'drawer', doNotDisturb: true }));
    expect(JSON.parse(storage.held.get(DEVICE_PREFERENCES_KEY) ?? '{}')).toEqual({ layout: 'drawer', bannerDismissed: false, outside: false });
    expect([...storage.held.keys()]).toEqual([DEVICE_PREFERENCES_KEY]);
  });

  it("reads an identity's choices and keeps them apart from another's", () => {
    const storage = memory({ [identityPreferencesKey('a')]: JSON.stringify(IDENTITY) });
    const store = createPreferenceStore({ storage, defaults: { groupBy: 'time' } });
    expect(store.get().groupBy).toBe('time');
    store.switchIdentity('a');
    expect(store.get()).toMatchObject(IDENTITY);
    store.switchIdentity('b');
    expect(store.get().groupBy).toBe('time');
    store.update((current) => ({ ...current, foldRepeats: false }));
    expect(JSON.parse(storage.held.get(identityPreferencesKey('b')) ?? '{}').foldRepeats).toBe(false);
  });

  it('holds every applet to the list when an identity document is damaged, until a setting changes', () => {
    const onDamaged = vi.fn();
    for (const text of ['{not json', JSON.stringify({ ...IDENTITY, groupBy: 3 }), JSON.stringify([1]), JSON.stringify({ ...IDENTITY, sources: { x: { enabled: 'yes', kinds: {} } } }), JSON.stringify({ ...IDENTITY, doNotDisturb: 'x' }), JSON.stringify({ ...IDENTITY, popups: 'x' })]) {
      const store = createPreferenceStore({ storage: memory({ [identityPreferencesKey('a')]: text }), onDamaged });
      store.switchIdentity('a');
      expect(store.get().held).toBe(true);
      store.update((current) => current);
      expect(store.get().held).toBeUndefined();
    }
    expect(onDamaged).toHaveBeenCalledTimes(6);
  });

  it('rejects each malformed source', () => {
    const bad = [
      { enabled: true, kinds: [] },
      { enabled: true, denied: false, kinds: {} },
      { enabled: true, allowedHash: 1, kinds: {} },
      { enabled: true, label: 2, kinds: {} },
      { enabled: true, kindLabels: { a: 1 }, kinds: {} },
      { enabled: true, kindLabels: 'x', kinds: {} },
      { enabled: true, kinds: { a: { list: true, popup: 'no', outside: false } } },
      { enabled: true, kinds: { a: null } },
    ];
    for (const source of bad) {
      const store = createPreferenceStore({ storage: memory({ [identityPreferencesKey('a')]: JSON.stringify({ ...IDENTITY, sources: { s: source } }) }) });
      store.switchIdentity('a');
      expect(store.get().held).toBe(true);
    }
  });

  it('falls back on a damaged or unreadable browser document, and keeps a choice when storage refuses it', () => {
    const onDamaged = vi.fn();
    for (const text of ['nope', JSON.stringify({ layout: 'grid', bannerDismissed: false, outside: false }), JSON.stringify(null)]) {
      expect(createPreferenceStore({ storage: memory({ [DEVICE_PREFERENCES_KEY]: text }), onDamaged }).get().layout).toBe('dropdown');
    }
    const throwing: StorageLike = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('full'); }, removeItem: () => undefined };
    const store = createPreferenceStore({ storage: throwing, onDamaged });
    expect(onDamaged).toHaveBeenCalledTimes(4);
    store.update((current) => ({ ...current, doNotDisturb: true }));
    expect(store.get().doNotDisturb).toBe(true);
  });

  it('reads a valid browser document and resets to the defaults', () => {
    const storage = memory({ [DEVICE_PREFERENCES_KEY]: JSON.stringify({ layout: 'drawer', bannerDismissed: true, outside: true }) });
    const store = createPreferenceStore({ storage });
    const seen: string[] = [];
    store.preferences$.subscribe((value) => seen.push(value.layout));
    store.reset();
    expect(seen).toEqual(['drawer', 'dropdown']);
    expect(JSON.parse(storage.held.get(DEVICE_PREFERENCES_KEY) ?? '{}').layout).toBe('dropdown');
  });
});
