import { expect, vi } from 'vitest';
import { Given, Then, When } from 'quickpickle';
import { notificationsModule, type Ask, type KernlModule, type NotificationsApi, type SystemNotice, type SystemNotifier, type SystemPermission } from '@kernlize/core';
import { attempt, scratch, type CoreWorld } from './world.js';
import { blobFetcher, boot, k, settle } from './kernl.js';

/** What a notifications scenario controls and records around the shell. */
interface NotifyScratch {
  permission: SystemPermission;
  visible: boolean;
  focused: boolean;
  answer: 'allow' | 'later' | 'never' | 'none';
  asked: Ask<'notify.permission'>[];
  shown: SystemNotice[];
  timers: Array<() => void>;
  focusRequests: string[];
  actions: string[];
  sent: number;
  perApplet: number;
}

function n(world: CoreWorld): NotifyScratch {
  const value = scratch(world).notify as NotifyScratch | undefined;
  if (value) return value;
  const fresh: NotifyScratch = { permission: 'default', visible: true, focused: false, answer: 'none', asked: [], shown: [], timers: [], focusRequests: [], actions: [], sent: 0, perApplet: 10 };
  scratch(world).notify = fresh;
  return fresh;
}

function api(world: CoreWorld): NotificationsApi {
  const value = (k(world).kernl as unknown as { notifications?: NotificationsApi }).notifications;
  if (!value) throw new Error('compose the notifications module first');
  return value;
}

function fakeSystem(world: CoreWorld): SystemNotifier {
  return {
    permission: () => n(world).permission,
    request: async () => n(world).permission,
    show(notice) {
      n(world).shown.push(notice);
      return { close: () => undefined };
    },
  };
}

function notificationsFor(world: CoreWorld): KernlModule<'notifications', NotificationsApi> {
  return notificationsModule({
    system: fakeSystem(world),
    isPageVisible: () => n(world).visible,
    schedule: (callback) => void n(world).timers.push(callback),
    // Read on every notification, so a scenario can lower it after the shell is composed.
    limits: {
      get perApplet() {
        return { count: n(world).perApplet, perMs: 60_000 };
      },
      urgent: { count: 2, perMs: 60_000 },
    },
  });
}

function bootWith(world: CoreWorld, modules: readonly KernlModule<string, unknown>[], notices: readonly { id: string; label: string }[] = [], drawsAsk = true): void {
  const state = n(world);
  boot(world, { modules, notices }, {
    ...blobFetcher(world),
    getVisibility: () => ({ visible: true, focused: state.focused }),
    focusApplet: (windowId) => void state.focusRequests.push(windowId),
    asks: drawsAsk
      ? {
          'notify.permission': (ask) => {
            state.asked.push(ask);
            return state.answer === 'none' ? undefined : state.answer;
          },
        }
      : {},
  });
}

const port = (world: CoreWorld): MessagePort => {
  const value = k(world).channel?.port1;
  if (!value) throw new Error('hello first');
  return value;
};

async function send(world: CoreWorld, payload: Record<string, unknown>): Promise<void> {
  n(world).sent += 1;
  port(world).postMessage({ type: 'notify.send', id: `send-${n(world).sent}`, ...payload });
  await settle();
}

const received = (world: CoreWorld, type: string): Array<Record<string, unknown>> => k(world).received.filter((entry) => entry.type === type);
const lastResult = (world: CoreWorld): Record<string, unknown> | undefined => received(world, 'notify.send.result').at(-1);

/** The reply to the latest send, once it has come: a refusal takes longer than an acceptance. */
async function expectLastResult(world: CoreWorld, expected: Record<string, unknown>): Promise<void> {
  await vi.waitFor(() => {
    expect(lastResult(world)?.id).toBe(`send-${n(world).sent}`);
    expect(lastResult(world)).toEqual(expect.objectContaining(expected));
  });
}
const itemTitled = (world: CoreWorld, title: string) => {
  const item = api(world).items().find((entry) => entry.title === title);
  if (!item) throw new Error(`no notification "${title}"`);
  return item;
};
const appletKey = (world: CoreWorld): string => {
  const summary = k(world).summary;
  if (!summary) throw new Error('mount first');
  return `${summary.publisher}:${summary.identity.dTag}`;
};

