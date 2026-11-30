import { describe, expect, it, vi } from 'vitest';
import { BehaviorSubject } from 'rxjs';
import type { Ask, AskAnswer, KernelContext, KernlNotification, NotificationInteraction, NotificationSource, StorageLike } from '@kernlize/kernel';
import { notificationsModule } from '../modules/notifications.js';
import { createPermissionAsker } from './permission.js';
import { createPreferenceStore, identityPreferencesKey } from './preferences.js';
import { createNotifications } from './sink.js';
import type { NotificationsContext } from './types.js';
import { createWebNotifier, type NotificationConstructorLike, type SystemNotice } from './web-notifier.js';

const memory = (): StorageLike => {
  const held = new Map<string, string>();
  return { getItem: (key) => held.get(key) ?? null, setItem: (key, value) => void held.set(key, value), removeItem: (key) => void held.delete(key) };
};
const APPLET = (sealed = false, windowId = 'w1'): Extract<NotificationSource, { origin: 'applet' }> => ({ origin: 'applet', windowId, applet: { key: 'p:notes', title: 'Notes', dTag: 'notes', hash: 'h1' }, sealed });
const SHELL: NotificationSource = { origin: 'shell', owner: 'shell', windowId: 'w9' };
const note = (id: string, over: Partial<KernlNotification> = {}): KernlNotification => ({ id, source: APPLET(), kind: 'default', title: `T${id}`, body: `B${id}`, priority: 'normal', actions: [], at: 0, ...over });

function fakeSystem() {
  const shown: Array<{ notice: SystemNotice; on: { click(): void; close(): void }; closed: boolean }> = [];
  let permission: 'default' | 'granted' | 'denied' = 'granted';
  let changed: (() => void) | undefined;
  return {
    shown,
    set: (next: typeof permission) => {
      permission = next;
      changed?.();
    },
    system: {
      permission: () => permission,
      request: async () => permission,
      show(notice: SystemNotice, on: { click(): void; close(): void }) {
        const entry = { notice, on, closed: false };
        shown.push(entry);
        return { close: () => void (entry.closed = true) };
      },
      watch: (next: () => void) => {
        changed = next;
        return () => (changed = undefined);
      },
    },
  };
}

function setup(over: Partial<NotificationsContext> = {}) {
  const fake = fakeSystem();
  const timers: Array<() => void> = [];
  const context: NotificationsContext = { storage: memory(), isFocused: () => false, focus: vi.fn(), ask: vi.fn(async () => 'allow' as const), canAsk: () => true, onDamaged: vi.fn(), ...over };
  const notifications = createNotifications({ system: fake.system, isPageVisible: () => false, schedule: (run) => void timers.push(run), historyMax: 2 }, context);
  notifications.switchIdentity('me');
  const heard: Array<[string, NotificationInteraction]> = [];
  const present = (notification: KernlNotification) => notifications.sink.present(notification, (event) => void heard.push([notification.id, event]));
  return { ...notifications, fake, timers, context, heard, present };
}

