import { describe, expect, it, vi } from 'vitest';
import { BehaviorSubject } from 'rxjs';
import type { KernlNotification, NotificationSource } from '@kernlize/kernel';
import { BUILTIN_GROUPERS, groupNotifications } from './grouping.js';
import { createHistory, type StoredNotification } from './history.js';
import { defaultDelivery, isAllowed, resolveDelivery, sourceKeyOf, type PolicyInput } from './policy.js';
import { DEFAULT_POPUP_LIFETIMES, createPopupQueue } from './popups.js';
import { DEFAULT_NOTIFICATION_PREFERENCES, type NotificationPreferences } from './preferences.js';
import { createRateLimiter } from './rate-limit.js';
import { DEFAULT_KIND, createSourceRegistry } from './sources.js';

const APPLET: NotificationSource = { origin: 'applet', windowId: 'w1', applet: { key: 'p:notes', title: 'Notes', dTag: 'notes', hash: 'h1' }, sealed: false };
const SHELL: NotificationSource = { origin: 'shell', owner: 'shell' };

const notification = (over: Partial<KernlNotification> = {}): KernlNotification => ({ id: 'n1', source: APPLET, kind: 'default', title: 'Hi', priority: 'normal', actions: [], at: 0, ...over });
const stored = (over: Partial<StoredNotification> = {}): StoredNotification => ({
  ...notification(),
  read: false,
  delivery: { list: true, popup: true, outside: false },
  sourceKey: 'p:notes',
  sourceLabel: 'Notes',
  kindLabel: 'Other',
  ...over,
});
const input = (over: Partial<PolicyInput> = {}, preferences: Partial<NotificationPreferences> = {}): PolicyInput => ({
  notification: notification(),
  preferences: { ...DEFAULT_NOTIFICATION_PREFERENCES, ...preferences },
  kind: undefined,
  system: 'granted',
  focused: false,
  pageVisible: false,
  ...over,
});
const delivered = (decision: ReturnType<typeof resolveDelivery>) => (decision.refused ? 'refused' : decision.delivery);

