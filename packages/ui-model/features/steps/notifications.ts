import { expect } from 'vitest';
import { Given, Then, When } from 'quickpickle';
import { createNotifications, type Notifications, type SystemPermission } from '@kernlize/modules/notifications';
import { badgeLabel, createNotificationCenter, createNotificationSettings, listedRows, timeLabel, type NotificationCenter, type NotificationCenterView, type NotificationSettings, type SourceRow } from '@kernlize/ui-model';

interface CenterWorld {
  notifications: Notifications;
  center: NotificationCenter;
  settings: NotificationSettings;
  permission: { value: SystemPermission; next: SystemPermission };
  sent: number;
}

const memory = () => {
  const held = new Map<string, string>();
  return { getItem: (key: string) => held.get(key) ?? null, setItem: (key: string, value: string) => void held.set(key, value), removeItem: (key: string) => void held.delete(key) };
};

function latest<T>(source: { subscribe(next: (value: T) => void): { unsubscribe(): void } }): T {
  let value: T | undefined;
  source.subscribe((next) => (value = next)).unsubscribe();
  return value as T;
}

const view = (world: CenterWorld): NotificationCenterView => latest(world.center.view$);
const rows = (world: CenterWorld): readonly SourceRow[] => latest(world.settings.rows$);
const itemId = (world: CenterWorld, title: string): string => {
  const item = world.notifications.api.items().find((entry) => entry.title === title) ?? latest(world.notifications.api.popups$).find((entry) => entry.title === title);
  if (!item) throw new Error(`no notification "${title}"`);
  return item.id;
};
const key = (title: string): string => `pub:${title.toLowerCase()}`;

Given('the notifications over a browser that has not been asked', (world: CenterWorld) => {
  world.permission = { value: 'default', next: 'default' };
  world.sent = 0;
  const permission = world.permission;
  world.notifications = createNotifications(
    {
      system: { permission: () => permission.value, request: async () => (permission.value = permission.next), show: () => ({ close: () => undefined }) },
      isPageVisible: () => true,
      schedule: () => undefined,
    },
    { storage: memory(), isFocused: () => false, focus: () => undefined, ask: async () => undefined, canAsk: () => false, onDamaged: () => undefined },
  );
  world.notifications.switchIdentity('me');
  world.center = createNotificationCenter(world.notifications.api);
  world.settings = createNotificationSettings(world.notifications.api);
});

Given('the browser blocks notifications', (world: CenterWorld) => {
  world.permission.next = 'denied';
  return world.settings.requestSystem();
});

When('{string} notifies {string}', (world: CenterWorld, applet: string, title: string) => {
  world.sent += 1;
  world.notifications.sink.present(
    { id: `n${world.sent}`, source: { origin: 'applet', windowId: 'w1', applet: { key: key(applet), title: applet, dTag: applet.toLowerCase(), hash: 'h' }, sealed: false }, kind: 'default', title, priority: 'normal', actions: [], at: Date.now() },
    () => undefined,
  );
});

When('the browser will allow notifications and the person turns them on from the banner', async (world: CenterWorld) => {
  world.permission.next = 'granted';
  await world.center.turnOnOutside();
});

When('the person dismisses the banner', (world: CenterWorld) => world.center.dismissBanner());
When('the person opens the list', (world: CenterWorld) => world.center.toggle());
When('the person closes the list', (world: CenterWorld) => world.center.toggle());
When('the person turns to the settings inside the list', (world: CenterWorld) => world.center.showPanel('settings'));
When('the person opens {string} from the list', (world: CenterWorld, title: string) => world.center.activate(itemId(world, title)));
When('the person marks all read', (world: CenterWorld) => world.center.markAllRead());
When('the person takes {string} off the list', (world: CenterWorld, title: string) => world.center.remove(itemId(world, title)));
When('the person dismisses the pop-up {string}', (world: CenterWorld, title: string) => world.center.dismissPopup(itemId(world, title)));
When('the person clears everything from the list', (world: CenterWorld) => world.center.clear());
When('in the settings the person unticks {string} for {string} kind {string}', (world: CenterWorld, place: 'list' | 'popup' | 'outside', applet: string, kind: string) => world.settings.setPlace(key(applet), kind, place, false));
When('the person switches off {string} in the settings', (world: CenterWorld, applet: string) => world.settings.setSource(key(applet), false));

Then('the bell reads {string}', (world: CenterWorld, badge: string) => {
  expect(view(world).badge).toBe(badge);
});

Then('the bell reads {string} for {int}, {string} for {int} and {string} for {int}', (_world: CenterWorld, a: string, n: number, b: string, m: number, c: string, o: number) => {
  expect([badgeLabel(n), badgeLabel(m), badgeLabel(o)]).toEqual([a, b, c]);
});

Then('the banner is {string}', (world: CenterWorld, banner: string) => {
  expect(view(world).banner).toBe(banner);
});

Then('the banner is gone', (world: CenterWorld) => {
  expect(view(world).banner).toBeUndefined();
});

Then('outside kernl is now on', (world: CenterWorld) => {
  expect(latest(world.settings.preferences$).outside).toBe(true);
  expect(latest(world.settings.system$)).toBe('granted');
});

Then('the list is open on {string}', (world: CenterWorld, panel: string) => {
  expect([world.center.isOpen(), latest(world.center.panel$)]).toEqual([true, panel]);
});

Then('the list is closed on {string}', (world: CenterWorld, panel: string) => {
  expect([latest(world.center.open$), latest(world.center.panel$)]).toEqual([false, panel]);
});

Then('the list is empty', (world: CenterWorld) => {
  expect(view(world)).toMatchObject({ empty: true, groups: [] });
  expect(latest(world.center.popups$)).toEqual([]);
});

Then('the settings rows read {string}', (world: CenterWorld, text: string) => {
  const read = rows(world).map((row) => `${row.label}: ${row.kinds.map((kind) => `${kind.label} ${Object.entries(kind.delivery).filter(([, on]) => on).map(([place]) => place).join(',')}`).join('; ')}`);
  expect(read.join(' | ')).toBe(text);
  expect(world.settings.groupers.map((grouper) => grouper.id)).toContain('applet');
});

Then('the row {string} is off', (world: CenterWorld, label: string) => {
  expect(rows(world).find((row) => row.label === label)).toMatchObject({ enabled: false, denied: false, allowed: false });
  world.settings.configure({ doNotDisturb: true });
  world.settings.reset();
  expect(latest(world.settings.preferences$).doNotDisturb).toBe(false);
});

Then("the list's own settings show {string}", (world: CenterWorld, label: string) => {
  expect(listedRows(rows(world), world.notifications.api.items()).map((row) => row.label)).toEqual([label]);
  expect(listedRows(rows(world), [])).toEqual([]);
});

Then('times read {string} for 10 seconds, {string} for 2 minutes, {string} for 3 hours, a weekday for 3 days and a date for 30 days', (_world: CenterWorld, now: string, minutes: string, hours: string) => {
  const at = new Date(2026, 10, 30, 12).getTime();
  expect(timeLabel(at - 10_000, at)).toBe(now);
  expect(timeLabel(at - 120_000, at)).toBe(minutes);
  expect(timeLabel(at - 3 * 3_600_000, at)).toBe(hours);
  expect(timeLabel(at - 3 * 86_400_000, at)).toBe('Fri');
  expect(timeLabel(at - 30 * 86_400_000, at)).toBe('31 Oct');
  expect(timeLabel(at + 5000, at)).toBe('now');
});
