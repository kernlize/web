import { BehaviorSubject, map, type Observable } from 'rxjs';
import type { KernlNotification } from '@kernlize/kernel';
import type { KindDelivery } from './preferences.js';

/** A notification as the list keeps it: what the policy decided, whether it was read, and its labels. */
export type StoredNotification = KernlNotification & {
  readonly read: boolean;
  readonly delivery: KindDelivery;
  /** The key its source's choices are kept under. */
  readonly sourceKey: string;
  /** Its applet's title, or `kernl`. */
  readonly sourceLabel: string;
  /** Its kind's label, or `Other` for an applet that named none. */
  readonly kindLabel: string;
};

/** The list, newest first, in memory only (D-080). */
export interface NotificationHistory {
  readonly items$: Observable<readonly StoredNotification[]>;
  readonly unread$: Observable<number>;
  items(): readonly StoredNotification[];
  get(id: string): StoredNotification | undefined;
  /** Add one; returns the items the cap pushed out, oldest last. */
  add(item: StoredNotification): readonly StoredNotification[];
  /** Take one out; returns it, or undefined when it was not there. */
  remove(id: string): StoredNotification | undefined;
  markRead(ids?: readonly string[]): void;
  /** Take everything out; returns what was there. */
  clear(): readonly StoredNotification[];
}

/**
 * The list of notifications, newest first, capped at `max`. Nothing here is written to storage:
 * a window's notifications leave the list when it closes, as NAP-NOTIFY requires (D-080).
 *
 * @param max - How many it keeps.
 * @returns An empty list.
 * @example
 * ```ts
 * const history = createHistory(200);
 * history.add(item);
 * history.markRead();
 * ```
 */
export function createHistory(max: number): NotificationHistory {
  const subject = new BehaviorSubject<readonly StoredNotification[]>([]);
  return {
    items$: subject.asObservable(),
    unread$: subject.pipe(map((items) => items.filter((item) => !item.read).length)),
    items: () => subject.value,
    get: (id) => subject.value.find((item) => item.id === id),
    add(item) {
      const next = [item, ...subject.value];
      subject.next(next.slice(0, max));
      return next.slice(max);
    },
    remove(id) {
      const item = subject.value.find((entry) => entry.id === id);
      if (item) subject.next(subject.value.filter((entry) => entry.id !== id));
      return item;
    },
    markRead(ids) {
      const marking = ids ? new Set(ids) : undefined;
      if (!subject.value.some((item) => !item.read && (!marking || marking.has(item.id)))) return;
      subject.next(subject.value.map((item) => (item.read || (marking && !marking.has(item.id)) ? item : { ...item, read: true })));
    },
    clear() {
      const items = subject.value;
      if (items.length) subject.next([]);
      return items;
    },
  };
}
