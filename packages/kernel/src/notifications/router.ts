import type { NotifyChannelRegisterMessage, NotifyControl, NotifySendMessage } from '@napplet/nap/notify/types';
import type { NotifyPresentation, NotifyServiceOptions } from '@kehto/services';
import type { KernlHost } from '../types.js';
import { createHostSink } from './host-sink.js';
import {
  NotificationRefused,
  type AppletSource,
  type KernlNotification,
  type NoticeKind,
  type NotificationHandle,
  type NotificationInteraction,
  type NotificationSink,
  type NotificationSource,
  type ShellNotice,
} from './types.js';

/**
 * The notice kinds the kernel itself raises (D-081).
 *
 * @example
 * ```ts
 * KERNEL_NOTICE_KINDS.map((kind) => kind.id); // ['kernel.firewall-storage']
 * ```
 */
export const KERNEL_NOTICE_KINDS: readonly NoticeKind[] = Object.freeze([
  Object.freeze({ id: 'kernel.firewall-storage', label: 'Firewall answers that could not be kept', defaultPriority: 'high' as const }),
]);

/** How many notices are held while no sink is attached; the oldest go first. */
const HELD_LIMIT = 20;

/** What a shell offers applets once a module draws its notifications, and what the host alone offers. */
const FULL_CONTROLS: readonly NotifyControl[] = Object.freeze(['toasts', 'badges', 'actions', 'channels', 'system']);
const HOST_CONTROLS: readonly NotifyControl[] = Object.freeze(['toasts']);

/** What the router needs from the kernel. */
export interface NotificationRouterOptions {
  readonly host: Pick<KernlHost, 'notify'>;
  readonly now?: () => number;
  /** The verified applet a window runs, as a source; undefined when the window runs none. */
  readonly sourceOf: (windowId: string) => AppletSource | undefined;
}

/** Routes every notification in the shell to one sink (D-081). */
export interface NotificationRouter {
  /** Let `owner` raise these kinds. Each id must start `<owner>.`, or `invalid:notice-kind:<id>` is thrown. */
  declare(owner: string, kinds: readonly NoticeKind[]): void;
  /** Raise a notice of a kind `owner` declared; `invalid:notice-undeclared:<kind>` otherwise. */
  notify(owner: string, notice: ShellNotice): NotificationHandle;
  /** Send everything to this sink from now on, or to the host's when none; held notices go first. */
  attach(sink: NotificationSink | undefined): void;
  /** The hooks for kehto's `createNotifyService`. */
  readonly service: NotifyServiceOptions;
}

interface Held {
  readonly notification: KernlNotification;
  readonly interact: (event: NotificationInteraction) => void;
}

function appletNotification(id: string, source: AppletSource, message: NotifySendMessage, at: number): KernlNotification {
  return Object.freeze({
    id,
    source,
    kind: message.channel ?? 'default',
    title: message.title,
    ...(message.body === undefined ? {} : { body: message.body }),
    priority: message.priority ?? 'normal',
    actions: Object.freeze((message.actions ?? []).map((action) => Object.freeze({ id: action.id, label: action.label }))),
    at,
  });
}

function appletInteraction(notificationId: string, emit: NotifyPresentation['emit']): (event: NotificationInteraction) => void {
  return (event) => {
    if (event.type === 'clicked') emit({ type: 'notify.clicked', notificationId });
    else if (event.type === 'action') emit({ type: 'notify.action', notificationId, actionId: event.actionId });
    else emit({ type: 'notify.dismissed', notificationId, reason: event.reason });
  };
}

function shellInteraction(notice: ShellNotice): (event: NotificationInteraction) => void {
  return (event) => {
    if (event.type === 'clicked') notice.onClick?.();
    else if (event.type === 'action') notice.onAction?.(event.actionId);
  };
}

function kindOf(channel: NotifyChannelRegisterMessage): NoticeKind {
  return {
    id: channel.channelId,
    label: channel.label,
    ...(channel.description === undefined ? {} : { description: channel.description }),
    ...(channel.defaultPriority === undefined ? {} : { defaultPriority: channel.defaultPriority }),
  };
}

