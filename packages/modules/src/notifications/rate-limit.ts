/** A number of notifications in a span of time. */
export interface RateLimit {
  readonly count: number;
  readonly perMs: number;
}

/** How often an applet may notify, and how often it may say urgent. */
export interface NotificationLimits {
  readonly perApplet: RateLimit;
  readonly urgent: RateLimit;
}

/**
 * kernl's limits: ten notifications a minute from one applet, two of them urgent.
 *
 * @example
 * ```ts
 * DEFAULT_NOTIFICATION_LIMITS.perApplet.count; // 10
 * ```
 */
export const DEFAULT_NOTIFICATION_LIMITS: NotificationLimits = Object.freeze({
  perApplet: Object.freeze({ count: 10, perMs: 60_000 }),
  urgent: Object.freeze({ count: 2, perMs: 60_000 }),
});

/** What the limiter says of one notification: let it through, refuse it, or let it through as high instead of urgent. */
export type RateVerdict = 'ok' | 'limited' | 'not-urgent';

/** Counts each applet's notifications against {@link NotificationLimits}. */
export interface RateLimiter {
  /** Count one notification from `key`, and say what becomes of it. */
  take(key: string, urgent: boolean): RateVerdict;
}

/**
 * A sliding-window limiter over each applet's notifications. Over its limit an applet's
 * notification is refused (`rate limited`); over the urgent limit it is let through as high.
 *
 * @param limits - The limits.
 * @param now - The clock.
 * @returns The limiter.
 * @example
 * ```ts
 * const limiter = createRateLimiter(DEFAULT_NOTIFICATION_LIMITS, Date.now);
 * limiter.take('pub:notes', false); // 'ok'
 * ```
 */
export function createRateLimiter(limits: NotificationLimits, now: () => number): RateLimiter {
  const sent = new Map<string, number[]>();
  const urgent = new Map<string, number[]>();
  const within = (times: Map<string, number[]>, key: string, limit: RateLimit, at: number): number[] => (times.get(key) ?? []).filter((time) => at - time < limit.perMs);
  return {
    take(key, wantsUrgent) {
      const at = now();
      const recent = within(sent, key, limits.perApplet, at);
      if (recent.length >= limits.perApplet.count) {
        sent.set(key, recent);
        return 'limited';
      }
      sent.set(key, [...recent, at]);
      if (!wantsUrgent) return 'ok';
      const recentUrgent = within(urgent, key, limits.urgent, at);
      if (recentUrgent.length >= limits.urgent.count) {
        urgent.set(key, recentUrgent);
        return 'not-urgent';
      }
      urgent.set(key, [...recentUrgent, at]);
      return 'ok';
    },
  };
}
