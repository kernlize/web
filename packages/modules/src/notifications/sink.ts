import { BehaviorSubject } from 'rxjs';
import { NotificationRefused, type KernlNotification, type NoticeKind, type NotificationInteraction, type NotificationSink, type NotificationSource } from '@kernlize/kernel';
import { BUILTIN_GROUPERS, groupNotifications } from './grouping.js';
import { createHistory, type NotificationHistory, type StoredNotification } from './history.js';
import { createPermissionAsker } from './permission.js';
import { SHELL_SOURCE_KEY, defaultDelivery, resolveDelivery, sourceKeyOf, type SystemPermission } from './policy.js';
import { DEFAULT_POPUP_LIFETIMES, createPopupQueue, type PopupQueue } from './popups.js';
import { DEFAULT_NOTIFICATION_LIMITS, createRateLimiter } from './rate-limit.js';
import { createPreferenceStore, type KindDelivery, type PreferenceStore, type SourcePreference } from './preferences.js';
import { DEFAULT_KIND, createSourceRegistry, type SourceRegistry } from './sources.js';
import type { NotificationsApi, NotificationsContext, NotificationsOptions } from './types.js';
import type { SystemNotifier } from './web-notifier.js';

/** A notification someone may still act on: its interactions, and its notification outside kernl if one shows. */
interface Live {
  readonly item: StoredNotification;
  readonly interact: (event: NotificationInteraction) => void;
  system: { close(): void } | undefined;
}

interface State {
  readonly options: NotificationsOptions;
  readonly context: NotificationsContext;
  readonly now: () => number;
  readonly preferences: PreferenceStore;
  readonly history: NotificationHistory;
  readonly popups: PopupQueue;
  readonly registry: SourceRegistry;
  readonly badges: BehaviorSubject<ReadonlyMap<string, number>>;
  readonly system: BehaviorSubject<SystemPermission>;
  readonly live: Map<string, Live>;
}

/** The notifications module's insides: the kernel's sink, the api, and what to do as identities change. */
export interface Notifications {
  readonly sink: NotificationSink;
  readonly api: NotificationsApi;
  /** Read this identity's choices and start an empty list. */
  switchIdentity(pubkey: string | undefined): void;
  dispose(): void;
}

const EMPTY_SOURCE: SourcePreference = { enabled: true, kinds: {} };
const rank = (priority: KernlNotification['priority']): number => ['low', 'normal', 'high', 'urgent'].indexOf(priority);
const visibleByDefault = (): boolean => (globalThis as { document?: { visibilityState?: string } }).document?.visibilityState !== 'hidden';

/** Forget a notification once nothing shows it any more; its applet hears `dismissed` when there is a reason to tell. */
function settle(state: State, id: string, reason?: 'user' | 'timeout'): void {
  const entry = state.live.get(id);
  if (!entry || state.history.get(id) || state.popups.has(id) || entry.system) return;
  state.live.delete(id);
  if (reason) entry.interact({ type: 'dismissed', reason });
}

function withdraw(state: State, id: string): void {
  const entry = state.live.get(id);
  if (entry) for (const surface of state.options.surfaces ?? []) surface.withdraw(id);
  state.live.delete(id);
  state.history.remove(id);
  state.popups.remove(id);
  entry?.system?.close();
}

function activate(state: State, id: string, actionId?: string): void {
  const entry = state.live.get(id);
  if (!entry) return;
  entry.interact(actionId === undefined ? { type: 'clicked' } : { type: 'action', actionId });
  state.history.markRead([id]);
  state.popups.remove(id);
  const { windowId } = entry.item.source;
  if (windowId !== undefined) state.context.focus(windowId);
  settle(state, id, 'user');
}

function showOutside(state: State, item: StoredNotification, urgent: boolean): { close(): void } {
  // Outside kernl is resolved only while the browser's permission is granted, which only a notifier can report.
  const system = state.options.system as SystemNotifier;
  const hidden = item.source.origin === 'applet' && item.source.sealed && !state.preferences.get().showSealedText;
  return system.show(
    {
      tag: item.id,
      title: hidden ? `New notification from ${item.sourceLabel}` : `${item.sourceLabel}: ${item.title}`,
      ...(hidden || item.body === undefined ? {} : { body: item.body }),
      silent: rank(item.priority) < 2,
      requireInteraction: urgent,
    },
    {
      click: () => activate(state, item.id),
      close() {
        const entry = state.live.get(item.id);
        if (!entry) return;
        entry.system = undefined;
        settle(state, item.id, 'user');
      },
    },
  );
}