Given('a kernl shell with the notifications module', (world: CoreWorld) => bootWith(world, [notificationsFor(world)]));

Given('a kernl shell with the notifications module whose person answers {string}', (world: CoreWorld, answer: 'allow' | 'later' | 'never') => {
  n(world).answer = answer;
  bootWith(world, [notificationsFor(world)]);
});

Given('a kernl shell with the notifications module and nothing to draw the question', (world: CoreWorld) => bootWith(world, [notificationsFor(world)], [], false));

Given('a kernl shell with the notifications module and the host kind {string}', (world: CoreWorld, kind: string) => {
  bootWith(world, [notificationsFor(world)], [{ id: kind, label: kind }]);
});

Given('a kernl shell with the notifications module and a module that says {string} as it sets up', (world: CoreWorld, title: string) => {
  const greeter: KernlModule<'greeter'> = {
    id: 'greeter',
    notices: [{ id: 'greeter.hello', label: 'Greetings' }],
    setup(context) {
      context.notify({ kind: 'greeter.hello', title });
      return {};
    },
  };
  bootWith(world, [greeter, notificationsFor(world)]);
});

When('a kernl shell is composed with a module declaring the kind {string}', async (world: CoreWorld, kind: string) => {
  const stray: KernlModule<'stray'> = { id: 'stray', notices: [{ id: kind, label: kind }], setup: () => ({}) };
  await attempt(world, () => bootWith(world, [stray]));
});

When('a kernl shell is composed with two notifications modules', async (world: CoreWorld) => {
  const first = notificationsFor(world);
  const second: KernlModule<'second'> = { id: 'second', setup: (context) => ({ notifications: first.setup(context).notifications }) };
  await attempt(world, () => bootWith(world, [first, second]));
});

Given("a kernl shell with kernl's modules whose list opens as a drawer", (world: CoreWorld) => {
  boot(world, { notifications: { defaults: { layout: 'drawer' } } }, blobFetcher(world));
});

Then('the notification list opens as a drawer', (world: CoreWorld) => {
  expect(api(world).preferences().layout).toBe('drawer');
});

Then('it was refused with {string}', (world: CoreWorld, reason: string) => {
  expect(scratch(world).errors.map((error) => error.message)).toContain(reason);
});

Given('the browser allows notifications and the page is hidden', (world: CoreWorld) => {
  n(world).permission = 'granted';
  n(world).visible = false;
});

Given('the browser allows notifications and the page is visible', (world: CoreWorld) => {
  n(world).permission = 'granted';
  n(world).visible = true;
});

Given('outside kernl is on', async (world: CoreWorld) => {
  await api(world).requestSystemPermission();
  expect(api(world).preferences().outside).toBe(true);
});

Given('the person allowed {string}', async (world: CoreWorld, _title: string) => {
  n(world).answer = 'allow';
  port(world).postMessage({ type: 'notify.permission.request', id: 'allow-1' });
  await settle();
});

Given('the module allows {int} notifications a minute from one applet', (world: CoreWorld, count: number) => {
  n(world).perApplet = count;
});

Given('the person is in the applet\'s window', (world: CoreWorld) => {
  n(world).focused = true;
  k(world).handle?.setVisibility({ visible: true, focused: true });
});

When('the applet sends the notification {string} with the body {string}', (world: CoreWorld, title: string, body: string) => send(world, { title, body }));

When('the applet sends a(n) {string} notification {string}', (world: CoreWorld, priority: string, title: string) => send(world, { title, priority }));

When('the applet sends {string} with the actions {string}', (world: CoreWorld, title: string, actions: string) => {
  return send(world, { title, actions: actions.split(',').map((id) => ({ id, label: id })) });
});

When('the applet sends {int} notifications in a minute', async (world: CoreWorld, count: number) => {
  for (let i = 0; i < count; i += 1) await send(world, { title: `Ping ${i}` });
});

