import type { RateLimitConfig } from '@kehto/rate-limit';
import type { DefaultGuardProfile, GuardConfig, GuardLimits, GuardProfileDefinition, OpClass } from './types.js';

const KIB = 1024;

/**
 * kernl's own profiles, tightest first. A host may replace or extend them
 * (`defineGuardProfiles`); the person picks one of them, or `off` (D-086).
 *
 * @example
 * ```ts
 * GUARD_PROFILES; // ['strict', 'balanced', 'relaxed']
 * const configs = GUARD_PROFILES.map((profile) => createGuardConfig(profile));
 * ```
 */
export const GUARD_PROFILES: readonly DefaultGuardProfile[] = ['strict', 'balanced', 'relaxed'];

/**
 * The setting that turns the guard's limits off. It is not a profile: no host
 * may name a profile `off`, and every shell with a guard offers it (D-086).
 *
 * @example
 * ```ts
 * kernl.guard?.setProfile(GUARD_OFF);
 * ```
 */
export const GUARD_OFF = 'off';

/**
 * The profile a fresh shell starts in when the host lists no profiles of its
 * own and names none to start in. A choice the person made always wins (D-086).
 *
 * @example
 * ```ts
 * DEFAULT_GUARD_START; // 'balanced'
 * ```
 */
export const DEFAULT_GUARD_START: DefaultGuardProfile = 'balanced';

/** Exceed action for every budget kernl builds. kehto's own suggestion is `flag`. */
const RATE_EXCEED_ACTION = 'block' as const;

type Rates = GuardLimits['rates'];

const STRICT_RATES: Rates = {
  'relay:subscribe': { capacity: 30, windowMs: 60_000 },
  'relay:publish': { capacity: 20, windowMs: 60_000 },
  'relay:publish:delete': { capacity: 5, windowMs: 60_000 },
  'outbox:subscribe': { capacity: 30, windowMs: 60_000 },
  'outbox:publish': { capacity: 20, windowMs: 60_000 },
  'resource:bytes': { capacity: 120, windowMs: 10_000 },
  'storage:write': { capacity: 60, windowMs: 10_000 },
  'dm:send': { capacity: 20, windowMs: 60_000 },
  'intent:invoke': { capacity: 10, windowMs: 60_000 },
  control: { capacity: 120, windowMs: 10_000 },
  generic: { capacity: 120, windowMs: 10_000 },
};

const STRICT_LIMITS: GuardLimits = {
  ingressBurst: 8,
  ingressQueue: 64,
  quarantineThreshold: 300,
  hiddenResourceAllowance: 8,
  deferQueue: 200,
  maxResourceEnvelopeBytes: 64 * KIB,
  maxSubscribeEnvelopeBytes: 256 * KIB,
  rates: STRICT_RATES,
  unfocusedMultiplier: 0.25,
};

function scaleRates(rates: Rates, factor: number): Rates {
  const scaled: Partial<Record<OpClass, { capacity: number; windowMs: number }>> = {};
  for (const [opClass, rate] of Object.entries(rates) as [OpClass, Rates[OpClass]][]) {
    scaled[opClass] = { capacity: Math.round(rate.capacity * factor), windowMs: rate.windowMs };
  }
  return scaled as Rates;
}

/**
 * Limits with every count, size and rate capacity multiplied by `factor` and
 * rounded; windows and the unfocused multiplier are kept. For a host profile
 * built from one of kernl's.
 *
 * @param limits - The limits to start from.
 * @param factor - What to multiply by.
 * @returns The scaled limits.
 * @example
 * ```ts
 * scaleGuardLimits(DEFAULT_GUARD_PROFILES.strict.limits, 5).ingressBurst; // 40
 * ```
 */
export function scaleGuardLimits(limits: GuardLimits, factor: number): GuardLimits {
  const scale = (value: number): number => Math.round(value * factor);
  return {
    ingressBurst: scale(limits.ingressBurst),
    ingressQueue: scale(limits.ingressQueue),
    quarantineThreshold: scale(limits.quarantineThreshold),
    hiddenResourceAllowance: scale(limits.hiddenResourceAllowance),
    deferQueue: scale(limits.deferQueue),
    maxResourceEnvelopeBytes: scale(limits.maxResourceEnvelopeBytes),
    maxSubscribeEnvelopeBytes: scale(limits.maxSubscribeEnvelopeBytes),
    rates: scaleRates(limits.rates, factor),
    unfocusedMultiplier: limits.unfocusedMultiplier,
  };
}

const PROFILE_LIMITS: Readonly<Record<DefaultGuardProfile, GuardLimits>> = {
  strict: STRICT_LIMITS,
  balanced: {
    ingressBurst: 12,
    ingressQueue: 128,
    quarantineThreshold: 420,
    hiddenResourceAllowance: 16,
    deferQueue: 400,
    maxResourceEnvelopeBytes: 128 * KIB,
    maxSubscribeEnvelopeBytes: 512 * KIB,
    rates: scaleRates(STRICT_RATES, 2),
    unfocusedMultiplier: 0.5,
  },
  relaxed: {
    ingressBurst: 24,
    ingressQueue: 192,
    quarantineThreshold: 800,
    hiddenResourceAllowance: 32,
    deferQueue: 600,
    maxResourceEnvelopeBytes: 192 * KIB,
    maxSubscribeEnvelopeBytes: 768 * KIB,
    rates: scaleRates(STRICT_RATES, 3),
    unfocusedMultiplier: 0.75,
  },
};

