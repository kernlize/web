const SECOND_MS = 1_000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** The units a lease length is written in, largest first. */
const UNITS: readonly (readonly [number, string])[] = [
  [DAY_MS, 'day'],
  [HOUR_MS, 'hour'],
  [MINUTE_MS, 'minute'],
  [SECOND_MS, 'second'],
];

/**
 * A lease length in plain words: the largest whole unit that divides it, pluralised.
 *
 * @param ms - The lease length in milliseconds.
 * @returns The words, such as `5 minutes`, `1 hour` or `1 day`.
 * @example
 * ```ts
 * leaseWords(5 * 60_000); // '5 minutes'
 * leaseWords(60 * 60_000); // '1 hour'
 * ```
 */
export function leaseWords(ms: number): string {
  for (const [size, unit] of UNITS) {
    if (ms >= size && ms % size === 0) {
      const count = ms / size;
      return `${count} ${unit}${count === 1 ? '' : 's'}`;
    }
  }
  return `${ms} ms`;
}
