import type { ScrollParam, ScrollRequest } from '@kernlize/modules/scrolls';

/**
 * The parameters the store fills by name: the person, how many applets to ask for, and which
 * publishers when the shell narrows the listing. A scroll that needs anything else does not fit.
 *
 * @example
 * ```ts
 * unfilledParams(scroll.params, STORE_FILLS).length === 0; // fits the store
 * ```
 */
export const STORE_FILLS: Readonly<Record<string, ScrollParam['type']>> = Object.freeze({ me: 'public_key', limit: 'number', publishers: 'string' });

const NEEDS: Readonly<Record<ScrollParam['type'], string>> = Object.freeze({
  event: 'a note',
  public_key: 'an identity',
  string: 'some text',
  number: 'a number',
  timestamp: 'a time',
  relay: 'a relay',
});

/**
 * Why a scroll does not fit the store, in one line.
 *
 * @param unfilled - The required parameters the store cannot fill.
 * @returns The line, or undefined when it fits.
 * @example
 * ```ts
 * fitText([{ name: 'target', type: 'event', description: '', required: true }]); // 'Needs a note to run, which the store cannot give.'
 * ```
 */
export function fitText(unfilled: readonly ScrollParam[]): string | undefined {
  const first = unfilled[0];
  return first ? `Needs ${NEEDS[first.type]} to run, which the store cannot give.` : undefined;
}

/**
 * What stopped a scroll, in one line, from its prefixed reason.
 *
 * @param name - The scroll's name.
 * @param reason - Such as `unavailable:scroll-timeout`.
 * @returns The line.
 * @example
 * ```ts
 * scrollFailureText('Follows only', 'unavailable:scroll-timeout'); // 'Follows only stopped: it worked past 5 s.'
 * ```
 */
export function scrollFailureText(name: string, reason: string): string {
  if (reason === 'unavailable:scroll-timeout') return `${name} stopped: it worked past 5 s.`;
  if (reason === 'unavailable:scroll-deadline') return `${name} stopped: it ran past 30 s.`;
  if (reason === 'unavailable:scroll-memory') return `${name} stopped: it used too much memory.`;
  if (reason === 'unavailable:scroll-not-found') return `${name} could not be found on your scroll relays.`;
  if (reason === 'invalid:scroll-no-run') return `${name} is not a working scroll: it has no run.`;
  if (reason.startsWith('invalid:scroll-param')) return `${name} needs something the store cannot give.`;
  if (reason.startsWith('invalid:')) return `${name} is not a working scroll.`;
  return `${name} stopped.`;
}

/**
 * A scroll's size, as the shell shows it.
 *
 * @param bytes - The wasm's length.
 * @returns Such as `2.3 kB`.
 * @example
 * ```ts
 * scrollSize(2298); // '2.3 kB'
 * ```
 */
export function scrollSize(bytes: number): string {
  return `${(bytes / 1000).toFixed(1)} kB`;
}

/**
 * A hash shortened to its ends.
 *
 * @param sha256 - Hex.
 * @returns Such as `6ec5…8fb1`.
 * @example
 * ```ts
 * shortHash('6ec5f9261998196e74f492a3d1fb8b47c7a5cc54df2e8d572990be02a9c18fb1'); // '6ec5…8fb1'
 * ```
 */
export function shortHash(sha256: string): string {
  return `${sha256.slice(0, 4)}…${sha256.slice(-4)}`;
}

/** The requests made in one step of a run. */
export interface RequestStep {
  readonly step: number;
  readonly relays: readonly string[];
  readonly filters: readonly string[];
}

/**
 * A run's requests grouped by step, each filter as one line of JSON, with the relays it named.
 *
 * @param requests - The run's requests, in order.
 * @returns One group per step.
 * @example
 * ```ts
 * requestSteps(run.requests)[0].filters; // ['{"kinds":[3],"authors":["…"],"limit":1}']
 * ```
 */
export function requestSteps(requests: readonly ScrollRequest[]): readonly RequestStep[] {
  const steps = new Map<number, { relays: Set<string>; filters: string[] }>();
  for (const request of requests) {
    const step = steps.get(request.step) ?? { relays: new Set<string>(), filters: [] };
    for (const relay of request.relays) step.relays.add(relay);
    step.filters.push(JSON.stringify(request.filter));
    steps.set(request.step, step);
  }
  return [...steps].map(([step, { relays, filters }]) => ({ step, relays: [...relays], filters }));
}

/**
 * Narrow the scrolls to those matching what the person typed, by name or description.
 *
 * @param scrolls - The scrolls listed.
 * @param text - The search text.
 * @returns The matches, in order.
 * @example
 * ```ts
 * matchScrolls(scrolls, 'follow').map((scroll) => scroll.name); // ['Follows only']
 * ```
 */
export function matchScrolls<T extends { readonly name: string; readonly description?: string }>(scrolls: readonly T[], text: string): readonly T[] {
  const needle = text.trim().toLowerCase();
  if (!needle) return scrolls;
  return scrolls.filter((scroll) => `${scroll.name} ${scroll.description ?? ''}`.toLowerCase().includes(needle));
}

/**
 * Whether the person pasted a scroll address rather than search text.
 *
 * @param text - What is in the search field.
 * @returns True for a `nevent`, a `note` or a 64-character hex id.
 * @example
 * ```ts
 * looksLikeScrollAddress('nevent1qqs…'); // true
 * ```
 */
export function looksLikeScrollAddress(text: string): boolean {
  const value = text.trim().replace(/^nostr:/, '');
  return /^(nevent1|note1)[02-9ac-hj-np-z]{20,}$/.test(value) || /^[0-9a-f]{64}$/i.test(value);
}