const PROFILE_SUMMARIES: Readonly<Record<DefaultGuardProfile, string>> = {
  strict: 'Tightest budgets.',
  balanced: 'Twice the strict budgets.',
  relaxed: 'Three times the strict budgets.',
};

/**
 * kernl's three profiles as definitions, for a host that keeps, overrides or
 * adds to them.
 *
 * @example
 * ```ts
 * const balanced = DEFAULT_GUARD_PROFILES.balanced;
 * defineGuardProfiles([DEFAULT_GUARD_PROFILES.strict, { ...balanced, limits: { ...balanced.limits, ingressBurst: 16 } }]);
 * ```
 */
export const DEFAULT_GUARD_PROFILES: Readonly<Record<DefaultGuardProfile, GuardProfileDefinition>> = Object.freeze({
  strict: Object.freeze({ id: 'strict', summary: PROFILE_SUMMARIES.strict, limits: PROFILE_LIMITS.strict }),
  balanced: Object.freeze({ id: 'balanced', summary: PROFILE_SUMMARIES.balanced, limits: PROFILE_LIMITS.balanced }),
  relaxed: Object.freeze({ id: 'relaxed', summary: PROFILE_SUMMARIES.relaxed, limits: PROFILE_LIMITS.relaxed }),
});

/**
 * Check a host's profiles: at least one, each id once, and none named `off`.
 *
 * @param profiles - The profiles, in the order the person sees them.
 * @returns The same profiles, frozen.
 * @throws `invalid:guard-profiles-empty`, `invalid:guard-profile-duplicate:<id>` or `invalid:guard-profile-reserved:off`.
 * @example
 * ```ts
 * const d = DEFAULT_GUARD_PROFILES;
 * defineGuardProfiles([d.strict, { id: 'party', summary: 'Games on a shared screen.', limits: scaleGuardLimits(d.strict.limits, 5) }]);
 * ```
 */
export function defineGuardProfiles(profiles: readonly GuardProfileDefinition[]): readonly [GuardProfileDefinition, ...GuardProfileDefinition[]] {
  if (profiles.length === 0) throw new Error('invalid:guard-profiles-empty');
  const seen = new Set<string>();
  for (const { id } of profiles) {
    if (id === GUARD_OFF) throw new Error(`invalid:guard-profile-reserved:${GUARD_OFF}`);
    if (seen.has(id)) throw new Error(`invalid:guard-profile-duplicate:${id}`);
    seen.add(id);
  }
  return Object.freeze([...profiles]) as readonly [GuardProfileDefinition, ...GuardProfileDefinition[]];
}

/** The ingress guard counts every second of a window's life, so the class budgets carry no startup burst of their own. */
const NO_STARTUP_BURST: RateLimitConfig['burst'] = Object.freeze({ windowMs: 0, maxOperations: 0, action: 'ignore' });

function deriveRateLimits(limits: GuardLimits): Readonly<Record<OpClass, RateLimitConfig>> {
  const budgets: Partial<Record<OpClass, RateLimitConfig>> = {};
  for (const [opClass, rate] of Object.entries(limits.rates) as [OpClass, Rates[OpClass]][]) {
    budgets[opClass] = Object.freeze({
      capacity: rate.capacity,
      windowMs: rate.windowMs,
      action: RATE_EXCEED_ACTION,
      unfocusedMultiplier: limits.unfocusedMultiplier,
      burst: NO_STARTUP_BURST,
    });
  }
  return Object.freeze(budgets as Record<OpClass, RateLimitConfig>);
}

/**
 * Build the complete guard configuration for a profile.
 *
 * `rateLimits` holds one `@kehto/rate-limit` budget per operation class, each
 * blocking when spent and scaled by the profile's unfocused multiplier. What
 * each layer enforces:
 *
 * - The focus-aware rate limiter charges every envelope against its class
 *   budget, with the focus the shell observed.
 * - The ingress guard enforces `ingressBurst`, `ingressQueue`,
 *   `quarantineThreshold`, `hiddenResourceAllowance` and the envelope size caps.
 * - The visibility gate enforces `deferQueue`.
 * - `@kernlize/core` hands the same budgets to kehto's runtime, which charges
 *   what it actually carries out.
 *
 * @param profile - One of kernl's profiles by id, or a profile definition.
 * @returns The profile's limits and the budgets derived from them.
 * @example
 * ```ts
 * const config = createGuardConfig('strict');
 * config.limits.ingressBurst; // 8
 * config.rateLimits['relay:publish'].capacity; // 20
 * ```
 */
export function createGuardConfig(profile: DefaultGuardProfile | GuardProfileDefinition): GuardConfig {
  const { id, limits } = typeof profile === 'string' ? DEFAULT_GUARD_PROFILES[profile] : profile;
  return { profile: id, limits, rateLimits: deriveRateLimits(limits) };
}