describe('createNotifications', () => {
  it('shows outside kernl for an allowed applet, hiding a sealed one\'s text, and says nothing on a pop-up timeout', async () => {
    const s = setup();
    s.api.configure({ outside: true });
    expect(await s.sink.requestPermission(APPLET(), undefined)).toBe(true);
    s.present(note('1', { priority: 'urgent' }));
    s.present(note('2', { source: APPLET(true) }));
    expect(s.fake.shown.map((entry) => [entry.notice.title, entry.notice.body, entry.notice.silent, entry.notice.requireInteraction])).toEqual([
      ['Notes: T1', 'B1', false, true],
      ['New notification from Notes', undefined, true, false],
    ]);
    s.api.configure({ showSealedText: true });
    s.present(note('3', { source: APPLET(true), body: undefined }));
    expect(s.fake.shown[2]?.notice).toMatchObject({ title: 'Notes: T3' });
    expect(s.fake.shown[2]?.notice.body).toBeUndefined();
    for (const run of s.timers) run();
    expect(s.heard).toEqual([]);
  });

  it('caps the list, tells an applet when its item is pushed out and nothing else shows it', () => {
    const s = setup();
    s.api.configure({ doNotDisturb: true });
    for (const id of ['1', '2', '3']) s.present(note(id));
    expect(s.heard).toEqual([['1', { type: 'dismissed', reason: 'timeout' }]]);
  });

  it('opens from outside kernl, and forgets one the system closed once nothing else shows it', () => {
    const s = setup();
    s.api.configure({ outside: true });
    s.sink.registerKind(SHELL, { id: 'shell.saved', label: 'Saved', defaultPriority: 'high' });
    s.present(note('1', { source: SHELL, kind: 'shell.saved' }));
    s.api.setKind('kernl', 'shell.saved', { list: false, popup: false });
    s.present(note('2', { source: SHELL, kind: 'shell.saved' }));
    s.fake.shown[1]?.on.close();
    s.fake.shown[1]?.on.close();
    expect(s.heard).toEqual([['2', { type: 'dismissed', reason: 'user' }]]);
    s.fake.shown[0]?.on.click();
    expect(s.context.focus).toHaveBeenCalledWith('w9');
    expect(s.heard.at(-1)).toEqual(['1', { type: 'clicked' }]);
  });

  it('withdraws, releases a window, and keeps its badges', () => {
    const s = setup();
    const badges: Array<ReadonlyMap<string, number>> = [];
    s.api.badges$.subscribe((value) => badges.push(value));
    s.sink.badge('w1', 2);
    s.sink.badge('w1', 0);
    s.sink.badge('w2', 1);
    s.present(note('1'));
    s.present(note('2', { source: APPLET(false, 'w2') }));
    s.sink.withdraw('1');
    s.sink.withdraw('zzz');
    s.sink.release('w2');
    s.sink.release('w3');
    expect(s.api.items()).toEqual([]);
    expect(badges.map((value) => [...value])).toEqual([[], [['w1', 2]], [], [['w2', 1]], []]);
    s.api.activate('gone');
    s.api.remove('gone');
    s.api.expire('gone');
  });

  it('switches identities, clears, and follows the browser', async () => {
    const s = setup();
    s.present(note('1'));
    s.present(note('2'));
    s.api.clear();
    expect(s.heard.map(([id, event]) => [id, event.type])).toEqual([['2', 'dismissed'], ['1', 'dismissed']]);
    s.present(note('3'));
    s.switchIdentity('other');
    expect(s.api.items()).toEqual([]);
    const permissions: string[] = [];
    s.api.system$.subscribe((value) => permissions.push(value));
    s.fake.set('denied');
    expect(await s.api.requestSystemPermission()).toBe('denied');
    expect(permissions).toEqual(['granted', 'denied', 'denied']);
    expect(s.api.preferences().outside).toBe(false);
    s.api.reset();
    s.dispose();
    s.fake.set('granted');
    expect(permissions.at(-1)).toBe('denied');
  });

  it('groups with the chosen grouper or a named one, and falls back to applets', () => {
    const s = setup({}, );
    s.present(note('1'));
    expect(s.api.group(s.api.items(), 'kind')[0]?.label).toBe('Other');
    s.api.configure({ groupBy: 'gone' });
    expect(s.api.group(s.api.items())[0]?.label).toBe('Notes');
    expect(s.api.groupers.map((grouper) => grouper.id)).toEqual(['applet', 'kind', 'time', 'none']);
  });

  it('keeps labels and Never when settings change, and works without a system notifier', async () => {
    const context: NotificationsContext = { storage: memory(), isFocused: () => true, focus: vi.fn(), ask: vi.fn(async () => 'never' as const), canAsk: () => true, onDamaged: vi.fn() };
    const s = createNotifications({}, context);
    s.switchIdentity('me');
    s.sink.registerKind(APPLET(), { id: 'reminders', label: 'Reminders' });
    expect(await s.sink.requestPermission(APPLET(), 'reminders')).toBe(false);
    expect(await s.sink.requestPermission(APPLET(), 'reminders')).toBe(false);
    expect(context.ask).toHaveBeenCalledTimes(1);
    s.api.setSource('p:notes', { enabled: false });
    expect(s.api.preferences().sources['p:notes']).toMatchObject({ enabled: false, denied: true, label: 'Notes' });
    s.api.setKind('p:notes', 'reminders', { popup: false });
    expect(s.api.preferences().sources['p:notes']?.kindLabels).toEqual({ reminders: 'Reminders' });
    s.api.setSource('p:notes', { enabled: true });
    expect(s.api.preferences().sources['p:notes']?.denied).toBeUndefined();
    s.api.setKind('p:fresh', 'x', { list: false });
    expect(s.api.deliveryOf('kernl', 'x')).toEqual({ list: true, popup: true, outside: false });
    expect(await s.api.requestSystemPermission()).toBe('unsupported');
    s.sink.present(note('9', { priority: 'urgent' }), () => undefined);
    expect(s.api.items()).toHaveLength(1);
  });

  it('accepts and forgets one that shows nowhere now, and names a kind it never heard of', () => {
    const context: NotificationsContext = { storage: memory(), isFocused: () => false, focus: vi.fn(), ask: vi.fn(), canAsk: () => false, onDamaged: vi.fn() };
    const s = createNotifications({ defaults: { doNotDisturb: true } }, context);
    s.api.setKind('p:notes', 'default', { list: false });
    const heard = vi.fn();
    s.sink.present(note('1'), heard);
    expect([s.api.items(), heard.mock.calls]).toEqual([[], []]);
    s.sink.present(note('2', { kind: 'secret' }), heard);
    expect(s.api.items()[0]?.kindLabel).toBe('secret');
  });

  it('refuses past the rate limit, and lets urgent through as high', () => {
    const context: NotificationsContext = { storage: memory(), isFocused: () => false, focus: vi.fn(), ask: vi.fn(), canAsk: () => false, onDamaged: vi.fn() };
    const s = createNotifications({ limits: { perApplet: { count: 2, perMs: 1000 }, urgent: { count: 0, perMs: 1000 } }, now: () => 0, isPageVisible: () => true }, context);
    s.sink.present(note('1', { priority: 'urgent' }), () => undefined);
    expect(s.api.items()[0]?.priority).toBe('high');
    s.sink.present(note('2'), () => undefined);
    expect(() => s.sink.present(note('3'), () => undefined)).toThrow('rate limited');
  });
});

