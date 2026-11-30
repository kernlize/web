import { describe, expect, it, vi } from 'vitest';
import type { NotifyPresentation } from '@kehto/services';
import { createHostSink } from './host-sink.js';
import { appletSourceOf } from './source.js';
import { KERNEL_NOTICE_KINDS, createNotificationRouter } from './router.js';
import { NOTIFICATION_PRIORITIES, NotificationRefused, type AppletSource, type NotificationSink } from './types.js';

const SOURCE: AppletSource = { origin: 'applet', windowId: 'w1', applet: { key: 'p:chat', title: 'Chat', dTag: 'chat', hash: 'h' }, sealed: false };

function recordingSink(): NotificationSink & { calls: unknown[][] } {
  const calls: unknown[][] = [];
  return {
    calls,
    present: (notification, interact) => void calls.push(['present', notification, interact]),
    withdraw: (id) => void calls.push(['withdraw', id]),
    badge: (windowId, count) => void calls.push(['badge', windowId, count]),
    registerKind: (source, kind) => void calls.push(['kind', source.origin, kind.id]),
    requestPermission: async () => true,
    release: (windowId) => void calls.push(['release', windowId]),
  };
}

const presentation = (message: Record<string, unknown>, emit = vi.fn()): NotifyPresentation =>
  ({ windowId: 'w1', notificationId: 'shell-1', message: { type: 'notify.send', id: 'm1', title: 'Hi', ...message }, emit, signal: new AbortController().signal }) as unknown as NotifyPresentation;

