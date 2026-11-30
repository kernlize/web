import { catchError, EMPTY, firstValueFrom, from, map, merge, mergeAll, type Observable, scan, startWith, switchMap, takeUntil, tap, timer } from 'rxjs';
import { decodeEventPointer, getInboxes, getOutboxes, getSeenRelays, isHexKey, type Filter } from 'applesauce-core/helpers';
import type { NostrEvent, NostrFilter } from '@napplet/core';
import { asFilters, type ApplesaucePool } from '@kernlize/kernel';
import { BUILT_IN_STORE_SHA256, BUILT_IN_STORE_WASM } from './built-in.js';
import { parseScroll, SCROLL_KIND, tryParseScroll } from './event.js';
import type { ScrollDescriptor, ScrollRequest, ScrollRequester } from './types.js';

/**
 * How long a scroll's request, a browse or a lookup keeps asking relays that have not finished.
 * Half the run limit, so one slow relay ends its request well before the run itself is stopped.
 *
 * @example
 * ```ts
 * createScrollRequester({ ...network, timeoutMs: SCROLL_REQUEST_TIMEOUT_MS });
 * ```
 */
export const SCROLL_REQUEST_TIMEOUT_MS = 15_000;

/** At most this many authors have their relay lists looked up for one request. */
const OUTBOX_AUTHORS = 20;

/**
 * The longest a scroll request or lookup waits for relay lists before going ahead with the relays
 * it has. Lists add to the base and never gate it, so a slow indexer only loses the extras.
 *
 * @example
 * ```ts
 * createScrollRequester({ ...network, outboxLookupMs: OUTBOX_LOOKUP_MS }, base);
 * ```
 */
export const OUTBOX_LOOKUP_MS = 3000;

/** What looking up and answering scrolls needs from the shell. */
export interface ScrollNetwork {
  readonly pool: Pick<ApplesaucePool, 'request'>;
  readonly store: { add(event: NostrEvent): unknown; getReplaceable(kind: number, pubkey: string): NostrEvent | undefined; getEvent(id: string): NostrEvent | undefined };
  /** Loads a replaceable event, such as a relay list, into the store. Never rejects. */
  readonly loadReplaceable: (pointer: { kind: number; pubkey: string }) => Promise<void>;
  /** Cached matches, listed before any relay answers. */
  readonly cache?: (filters: Filter[]) => Promise<NostrEvent[]>;
  readonly timeoutMs?: number;
  /** How long relay lists are waited for; {@link OUTBOX_LOOKUP_MS} by default. */
  readonly outboxLookupMs?: number;
}

const STORE_PARAMS = Object.freeze([
  Object.freeze({ name: 'limit', description: 'how many applets to ask for', type: 'number' as const, required: false }),
  Object.freeze({ name: 'publishers', description: 'comma-separated hex keys', type: 'string' as const, required: false }),
]);

/**
 * The store scroll kernl ships, built from `scrolls/store`.
 *
 * @returns Its descriptor, id `built-in:store`.
 * @example
 * ```ts
 * builtInStoreScroll().name; // 'kernl store'
 * ```
 */
export function builtInStoreScroll(): ScrollDescriptor {
  const bytes = Uint8Array.from(atob(BUILT_IN_STORE_WASM), (char) => char.charCodeAt(0));
  return Object.freeze({
    id: 'built-in:store',
    pubkey: '',
    name: 'kernl store',
    description: 'Every listed applet. Ships with kernl.',
    params: STORE_PARAMS,
    size: bytes.length,
    sha256: BUILT_IN_STORE_SHA256,
    bytes,
    builtIn: true,
    relays: Object.freeze([]),
    createdAt: 0,
  });
}

function ask(network: ScrollNetwork, relays: readonly string[], filter: NostrFilter): Observable<NostrEvent> {
  const filters = asFilters([filter]);
  const cached = network.cache ? from(network.cache(filters).catch(() => [])).pipe(mergeAll()) : EMPTY;
  const live = relays.length === 0 ? EMPTY : network.pool.request([...relays], filters).pipe(
    takeUntil(timer(network.timeoutMs ?? SCROLL_REQUEST_TIMEOUT_MS)),
    catchError(() => EMPTY),
    tap((event) => network.store.add(event)),
  );
  return merge(cached, live);
}

function withoutCache({ cache: _cache, ...network }: ScrollNetwork): ScrollNetwork {
  return network;
}

async function listsOf(network: ScrollNetwork, pubkeys: readonly string[], pick: (list: NostrEvent) => string[]): Promise<string[]> {
  const keys = pubkeys.slice(0, OUTBOX_AUTHORS);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const bound = new Promise<void>((resolve) => (timer = setTimeout(resolve, network.outboxLookupMs ?? OUTBOX_LOOKUP_MS)));
  await Promise.race([Promise.all(keys.map((pubkey) => network.loadReplaceable({ kind: 10002, pubkey }))), bound]);
  clearTimeout(timer);
  return keys.flatMap((pubkey) => {
    const list = network.store.getReplaceable(10002, pubkey);
    return list ? pick(list) : [];
  });
}

