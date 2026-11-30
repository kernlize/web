/* global $state */
import { createNotificationCenter, createNotificationSettings, type CenterPanel, type NotificationCenter, type NotificationCenterView, type NotificationSettings, type SourceRow } from '@kernlize/ui-model';
import type { NotificationPreferences, NotificationsApi, StoredNotification, SystemPermission } from '@kernlize/modules/notifications';
import { observe, type Observed } from './observe.svelte';

const EMPTY_VIEW: NotificationCenterView = { groups: [], unread: 0, badge: '', banner: undefined, layout: 'dropdown', empty: true };

/** How often the list's times are read again, so "2m" becomes "3m" while it is open. */
const TICK_MS = 30_000;

/**
 * The bell, its list, the pop-ups and both settings views, bound to rune state over
 * `kernl.notifications` (D-080). `stop()` releases every subscription.
 */
export class ShellNotifications {
  readonly api: NotificationsApi;
  readonly center: NotificationCenter;
  readonly settings: NotificationSettings;
  readonly #view: Observed<NotificationCenterView>;
  readonly #open: Observed<boolean>;
  readonly #panel: Observed<CenterPanel>;
  readonly #popups: Observed<readonly StoredNotification[]>;
  readonly #items: Observed<readonly StoredNotification[]>;
  readonly #rows: Observed<readonly SourceRow[]>;
  readonly #preferences: Observed<NotificationPreferences>;
  readonly #system: Observed<SystemPermission>;
  readonly #clock: ReturnType<typeof setInterval>;
  now = $state(Date.now());

  constructor(api: NotificationsApi) {
    this.api = api;
    this.center = createNotificationCenter(api);
    this.settings = createNotificationSettings(api);
    this.#view = observe(this.center.view$, EMPTY_VIEW);
    this.#open = observe(this.center.open$, false);
    this.#panel = observe(this.center.panel$, 'list');
    this.#popups = observe(this.center.popups$, []);
    this.#items = observe(api.items$, []);
    this.#rows = observe(this.settings.rows$, []);
    this.#preferences = observe(api.preferences$, api.preferences());
    this.#system = observe(api.system$, 'unsupported');
    this.#clock = setInterval(() => (this.now = Date.now()), TICK_MS);
  }

  get view(): NotificationCenterView {
    return this.#view.value;
  }

  get open(): boolean {
    return this.#open.value;
  }

  get panel(): CenterPanel {
    return this.#panel.value;
  }

  get popups(): readonly StoredNotification[] {
    return this.#popups.value;
  }

  get items(): readonly StoredNotification[] {
    return this.#items.value;
  }

  get rows(): readonly SourceRow[] {
    return this.#rows.value;
  }

  get preferences(): NotificationPreferences {
    return this.#preferences.value;
  }

  get system(): SystemPermission {
    return this.#system.value;
  }

  stop(): void {
    clearInterval(this.#clock);
    for (const observed of [this.#view, this.#open, this.#panel, this.#popups, this.#items, this.#rows, this.#preferences, this.#system]) observed.stop();
  }
}
