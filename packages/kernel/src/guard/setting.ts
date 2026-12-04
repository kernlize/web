import { BehaviorSubject, type Subject } from 'rxjs';
import {
  createGuardConfig,
  DEFAULT_GUARD_PROFILES,
  DEFAULT_GUARD_START,
  defineGuardProfiles,
  describeMitigations,
  GUARD_OFF,
  GUARD_PROFILES,
  type GuardConfig,
  type GuardEvent,
  type GuardProfile,
  type GuardProfileDefinition,
} from '@kernlize/guard';
import type { GuardFacade, GuardOptions, StorageLike } from '../types.js';
import type { GuardPipeline } from './pipeline.js';

/**
 * Where the shell remembers the person's guard setting: a profile id or `off` (D-086).
 *
 * @example
 * ```ts
 * storage.getItem(GUARD_SETTING_KEY); // '{"profile":"off"}'
 * ```
 */
export const GUARD_SETTING_KEY = 'kernl:guard:v1';

/** The guard a shell runs: the profiles on offer, where it starts, and the setting in force on boot. */
export interface GuardStart {
  readonly profiles: readonly GuardProfileDefinition[];
  readonly initial: GuardProfile;
  readonly setting: GuardProfile;
  /** The limits for a setting, `null` for `off`; `invalid:guard-profile:<id>` for one not on offer. */
  configFor(setting: GuardProfile): GuardConfig | null;
}

function stored(storage: StorageLike): unknown {
  try {
    return (JSON.parse(storage.getItem(GUARD_SETTING_KEY) ?? 'null') as { profile?: unknown } | null)?.profile;
  } catch {
    return undefined;
  }
}

/**
 * Settle the guard for a shell: the host's profiles (kernl's three when it lists none), where a
 * fresh shell starts (`balanced` for kernl's three, else the host's first, unless the host names
 * one), and the setting in force, which is the person's last choice whenever it is still on offer.
 *
 * @param options - The host's guard options.
 * @param storage - The host's storage, where the person's choice is kept.
 * @returns The profiles, the starting setting and the one in force.
 * @throws What `defineGuardProfiles` throws, and `invalid:guard-initial:<id>` for a start not on offer.
 * @example
 * ```ts
 * startGuard({}, storage).setting; // 'balanced' on a first boot, the person's choice after
 * ```
 */
export function startGuard(options: GuardOptions, storage: StorageLike): GuardStart {
  const profiles = defineGuardProfiles(options.profiles ?? GUARD_PROFILES.map((id) => DEFAULT_GUARD_PROFILES[id]));
  const offered = (setting: unknown): setting is GuardProfile => setting === GUARD_OFF || profiles.some(({ id }) => id === setting);
  const initial = options.initial ?? (options.profiles ? profiles[0].id : DEFAULT_GUARD_START);
  if (!offered(initial)) throw new Error(`invalid:guard-initial:${initial}`);
  const remembered = stored(storage);
  return {
    profiles,
    initial,
    setting: offered(remembered) ? remembered : initial,
    configFor(setting) {
      if (setting === GUARD_OFF) return null;
      const profile = profiles.find(({ id }) => id === setting);
      if (!profile) throw new Error(`invalid:guard-profile:${setting}`);
      return createGuardConfig(profile);
    },
  };
}

/** What the guard facade is built over. */
export interface GuardFacadeParts {
  readonly start: GuardStart;
  readonly pipeline: GuardPipeline;
  readonly events$: Subject<GuardEvent>;
  readonly storage: StorageLike;
}

/**
 * The guard as the UI sees it. Every change of setting is remembered in the host's storage, so
 * the next boot starts where the person left it (D-086).
 *
 * @param parts - The settled guard, the pipeline it drives, the event stream and the host's storage.
 * @returns The facade.
 * @example
 * ```ts
 * const guard = createGuardFacade({ start, pipeline, events$, storage });
 * guard.setProfile('off'); // remembered; the limits are off until the person picks a profile
 * ```
 */
export function createGuardFacade({ start, pipeline, events$, storage }: GuardFacadeParts): GuardFacade {
  const setting$ = new BehaviorSubject<GuardProfile>(start.setting);
  return {
    profiles: start.profiles,
    initial: start.initial,
    get setting() {
      return setting$.value;
    },
    get config() {
      return pipeline.config;
    },
    profile$: setting$.asObservable(),
    setProfile(setting) {
      pipeline.setConfig(start.configFor(setting));
      storage.setItem(GUARD_SETTING_KEY, JSON.stringify({ profile: setting }));
      setting$.next(setting);
    },
    events$: events$.asObservable(),
    mitigations: () => describeMitigations(pipeline.config),
    release: (windowId) => pipeline.release(windowId),
  };
}
