import { BehaviorSubject, type Observable } from 'rxjs';
import type { NotificationPriority } from '@kernlize/kernel';
import type { StoredNotification } from './history.js';

/** How long a pop-up stays, in milliseconds, by priority; `undefined` stays until the person acts. */
export type PopupLifetimes = Readonly<Record<NotificationPriority, number | undefined>>;

/**
 * kernl's pop-up lifetimes: six seconds, twelve for high, and urgent stays.
 *
 * @example
 * ```ts
 * DEFAULT_POPUP_LIFETIMES.high; // 12000
 * ```
 */
export const DEFAULT_POPUP_LIFETIMES: PopupLifetimes = Object.freeze({ low: 6000, normal: 6000, high: 12_000, urgent: undefined });

/**
 * How many pop-ups show at once; older ones leave the screen and stay in the list.
 *
 * @example
 * ```ts
 * POPUP_LIMIT; // 3
 * ```
 */
export const POPUP_LIMIT = 3;

/** Runs a callback after a delay. */
export type Schedule = (callback: () => void, delayMs: number) => void;

/** The pop-ups on screen, newest first. */
export interface PopupQueue {
  readonly popups$: Observable<readonly StoredNotification[]>;
  items(): readonly StoredNotification[];
  /** Show one; `onExpire` is called with each pop-up that leaves by itself or is pushed off. */
  show(item: StoredNotification, urgent: boolean): void;
  /** Take one off; returns whether it was showing. */
  remove(id: string): boolean;
  has(id: string): boolean;
  clear(): void;
}

/**
 * The pop-ups: at most {@link POPUP_LIMIT}, newest first, each leaving after its lifetime.
 *
 * @param options - The lifetimes, the scheduler, and who is told when a pop-up leaves by itself.
 * @returns An empty queue.
 * @example
 * ```ts
 * const popups = createPopupQueue({ lifetimes: DEFAULT_POPUP_LIFETIMES, schedule: (run, ms) => void setTimeout(run, ms), onExpire: (id) => undefined });
 * ```
 */
export function createPopupQueue(options: { readonly lifetimes: PopupLifetimes; readonly schedule: Schedule; readonly onExpire: (id: string) => void }): PopupQueue {
  const subject = new BehaviorSubject<readonly StoredNotification[]>([]);
  const queue: PopupQueue = {
    popups$: subject.asObservable(),
    items: () => subject.value,
    show(item, urgent) {
      const next = [item, ...subject.value];
      subject.next(next.slice(0, POPUP_LIMIT));
      for (const pushed of next.slice(POPUP_LIMIT)) options.onExpire(pushed.id);
      const lifetime = urgent ? undefined : options.lifetimes[item.priority === 'urgent' ? 'high' : item.priority];
      if (lifetime !== undefined) options.schedule(() => queue.remove(item.id) && options.onExpire(item.id), lifetime);
    },
    remove(id) {
      if (!queue.has(id)) return false;
      subject.next(subject.value.filter((item) => item.id !== id));
      return true;
    },
    has: (id) => subject.value.some((item) => item.id === id),
    clear() {
      if (subject.value.length) subject.next([]);
    },
  };
  return queue;
}
