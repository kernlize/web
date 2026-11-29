import { filter, last, lastValueFrom, map, merge, type Observable, share, switchMap, takeUntil, timer } from 'rxjs';
import type { KernelContext, KernlModule } from '@kernlize/kernel';
import type { ConnectedEventCache } from '../cache/connect.js';
import { CATALOG_EMIT_MS, CATALOG_LIMIT, CATALOG_SETTLE_MS, catalogRelays, hintsFor, loadCatalog, streamCatalog, type LoadCatalogOptions } from '../catalog/fetch.js';
import type { CatalogEntry } from '../catalog/entry.js';
import { listingScroll, streamScrollListing, type CatalogListing } from '../catalog/scroll-listing.js';
import type { AppletCatalog } from '../catalog/types.js';
import type { ScrollsApi } from '../scrolls/types.js';
import { streamVersions } from '../catalog/versions.js';

/** The slot the store's scroll is chosen in. */
const STORE_SLOT = 'store';

function storeValues(context: KernelContext, options: LoadCatalogOptions): Record<string, string | number> {
  const me = context.identity.pubkey();
  return {
    limit: options.limit ?? CATALOG_LIMIT,
    ...(options.publishers ? { publishers: options.publishers.join(',') } : {}),
    ...(me ? { me } : {}),
  };
}

function scrollListing(context: KernelContext, scrolls: ScrollsApi, options: LoadCatalogOptions): Observable<CatalogListing> {
  return streamScrollListing({
    scrolls,
    slot: STORE_SLOT,
    values: () => storeValues(context, options),
    // The store's relays, as before it ran on a scroll; a scroll's authors add their outboxes.
    baseRelays: () => catalogRelays(context.tiers),
    hints: (event) => hintsFor(event, catalogRelays(context.tiers)),
    emitMs: options.emitMs ?? CATALOG_EMIT_MS,
    chosen: () => {
      const choice = scrolls.slots.get(STORE_SLOT);
      return choice.kind === 'event' ? { id: choice.id, name: choice.name, builtIn: false, pubkey: choice.pubkey, size: 0, sha256: '' } : listingScroll(scrolls.builtIn());
    },
  });
}

/** Entries only, in `stream`'s shape: an empty list waits for `settleMs` unless the run has ended. */
function entriesOf(listings: Observable<CatalogListing>, options: LoadCatalogOptions): Observable<readonly CatalogEntry[]> {
  const shared = listings.pipe(share());
  const lists = shared.pipe(filter((listing) => listing.entries.length > 0 || listing.state !== 'running'), map((listing) => listing.entries), share());
  const nothingYet = timer(options.settleMs ?? CATALOG_SETTLE_MS).pipe(map((): readonly CatalogEntry[] => Object.freeze([])), takeUntil(lists));
  return merge(nothingYet, lists);
}

function directListing(context: KernelContext, options: LoadCatalogOptions): Observable<CatalogListing> {
  const lists = streamCatalog(context.pool, context.tiers, options).pipe(share());
  const listing = (state: CatalogListing['state']) => (entries: readonly CatalogEntry[]): CatalogListing => Object.freeze({ entries, state, requests: [], received: entries.length, ignored: 0 });
  return merge(lists.pipe(map(listing('running'))), lists.pipe(last(undefined, Object.freeze([]) as readonly CatalogEntry[]), map(listing('done'))));
}

/**
 * The applet store's catalogue: `kernl.catalog`, the applets published to the `apps` tier, newest
 * first, with what the cache module kept from an earlier visit listed before any relay answers
 * (D-030, D-059). With the scrolls module loaded, the store lists whatever the scroll in its
 * `store` slot displays, the built-in until the person picks another (D-077). Without it the
 * shell has no store; an applet still opens from its address.
 *
 * @returns The module; its api is the `AppletCatalog`.
 * @example
 * ```ts
 * const kernl = createKernl({ host, modules: [scrollsModule(), catalogModule()] });
 * kernl.catalog.listing().subscribe(render);
 * ```
 */
export function catalogModule(): KernlModule<'catalog', AppletCatalog> {
  return {
    id: 'catalog',
    setup(context) {
      const cached: Pick<LoadCatalogOptions, 'cache' | 'store'> = {
        store: context.eventStore,
        // Read when the store is listed, so the cache module may be loaded after this one, or not at all.
        cache: (filters) => context.find<ConnectedEventCache>('cache')?.cacheRequest(filters) ?? Promise.resolve([]),
      };
      // Read when listed, so the scrolls module may be loaded after this one.
      const scrolls = (): ScrollsApi | undefined => context.find<ScrollsApi>('scrolls');
      const stream = (options: LoadCatalogOptions = {}): Observable<readonly CatalogEntry[]> => {
        const found = scrolls();
        return found ? entriesOf(scrollListing(context, found, options), options) : streamCatalog(context.pool, context.tiers, { ...cached, ...options });
      };
      return {
        api: {
          load: (options) => (scrolls() ? lastOf(stream(options)) : loadCatalog(context.pool, context.tiers, { ...cached, ...options })),
          stream,
          listing: (options = {}) => {
            const found = scrolls();
            if (!found) return directListing(context, { ...cached, ...options });
            return found.slots.changes(STORE_SLOT).pipe(switchMap(() => scrollListing(context, found, options)));
          },
          versions: (coordinate, options = {}) => streamVersions(context.pool, context.tiers, coordinate, { store: context.eventStore, ...options }),
        },
      };
    },
  };
}

function lastOf(entries: Observable<readonly CatalogEntry[]>): Promise<readonly CatalogEntry[]> {
  return lastValueFrom(entries, { defaultValue: Object.freeze([]) });
}