/**
 * Answer a scroll's requests over the shell's pool, cache first. A request that names relays goes
 * there. Otherwise it goes to `baseRelays` for its filter, plus the write relays of its `authors`
 * and the read relays of its `#p` and `#P` keys (NIP-5C relay heuristics, NIP-65), which add to the base
 * and never replace it.
 *
 * @param network - The pool, store, relay-list loader and cache.
 * @param baseRelays - The relays the shell would ask for that filter anyway.
 * @returns The requester {@link runScroll} takes.
 * @example
 * ```ts
 * const requester = createScrollRequester(network, () => catalogRelays(tiers));
 * ```
 */
export function createScrollRequester(network: ScrollNetwork, baseRelays: (filter: NostrFilter) => readonly string[]): ScrollRequester {
  return (request: ScrollRequest) => {
    if (request.relays.length > 0) return ask(network, request.relays, request.filter);
    const authors = (request.filter.authors ?? []) as string[];
    const tags = request.filter as Record<string, unknown>;
    const tagged = [...((tags['#p'] ?? []) as string[]), ...((tags['#P'] ?? []) as string[])];
    const extra = Promise.all([listsOf(network, authors, getOutboxes), listsOf(network, tagged, getInboxes)]);
    return from(extra).pipe(switchMap(([outboxes, inboxes]) => ask(network, [...new Set([...baseRelays(request.filter), ...outboxes, ...inboxes])], request.filter)));
  };
}

/**
 * Find the scrolls on the scroll relays, the built-in first, newest published next.
 *
 * @param network - The pool, store and cache.
 * @param relays - The scroll relays.
 * @returns The growing list.
 * @example
 * ```ts
 * browseScrolls(network, settings.get().relays).subscribe(render);
 * ```
 */
export function browseScrolls(network: ScrollNetwork, relays: readonly string[]): Observable<readonly ScrollDescriptor[]> {
  const builtIn = builtInStoreScroll();
  return ask(network, relays, { kinds: [SCROLL_KIND], limit: 200 }).pipe(
    scan((found: Map<string, ScrollDescriptor>, event) => {
      const scroll = found.has(event.id) ? undefined : tryParseScroll(event, [...(getSeenRelays(event) ?? [])]);
      return scroll ? new Map(found).set(scroll.id, scroll) : found;
    }, new Map<string, ScrollDescriptor>()),
    map((found): readonly ScrollDescriptor[] => Object.freeze([builtIn, ...[...found.values()].sort((a, b) => b.createdAt - a.createdAt)])),
    startWith(Object.freeze([builtIn]) as readonly ScrollDescriptor[]),
  );
}

/** A scroll to look up: its event id, with where it may be and who published it. */
export interface ScrollPointer {
  readonly id: string;
  readonly relays?: readonly string[];
  readonly author?: string;
}

/**
 * Read a pasted scroll address: a `nevent`, a `note`, or a hex event id.
 *
 * @param address - What the person pasted.
 * @returns The pointer, or undefined when it is not a scroll address.
 * @example
 * ```ts
 * scrollPointer('nevent1qqs…'); // { id: '…', relays: ['wss://nos.lol'], author: '…' }
 * ```
 */
export function scrollPointer(address: string): ScrollPointer | undefined {
  const text = address.trim().replace(/^nostr:/, '');
  if (isHexKey(text)) return { id: text.toLowerCase() };
  const pointer = decodeEventPointer(text);
  if (!pointer) return undefined;
  return { id: pointer.id, relays: pointer.relays ?? [], ...(pointer.author ? { author: pointer.author } : {}) };
}

/**
 * Look one scroll up by id: the store first, then the scroll relays and the pointer's hints, and,
 * when `outbox` is on and the author is known, the author's write relays (NIP-65).
 *
 * @param network - The pool, store and relay-list loader.
 * @param pointer - The scroll to find.
 * @param lookup - The scroll relays and the outbox switch.
 * @returns The descriptor.
 * @throws `unavailable:scroll-not-found`, or an `invalid:scroll-*` reason when the event is not a scroll.
 * @example
 * ```ts
 * const scroll = await resolveScroll(network, scrollPointer(pasted)!, settings.get());
 * ```
 */
export async function resolveScroll(network: ScrollNetwork, pointer: ScrollPointer, lookup: { readonly relays: readonly string[]; readonly outbox: boolean }): Promise<ScrollDescriptor> {
  const held = network.store.getEvent(pointer.id);
  if (held) return parseScroll(held, [...(getSeenRelays(held) ?? pointer.relays ?? [])]);
  const outboxes = lookup.outbox && pointer.author ? await listsOf(network, [pointer.author], getOutboxes) : [];
  const relays = [...new Set([...lookup.relays, ...(pointer.relays ?? []), ...outboxes])];
  const event = await firstValueFrom(ask(withoutCache(network), relays, { ids: [pointer.id], limit: 1 }), { defaultValue: undefined });
  if (!event) throw new Error('unavailable:scroll-not-found');
  return parseScroll(event, [...(getSeenRelays(event) ?? relays)]);
}