When('the applet registers the channel {string} labelled {string} at {string}', async (world: CoreWorld, channelId: string, label: string, priority: string) => {
  port(world).postMessage({ type: 'notify.channel.register', channelId, label, defaultPriority: priority });
  await settle();
});

When('the applet asks for permission to notify', async (world: CoreWorld) => {
  port(world).postMessage({ type: 'notify.permission.request', id: `permission-${received(world, 'notify.permission.result').length}` });
  await settle();
});

When('the applet dismisses its notification', async (world: CoreWorld) => {
  port(world).postMessage({ type: 'notify.dismiss', notificationId: lastResult(world)?.notificationId });
  await settle();
});

When('the applet sets its badge to {int}', async (world: CoreWorld, count: number) => {
  port(world).postMessage({ type: 'notify.badge', count });
  await settle();
});

When('the host raises a notice of the undeclared kind {string}', async (world: CoreWorld, kind: string) => {
  await attempt(world, () => k(world).kernl.notify({ kind, title: 'Nothing' }));
});

When('the host raises a {string} notice {string}', (world: CoreWorld, kind: string, title: string) => {
  k(world).kernl.notify({ kind, title });
});

When('the host raises a {string} notice {string} and takes it back', (world: CoreWorld, kind: string, title: string) => {
  k(world).kernl.notify({ kind, title }).withdraw();
});

When('the host raises a {string} notice {string} with the action {string}', (world: CoreWorld, kind: string, title: string, action: string) => {
  k(world).kernl.notify({ kind, title, actions: [{ id: action, label: action }], onAction: (id) => void n(world).actions.push(id) });
});

When('the person mutes {string}', (world: CoreWorld, _title: string) => api(world).setSource(appletKey(world), { enabled: false }));

When('the person unticks {string} for {string} kind {string}', (world: CoreWorld, places: string, _title: string, kind: string) => {
  api(world).setKind(appletKey(world), kind, Object.fromEntries(places.split(',').map((place) => [place, false])));
});

When('the person turns on do not disturb', (world: CoreWorld) => api(world).configure({ doNotDisturb: true }));

When('the person opens {string}', async (world: CoreWorld, title: string) => {
  api(world).activate(itemTitled(world, title).id);
  await settle();
});

When('the person chooses {string} on {string}', async (world: CoreWorld, action: string, title: string) => {
  api(world).activate(itemTitled(world, title).id, action);
  await settle();
});

When('the person removes {string}', async (world: CoreWorld, title: string) => {
  api(world).remove(itemTitled(world, title).id);
  await settle();
});

When('the person clears the list', async (world: CoreWorld) => {
  api(world).clear();
  await settle();
});

When('the pop-up runs out', async (world: CoreWorld) => {
  for (const run of n(world).timers.splice(0)) run();
  await settle();
});

Then("the applet's notification was accepted", (world: CoreWorld) => expectLastResult(world, { notificationId: expect.any(String) }));

Then("the applet's notification was refused with {string}", (world: CoreWorld, error: string) => expectLastResult(world, { error }));

Then('the last was refused with {string}', (world: CoreWorld, error: string) => expectLastResult(world, { error }));

Then('the person was told {string} by the applet {string}', (world: CoreWorld, title: string, applet: string) => {
  const notifications = (k(world).kernl as unknown as { notifications?: NotificationsApi }).notifications;
  if (notifications) {
    expect(notifications.items()).toContainEqual(expect.objectContaining({ title, sourceLabel: applet }));
    return;
  }
  const windowId = k(world).handle?.windowId;
  expect(k(world).record.notices).toContainEqual(expect.objectContaining({ title, windowId }));
  expect(k(world).summary?.title).toBe(applet);
});

Then('the host was told {string} with the body {string} for the applet\'s window', (world: CoreWorld, title: string, body: string) => {
  expect(k(world).record.notices).toContainEqual({ title, body, windowId: k(world).handle?.windowId, tone: 'info' });
});

Then('the applet was told the shell offers {string}', (world: CoreWorld, controls: string) => {
  expect(received(world, 'notify.controls').at(-1)?.controls).toEqual(controls.split(','));
});