/**
 * The kernel's notification router (D-081). Applets reach it through kehto's NAP-NOTIFY service,
 * whose hooks are {@link NotificationRouter.service}; the kernel, modules and the host through
 * {@link NotificationRouter.notify}. It attributes each notification, assigns its id, and hands it
 * to the one sink: a module's, or the host's. Notices raised before a sink is attached are held.
 *
 * @param options - The host, the clock, and how to name a window's applet.
 * @returns The router.
 * @example
 * ```ts
 * const router = createNotificationRouter({ host, sourceOf: (windowId) => undefined });
 * router.declare('kernel', KERNEL_NOTICE_KINDS);
 * router.attach(undefined);
 * router.notify('kernel', { kind: 'kernel.firewall-storage', title: 'Firewall: stored answers' });
 * ```
 */
export function createNotificationRouter(options: NotificationRouterOptions): NotificationRouter {
  const now = options.now ?? Date.now;
  const declared = new Map<string, { readonly owner: string; readonly kind: NoticeKind }>();
  let held: Held[] = [];
  let sink: NotificationSink | undefined;
  let counter = 0;
  const nextId = (): string => `notify-${++counter}`;

  const deliver = (notification: KernlNotification, interact: (event: NotificationInteraction) => void): void => {
    if (sink) {
      sink.present(notification, interact);
      return;
    }
    held = [...held, { notification, interact }].slice(-HELD_LIMIT);
  };

  const registerShellKind = (owner: string, kind: NoticeKind): void => sink?.registerKind({ origin: 'shell', owner }, kind);

  const sourceFor = (windowId: string): AppletSource => {
    const source = options.sourceOf(windowId);
    if (!source) throw new NotificationRefused('permission denied');
    return source;
  };

  const service: NotifyServiceOptions = {
    generateId: nextId,
    present({ windowId, notificationId, message, emit }) {
      const notification = appletNotification(notificationId, sourceFor(windowId), message, now());
      deliver(notification, appletInteraction(notificationId, emit));
    },
    dismiss: (_windowId, notificationId) => sink?.withdraw(notificationId),
    setBadge: (windowId, count) => sink?.badge(windowId, count),
    registerChannel(windowId, channel) {
      const source = options.sourceOf(windowId);
      if (source) sink?.registerKind(source, kindOf(channel));
    },
    requestPermission(windowId, channel, signal) {
      const source = options.sourceOf(windowId);
      if (!source || !sink) return false;
      return sink.requestPermission(source, channel, signal);
    },
    destroyWindow: (windowId) => sink?.release(windowId),
    get controls() {
      return sink && !hostOnly ? FULL_CONTROLS : HOST_CONTROLS;
    },
  };
  let hostOnly = true;

  return {
    declare(owner, kinds) {
      for (const kind of kinds) {
        if (!kind.id.startsWith(`${owner}.`)) throw new Error(`invalid:notice-kind:${kind.id}`);
        declared.set(kind.id, { owner, kind });
        registerShellKind(owner, kind);
      }
    },
    notify(owner, notice) {
      const entry = declared.get(notice.kind);
      if (entry?.owner !== owner) throw new Error(`invalid:notice-undeclared:${notice.kind}`);
      const source: NotificationSource = { origin: 'shell', owner, ...(notice.windowId === undefined ? {} : { windowId: notice.windowId }) };
      const notification: KernlNotification = Object.freeze({
        id: nextId(),
        source,
        kind: notice.kind,
        title: notice.title,
        ...(notice.body === undefined ? {} : { body: notice.body }),
        priority: notice.priority ?? entry.kind.defaultPriority ?? 'normal',
        actions: Object.freeze([...(notice.actions ?? [])].slice(0, 3)),
        at: now(),
      });
      // A shell notice the person muted has nobody to tell; the refusal stops here.
      try {
        deliver(notification, shellInteraction(notice));
      } catch {
        // Muted.
      }
      return {
        id: notification.id,
        withdraw() {
          held = held.filter((item) => item.notification.id !== notification.id);
          sink?.withdraw(notification.id);
        },
      };
    },
    attach(next) {
      hostOnly = next === undefined;
      sink = next ?? createHostSink(options.host);
      for (const { owner, kind } of declared.values()) registerShellKind(owner, kind);
      const waiting = held;
      held = [];
      for (const item of waiting) {
        try {
          sink.present(item.notification, item.interact);
        } catch {
          // A held notice the person muted, or an applet's that is refused, has nobody left to tell.
        }
      }
    },
    service,
  };
}
