import type { AskSignal } from '../asks/kinds.js';

/** How urgent a notification is, as NAP-NOTIFY names it. */
export type NotificationPriority = 'low' | 'normal' | 'high' | 'urgent';

/**
 * Every priority, quietest first.
 *
 * @example
 * ```ts
 * NOTIFICATION_PRIORITIES.indexOf('high') > NOTIFICATION_PRIORITIES.indexOf('normal'); // true
 * ```
 */
export const NOTIFICATION_PRIORITIES: readonly NotificationPriority[] = Object.freeze(['low', 'normal', 'high', 'urgent']);

/** The applet a notification came from, as the kernel verified it; an applet cannot set any of it. */
export interface NotifyingApplet {
  /** Follows the applet across versions: `<publisher>:<dTag>`, or `builtin:<dTag>`. */
  readonly key: string;
  readonly title: string;
  readonly dTag: string;
  /** The exact code that sent it. */
  readonly hash: string;
}

/** Who raised a notification: an applet's window, or a part of the shell. */
export type NotificationSource =
  | { readonly origin: 'applet'; readonly windowId: string; readonly applet: NotifyingApplet; readonly sealed: boolean }
  | { readonly origin: 'shell'; readonly owner: string; readonly windowId?: string };

/** An applet's source, the one that can ask for permission. */
export type AppletSource = Extract<NotificationSource, { readonly origin: 'applet' }>;

/** One button on a notification. */
export interface NotificationAction {
  readonly id: string;
  readonly label: string;
}

/** A notification as the kernel hands it to the sink: attributed, bounded, and given its id. */
export interface KernlNotification {
  readonly id: string;
  readonly source: NotificationSource;
  /** The applet's channel, `default`, or a declared notice kind. */
  readonly kind: string;
  readonly title: string;
  readonly body?: string;
  readonly priority: NotificationPriority;
  readonly actions: readonly NotificationAction[];
  readonly at: number;
}

/** What the person did with a notification. */
export type NotificationInteraction =
  | { readonly type: 'clicked' }
  | { readonly type: 'action'; readonly actionId: string }
  | { readonly type: 'dismissed'; readonly reason: 'user' | 'timeout' | 'replaced' };

/** Who sees a kind's notices: the person, or someone developing the shell, whose kinds start off. */
export type NoticeAudience = 'person' | 'developer';

/** A kind of notification: an applet's channel, or a notice type a part of the shell declares. */
export interface NoticeKind {
  readonly id: string;
  readonly label: string;
  readonly description?: string;
  readonly defaultPriority?: NotificationPriority;
  readonly audience?: NoticeAudience;
}

/**
 * Thrown by {@link NotificationSink.present} to refuse a notification; the applet receives its
 * message as `notify.send.result`'s `error`.
 *
 * @example
 * ```ts
 * throw new NotificationRefused('permission denied');
 * ```
 */
export class NotificationRefused extends Error {
  /**
   * @param reason - The words NAP-NOTIFY gives for the refusal.
   */
  constructor(readonly reason: 'permission denied' | 'rate limited') {
    super(reason);
    this.name = 'NotificationRefused';
  }
}

/**
 * What the kernel hands presentation and policy to (D-080). One module may provide it; without
 * one, notifications reach `KernlHost.notify`.
 */
export interface NotificationSink {
  /** Show it, or throw {@link NotificationRefused}. Returns at once; it never waits for the person. */
  present(notification: KernlNotification, interact: (event: NotificationInteraction) => void): void;
  /** Its source dismissed it, or its window closed or was revoked: remove it everywhere. Unknown ids are ignored. */
  withdraw(id: string): void;
  /** The count an applet's window asks to show beside its title; 0 clears it. */
  badge(windowId: string, count: number): void;
  /** A kind the person may now toggle: an applet registering a channel, or a part of the shell declaring one. */
  registerKind(source: NotificationSource, kind: NoticeKind): void;
  /** Whether an applet may notify, asking the person when they have not answered. */
  requestPermission(source: AppletSource, kind: string | undefined, signal?: AskSignal): Promise<boolean>;
  /** A window has gone; forget what was kept for it. */
  release(windowId: string): void;
}

/** A notice a part of the shell raises, of a kind it declared. */
export interface ShellNotice {
  readonly kind: string;
  readonly title: string;
  readonly body?: string | undefined;
  /** The kind's default otherwise. */
  readonly priority?: NotificationPriority;
  /** The window it is about, which the person is taken to when they click it. */
  readonly windowId?: string;
  readonly actions?: readonly NotificationAction[];
  onAction?(actionId: string): void;
  onClick?(): void;
}

/** A notice once raised: its id, and how to take it back. */
export interface NotificationHandle {
  readonly id: string;
  withdraw(): void;
}
