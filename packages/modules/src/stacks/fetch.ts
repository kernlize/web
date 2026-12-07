import { auditTime, catchError, EMPTY, from, lastValueFrom, map, merge, mergeAll, scan, share, takeUntil, tap, timer, toArray, type Observable } from 'rxjs';
import type { Filter } from 'applesauce-core/helpers';
import type { NostrEvent, NostrFilter } from '@napplet/core';
import { asFilters, type ApplesaucePool, type RelayTiers } from '@kernlize/kernel';
import { newestStacks, toAppletStack, STACK_KIND, type AppletStack } from './stack.js';

/**
 * The stacks people publish: NIP-51 app curation sets whose `a` tags name
 * napplet manifests. Read only; the shell opens a stack, it does not write one.
 */
export interface AppletStacks {
  /** List the stacks published to the shell's relays, newest first, once every relay has finished. */
  load(options?: LoadStacksOptions): Promise<readonly AppletStack[]>;
  /** The same list, emitted again as stacks arrive; completes when every relay has finished. */
  stream(options?: LoadStacksOptions): Observable<readonly AppletStack[]>;
  /** One stack by its address, whether or not it is in that list; undefined when no relay holds it. */
  find(pointer: StackPointer, options?: FindStackOptions): Promise<AppletStack | undefined>;
}

/**
 * A stack's address: the publisher and `d` of a NIP-51 app curation set, plus
 * any relay hints the link carried.
 */
export interface StackPointer {
  /** The publisher's public key, lowercase hex. */
  readonly pubkey: string;
  /** The set's `d`; empty names no stack at all. */
  readonly identifier: string;
  /** Relay hints from the link, asked before the shell's own. Hints, never identity. */
  readonly relays?: readonly string[];
}

/** Options for {@link findStack}. */
export interface FindStackOptions {
  /** The outer bound on a lookup when no relay answers; {@link STACK_FIND_TIMEOUT_MS} by default. */
  readonly timeoutMs?: number;
  /** The stack seen before, if the shell kept one. */
  readonly cache?: (filters: Filter[]) => Promise<NostrEvent[]>;
  /** Where the stack from the relays is kept, so the event cache holds it for the next visit. */
  readonly store?: { add(event: NostrEvent): unknown };
}

/**
 * The longest a single stack lookup waits for a relay.
 *
 * @example
 * ```ts
 * await findStack(pool, tiers, pointer, { timeoutMs: STACK_FIND_TIMEOUT_MS }); // at most 10 s
 * ```
 */
export const STACK_FIND_TIMEOUT_MS = 10_000;

/**
 * How many stacks the shell asks each relay for.
 *
 * @example
 * ```ts
 * await loadStacks(pool, tiers, { limit: STACK_LIMIT });
 * ```
 */
export const STACK_LIMIT = 500;

/**
 * The longest the launcher keeps listening to a relay that has not finished.
 *
 * @example
 * ```ts
 * streamStacks(pool, tiers, { timeoutMs: STACK_TIMEOUT_MS }); // at most 30 s
 * ```
 */
export const STACK_TIMEOUT_MS = 30_000;

/**
 * When an empty list is emitted if nothing has arrived; a moment to tell the
 * person, not a cut-off.
 *
 * @example
 * ```ts
 * streamStacks(pool, tiers, { settleMs: STACK_SETTLE_MS });
 * ```
 */
export const STACK_SETTLE_MS = 3000;

/**
 * How often, at most, the stream emits while stacks pour in.
 *
 * @example
 * ```ts
 * streamStacks(pool, tiers); // emits at most every STACK_EMIT_MS
 * ```
 */
export const STACK_EMIT_MS = 120;

/** Options for {@link loadStacks}. */
export interface LoadStacksOptions {
  /** Per-relay limit; {@link STACK_LIMIT} by default. */
  readonly limit?: number;
  /** The outer bound on a relay that never finishes; {@link STACK_TIMEOUT_MS} by default. */
  readonly timeoutMs?: number;
  /** How often the stream emits at most; {@link STACK_EMIT_MS} by default. */
  readonly emitMs?: number;
  /** When an empty list is emitted if nothing has arrived; {@link STACK_SETTLE_MS} by default. */
  readonly settleMs?: number;
  /** Stacks seen before, listed at once while the relays are asked for newer ones. */
  readonly cache?: (filters: Filter[]) => Promise<NostrEvent[]>;
  /** Where stacks from the relays are kept, so the event cache holds them for the next visit. */
  readonly store?: { add(event: NostrEvent): unknown };
}

/**
 * The relays stacks are read from: the applet relays, where the people who
 * publish applets write, then the public relays most people also write to.
 *
 * @param tiers - The shell's relay tiers.
 * @returns Deduplicated relay URLs.
 * @example
 * ```ts
 * stackRelays(tiers); // ['wss://relay.napplet.soy', 'wss://relay.damus.io', …]
 * ```
 */
export function stackRelays(tiers: RelayTiers): readonly string[] {
  const { apps, super: shared } = tiers.get();
  return Object.freeze([...new Set([...apps, ...shared])]);
}

