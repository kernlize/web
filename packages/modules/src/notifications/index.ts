/**
 * `@kernlize/modules/notifications`: the notifications module on its own, and the parts it is made
 * of, so a host can compose its own (D-068, D-080).
 *
 * @packageDocumentation
 */
export { notificationsModule } from '../modules/notifications.js';
export { createNotifications, type Notifications } from './sink.js';
export type { NotificationSurface, NotificationsApi, NotificationsContext, NotificationsOptions, SourceChange } from './types.js';
export {
  DEFAULT_NOTIFICATION_PREFERENCES,
  DEVICE_PREFERENCES_KEY,
  createPreferenceStore,
  identityPreferencesKey,
  type DevicePreferences,
  type GeneralPreferences,
  type IdentityPreferences,
  type KindDelivery,
  type NotificationLayout,
  type NotificationPreferences,
  type PreferenceStore,
  type PreferenceStoreOptions,
  type SourcePreference,
} from './preferences.js';
export { SHELL_SOURCE_KEY, defaultDelivery, isAllowed, resolveDelivery, sourceKeyOf, type PolicyDecision, type PolicyInput, type PolicyStage, type SystemPermission } from './policy.js';
export { DEFAULT_NOTIFICATION_LIMITS, createRateLimiter, type NotificationLimits, type RateLimit, type RateLimiter, type RateVerdict } from './rate-limit.js';
export { createHistory, type NotificationHistory, type StoredNotification } from './history.js';
export { BUILTIN_GROUPERS, groupNotifications, type GroupKey, type GroupedNotification, type Grouper, type NotificationGroup } from './grouping.js';
export { DEFAULT_POPUP_LIFETIMES, POPUP_LIMIT, createPopupQueue, type PopupLifetimes, type PopupQueue, type Schedule } from './popups.js';
export { DEFAULT_KIND, createSourceRegistry, type KnownSource, type SourceRegistry } from './sources.js';
export { createPermissionAsker, type PermissionAsker, type PermissionAskerOptions } from './permission.js';
export { createWebNotifier, type NotificationConstructorLike, type SystemNotice, type SystemNotifier, type VisibilityTarget } from './web-notifier.js';