describe('the person\'s ticks and the host\'s surfaces', () => {
  it('never carries an Allow for one version into another through a tick the person did not make', async () => {
    const s = setup();
    s.api.configure({ outside: true });
    expect(await s.sink.requestPermission(APPLET(), undefined)).toBe(true);
    s.api.setKind('p:notes', 'default', { popup: false });
    expect(s.api.preferences().sources['p:notes']?.kinds.default).toEqual({ popup: false });
    s.present(note('1', { source: { ...APPLET(), applet: { ...APPLET().applet, hash: 'h2' } } }));
    expect(s.fake.shown).toEqual([]);
    s.present(note('2'));
    expect(s.fake.shown.map((entry) => entry.notice.title)).toEqual(['Notes: T2']);
  });

  it("shows on a host's own surface by the place it follows, opens from it, and withdraws it", () => {
    const shown: string[] = [];
    const withdrawn: string[] = [];
    let open: (actionId?: string) => void = () => undefined;
    const context: NotificationsContext = { storage: memory(), isFocused: () => false, focus: vi.fn(), ask: vi.fn(), canAsk: () => false, onDamaged: vi.fn() };
    const s = createNotifications({ surfaces: [{ follows: 'popup', show: (item, opened) => { shown.push(item.id); open = opened; }, withdraw: (id) => void withdrawn.push(id) }] }, context);
    const heard = vi.fn();
    s.sink.present(note('1'), heard);
    s.sink.present(note('2', { priority: 'low' }), heard);
    open('go');
    expect([shown, heard.mock.calls[0]?.[0]]).toEqual([['1'], { type: 'action', actionId: 'go' }]);
    s.sink.withdraw('2');
    s.sink.withdraw('zzz');
    expect(withdrawn).toEqual(['2']);
  });

  it('keeps the list when the same identity is signed in again', () => {
    const pubkey$ = new BehaviorSubject<string | undefined>('me');
    const context = { storage: memory(), identity: { pubkey$ }, isFocused: () => false, host: {}, ask: vi.fn(), canAsk: () => false, notify: vi.fn() } as unknown as KernelContext;
    const instance = notificationsModule().setup(context);
    instance.notifications?.present(note('1'), () => undefined);
    pubkey$.next('me');
    expect(instance.api?.items()).toHaveLength(1);
    pubkey$.next('other');
    expect(instance.api?.items()).toHaveLength(0);
    instance.dispose?.();
  });
});

describe('createPermissionAsker', () => {
  const preferences = () => {
    const store = createPreferenceStore({ storage: memory() });
    store.switchIdentity('me');
    return store;
  };

  it('asks once at a time, remembers Not now for the visit, and drops a late answer', async () => {
    let answer: (value: AskAnswer<'notify.permission'>) => void = () => undefined;
    const ask = vi.fn((question: Ask<'notify.permission'>) => {
      expect(question.facts).toEqual({ kind: { id: 'r', label: 'R' } });
      return new Promise<AskAnswer<'notify.permission'>>((resolve) => (answer = resolve));
    });
    const asker = createPermissionAsker({ preferences: preferences(), ask, canAsk: () => true, kind: () => ({ id: 'r', label: 'R' }) });
    const first = asker(APPLET(), 'r');
    const second = asker(APPLET(), 'r');
    answer('later');
    expect(await first).toBe(false);
    expect(await second).toBe(false);
    expect(await asker(APPLET(), 'r')).toBe(false);
    expect(ask).toHaveBeenCalledTimes(1);

    const store = preferences();
    store.update((current) => ({ ...current, sources: { 'p:notes': { enabled: false, kindLabels: { r: 'R' }, kinds: {} } } }));
    const allow = createPermissionAsker({ preferences: store, ask: async () => 'allow', canAsk: () => true, kind: () => undefined });
    expect(await allow(APPLET(), undefined)).toBe(true);
    expect(store.get().sources['p:notes']).toEqual({ enabled: true, allowedHash: 'h1', label: 'Notes', kindLabels: { r: 'R' }, kinds: {} });
    expect(await allow(APPLET(), undefined)).toBe(true);
    expect(await allow({ ...APPLET(), applet: { ...APPLET().applet, hash: 'changed' } }, undefined)).toBe(true);

    const aborted = { aborted: false, addEventListener: () => undefined, removeEventListener: () => undefined };
    const late = createPermissionAsker({ preferences: preferences(), ask: async () => { aborted.aborted = true; return 'allow'; }, canAsk: () => true, kind: () => undefined });
    expect(await late({ ...APPLET(), applet: { ...APPLET().applet, key: 'p:late' } }, undefined, aborted)).toBe(false);
  });
});

