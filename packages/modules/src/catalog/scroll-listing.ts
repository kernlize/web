import { auditTime, catchError, from, last, map, merge, type Observable, of, share, startWith, switchMap } from 'rxjs';
import { NAPPLET_KIND_NAMED, NAPPLET_KIND_ROOT } from '@kehto/nip/5d';
import type { NostrEvent } from '@napplet/core';
import type { ScrollDescriptor, ScrollRequest, ScrollRun, ScrollsApi } from '../scrolls/types.js';
import { newestEntries, toCatalogEntry, type CatalogEntry } from './entry.js';
import { DELETION_KIND, isWithdrawn, withdraw, type Withdrawals } from './withdrawn.js';

/** The scroll listing the store, as the store shows it. */
export interface ListingScroll {
  readonly id: string;
  readonly name: string;
  readonly builtIn: boolean;
  readonly pubkey: string;
  readonly size: number;
  readonly sha256: string;
}

/** The store as its scroll lists it. */
export interface CatalogListing {
  readonly entries: readonly CatalogEntry[];
  /** Which scroll lists the store; absent while it is being looked up, or when none runs. */
  readonly scroll?: ListingScroll;
  readonly state: 'running' | 'done' | 'failed';
  /** A prefixed reason when `state` is `failed`. */
  readonly reason?: string;
  readonly requests: readonly ScrollRequest[];
  /** Events the scroll was given. */
  readonly received: number;
  /** Events it displayed that are not applets or withdrawals. */
  readonly ignored: number;
}

const LISTED_KINDS: ReadonlySet<number> = new Set([NAPPLET_KIND_NAMED, NAPPLET_KIND_ROOT, DELETION_KIND]);

/**
 * The fields of a scroll the store shows.
 *
 * @param scroll - The descriptor.
 * @returns Its id, name, publisher, size and hash.
 * @example
 * ```ts
 * listingScroll(builtInStoreScroll()).name; // 'kernl store'
 * ```
 */
export function listingScroll(scroll: ScrollDescriptor): ListingScroll {
  return Object.freeze({ id: scroll.id, name: scroll.name, builtIn: scroll.builtIn, pubkey: scroll.pubkey, size: scroll.size, sha256: scroll.sha256 });
}

/** Turns a run's growing `displayed` into entries, reading each event once. */
function listingOf(scroll: ListingScroll, hints: (event: NostrEvent) => readonly string[]): (run: ScrollRun) => CatalogListing {
  const listed: { readonly event: NostrEvent; readonly entry: CatalogEntry }[] = [];
  let withdrawn: Withdrawals = new Map();
  let ignored = 0;
  let read = 0;
  return (run) => {
    for (; read < run.displayed.length; read++) {
      const event = run.displayed[read] as NostrEvent;
      if (!LISTED_KINDS.has(event.kind)) ignored++;
      else if (event.kind === DELETION_KIND) withdrawn = withdraw(withdrawn, event);
      else {
        const entry = toCatalogEntry(event, hints(event));
        if (entry) listed.push({ event, entry });
      }
    }
    const entries = newestEntries(listed.filter(({ event }) => !isWithdrawn(event, withdrawn)).map(({ entry }) => entry));
    return Object.freeze({ entries, scroll, state: run.state, ...(run.reason ? { reason: run.reason } : {}), requests: run.requests, received: run.received, ignored });
  };
}

/** What {@link streamScrollListing} needs. */
export interface ScrollListingOptions {
  readonly scrolls: Pick<ScrollsApi, 'scrollFor' | 'run'>;
  readonly slot: string;
  readonly values: () => Readonly<Record<string, string | number>>;
  /** The relays a request without relays of its own goes to. */
  readonly baseRelays: () => readonly string[];
  readonly hints: (event: NostrEvent) => readonly string[];
  readonly emitMs: number;
  /** The scroll the slot names: shown while it is looked up, and on a listing that fails before it was found. */
  readonly chosen?: () => ListingScroll | undefined;
}

/**
 * List the store through the scroll its slot points at: whatever the scroll displays, kept to
 * applet manifests and withdrawals, signature-checked and newest first as before (D-077). A scroll
 * that cannot be found or fails ends the listing as `failed` with its reason; nothing falls back.
 *
 * @param options - The scrolls api, the slot, parameter values and relays.
 * @returns The listing as it grows; it completes when the scroll is done or failed.
 * @example
 * ```ts
 * streamScrollListing({ scrolls, slot: 'store', values: () => ({ limit: 500 }), baseRelays, hints, emitMs: 120 }).subscribe(render);
 * ```
 */
export function streamScrollListing(options: ScrollListingOptions): Observable<CatalogListing> {
  const failed = (reason: string, scroll?: ListingScroll): CatalogListing => Object.freeze({ entries: Object.freeze([]), ...(scroll ? { scroll } : {}), state: 'failed', reason, requests: [], received: 0, ignored: 0 });
  return from(options.scrolls.scrollFor(options.slot)).pipe(
    switchMap((descriptor) => {
      const scroll = listingScroll(descriptor);
      const runs = options.scrolls.run(descriptor, options.values(), { baseRelays: () => options.baseRelays() }).pipe(share());
      // Throttled while events pour in; the last state always comes through.
      return merge(runs.pipe(auditTime(options.emitMs)), runs.pipe(last())).pipe(map(listingOf(scroll, options.hints)), catchError((error: unknown) => of(failed(reasonOf(error), scroll))));
    }),
    catchError((error: unknown) => of(failed(reasonOf(error), options.chosen?.()))),
    // Named at once, while the scroll is still being looked up, so the store never sits blank.
    startWith(starting(options.chosen?.())),
  );
}

function starting(scroll: ListingScroll | undefined): CatalogListing {
  return Object.freeze({ entries: Object.freeze([]), ...(scroll ? { scroll } : {}), state: 'running', requests: [], received: 0, ignored: 0 });
}

function reasonOf(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  return /^(invalid|unavailable|denied):/.test(message) ? message : 'unavailable:scroll-failed';
}
