import { BehaviorSubject, combineLatest, map, type Observable } from 'rxjs';
import type { KindDelivery, KnownSource, NotificationGroup, NotificationLayout, NotificationPreferences, NotificationsApi, StoredNotification, SystemPermission } from '@kernlize/modules/notifications';

/** What the line at the top of the list says about notifications outside kernl, or nothing. */
export type NotificationBanner = 'ask' | 'blocked' | undefined;

/**
 * The banner for the browser's answer: an offer while it has not been asked, a line saying it
 * blocks kernl once it refused, and nothing once it allows, has no notifications, or the person
 * dismissed the banner (D-081).
 *
 * @param system - What the browser says.
 * @param dismissed - Whether the person dismissed the banner.
 * @returns The banner.
 * @example
 * ```ts
 * bannerFor('default', false); // 'ask'
 * bannerFor('granted', false); // undefined
 * ```
 */
export function bannerFor(system: SystemPermission, dismissed: boolean): NotificationBanner {
  if (dismissed) return undefined;
  if (system === 'default') return 'ask';
  if (system === 'denied') return 'blocked';
  return undefined;
}

/**
 * The count on the bell: nothing at zero, and never more than `99+`.
 *
 * @param count - Unread notifications.
 * @returns The label.
 * @example
 * ```ts
 * badgeLabel(120); // '99+'
 * ```
 */