describe('createNotificationRouter', () => {
  it('orders priorities and names the kernel kinds', () => {
    expect(NOTIFICATION_PRIORITIES).toEqual(['low', 'normal', 'high', 'urgent']);
    expect(KERNEL_NOTICE_KINDS[0]?.id).toBe('kernel.firewall-storage');
    expect(new NotificationRefused('rate limited')).toMatchObject({ name: 'NotificationRefused', message: 'rate limited', reason: 'rate limited' });
  });

  it('holds notices until a sink is attached, at most twenty, and lets one be taken back while held', () => {
    const router = createNotificationRouter({ host: { notify: vi.fn() }, now: () => 7, sourceOf: () => SOURCE });
    router.declare('shell', [{ id: 'shell.saved', label: 'Saved', defaultPriority: 'low' }]);
    for (let i = 0; i < 22; i += 1) router.notify('shell', { kind: 'shell.saved', title: `n${i}` });
    const taken = router.notify('shell', { kind: 'shell.saved', title: 'gone', body: 'b', windowId: 'w1', priority: 'high', actions: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }, { id: 'c', label: 'C' }, { id: 'd', label: 'D' }] });
    taken.withdraw();
    const sink = recordingSink();
    router.attach(sink);
    const presented = sink.calls.filter((call) => call[0] === 'present').map((call) => (call[1] as { title: string; priority: string; at: number }));
    expect(presented).toHaveLength(19);
    expect(presented[0]).toMatchObject({ title: 'n3', priority: 'low', at: 7 });
    expect(sink.calls).toContainEqual(['kind', 'shell', 'shell.saved']);
    expect(presented.map((item) => item.title)).not.toContain('gone');
  });

  it('refuses an undeclared kind, one of another owner, and one outside its owner\'s name', () => {
    const router = createNotificationRouter({ host: { notify: vi.fn() }, sourceOf: () => undefined });
    router.declare('a', [{ id: 'a.one', label: 'One' }]);
    expect(() => router.notify('b', { kind: 'a.one', title: 'x' })).toThrow('invalid:notice-undeclared:a.one');
    expect(() => router.notify('a', { kind: 'a.two', title: 'x' })).toThrow('invalid:notice-undeclared:a.two');
    expect(() => router.declare('a', [{ id: 'b.one', label: 'x' }])).toThrow('invalid:notice-kind:b.one');
  });

  it("routes an applet's notification, its interactions, and the shell's", () => {
    const router = createNotificationRouter({ host: { notify: vi.fn() }, sourceOf: (windowId) => (windowId === 'w1' ? SOURCE : undefined) });
    const sink = recordingSink();
    router.declare('shell', [{ id: 'shell.saved', label: 'Saved' }]);
    router.attach(sink);
    expect(router.service.controls).toEqual(['toasts', 'badges', 'actions', 'channels', 'system']);
    expect(router.service.generateId?.()).toBe('notify-1');
    const emit = vi.fn();
    router.service.present?.(presentation({ channel: 'r', priority: 'high', body: 'b', actions: [{ id: 'x', label: 'X' }] }, emit));
    router.service.present?.(presentation({}, emit));
    const [, first, interact] = sink.calls.find((call) => call[0] === 'present') as [string, { kind: string; priority: string; body: string }, (event: unknown) => void];
    expect(first).toMatchObject({ kind: 'r', priority: 'high', body: 'b' });
    interact({ type: 'clicked' });
    interact({ type: 'action', actionId: 'x' });
    interact({ type: 'dismissed', reason: 'user' });
    expect(emit.mock.calls.map(([message]) => message.type)).toEqual(['notify.clicked', 'notify.action', 'notify.dismissed']);
    expect(() => router.service.present?.({ ...presentation({}), windowId: 'gone' })).toThrow('permission denied');

    const onClick = vi.fn();
    const onAction = vi.fn();
    router.notify('shell', { kind: 'shell.saved', title: 'S', onClick, onAction });
    router.notify('shell', { kind: 'shell.saved', title: 'Plain' });
    const shellCalls = sink.calls.filter((call) => call[0] === 'present').slice(2) as Array<[string, unknown, (event: unknown) => void]>;
    shellCalls[0]?.[2]({ type: 'clicked' });
    shellCalls[0]?.[2]({ type: 'action', actionId: 'go' });
    shellCalls[0]?.[2]({ type: 'dismissed', reason: 'user' });
    shellCalls[1]?.[2]({ type: 'clicked' });
    shellCalls[1]?.[2]({ type: 'action', actionId: 'go' });
    expect([onClick.mock.calls.length, onAction.mock.calls]).toEqual([1, [['go']]]);
  });

  it('forwards dismissals, badges, channels, permission and window release', async () => {
    const router = createNotificationRouter({ host: { notify: vi.fn() }, sourceOf: (windowId) => (windowId === 'w1' ? SOURCE : undefined) });
    expect(router.service.dismiss?.('w1', 'x')).toBeUndefined();
    expect(await router.service.requestPermission?.('w1')).toBe(false);
    const sink = recordingSink();
    router.attach(sink);
    router.service.dismiss?.('w1', 'shell-1');
    router.service.setBadge?.('w1', 3);
    router.service.registerChannel?.('w1', { type: 'notify.channel.register', channelId: 'r', label: 'R', description: 'd', defaultPriority: 'low' });
    router.service.registerChannel?.('w1', { type: 'notify.channel.register', channelId: 's', label: 'S' });
    router.service.registerChannel?.('gone', { type: 'notify.channel.register', channelId: 'r', label: 'R' });
    router.service.destroyWindow?.('w1');
    expect(await router.service.requestPermission?.('w1', 'r')).toBe(true);
    expect(await router.service.requestPermission?.('gone')).toBe(false);
    expect(sink.calls).toEqual([['withdraw', 'shell-1'], ['badge', 'w1', 3], ['kind', 'applet', 'r'], ['kind', 'applet', 's'], ['release', 'w1']]);
  });

  it("swallows a refusal of the shell's own notice, held or not", () => {
    const router = createNotificationRouter({ host: { notify: vi.fn() }, sourceOf: () => undefined });
    router.declare('shell', [{ id: 'shell.saved', label: 'Saved' }]);
    router.notify('shell', { kind: 'shell.saved', title: 'held' });
    const refusing: NotificationSink = { ...recordingSink(), present: () => { throw new NotificationRefused('permission denied'); } };
    expect(() => router.attach(refusing)).not.toThrow();
    expect(() => router.notify('shell', { kind: 'shell.saved', title: 'now' })).not.toThrow();
  });

  it('falls back to the host, which draws applets as info and the shell as a warning', async () => {
    const notify = vi.fn();
    const router = createNotificationRouter({ host: { notify }, sourceOf: () => SOURCE });
    router.declare('shell', [{ id: 'shell.saved', label: 'Saved' }]);
    router.attach(undefined);
    expect(router.service.controls).toEqual(['toasts']);
    router.service.present?.(presentation({ body: 'b' }));
    router.notify('shell', { kind: 'shell.saved', title: 'S' });
    expect(notify.mock.calls.map(([notice]) => notice)).toEqual([
      { title: 'Hi', body: 'b', windowId: 'w1', tone: 'info' },
      { title: 'S', tone: 'warning' },
    ]);
    const sink = createHostSink({ notify });
    sink.withdraw('x');
    sink.badge('w', 1);
    sink.registerKind(SOURCE, { id: 'k', label: 'K' });
    sink.release('w');
    expect(await sink.requestPermission(SOURCE, undefined)).toBe(false);
  });
});

describe('appletSourceOf', () => {
  it("names a window's applet by its publisher, or as built in, and says whether it is sealed", () => {
    const summary = { title: 'Chat', publisher: 'pub', identity: { dTag: 'chat', hash: 'h' } };
    expect(appletSourceOf('w1', undefined)).toBeUndefined();
    expect(appletSourceOf('w1', { summary, domains: ['dm'] } as never)).toEqual({ origin: 'applet', windowId: 'w1', applet: { key: 'pub:chat', title: 'Chat', dTag: 'chat', hash: 'h' }, sealed: true });
    expect(appletSourceOf('w2', { summary: { ...summary, builtin: true }, domains: [] } as never)?.applet.key).toBe('builtin:chat');
  });
});
