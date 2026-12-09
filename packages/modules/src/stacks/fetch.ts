import { auditTime, catchError, EMPTY, filter, from, lastValueFrom, map, merge, mergeAll, scan, share, switchMap, take, takeUntil, tap, timer, toArray, type Observable, type OperatorFunction } from 'rxjs';
import type { GroupReqMessage } from 'applesauce-relay';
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
  /** How long a set from one relay waits for a newer one from the others; {@link STACK_FIND_TIMING} by default. */
  readonly settleMs?: number;
  /** How long a relay answering with nothing leaves the ones still looking; {@link STACK_FIND_TIMING} by default. */
  readonly patienceMs?: number;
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
 * How a stack lookup reacts to what the relays have said so far.
 *
 * `settleMs` runs from the first matching set, so a slower relay holding a
 * newer version can still answer. `patienceMs` runs from the first relay that
 * reports the end of its stored events, whether or not it held anything: an
 * empty answer is not an answer about the relays that have not spoken yet, and
 * the relay a link names may well be the slow one (D-090).
 */
export interface StackFindTiming {
  readonly settleMs: number;
  readonly patienceMs: number;
}

/**
 * The waits {@link findStack} uses unless told otherwise. Both are shorter
 * than {@link STACK_FIND_TIMEOUT_MS}, which stays as the outer bound on a
 * lookup that settles neither way.
 *
 * @example
 * ```ts
 * findStack(pool, tiers, pointer, { ...STACK_FIND_TIMING, patienceMs: 3_000 });
 * ```
 */
export const STACK_FIND_TIMING: StackFindTiming = Object.freeze({ settleMs: 3_000, patienceMs: 8_000 });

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
 * Relay URLs worth dialling, each once and in one spelling.
 *
 * The hints on an address are text a stranger wrote, and the pool builds its
 * relay group — URL parsing included — before any operator can catch anything,
 * so one malformed hint would otherwise fail the whole lookup, cache and
 * configured relays included. The same guard `fetchManifestEvent` applies.
 */
function dialable(urls: readonly string[]): string[] {
  const kept = new Map<string, string>();
  for (const url of urls) {
    if (!/^wss?:\/\//i.test(url) || !URL.canParse(url)) continue;
    const key = new URL(url).href;
    if (!kept.has(key)) kept.set(key, url);
  }
  return [...kept.values()];
}

/** Whether an event is the set a pointer names. */
function namesAddress(pointer: StackPointer, event: NostrEvent): boolean {
  return event.kind === STACK_KIND && event.pubkey === pointer.pubkey &&
    (event.tags.find((tag) => tag[0] === 'd')?.[1] ?? '') === pointer.identifier;
}

/**
 * When a stack lookup may stop before every relay has answered.
 *
 * applesauce's default ends the request a short while after the first relay
 * reports the end of its stored events, so a relay with nothing to say — the
 * link's own hint, as often as not — could bury a stack a slower relay holds.
 * The two cases get their own clocks, as a manifest lookup's do: once a set is
 * in, the rest have `settleMs` to offer a newer one; once a relay has answered
 * with nothing, the rest have the longer `patienceMs` to do better.
 */
function settleStackRequest(pointer: StackPointer, waits: StackFindTiming): OperatorFunction<GroupReqMessage, boolean> {
  const after = (messages: Observable<GroupReqMessage>, matches: (message: GroupReqMessage) => boolean, waitMs: number): Observable<number> =>
    messages.pipe(filter(matches), take(1), switchMap(() => timer(waitMs)));
  return (messages) => merge(
    after(messages, (message) => message.type === 'EVENT' && namesAddress(pointer, message.event), waits.settleMs),
    after(messages, (message) => message.type === 'EOSE', waits.patienceMs),
  ).pipe(map(() => true));
}

/** Ask the relays once and keep what they send, within the lookup's clocks. */
async function askStack(
  pool: ApplesaucePool,
  relays: readonly string[],
  filters: Filter[],
  pointer: StackPointer,
  waits: StackFindTiming & { readonly timeoutMs: number },
  store: FindStackOptions['store'],
): Promise<NostrEvent[]> {
  try {
    const request = pool.request([...relays], filters, { complete: settleStackRequest(pointer, waits) });
    return await lastValueFrom(
      request.pipe(
        takeUntil(timer(waits.timeoutMs)),
        catchError(() => EMPTY),
        tap((event) => store?.add(event)),
        toArray(),
      ),
      { defaultValue: [] as NostrEvent[] },
    );
  } catch {
    // The pool builds its relay group before any operator runs, so a URL it cannot parse throws here.
    return [];
  }
}

/**
 * Find one stack by its address.
 *
 * A stack shared as a link is not necessarily in the list the launcher keeps:
 * the list asks each relay for its newest few hundred, so an older set, or one
 * whose relays this shell does not read, is missing from it. This asks for the
 * address's own relays first, then the shell's, and returns the newest signed
 * set that matches. Hints that are not relay URLs are dropped rather than
 * failing the lookup, and a relay that answered with nothing does not stop the
 * ones still looking: finding nothing is an answer, not an error.
 *
 * @param pool - The shared applesauce pool.
 * @param tiers - The shell's relay tiers.
 * @param pointer - The stack's publisher and `d`, with any relay hints from its link.
 * @param options - Bounds and caching hooks.
 * @returns The stack, or undefined when no relay holds one at that address.
 * @example
 * ```ts
 * const stack = await findStack(pool, tiers, { pubkey, identifier: 'napplets' });
 * stack?.title; // 'Rocket Stack'
 * ```
 */
export async function findStack(pool: ApplesaucePool, tiers: RelayTiers, pointer: StackPointer, options: FindStackOptions = {}): Promise<AppletStack | undefined> {
  const filters = asFilters(addressFilters(pointer));
  const relays = dialable([...(pointer.relays ?? []), ...stackRelays(tiers)]);
  const waits = {
    settleMs: options.settleMs ?? STACK_FIND_TIMING.settleMs,
    patienceMs: options.patienceMs ?? STACK_FIND_TIMING.patienceMs,
    timeoutMs: options.timeoutMs ?? STACK_FIND_TIMEOUT_MS,
  };
  const kept = options.cache ? options.cache(filters).catch(() => []) : Promise.resolve([]);
  const asked = relays.length === 0 ? Promise.resolve<NostrEvent[]>([]) : askStack(pool, relays, filters, pointer, waits, options.store);
  const [cached, live] = await Promise.all([kept, asked]);
  const id = `${pointer.pubkey}:${pointer.identifier}`;
  const found = [...cached, ...live]
    .map(toAppletStack)
    .filter((stack): stack is AppletStack => stack !== undefined && stack.id === id);
  return newestStacks(found)[0];
}
