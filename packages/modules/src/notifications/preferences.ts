import { BehaviorSubject, type Observable } from 'rxjs';
import type { StorageLike } from '@kernlize/kernel';

/** Where one kind of notification may show: the list, a pop-up, and outside kernl. */
export interface KindDelivery {
  readonly list: boolean;
  readonly popup: boolean;
  readonly outside: boolean;
}

/** The person's choices for one source: an applet, or `kernl` for the shell's own notices. */
export interface SourcePreference {
  /** The switch on the source's row. */
  readonly enabled: boolean;
  /** "Never": the applet is muted across versions. */
  readonly denied?: true;
  /** "Allow": outside kernl for this exact code only. */
  readonly allowedHash?: string;
  /**
   * The places the person ticked or unticked, by kind; a place they left alone follows the kind's
   * defaults, so an Allow bound to one version never survives in a tick they did not make.
   */
  readonly kinds: Readonly<Record<string, Partial<KindDelivery>>>;
  /** The source's name when the person last changed it, so settings can list it while it is not running. */
  readonly label?: string;
  /** The names of its kinds, likewise. */
  readonly kindLabels?: Readonly<Record<string, string>>;
}

/** The choices that belong to an identity. */
export interface IdentityPreferences {
  readonly doNotDisturb: boolean;
  /** Pop-ups inside kernl at all; off leaves the list and outside kernl as they are. */
  readonly popups: boolean;
  readonly urgentBreaksThrough: boolean;
  /** Show a sealed applet's text outside kernl. */
  readonly showSealedText: boolean;
  readonly groupBy: string;
  readonly foldRepeats: boolean;
  readonly sources: Readonly<Record<string, SourcePreference>>;
  /** Set when stored preferences could not be read: every applet is held to the list until the person changes a setting. */
  readonly held?: true;
}

/** How the list opens. */
export type NotificationLayout = 'dropdown' | 'drawer';

/** The choices that belong to this browser, whoever signs in. */
export interface DevicePreferences {
  readonly layout: NotificationLayout;
  readonly bannerDismissed: boolean;
  /** Notifications outside kernl, once the browser allows them. */
  readonly outside: boolean;
}

/** Everything the person chose about notifications. */
export type NotificationPreferences = IdentityPreferences & DevicePreferences;

/** The general choices a settings screen changes in one call. */
export type GeneralPreferences = Omit<NotificationPreferences, 'sources' | 'held'>;

/**
 * kernl's starting preferences: quiet, grouped by applet, the list as a dropdown.
 *
 * @example
 * ```ts
 * DEFAULT_NOTIFICATION_PREFERENCES.layout; // 'dropdown'
 * ```
 */
export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = Object.freeze({
  doNotDisturb: false,
  popups: true,
  urgentBreaksThrough: true,
  showSealedText: false,
  groupBy: 'applet',
  foldRepeats: true,
  sources: Object.freeze({}),
  layout: 'dropdown',
  bannerDismissed: false,
  outside: false,
});

/**
 * Where this browser's choices are kept.
 *
 * @example
 * ```ts
 * localStorage.getItem(DEVICE_PREFERENCES_KEY); // '{"layout":"dropdown",…}'
 * ```
 */
export const DEVICE_PREFERENCES_KEY = 'kernl:notifications:device:v1';

/**
 * Where an identity's choices are kept.
 *
 * @param pubkey - The identity.
 * @returns The storage key.
 * @example
 * ```ts
 * identityPreferencesKey('ab12'); // 'kernl:notifications:ab12:preferences:v1'
 * ```
 */
export const identityPreferencesKey = (pubkey: string): string => `kernl:notifications:${pubkey}:preferences:v1`;

const IDENTITY_FIELDS = ['doNotDisturb', 'popups', 'urgentBreaksThrough', 'showSealedText', 'groupBy', 'foldRepeats', 'sources'] as const;
const DEVICE_FIELDS = ['layout', 'bannerDismissed', 'outside'] as const;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

function isDelivery(value: unknown): value is Partial<KindDelivery> {
  return isRecord(value) && Object.entries(value).every(([place, on]) => ['list', 'popup', 'outside'].includes(place) && typeof on === 'boolean');
}

function isSource(value: unknown): value is SourcePreference {
  if (!isRecord(value) || typeof value.enabled !== 'boolean' || !isRecord(value.kinds)) return false;
  if (value.denied !== undefined && value.denied !== true) return false;
  if (value.allowedHash !== undefined && typeof value.allowedHash !== 'string') return false;
  if (value.label !== undefined && typeof value.label !== 'string') return false;
  if (value.kindLabels !== undefined && (!isRecord(value.kindLabels) || !Object.values(value.kindLabels).every((label) => typeof label === 'string'))) return false;
  return Object.values(value.kinds).every(isDelivery);
}