describe('policy', () => {
  it('names sources and allowed applets', () => {
    expect(sourceKeyOf({ source: SHELL })).toBe('kernl');
    expect(isAllowed({ source: SHELL }, { enabled: true, kinds: {}, allowedHash: 'h1' })).toBe(false);
    expect(isAllowed({ source: APPLET }, { enabled: true, kinds: {}, allowedHash: 'other' })).toBe(false);
  });

  it('gives each kind its quiet default', () => {
    expect(defaultDelivery('applet', { id: 'a', label: 'A', audience: 'developer' }, true)).toEqual({ list: false, popup: false, outside: false });
    expect(defaultDelivery('applet', { id: 'a', label: 'A', defaultPriority: 'low' }, true)).toEqual({ list: true, popup: false, outside: false });
    expect(defaultDelivery('applet', { id: 'a', label: 'A', defaultPriority: 'urgent' }, false)).toEqual({ list: true, popup: true, outside: false });
    expect(defaultDelivery('applet', undefined, true)).toEqual({ list: true, popup: true, outside: true });
    expect(defaultDelivery('shell', undefined, false)).toEqual({ list: true, popup: true, outside: false });
    expect(defaultDelivery('shell', { id: 'a', label: 'A', defaultPriority: 'high' }, false)).toEqual({ list: true, popup: true, outside: true });
  });

  it('refuses only on the standing choice, and narrows on everything else', () => {
    expect(delivered(resolveDelivery(input({}, { sources: { 'p:notes': { enabled: false, kinds: {} } } })))).toBe('refused');
    expect(delivered(resolveDelivery(input({}, { sources: { 'p:notes': { enabled: true, denied: true, kinds: {} } } })))).toBe('refused');
    expect(delivered(resolveDelivery(input({ kind: { id: 'default', label: 'x', audience: 'developer' } })))).toBe('refused');
    expect(delivered(resolveDelivery(input({}, { held: true })))).toEqual({ list: true, popup: false, outside: false });
    expect(delivered(resolveDelivery(input({ notification: notification({ priority: 'low' }) })))).toEqual({ list: true, popup: false, outside: false });
    expect(delivered(resolveDelivery(input({ focused: true })))).toEqual({ list: true, popup: false, outside: false });
    expect(delivered(resolveDelivery(input({}, { popups: false })))).toEqual({ list: true, popup: false, outside: false });
    expect(delivered(resolveDelivery(input({}, { doNotDisturb: true, sources: { 'p:notes': { enabled: true, kinds: { default: { list: false, popup: true, outside: false } } } } })))).toEqual({ list: false, popup: false, outside: false });
  });

  it('sends outside kernl only with the switch, the browser and a hidden page', () => {
    const allowed = { 'p:notes': { enabled: true, allowedHash: 'h1', kinds: {} } };
    expect(delivered(resolveDelivery(input({}, { outside: true, sources: allowed })))).toEqual({ list: true, popup: true, outside: true });
    expect(delivered(resolveDelivery(input({ pageVisible: true }, { outside: true, sources: allowed })))).toMatchObject({ outside: false });
    expect(delivered(resolveDelivery(input({ system: 'default' }, { outside: true, sources: allowed })))).toMatchObject({ outside: false });
    expect(delivered(resolveDelivery(input({}, { outside: false, sources: allowed })))).toMatchObject({ outside: false });
  });

  it('lets urgent break do not disturb only for kernl and allowed applets', () => {
    const urgent = notification({ priority: 'urgent' });
    const quiet = resolveDelivery(input({ notification: urgent }, { doNotDisturb: true }));
    expect(quiet).toEqual({ refused: false, delivery: { list: true, popup: false, outside: false }, urgent: false });
    const allowed = resolveDelivery(input({ notification: urgent }, { doNotDisturb: true, sources: { 'p:notes': { enabled: true, allowedHash: 'h1', kinds: {} } } }));
    expect(allowed).toMatchObject({ urgent: true, delivery: { popup: true } });
    const shell = resolveDelivery(input({ notification: notification({ priority: 'urgent', source: SHELL }) }, { doNotDisturb: true, urgentBreaksThrough: false }));
    expect(shell).toMatchObject({ urgent: true, delivery: { popup: false } });
  });

  it("clips a host's stage to what it was given", () => {
    const widen = vi.fn(() => ({ list: true, popup: true, outside: true }));
    const mute = () => ({ list: false, popup: false, outside: false });
    expect(delivered(resolveDelivery(input({ focused: true }), [widen]))).toEqual({ list: true, popup: false, outside: false });
    expect(delivered(resolveDelivery(input(), [mute]))).toEqual({ list: false, popup: false, outside: false });
    const loud = input({}, { outside: true, sources: { 'p:notes': { enabled: true, allowedHash: 'h1', kinds: {} } } });
    expect(delivered(resolveDelivery(loud, [widen]))).toEqual({ list: true, popup: true, outside: true });
    expect(delivered(resolveDelivery(loud, [mute]))).toEqual({ list: false, popup: false, outside: false });
  });
});

describe('grouping', () => {
  const now = new Date(2026, 10, 30, 12).getTime();
  const items = [
    stored({ id: 'a', at: now - 1000, title: 'Hi' }),
    stored({ id: 'b', at: now - 2000, title: 'Hi', read: true }),
    stored({ id: 'c', at: now - 26 * 3_600_000, sourceKey: 'kernl', sourceLabel: 'kernl', kind: 'shell.problem', kindLabel: 'Problems', source: SHELL }),
    stored({ id: 'd', at: now - 5 * 86_400_000, kind: 'reminders', kindLabel: 'Reminders', title: 'Water' }),
  ];
  const by = (id: string) => BUILTIN_GROUPERS.find((grouper) => grouper.id === id)!;

  it('groups by applet and folds repeats', () => {
    const groups = groupNotifications(items, by('applet'), { foldRepeats: true, now });
    expect(groups.map((group) => [group.label, group.items.map((item) => `${item.id}+${item.folded}`), group.unread])).toEqual([
      ['Notes', ['a+1', 'd+0'], 2],
      ['kernl', ['c+0'], 1],
    ]);
  });

  it('groups by kind, by time and not at all', () => {
    expect(groupNotifications(items, by('kind'), { foldRepeats: false, now }).map((group) => group.label)).toEqual(['Other', 'Problems', 'Reminders']);
    expect(groupNotifications(items, by('time'), { foldRepeats: false, now }).map((group) => group.label)).toEqual(['Today', 'Yesterday', 'Earlier']);
    const none = groupNotifications(items, by('none'), { foldRepeats: false, now });
    expect(none).toHaveLength(1);
    expect(none[0]?.items).toHaveLength(4);
  });
});

