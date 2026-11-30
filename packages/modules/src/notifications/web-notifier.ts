import type { SystemPermission } from './policy.js';

/** One notification outside kernl, as the system shows it. Title and body are plain text. */
export interface SystemNotice {
  /** Replaces any earlier one with the same tag. */
  readonly tag: string;
  readonly title: string;
  readonly body?: string;
  readonly silent: boolean;
  readonly requireInteraction: boolean;
}

/** The system's notifications, injected by the host so the module needs no browser. */
export interface SystemNotifier {
  permission(): SystemPermission;
  /** Ask the browser; call it only from the person's click. */
  request(): Promise<SystemPermission>;
  show(notice: SystemNotice, on: { click(): void; close(): void }): { close(): void };
  /** Told when the permission may have changed, such as after a visit to the browser's settings. Returns how to stop listening. */
  watch?(changed: () => void): () => void;
}

/** What {@link createWebNotifier} needs of the browser's `Notification`. */
export interface NotificationConstructorLike {
  readonly permission: string;
  requestPermission(): Promise<string>;
  new (title: string, options: { tag: string; body?: string; silent: boolean; requireInteraction: boolean }): {
    onclick: ((event: never) => unknown) | null;
    onclose: ((event: never) => unknown) | null;
    close(): void;
  };
}

/** Where {@link createWebNotifier} hears that the page came back into view. */
export interface VisibilityTarget {
  addEventListener(type: 'visibilitychange', listener: () => void): void;
  removeEventListener(type: 'visibilitychange', listener: () => void): void;
}

const asPermission = (value: string): SystemPermission => (value === 'granted' || value === 'denied' ? value : 'default');

/**
 * The browser's Web Notifications behind {@link SystemNotifier}. Without a `Notification` it says
 * `unsupported` and shows nothing. Its permission is read again whenever the page comes back into
 * view, since the person may have changed it in the browser's settings.
 *
 * @param notification - The browser's `Notification`, or undefined where there is none.
 * @param visibility - Where to hear the page come back into view; `document` in a browser.
 * @returns The notifier.
 * @example
 * ```ts
 * const system = createWebNotifier(globalThis.Notification, document);
 * ```
 */
export function createWebNotifier(notification: NotificationConstructorLike | undefined, visibility?: VisibilityTarget): SystemNotifier {
  return {
    permission: () => (notification ? asPermission(notification.permission) : 'unsupported'),
    async request() {
      if (!notification) return 'unsupported';
      return asPermission(await notification.requestPermission());
    },
    show(notice, on) {
      if (!notification) return { close: () => undefined };
      const shown = new notification(notice.title, {
        tag: notice.tag,
        silent: notice.silent,
        requireInteraction: notice.requireInteraction,
        ...(notice.body === undefined ? {} : { body: notice.body }),
      });
      shown.onclick = () => on.click();
      shown.onclose = () => on.close();
      return { close: () => shown.close() };
    },
    watch(changed) {
      visibility?.addEventListener('visibilitychange', changed);
      return () => visibility?.removeEventListener('visibilitychange', changed);
    },
  };
}