function readIdentity(raw: unknown): Omit<IdentityPreferences, 'held'> | undefined {
  if (!isRecord(raw)) return undefined;
  const { doNotDisturb, urgentBreaksThrough, showSealedText, groupBy, foldRepeats, sources, popups = true } = raw;
  if (typeof popups !== 'boolean' || typeof doNotDisturb !== 'boolean' || typeof urgentBreaksThrough !== 'boolean' || typeof showSealedText !== 'boolean') return undefined;
  if (typeof groupBy !== 'string' || typeof foldRepeats !== 'boolean' || !isRecord(sources) || !Object.values(sources).every(isSource)) return undefined;
  return { doNotDisturb, popups, urgentBreaksThrough, showSealedText, groupBy, foldRepeats, sources: sources as Record<string, SourcePreference> };
}

function readDevice(raw: unknown): DevicePreferences | undefined {
  if (!isRecord(raw)) return undefined;
  const { layout, bannerDismissed, outside } = raw;
  if ((layout !== 'dropdown' && layout !== 'drawer') || typeof bannerDismissed !== 'boolean' || typeof outside !== 'boolean') return undefined;
  return { layout, bannerDismissed, outside };
}

/** What a stored document holds: the value, nothing stored, or something unreadable. */
type Stored<T> = { readonly state: 'value'; readonly value: T } | { readonly state: 'absent' } | { readonly state: 'damaged' };

function load<T>(storage: StorageLike, key: string, read: (raw: unknown) => T | undefined): Stored<T> {
  let text: string | null;
  try {
    text = storage.getItem(key);
  } catch {
    return { state: 'damaged' };
  }
  if (text === null) return { state: 'absent' };
  try {
    const value = read(JSON.parse(text));
    return value ? { state: 'value', value } : { state: 'damaged' };
  } catch {
    return { state: 'damaged' };
  }
}

function pick<T extends object, K extends keyof T>(value: T, fields: readonly K[]): Pick<T, K> {
  return Object.fromEntries(fields.map((field) => [field, value[field]])) as Pick<T, K>;
}

/** Options for {@link createPreferenceStore}. */
export interface PreferenceStoreOptions {
  readonly storage: StorageLike;
  /** kernl's defaults, changed where the host starts elsewhere. */
  readonly defaults?: Partial<NotificationPreferences>;
  /** Told when a stored document could not be read. */
  readonly onDamaged?: () => void;
}

/** The person's notification preferences, kept per identity and per browser. */
export interface PreferenceStore {
  readonly preferences$: Observable<NotificationPreferences>;
  get(): NotificationPreferences;
  /** Read the identity's choices, or the defaults while nobody is signed in. */
  switchIdentity(pubkey: string | undefined): void;
  /** Change the preferences; a change lifts the hold damaged preferences put on applets. */
  update(change: (current: NotificationPreferences) => NotificationPreferences): void;
  /** Back to the starting preferences, for this identity and this browser. */
  reset(): void;
}

/**
 * The person's notification preferences (D-080). Choices about the list's look and outside kernl
 * belong to this browser; the rest to the identity signed in, and while nobody is, the defaults
 * apply and nothing of theirs is written. An unreadable document falls back to the defaults with
 * every applet held to the list, and `onDamaged` is told.
 *
 * @param options - The storage, the defaults, and who to tell about damage.
 * @returns The store, on the defaults until {@link PreferenceStore.switchIdentity}.
 * @example
 * ```ts
 * const store = createPreferenceStore({ storage: localStorage });
 * store.switchIdentity(pubkey);
 * store.update((current) => ({ ...current, doNotDisturb: true }));
 * ```
 */
export function createPreferenceStore(options: PreferenceStoreOptions): PreferenceStore {
  const { storage } = options;
  const defaults: NotificationPreferences = { ...DEFAULT_NOTIFICATION_PREFERENCES, ...options.defaults };
  let pubkey: string | undefined;

  const readAll = (): NotificationPreferences => {
    const device = load(storage, DEVICE_PREFERENCES_KEY, readDevice);
    const identity: Stored<Omit<IdentityPreferences, 'held'>> = pubkey === undefined ? { state: 'absent' } : load(storage, identityPreferencesKey(pubkey), readIdentity);
    if (device.state === 'damaged' || identity.state === 'damaged') options.onDamaged?.();
    return {
      ...defaults,
      ...(device.state === 'value' ? device.value : {}),
      ...(identity.state === 'value' ? identity.value : {}),
      ...(identity.state === 'damaged' ? { held: true as const } : {}),
    };
  };

  const subject = new BehaviorSubject<NotificationPreferences>(readAll());

  const write = (next: NotificationPreferences): void => {
    try {
      storage.setItem(DEVICE_PREFERENCES_KEY, JSON.stringify(pick(next, DEVICE_FIELDS)));
      if (pubkey !== undefined) storage.setItem(identityPreferencesKey(pubkey), JSON.stringify(pick(next, IDENTITY_FIELDS)));
    } catch {
      // The choice holds for this visit; a full or refused storage cannot keep it for the next.
    }
  };

  return {
    preferences$: subject.asObservable(),
    get: () => subject.value,
    switchIdentity(next) {
      pubkey = next;
      subject.next(readAll());
    },
    update(change) {
      const next: { -readonly [K in keyof NotificationPreferences]: NotificationPreferences[K] } = { ...change(subject.value) };
      delete next.held;
      write(next);
      subject.next(next);
    },
    reset() {
      write(defaults);
      subject.next(defaults);
    },
  };
}