describe('history', () => {
  it('keeps the newest, caps the list and marks read', () => {
    const history = createHistory(2);
    const unread: number[] = [];
    history.unread$.subscribe((count) => unread.push(count));
    expect(history.add(stored({ id: 'a' }))).toEqual([]);
    history.add(stored({ id: 'b' }));
    expect(history.add(stored({ id: 'c' })).map((item) => item.id)).toEqual(['a']);
    expect(history.items().map((item) => item.id)).toEqual(['c', 'b']);
    history.markRead(['b']);
    history.markRead(['b']);
    expect(history.get('b')?.read).toBe(true);
    history.markRead();
    expect(unread.at(-1)).toBe(0);
    expect(history.remove('zzz')).toBeUndefined();
    expect(history.remove('c')?.id).toBe('c');
    expect(history.clear().map((item) => item.id)).toEqual(['b']);
    expect(history.clear()).toEqual([]);
  });
});

describe('pop-ups', () => {
  it('shows three at most, lets each go after its time, and keeps urgent', () => {
    const timers: Array<[() => void, number]> = [];
    const expired: string[] = [];
    const popups = createPopupQueue({ lifetimes: DEFAULT_POPUP_LIFETIMES, schedule: (run, ms) => void timers.push([run, ms]), onExpire: (id) => void expired.push(id) });
    popups.show(stored({ id: 'u', priority: 'urgent' }), true);
    popups.show(stored({ id: 'h', priority: 'high' }), false);
    popups.show(stored({ id: 'f', priority: 'urgent' }), false);
    popups.show(stored({ id: 'n' }), false);
    expect(popups.items().map((item) => item.id)).toEqual(['n', 'f', 'h']);
    expect(expired).toEqual(['u']);
    expect(timers.map(([, ms]) => ms)).toEqual([12_000, 12_000, 6000]);
    timers[0]?.[0]();
    expect(expired).toEqual(['u', 'h']);
    expect(popups.remove('h')).toBe(false);
    popups.clear();
    popups.clear();
    expect(popups.items()).toEqual([]);
    timers[2]?.[0]();
    expect(expired).toEqual(['u', 'h']);
  });
});

describe('rate limits', () => {
  it('refuses past the limit and lets urgent through as high past its own', () => {
    let now = 0;
    const limiter = createRateLimiter({ perApplet: { count: 3, perMs: 1000 }, urgent: { count: 1, perMs: 1000 } }, () => now);
    expect(limiter.take('a', true)).toBe('ok');
    expect(limiter.take('a', true)).toBe('not-urgent');
    expect(limiter.take('a', false)).toBe('ok');
    expect(limiter.take('a', false)).toBe('limited');
    expect(limiter.take('b', false)).toBe('ok');
    now = 1500;
    expect(limiter.take('a', true)).toBe('ok');
  });
});

describe('sources', () => {
  it('lists what was heard, then what the person saved, with kernl last', () => {
    const preferences = new BehaviorSubject<NotificationPreferences>({
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      sources: {
        'p:pulse': { enabled: false, label: 'Pulse', kindLabels: { pings: 'Pings' }, kinds: { pings: { list: true, popup: false, outside: false }, other: { list: true, popup: true, outside: false } } },
        'p:notes': { enabled: true, label: 'Notes', kinds: {} },
        'p:nameless': { enabled: true, kinds: {} },
        kernl: { enabled: true, label: 'kernl', kinds: { 'shell.saved': { list: true, popup: false, outside: false } } },
      },
    });
    const registry = createSourceRegistry(preferences);
    registry.note(APPLET, DEFAULT_KIND, false);
    registry.note(APPLET, { id: 'default', label: 'Renamed' }, false);
    registry.note(APPLET, { id: 'reminders', label: 'Reminders' }, true);
    registry.note(APPLET, { id: 'reminders', label: 'Reminders, again' }, true);
    let listed: readonly { key: string; label: string; kinds: readonly { label: string }[] }[] = [];
    registry.sources$.subscribe((sources) => (listed = sources));
    expect(listed.map((source) => [source.key, source.label, source.kinds.map((kind) => kind.label)])).toEqual([
      ['p:notes', 'Notes', ['Other', 'Reminders, again']],
      ['p:pulse', 'Pulse', ['Pings', 'other']],
      ['kernl', 'kernl', ['shell.saved']],
    ]);
    registry.note(SHELL, { id: 'shell.problem', label: 'Problems' }, true);
    expect(registry.kind('p:notes', 'reminders')?.label).toBe('Reminders, again');
    expect(registry.label('kernl')).toBe('kernl');
    expect(registry.label('p:none')).toBeUndefined();
  });
});