function stackFilters(options: LoadStacksOptions): NostrFilter[] {
  return [{ kinds: [STACK_KIND], limit: options.limit ?? STACK_LIMIT }];
}

/**
 * Stream the stacks published to the shell's relays.
 *
 * Stacks are listed as each relay sends them, so the first relay to answer
 * fills the launcher while slower ones are still talking. A relay that fails
 * contributes nothing and never discards what others sent; when nothing has
 * arrived after `settleMs` an empty list says so, and listening goes on. A
 * stack republished empty is not listed (see {@link newestStacks}).
 *
 * @param pool - The shared applesauce pool.
 * @param tiers - The shell's relay tiers.
 * @param options - Limit, bounds and caching hooks.
 * @returns The growing list, one stack per `(publisher, d)`, newest first.
 * @example
 * ```ts
 * streamStacks(pool, tiers).subscribe((stacks) => render(stacks));
 * ```
 */
export function streamStacks(pool: ApplesaucePool, tiers: RelayTiers, options: LoadStacksOptions = {}): Observable<readonly AppletStack[]> {
  const relays = stackRelays(tiers);
  const filters = asFilters(stackFilters(options));
  const cached = options.cache ? from(options.cache(filters).catch(() => [])).pipe(mergeAll()) : EMPTY;
  const live = pool.request([...relays], filters).pipe(
    takeUntil(timer(options.timeoutMs ?? STACK_TIMEOUT_MS)),
    catchError(() => EMPTY),
    tap((event) => options.store?.add(event)),
  );
  const found = merge(cached, live).pipe(
    scan((stacks: readonly AppletStack[], event): readonly AppletStack[] => {
      const stack = toAppletStack(event);
      return stack ? [...stacks, stack] : stacks;
    }, Object.freeze([])),
  );
  const lists = found.pipe(auditTime(options.emitMs ?? STACK_EMIT_MS), map(newestStacks), share());
  const nothingYet = timer(options.settleMs ?? STACK_SETTLE_MS).pipe(map((): readonly AppletStack[] => Object.freeze([])), takeUntil(lists));
  return merge(nothingYet, lists);
}

/**
 * List the stacks published to the shell's relays, once every relay has
 * finished or the outer bound passed. Prefer {@link streamStacks} for a UI.
 *
 * @param pool - The shared applesauce pool.
 * @param tiers - The shell's relay tiers.
 * @param options - Limit, bounds and caching hooks.
 * @returns One stack per `(publisher, d)`, newest first.
 * @example
 * ```ts
 * const stacks = await loadStacks(pool, tiers);
 * ```
 */
export async function loadStacks(pool: ApplesaucePool, tiers: RelayTiers, options: LoadStacksOptions = {}): Promise<readonly AppletStack[]> {
  return lastValueFrom(streamStacks(pool, tiers, options), { defaultValue: Object.freeze([]) });
}

/** One addressable set's filter: its publisher, its `d`, and nothing else. */
function addressFilters(pointer: StackPointer): NostrFilter[] {
  return [{ kinds: [STACK_KIND], authors: [pointer.pubkey], '#d': [pointer.identifier], limit: 1 }];
}

/**
 * Find one stack by its address.
 *
 * A stack shared as a link is not necessarily in the list the launcher keeps:
 * the list asks each relay for its newest few hundred, so an older set, or one
 * whose relays this shell does not read, is missing from it. This asks for the
 * address's own relays first, then the shell's, and returns the newest signed
 * set that matches. A relay that fails or is slow contributes nothing, as when
 * the list is read; finding nothing is an answer, not an error.
 *
 * @param pool - The shared applesauce pool.
 * @param tiers - The shell's relay tiers.
 * @param pointer - The stack's publisher and `d`, with any relay hints from its link.
 * @param options - Bound and caching hooks.
 * @returns The stack, or undefined when no relay holds one at that address.
 * @example
 * ```ts
 * const stack = await findStack(pool, tiers, { pubkey, identifier: 'napplets' });
 * stack?.title; // 'Rocket Stack'
 * ```
 */
export async function findStack(pool: ApplesaucePool, tiers: RelayTiers, pointer: StackPointer, options: FindStackOptions = {}): Promise<AppletStack | undefined> {
  const filters = asFilters(addressFilters(pointer));
  const relays = [...new Set([...(pointer.relays ?? []), ...stackRelays(tiers)])];
  const kept = options.cache ? options.cache(filters).catch(() => []) : Promise.resolve([]);
  const asked = relays.length === 0
    ? Promise.resolve<NostrEvent[]>([])
    : lastValueFrom(
      pool.request(relays, filters).pipe(
        takeUntil(timer(options.timeoutMs ?? STACK_FIND_TIMEOUT_MS)),
        catchError(() => EMPTY),
        tap((event) => options.store?.add(event)),
        toArray(),
      ),
      { defaultValue: Object.freeze([]) },
    );
  const [cached, live] = await Promise.all([kept, asked]);
  const id = `${pointer.pubkey}:${pointer.identifier}`;
  const found = [...cached, ...live]
    .map(toAppletStack)
    .filter((stack): stack is AppletStack => stack !== undefined && stack.id === id);
  return newestStacks(found)[0];
}
