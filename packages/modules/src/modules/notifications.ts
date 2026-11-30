import { distinctUntilChanged } from 'rxjs';
import type { KernlModule, NoticeKind } from '@kernlize/kernel';
import { createNotifications } from '../notifications/sink.js';
import type { NotificationsApi, NotificationsOptions } from '../notifications/types.js';

/** The notices the notifications module raises itself. */
const NOTICES: readonly NoticeKind[] = Object.freeze([
  Object.freeze({ id: 'notifications.preferences-damaged', label: 'Notification settings unreadable', audience: 'developer' as const }),
]);

/**
 * Notifications (D-080): where every notification in the shell is decided and shown. It fills the
 * kernel's notification sink, so applets' NAP-NOTIFY messages and kernl's own notices pass the
 * person's choices: which applets and kinds reach the list, a pop-up or outside kernl, do not
 * disturb, and how the list is grouped. It asks the person when an applet requests permission.
 * Without it, every notification is drawn by `KernlHost.notify`.
 *
 * @param options - How the implementer composes it; `notificationsModule()` is kernl.run's.
 * @returns The module, whose api is `kernl.notifications`.
 * @example
 * ```ts
 * const kernl = createKernl({ host, modules: [notificationsModule({ system: createWebNotifier(globalThis.Notification, document) })] });
 * kernl.notifications.unread$.subscribe((count) => console.log(count));
 * ```
 */
export function notificationsModule(options: NotificationsOptions = {}): KernlModule<'notifications', NotificationsApi> {
  return {
    id: 'notifications',
    asks: ['notify.permission'],
    notices: NOTICES,
    setup(context) {
      const notifications = createNotifications(options, {
        storage: context.storage,
        isFocused: (windowId) => context.isFocused(windowId),
        focus: (windowId) => context.host.focusApplet?.(windowId),
        ask: (ask) => context.ask(ask),
        canAsk: () => context.canAsk('notify.permission'),
        onDamaged: () => void context.notify({ kind: 'notifications.preferences-damaged', title: 'Notification settings could not be read', body: 'Applets stay in the list until you change a setting.' }),
      });
      const identity = context.identity.pubkey$.pipe(distinctUntilChanged()).subscribe((pubkey) => notifications.switchIdentity(pubkey));
      return {
        notifications: notifications.sink,
        api: notifications.api,
        dispose() {
          identity.unsubscribe();
          notifications.dispose();
        },
      };
    },
  };
}
