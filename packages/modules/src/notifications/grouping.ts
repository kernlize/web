import type { StoredNotification } from './history.js';

/** Where one notification falls when the list is grouped. */
export interface GroupKey {
  readonly key: string;
  readonly label: string;
  /** Groups are listed by this, smallest first; ties keep the order of their newest item. */
  readonly order: number;
}

/** One way of grouping the list, which the person can pick. */
export interface Grouper {
  readonly id: string;
  readonly label: string;
  key(item: StoredNotification, now: number): GroupKey;
}

/** A notification in a group, with how many repeats were folded into it. */
export type GroupedNotification = StoredNotification & { readonly folded: number };

/** A group of the list. `label` is empty for a list that is not grouped. */
export interface NotificationGroup {
  readonly key: string;
  readonly label: string;
  readonly items: readonly GroupedNotification[];
  readonly unread: number;
}

const DAY_MS = 86_400_000;

function dayLabel(at: number, now: number): GroupKey {
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  const startOfToday = midnight.getTime();
  if (at >= startOfToday) return { key: 'today', label: 'Today', order: 0 };
  if (at >= startOfToday - DAY_MS) return { key: 'yesterday', label: 'Yesterday', order: 1 };
  return { key: 'earlier', label: 'Earlier', order: 2 };
}

/**
 * The groupers kernl offers: by applet (the default), by kind, by time, and none.
 *
 * @example
 * ```ts
 * BUILTIN_GROUPERS.map((grouper) => grouper.id); // ['applet', 'kind', 'time', 'none']
 * ```
 */
export const BUILTIN_GROUPERS: readonly Grouper[] = Object.freeze([
  { id: 'applet', label: 'Applet', key: (item: StoredNotification) => ({ key: item.sourceKey, label: item.sourceLabel, order: 0 }) },
  { id: 'kind', label: 'Kind', key: (item: StoredNotification) => ({ key: `${item.sourceKey}/${item.kind}`, label: item.kindLabel, order: 0 }) },
  { id: 'time', label: 'Time', key: (item: StoredNotification, now: number) => dayLabel(item.at, now) },
  { id: 'none', label: 'None', key: () => ({ key: 'all', label: '', order: 0 }) },
]);

const sameRepeat = (a: StoredNotification, b: StoredNotification): boolean => a.sourceKey === b.sourceKey && a.kind === b.kind && a.title === b.title;

function fold(items: readonly StoredNotification[]): GroupedNotification[] {
  const folded: GroupedNotification[] = [];
  for (const item of items) {
    const last = folded[folded.length - 1];
    if (last && sameRepeat(last, item)) folded[folded.length - 1] = { ...last, folded: last.folded + 1 };
    else folded.push({ ...item, folded: 0 });
  }
  return folded;
}

/**
 * Group the list for viewing; nothing is dropped. Items keep their newest-first order inside a
 * group. With `foldRepeats`, consecutive items from one source of one kind with one title fold into
 * the newest, which counts the rest.
 *
 * @param items - The list, newest first.
 * @param grouper - How to group it.
 * @param options - Whether to fold repeats, and the time now.
 * @returns The groups.
 * @example
 * ```ts
 * groupNotifications(items, BUILTIN_GROUPERS[0]!, { foldRepeats: true, now: Date.now() });
 * ```
 */
export function groupNotifications(items: readonly StoredNotification[], grouper: Grouper, options: { readonly foldRepeats: boolean; readonly now: number }): readonly NotificationGroup[] {
  const groups = new Map<string, { readonly key: GroupKey; readonly members: StoredNotification[]; readonly first: number }>();
  items.forEach((item, index) => {
    const key = grouper.key(item, options.now);
    const group = groups.get(key.key) ?? { key, members: [], first: index };
    group.members.push(item);
    groups.set(key.key, group);
  });
  return [...groups.values()]
    .sort((a, b) => a.key.order - b.key.order || a.first - b.first)
    .map(({ key, members }) => ({
      key: key.key,
      label: key.label,
      items: options.foldRepeats ? fold(members) : members.map((item) => ({ ...item, folded: 0 })),
      unread: members.filter((item) => !item.read).length,
    }));
}