export function badgeLabel(count: number): string {
  if (count <= 0) return '';
  return count > 99 ? '99+' : String(count);
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * How long ago, as the list shows it: `now`, minutes, hours, a weekday within the week, then a date.
 *
 * @param at - When it came, in milliseconds.
 * @param now - The time now.
 * @returns The label.
 * @example
 * ```ts
 * timeLabel(Date.now() - 120_000, Date.now()); // '2m'
 * ```
 */
export function timeLabel(at: number, now: number): string {
  const ago = Math.max(0, now - at);
  if (ago < MINUTE) return 'now';
  if (ago < HOUR) return `${Math.floor(ago / MINUTE)}m`;
  if (ago < DAY) return `${Math.floor(ago / HOUR)}h`;
  const date = new Date(at);
  if (ago < 7 * DAY) return WEEKDAYS[date.getDay()] as string;
  return `${date.getDate()} ${MONTHS[date.getMonth()] as string}`;
}

/** What the bell and its list draw. */
export interface NotificationCenterView {
  readonly groups: readonly NotificationGroup[];
  readonly unread: number;
  readonly badge: string;
  readonly banner: NotificationBanner;
  readonly layout: NotificationLayout;
  readonly empty: boolean;
}

/** Which face the list shows: the notifications, or the settings inside it. */
export type CenterPanel = 'list' | 'settings';

/** The bell, its list and the settings inside it, over `kernl.notifications`. */
export interface NotificationCenter {
  readonly view$: Observable<NotificationCenterView>;
  readonly open$: Observable<boolean>;
  readonly panel$: Observable<CenterPanel>;
  /** The pop-ups to draw now. */
  readonly popups$: Observable<readonly StoredNotification[]>;
  isOpen(): boolean;
  toggle(): void;
  close(): void;
  showPanel(panel: CenterPanel): void;
  markAllRead(): void;
  clear(): void;
  /** The person opened it, or chose one of its actions; the list closes. */
  activate(id: string, actionId?: string): void;
  remove(id: string): void;
  /** Close a pop-up; it stays in the list. */
  dismissPopup(id: string): void;
  /** Ask the browser, from the person's click on the banner. */
  turnOnOutside(): Promise<SystemPermission>;
  dismissBanner(): void;
}

/**
 * The bell and its list (D-081): the groups as the person chose them, the unread count, the banner
 * about notifications outside kernl, and whether the list is open and on which face.
 *
 * @param api - `kernl.notifications`.
 * @returns The center, closed and on its list.
 * @example
 * ```ts
 * const center = createNotificationCenter(kernl.notifications);
 * center.view$.subscribe((view) => draw(view.groups, view.badge));
 * ```
 */
export function createNotificationCenter(api: NotificationsApi): NotificationCenter {
  const open = new BehaviorSubject(false);
  const panel = new BehaviorSubject<CenterPanel>('list');
  const view$ = combineLatest([api.items$, api.unread$, api.preferences$, api.system$]).pipe(
    map(([items, unread, preferences, system]) => ({
      groups: api.group(items),
      unread,
      badge: badgeLabel(unread),
      banner: bannerFor(system, preferences.bannerDismissed),
      layout: preferences.layout,
      empty: items.length === 0,
    })),
  );
  const center: NotificationCenter = {
    view$,
    open$: open.asObservable(),
    panel$: panel.asObservable(),
    popups$: api.popups$,
    isOpen: () => open.value,
    toggle() {
      if (open.value) center.close();
      else open.next(true);
    },
    close() {
      open.next(false);
      panel.next('list');
    },
    showPanel: (next) => panel.next(next),
    markAllRead: () => api.markRead(),
    clear: () => api.clear(),
    activate(id, actionId) {
      api.activate(id, actionId);
      center.close();
    },
    remove: (id) => api.remove(id),
    dismissPopup: (id) => api.expire(id),
    turnOnOutside: () => api.requestSystemPermission(),
    dismissBanner: () => api.configure({ bannerDismissed: true }),
  };
  return center;
}

/** One kind on a source's row, and where it shows now. */
export interface KindRow {
  readonly id: string;
  readonly label: string;
  readonly delivery: KindDelivery;
}

/** One source in the settings: its switch, what the person answered it, and its kinds. */
export interface SourceRow {
  readonly key: string;
  readonly label: string;
  readonly origin: 'applet' | 'shell';
  readonly enabled: boolean;
  /** The person said Never. */
  readonly denied: boolean;
  /** The person allowed it outside kernl. */
  readonly allowed: boolean;
  readonly kinds: readonly KindRow[];
}

/** Where a kind may show, one place at a time. */
export type DeliveryPlace = keyof KindDelivery;

/** Both settings views, the Settings window's section and the one inside the list, over one api. */
export interface NotificationSettings {
  readonly rows$: Observable<readonly SourceRow[]>;
  readonly preferences$: Observable<NotificationPreferences>;
  readonly system$: Observable<SystemPermission>;
  readonly groupers: NotificationsApi['groupers'];
  /** Switch a source on or off; on also takes back a Never. */
  setSource(key: string, enabled: boolean): void;
  setPlace(key: string, kindId: string, place: DeliveryPlace, on: boolean): void;
  configure: NotificationsApi['configure'];
  reset(): void;
  requestSystem(): Promise<SystemPermission>;
}

function rowFor(api: NotificationsApi, source: KnownSource, preferences: NotificationPreferences): SourceRow {
  const saved = preferences.sources[source.key];
  return {
    key: source.key,
    label: source.label,
    origin: source.origin,
    enabled: (saved?.enabled ?? true) && !saved?.denied,
    denied: saved?.denied === true,
    allowed: saved?.allowedHash !== undefined,
    kinds: source.kinds.map((kind) => ({ id: kind.id, label: kind.label, delivery: api.deliveryOf(source.key, kind.id) })),
  };
}

/**
 * The person's notification settings as rows: each source, its switch, and its kinds with where
 * each shows. The Settings window and the view inside the list draw the same model, so a change
 * in one shows in the other at once (D-081).
 *
 * @param api - `kernl.notifications`.
 * @returns The settings.
 * @example
 * ```ts
 * const settings = createNotificationSettings(kernl.notifications);
 * settings.setPlace(row.key, 'reminders', 'popup', false);
 * ```
 */
export function createNotificationSettings(api: NotificationsApi): NotificationSettings {
  return {
    rows$: combineLatest([api.sources$, api.preferences$]).pipe(map(([sources, preferences]) => sources.map((source) => rowFor(api, source, preferences)))),
    preferences$: api.preferences$,
    system$: api.system$,
    groupers: api.groupers,
    setSource: (key, enabled) => api.setSource(key, { enabled }),
    setPlace: (key, kindId, place, on) => api.setKind(key, kindId, { [place]: on }),
    configure: (change) => api.configure(change),
    reset: () => api.reset(),
    requestSystem: () => api.requestSystemPermission(),
  };
}

/**
 * The rows the settings inside the list show: only the sources now in the list.
 *
 * @param rows - Every source's row.
 * @param items - The list.
 * @returns The rows of the sources in the list, in the rows' order.
 * @example
 * ```ts
 * listedRows(rows, kernl.notifications.items());
 * ```
 */
export function listedRows(rows: readonly SourceRow[], items: readonly Pick<StoredNotification, 'sourceKey'>[]): readonly SourceRow[] {
  const listed = new Set(items.map((item) => item.sourceKey));
  return rows.filter((row) => listed.has(row.key));
}