describe('createWebNotifier', () => {
  it('is unsupported without the browser, and quiet', async () => {
    const notifier = createWebNotifier(undefined);
    expect(notifier.permission()).toBe('unsupported');
    expect(await notifier.request()).toBe('unsupported');
    notifier.show({ tag: 't', title: 'x', silent: true, requireInteraction: false }, { click: () => undefined, close: () => undefined }).close();
    notifier.watch?.(() => undefined)();
  });

  it("shows through the browser's Notification and hears the page come back", async () => {
    const made: Array<{ title: string; options: object; onclick: ((event: never) => unknown) | null; onclose: ((event: never) => unknown) | null; closed: boolean; close(): void }> = [];
    class FakeNotification {
      static permission = 'default';
      static requestPermission = vi.fn(async () => 'granted');
      onclick: ((event: never) => unknown) | null = null;
      onclose: ((event: never) => unknown) | null = null;
      closed = false;
      constructor(readonly title: string, readonly options: object) {
        made.push(this);
      }
      close(): void {
        this.closed = true;
      }
    }
    const listeners = new Set<() => void>();
    const page = { addEventListener: (_type: 'visibilitychange', listener: () => void) => void listeners.add(listener), removeEventListener: (_type: 'visibilitychange', listener: () => void) => void listeners.delete(listener) };
    const notifier = createWebNotifier(FakeNotification as unknown as NotificationConstructorLike, page);
    expect(notifier.permission()).toBe('default');
    FakeNotification.permission = 'denied';
    expect(notifier.permission()).toBe('denied');
    expect(await notifier.request()).toBe('granted');
    const on = { click: vi.fn(), close: vi.fn() };
    const shown = notifier.show({ tag: 't', title: 'Hi', body: 'there', silent: false, requireInteraction: true }, on);
    notifier.show({ tag: 'u', title: 'Bare', silent: true, requireInteraction: false }, on);
    expect(made.map((entry) => [entry.title, entry.options])).toEqual([
      ['Hi', { tag: 't', body: 'there', silent: false, requireInteraction: true }],
      ['Bare', { tag: 'u', silent: true, requireInteraction: false }],
    ]);
    made[0]?.onclick?.(undefined as never);
    made[0]?.onclose?.(undefined as never);
    shown.close();
    expect([on.click.mock.calls.length, on.close.mock.calls.length, made[0]?.closed]).toEqual([1, 1, true]);
    const changed = vi.fn();
    const stop = notifier.watch?.(changed);
    for (const listener of listeners) listener();
    stop?.();
    expect(listeners.size).toBe(0);
    expect(changed).toHaveBeenCalledTimes(1);
  });
});

describe('notificationsModule', () => {
  it('follows the identity, tells of damaged settings, and closes', () => {
    const storage = memory();
    storage.setItem(identityPreferencesKey('me'), '{broken');
    const pubkey$ = new BehaviorSubject<string | undefined>(undefined);
    const notify = vi.fn();
    const focusApplet = vi.fn();
    const context = {
      storage,
      identity: { pubkey$ },
      isFocused: () => false,
      host: { focusApplet },
      ask: vi.fn(),
      canAsk: () => false,
      notify,
    } as unknown as KernelContext;
    const instance = notificationsModule().setup(context);
    pubkey$.next('me');
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ kind: 'notifications.preferences-damaged' }));
    instance.notifications?.present(note('1', { source: { origin: 'shell', owner: 'x', windowId: 'w3' } }), () => undefined);
    instance.api?.activate('1');
    expect(focusApplet).toHaveBeenCalledWith('w3');
    instance.dispose?.();
    pubkey$.next('again');
  });
});