function kindFor(state: State, notification: KernlNotification): NoticeKind {
  const key = sourceKeyOf(notification);
  const known = state.registry.kind(key, notification.kind);
  if (known) return known;
  const kind = notification.kind === DEFAULT_KIND.id ? DEFAULT_KIND : { id: notification.kind, label: notification.kind };
  state.registry.note(notification.source, kind, false);
  return kind;
}

/** Apply the rate limits to an applet's notification: refuse it, or let urgent through as high. */
function limited(limiter: ReturnType<typeof createRateLimiter>, notification: KernlNotification): KernlNotification {
  if (notification.source.origin !== 'applet') return notification;
  const verdict = limiter.take(notification.source.applet.key, notification.priority === 'urgent');
  if (verdict === 'limited') throw new NotificationRefused('rate limited');
  return verdict === 'not-urgent' ? { ...notification, priority: 'high' } : notification;
}

function present(state: State, limiter: ReturnType<typeof createRateLimiter>, given: KernlNotification, interact: (event: NotificationInteraction) => void): void {
  const notification = limited(limiter, given);
  const kind = kindFor(state, notification);
  const { source } = notification;
  const decision = resolveDelivery(
    {
      notification,
      preferences: state.preferences.get(),
      kind,
      system: state.system.value,
      focused: source.origin === 'applet' && state.context.isFocused(source.windowId),
      pageVisible: (state.options.isPageVisible ?? visibleByDefault)(),
    },
    state.options.stages,
  );
  if (decision.refused) throw new NotificationRefused('permission denied');
  const { delivery, urgent } = decision;
  const item: StoredNotification = { ...notification, read: false, delivery, sourceKey: sourceKeyOf(notification), sourceLabel: source.origin === 'applet' ? source.applet.title : 'kernl', kindLabel: kind.label };
  const entry: Live = { item, interact, system: undefined };
  state.live.set(item.id, entry);
  if (delivery.list) for (const pushed of state.history.add(item)) settle(state, pushed.id, 'timeout');
  if (delivery.popup) state.popups.show(item, urgent);
  if (delivery.outside) entry.system = showOutside(state, item, urgent);
  for (const surface of state.options.surfaces ?? []) if (delivery[surface.follows]) surface.show(item, (actionId) => activate(state, item.id, actionId));
  settle(state, item.id);
}

function sinkFor(state: State): NotificationSink {
  const limiter = createRateLimiter(state.options.limits ?? DEFAULT_NOTIFICATION_LIMITS, state.now);
  const askPermission = createPermissionAsker({
    preferences: state.preferences,
    ask: (ask) => state.context.ask(ask),
    canAsk: () => state.context.canAsk(),
    kind: (source, kindId) => (kindId === undefined ? undefined : state.registry.kind(source.applet.key, kindId)),
  });
  return {
    present: (notification, interact) => present(state, limiter, notification, interact),
    withdraw: (id) => withdraw(state, id),
    badge(windowId, count) {
      const next = new Map(state.badges.value);
      if (count > 0) next.set(windowId, count);
      else next.delete(windowId);
      state.badges.next(next);
    },
    registerKind: (source: NotificationSource, kind) => state.registry.note(source, kind, true),
    requestPermission: askPermission,
    release(windowId) {
      if (state.badges.value.has(windowId)) {
        const next = new Map(state.badges.value);
        next.delete(windowId);
        state.badges.next(next);
      }
      for (const [id, entry] of state.live) if (entry.item.source.origin === 'applet' && entry.item.source.windowId === windowId) withdraw(state, id);
    },
  };
}

function deliveryOf(state: State, key: string, kindId: string): KindDelivery {
  const source = state.preferences.get().sources[key];
  const origin = key === SHELL_SOURCE_KEY ? 'shell' : 'applet';
  return { ...defaultDelivery(origin, state.registry.kind(key, kindId), origin === 'applet' && source?.allowedHash !== undefined), ...source?.kinds[kindId] };
}

/** A source's saved choices with its current labels, so settings can list it while it is not running. */
function labelled(state: State, key: string, previous: SourcePreference, kindId?: string): SourcePreference {
  const label = state.registry.label(key) ?? previous.label;
  const kindLabel = kindId === undefined ? undefined : state.registry.kind(key, kindId)?.label;
  return {
    ...previous,
    ...(label === undefined ? {} : { label }),
    ...(kindId === undefined || kindLabel === undefined ? {} : { kindLabels: { ...previous.kindLabels, [kindId]: kindLabel } }),
  };
}