Then('the applet was told permission is {string}', (world: CoreWorld, state: string) => {
  expect(received(world, 'notify.permission.result').at(-1)?.granted).toBe(state === 'granted');
});

Then('the person was asked {string}', (world: CoreWorld, title: string) => {
  expect(n(world).asked.map((ask) => ask.defaultText.title)).toContain(title);
});

Then('the person was asked {int} time(s)', (world: CoreWorld, count: number) => {
  expect(n(world).asked).toHaveLength(count);
});

Then('the notification list is empty', async (world: CoreWorld) => {
  await settle();
  expect(api(world).items()).toEqual([]);
});

Then('the notification list holds {string} from {string}', (world: CoreWorld, title: string, source: string) => {
  expect(api(world).items()).toContainEqual(expect.objectContaining({ title, sourceLabel: source }));
});

Then('{string} pops up', async (world: CoreWorld, title: string) => {
  const popups = await new Promise<readonly { title: string }[]>((resolve) => api(world).popups$.subscribe(resolve).unsubscribe());
  expect(popups.map((item) => item.title)).toContain(title);
});

Then('nothing pops up', async (world: CoreWorld) => {
  let popups: readonly unknown[] = [];
  api(world).popups$.subscribe((value) => (popups = value)).unsubscribe();
  expect(popups).toEqual([]);
});

Then('nothing was shown outside kernl', (world: CoreWorld) => {
  expect(n(world).shown).toEqual([]);
});

Then('{string} was shown outside kernl with the body {string}', (world: CoreWorld, title: string, body: string) => {
  expect(n(world).shown).toContainEqual(expect.objectContaining({ title, body }));
});

Then('{string} kind {string} shows in {string}', (world: CoreWorld, _title: string, kind: string, places: string) => {
  const delivery = api(world).deliveryOf(appletKey(world), kind);
  expect(Object.entries(delivery).filter(([, on]) => on).map(([place]) => place)).toEqual(places.split(','));
});

Then('the applet was told {string}', (world: CoreWorld, type: string) => {
  expect(received(world, type)).not.toEqual([]);
});

Then('the applet was not told {string}', (world: CoreWorld, type: string) => {
  expect(received(world, type)).toEqual([]);
});

Then('the applet was told it chose {string}', (world: CoreWorld, actionId: string) => {
  expect(received(world, 'notify.action').at(-1)?.actionId).toBe(actionId);
});

Then('the host heard the action {string}', (world: CoreWorld, action: string) => {
  expect(n(world).actions).toEqual([action]);
});

Then("the host was asked to bring the applet's window forward", (world: CoreWorld) => {
  expect(n(world).focusRequests).toEqual([k(world).handle?.windowId]);
});

Then('{string} is read', (world: CoreWorld, title: string) => {
  expect(itemTitled(world, title).read).toBe(true);
});

Then("the applet's window has the badge {int}", async (world: CoreWorld, count: number) => {
  let badges = new Map<string, number>() as ReadonlyMap<string, number>;
  api(world).badges$.subscribe((value) => (badges = value)).unsubscribe();
  expect(badges.get(k(world).handle?.windowId ?? '')).toBe(count);
});

Then('no window has a badge', async (world: CoreWorld) => {
  await settle();
  let badges = new Map<string, number>() as ReadonlyMap<string, number>;
  api(world).badges$.subscribe((value) => (badges = value)).unsubscribe();
  expect(badges.size).toBe(0);
});

Then('grouped by {string} the list shows {int} group {string} with {int} item folding {int}', (world: CoreWorld, by: string, groups: number, label: string, items: number, folded: number) => {
  const grouped = api(world).group(api(world).items(), by);
  expect(grouped).toHaveLength(groups);
  expect(grouped[0]?.label).toBe(label);
  expect(grouped[0]?.items).toHaveLength(items);
  expect(grouped[0]?.items[0]?.folded).toBe(folded);
});

Then('grouped by {string} without folding the list shows {int} items', (world: CoreWorld, by: string, count: number) => {
  api(world).configure({ foldRepeats: false });
  expect(api(world).group(api(world).items(), by).flatMap((group) => group.items)).toHaveLength(count);
});
