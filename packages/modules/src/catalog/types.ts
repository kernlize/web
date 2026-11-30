import type { Observable } from 'rxjs';
import type { CatalogEntry } from './entry.js';
import type { LoadCatalogOptions } from './fetch.js';
import type { CatalogListing } from './scroll-listing.js';
import type { AppletVersion, VersionOptions } from './versions.js';

/** The applet store's catalogue. */
export interface AppletCatalog {
  /** List the applets published to the store's relays, newest first, once every relay has finished. */
  load(options?: LoadCatalogOptions): Promise<readonly CatalogEntry[]>;
  /** The same list, emitted again as manifests arrive; completes when every relay has finished. */
  stream(options?: LoadCatalogOptions): Observable<readonly CatalogEntry[]>;
  /**
   * The store as the scroll in its slot lists it, with which scroll that is and how its run is
   * going. Starts again whenever the slot changes, so it never completes. Without the scrolls
   * module it lists the store's own query, as `stream` does.
   */
  listing(options?: LoadCatalogOptions): Observable<CatalogListing>;
  /** Every version of one applet its publisher published, given as `versionCoordinate` gives it; completes when every relay has finished. */
  versions(coordinate: string, options?: VersionOptions): Observable<readonly AppletVersion[]>;
}