function updateSource(state: State, key: string, change: (previous: SourcePreference) => SourcePreference): void {
  state.preferences.update((current) => ({ ...current, sources: { ...current.sources, [key]: change(current.sources[key] ?? EMPTY_SOURCE) } }));
}

function apiFor(state: State): NotificationsApi {
  const groupers = [...BUILTIN_GROUPERS, ...(state.options.groupers ?? [])];
  return {
    items$: state.history.items$,
    unread$: state.history.unread$,
    popups$: state.popups.popups$,
    badges$: state.badges.asObservable(),
    preferences$: state.preferences.preferences$,
    sources$: state.registry.sources$,
    system$: state.system.asObservable(),
    groupers: groupers.map(({ id, label }) => ({ id, label })),
    items: () => state.history.items(),
    preferences: () => state.preferences.get(),
    group(items, grouperId) {
      const preferences = state.preferences.get();
      const grouper = groupers.find((entry) => entry.id === (grouperId ?? preferences.groupBy)) ?? BUILTIN_GROUPERS[0]!;
      return groupNotifications(items, grouper, { foldRepeats: preferences.foldRepeats, now: state.now() });
    },
    markRead: (ids) => state.history.markRead(ids),
    activate: (id, actionId) => activate(state, id, actionId),
    remove(id) {
      const entry = state.live.get(id);
      withdraw(state, id);
      entry?.interact({ type: 'dismissed', reason: 'user' });
    },
    clear() {
      for (const item of state.history.items()) this.remove(item.id);
    },
    expire(id) {
      if (state.popups.remove(id)) settle(state, id, 'timeout');
    },
    configure: (change) => state.preferences.update((current) => ({ ...current, ...change })),
    setSource(key, { enabled }) {
      updateSource(state, key, (previous) => {
        const { denied, ...rest } = labelled(state, key, previous);
        return enabled ? { ...rest, enabled } : { ...rest, enabled, ...(denied ? { denied } : {}) };
      });
    },
    setKind(key, kindId, change) {
      updateSource(state, key, (previous) => ({ ...labelled(state, key, previous, kindId), kinds: { ...previous.kinds, [kindId]: { ...previous.kinds[kindId], ...change } } }));
    },
    deliveryOf: (key, kindId) => deliveryOf(state, key, kindId),
    reset: () => state.preferences.reset(),
    async requestSystemPermission() {
      const { system } = state.options;
      if (!system) return 'unsupported';
      const answer = await system.request();
      state.system.next(answer);
      if (answer === 'granted') state.preferences.update((current) => ({ ...current, outside: true }));
      return answer;
    },
  };
}

/**
 * The notifications (D-080): the kernel's sink, which decides and shows each notification, and
 * `kernl.notifications`, which a shell's UI draws and the person's choices change.
 *
 * @param options - How the implementer composes it.
 * @param context - What it needs of the kernel.
 * @returns The sink, the api, and how to follow the identity.
 * @example
 * ```ts
 * const notifications = createNotifications({ system: createWebNotifier(globalThis.Notification) }, context);
 * notifications.switchIdentity(pubkey);
 * ```
 */
export function createNotifications(options: NotificationsOptions, context: NotificationsContext): Notifications {
  const now = options.now ?? Date.now;
  const schedule = options.schedule ?? ((callback, delayMs) => void setTimeout(callback, delayMs));
  const preferences = createPreferenceStore({ storage: options.storage ?? context.storage, ...(options.defaults ? { defaults: options.defaults } : {}), onDamaged: () => context.onDamaged() });
  const state: State = {
    options,
    context,
    now,
    preferences,
    history: createHistory(options.historyMax ?? 200),
    popups: createPopupQueue({ lifetimes: options.popupLifetimes ?? DEFAULT_POPUP_LIFETIMES, schedule, onExpire: (id) => settle(state, id, 'timeout') }),
    registry: createSourceRegistry(preferences.preferences$),
    badges: new BehaviorSubject<ReadonlyMap<string, number>>(new Map()),
    system: new BehaviorSubject<SystemPermission>(options.system?.permission() ?? 'unsupported'),
    live: new Map(),
  };
  const { system } = options;
  const unwatch = system?.watch?.(() => state.system.next(system.permission()));
  return {
    sink: sinkFor(state),
    api: apiFor(state),
    switchIdentity(pubkey) {
      for (const id of state.live.keys()) withdraw(state, id);
      state.history.clear();
      state.popups.clear();
      preferences.switchIdentity(pubkey);
    },
    dispose() {
      unwatch?.();
      for (const id of state.live.keys()) withdraw(state, id);
    },
  };
}
