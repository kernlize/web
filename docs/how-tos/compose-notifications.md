# Compose notifications

This page shows four things, in order:

1. Raise a notice from your own module.
2. Raise one from your host.
3. Shape the notifications module: a quiet-hours stage, a grouper, the browser's notifier.
4. Draw the question an applet asks when it wants to notify.

[Notifications](../concepts/notifications.md) explains the model. The samples are one module, type-checked by `pnpm docs:check`.

## 1. Raise a notice from a module

Declare each kind in `notices`, with ids that start with your module's id. Then raise the notice through `context.notify`. Where it shows is the person's choice, not yours.

```ts
import type { KernlModule } from '@kernlize/kernel';

export const backupModule: KernlModule<'backup', { finished(name: string): void }> = {
  id: 'backup',
  notices: [{ id: 'backup.finished', label: 'Finished backups', defaultPriority: 'low' }],
  setup: (context) => ({
    api: {
      finished: (name) => void context.notify({ kind: 'backup.finished', title: 'Backup finished', body: name }),
    },
  }),
};
```

Raising a kind you did not declare throws `invalid:notice-undeclared:<kind>`. A `low` kind goes to the list only. Use `audience: 'developer'` for kinds the person should turn on themselves.

## 2. Raise one from the host

The host's kinds start `shell.` and are passed to the shell when it is composed:

<!-- sample:continues -->
```ts
import { createKernel, type KernlHost } from '@kernlize/kernel';
import { notificationsModule } from '@kernlize/modules/notifications';

declare const host: KernlHost;

const kernl = createKernel({
  host,
  notices: [{ id: 'shell.saved', label: 'Saved files' }],
  modules: [notificationsModule(), backupModule],
});

const handle = kernl.notify({ kind: 'shell.saved', title: 'Saved', actions: [{ id: 'undo', label: 'Undo' }], onAction: () => handle.withdraw() });
```

## 3. Shape the notifications module

Each option of `notificationsModule` has kernl's default. The example below does three things:

- adds a stage that keeps pop-ups away at night;
- adds a grouper by source and day;
- hands the module the browser's notifier.

A stage may only narrow. Anything wider than its input is clipped.

<!-- sample:continues -->
```ts
import { createWebNotifier, type Grouper, type PolicyStage } from '@kernlize/modules/notifications';

const quietNights: PolicyStage = (delivery) => {
  const hour = new Date().getHours();
  return hour >= 22 || hour < 7 ? { ...delivery, popup: false, outside: false } : delivery;
};

const bySourceAndDay: Grouper = {
  id: 'source-day',
  label: 'Applet and day',
  key: (item) => ({ key: `${item.sourceKey}/${new Date(item.at).toDateString()}`, label: `${item.sourceLabel}, ${new Date(item.at).toDateString()}`, order: 0 }),
};

export const notifications = notificationsModule({
  stages: [quietNights],
  groupers: [bySourceAndDay],
  system: createWebNotifier(globalThis.Notification, globalThis.document),
  isPageVisible: () => globalThis.document?.visibilityState !== 'hidden',
});
```

`kernl.notifications` is the module's api: the list, pop-ups, badges and preferences. `@kernlize/ui-model` turns it into a bell, a list and settings views with `createNotificationCenter` and `createNotificationSettings`.

## 4. Draw the question an applet asks

When an applet calls `notify.requestPermission`, the module asks `notify.permission`. Without a renderer, the answer is `undefined`, which keeps the applet quiet and tells it `granted: false`.

<!-- sample:continues -->
```ts
import type { Ask, NotifyPermissionAnswer } from '@kernlize/kernel';

/** Your own dialog with three buttons. */
declare function askInMyDialog(title: string, body: string, choices: readonly NotifyPermissionAnswer[]): Promise<NotifyPermissionAnswer | undefined>;

export const notifyAsk = (ask: Ask<'notify.permission'>) => askInMyDialog(ask.defaultText.title, ask.defaultText.body, ['allow', 'later', 'never']);
```

Register it as `asks: { 'notify.permission': notifyAsk }` on your host. The question carries the firewall's deadline in `ask.signal`, so close your dialog when that signal aborts.
