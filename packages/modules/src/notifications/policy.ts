import type { KernlNotification, NoticeKind, NotificationPriority } from '@kernlize/kernel';
import type { KindDelivery, NotificationPreferences, SourcePreference } from './preferences.js';

/** Whether the browser lets kernl notify outside the page. */
export type SystemPermission = 'unsupported' | 'default' | 'granted' | 'denied';

/**
 * The source key every notice of kernl's own is kept under.
 *
 * @example
 * ```ts
 * preferences.sources[SHELL_SOURCE_KEY]?.kinds['shell.applet-stopped'];
 * ```
 */
export const SHELL_SOURCE_KEY = 'kernl';

/** What the policy reads to decide where one notification shows. */
export interface PolicyInput {
  readonly notification: KernlNotification;
  readonly preferences: NotificationPreferences;
  /** The kind as declared or registered, when it is known. */
  readonly kind: NoticeKind | undefined;
  readonly system: SystemPermission;
  /** Whether the person is in the window it came from. */
  readonly focused: boolean;
  /** Whether the kernl page is on screen. */
  readonly pageVisible: boolean;
}

/** A host's own stage: it may narrow a delivery, never widen it or refuse. */
export type PolicyStage = (delivery: KindDelivery, input: PolicyInput) => KindDelivery;

/** The policy's answer: refused by the person's standing choice, or where to show it. */
export type PolicyDecision =
  | { readonly refused: true }
  | { readonly refused: false; readonly delivery: KindDelivery; readonly urgent: boolean };

const NOTHING: KindDelivery = Object.freeze({ list: false, popup: false, outside: false });
const LIST_ONLY: KindDelivery = Object.freeze({ list: true, popup: false, outside: false });

const rank = (priority: NotificationPriority): number => ['low', 'normal', 'high', 'urgent'].indexOf(priority);

/**
 * The key a notification's choices are kept under: its applet's, or {@link SHELL_SOURCE_KEY}.
 *
 * @param notification - The notification.
 * @returns The source key.
 * @example
 * ```ts
 * sourceKeyOf(notice); // 'kernl' for a notice of the shell's own
 * ```
 */
export function sourceKeyOf(notification: Pick<KernlNotification, 'source'>): string {
  return notification.source.origin === 'applet' ? notification.source.applet.key : SHELL_SOURCE_KEY;
}

/**
 * Whether the person allowed this exact applet code to reach them outside kernl.
 *
 * @param notification - The notification.
 * @param source - The person's choices for its source.
 * @returns True for an allowed applet; false for anything else.
 * @example
 * ```ts
 * isAllowed(notification, { enabled: true, allowedHash: notification.source.applet.hash, kinds: {} }); // true
 * ```
 */
export function isAllowed(notification: Pick<KernlNotification, 'source'>, source: SourcePreference | undefined): boolean {
  return notification.source.origin === 'applet' && source?.allowedHash === notification.source.applet.hash;
}

/**
 * Where a kind shows when the person has not ticked anything for it (D-081). An applet's channel
 * cannot make itself loud: its kinds reach outside kernl only once the person allowed the applet.
 * Developer kinds start off.
 *
 * @param origin - Whether the kind is an applet's or the shell's.
 * @param kind - The kind, when known; an unknown one counts as normal.
 * @param allowed - Whether the person allowed the applet.
 * @returns The default delivery.
 * @example
 * ```ts
 * defaultDelivery('applet', { id: 'reminders', label: 'Reminders', defaultPriority: 'urgent' }, false); // list and pop-up, not outside
 * ```
 */
export function defaultDelivery(origin: 'applet' | 'shell', kind: NoticeKind | undefined, allowed: boolean): KindDelivery {
  if (kind?.audience === 'developer') return NOTHING;
  const priority = rank(kind?.defaultPriority ?? 'normal');
  if (priority === 0) return LIST_ONLY;
  if (origin === 'applet') return { list: true, popup: true, outside: allowed };
  return { list: true, popup: true, outside: priority >= 2 };
}

const narrow = (base: KindDelivery, next: KindDelivery): KindDelivery => ({ list: base.list && next.list, popup: base.popup && next.popup, outside: base.outside && next.outside });

/** The person's standing choice for this notification: their ticks, the defaults, and its own priority. */
function standing(input: PolicyInput, source: SourcePreference | undefined): KindDelivery {
  const { notification, preferences, kind } = input;
  const applet = notification.source.origin === 'applet';
  if (applet && preferences.held) return LIST_ONLY;
  const chosen = { ...defaultDelivery(applet ? 'applet' : 'shell', kind, isAllowed(notification, source)), ...source?.kinds[notification.kind] };
  return notification.priority === 'low' ? narrow(chosen, LIST_ONLY) : chosen;
}

/**
 * Decide where one notification shows (D-081). Only the person's standing choice refuses: an
 * applet whose row is off or that they said Never to, or a kind they ticked nothing for. After
 * that, stages only narrow: do not disturb (which urgent breaks through for kernl's own notices and
 * for allowed applets), outside kernl only with the browser's permission and the person's switch
 * and while the page is hidden, no pop-up for the window the person is in, then the host's stages,
 * each clipped to what it was given.
 *
 * @param input - The notification, the preferences and the context.
 * @param stages - A host's own stages, run last.
 * @returns The decision.
 * @example
 * ```ts
 * const decision = resolveDelivery({ notification, preferences, kind, system: 'granted', focused: false, pageVisible: false });
 * if (!decision.refused) decision.delivery.popup; // true for a normal applet notification
 * ```
 */
export function resolveDelivery(input: PolicyInput, stages: readonly PolicyStage[] = []): PolicyDecision {
  const { notification, preferences } = input;
  const source = preferences.sources[sourceKeyOf(notification)];
  if (source && (!source.enabled || source.denied)) return { refused: true };
  let delivery = standing(input, source);
  if (!delivery.list && !delivery.popup && !delivery.outside) return { refused: true };
  const urgent = notification.priority === 'urgent' && (notification.source.origin === 'shell' || isAllowed(notification, source));
  if (preferences.doNotDisturb && !(urgent && preferences.urgentBreaksThrough)) delivery = { ...delivery, popup: false, outside: false };
  if (!preferences.outside || input.system !== 'granted' || input.pageVisible) delivery = { ...delivery, outside: false };
  if (input.focused || !preferences.popups) delivery = { ...delivery, popup: false };
  for (const stage of stages) delivery = narrow(delivery, stage(delivery, input));
  return { refused: false, delivery, urgent };
}
