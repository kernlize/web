import { parseNappletManifest, verifyManifestSignature, type NappletManifest } from '@kehto/nip/5d';
import type { NostrEvent } from '@napplet/core';
import { addressOf } from '@kernlize/kernel';

export { addressOf } from '@kernlize/kernel';

/** One applet as the store lists it. Read from a signed manifest; its bytes are verified only when it is opened. */
export interface CatalogEntry {
  /** kehto's publisher- and kind-safe identity; the same id the intent catalogue uses. */
  readonly catalogId: string;
  /** A shareable address the launcher can decode: `naddr1…`, or `nevent1…` for a pinned version. */
  readonly address: string;
  readonly kind: number;
  readonly publisher: string;
  readonly title: string;
  readonly description: string;
  /** Lower-cased topics from the manifest's `t` tags. */
  readonly topics: readonly string[];
  readonly requires: readonly string[];
  /** Roles from `z` tags. */
  readonly archetypes: readonly string[];
  /** Accepted convention identities from `i` tags, such as `napplet:profile/open`. */
  readonly conventions: readonly string[];
  /** A display URL for the icon, from the manifest's first server. Never identity. */
  readonly iconUrl?: string;
  readonly publishedAt: number;
}

const unique = (values: readonly string[]): readonly string[] => Object.freeze([...new Set(values)]);

function topicsOf(event: NostrEvent): readonly string[] {
  return unique(event.tags.filter((tag) => tag[0] === 't' && typeof tag[1] === 'string' && tag[1].trim() !== '').map((tag) => (tag[1] as string).trim().toLowerCase()));
}

const SUPPORTED_ICON_TYPES: readonly string[] = ['image/png', 'image/jpeg', 'image/webp'];
const SHA256_HEX = /^[a-f0-9]{64}$/;

type Icon = NonNullable<NappletManifest['icon']>;

/**
 * The manifest's icon declaration, read from kehto's parse or from the event's own `icon` tag.
 *
 * kehto fills `icon` for current manifests and drops it for legacy ones (path tags
 * and an aggregate `x`), though both carry the same NIP-5D icon tag. The store
 * therefore reads the tag itself when the parse leaves it out, applying the
 * spec's rules unchanged: at most one declaration, a lowercase-hex sha256, and
 * a supported image MIME type (NIP-5D Icon).
 */
function iconOf(event: NostrEvent, manifest: NappletManifest): Icon | undefined {
  if (manifest.icon) return manifest.icon;
  const declared = event.tags.filter((tag) => tag[0] === 'icon');
  if (declared.length !== 1) return undefined;
  const declaration = declared[0] as string[];
  const sha256 = declaration[1] ?? '';
  const mimeType = declaration[2] ?? '';
  if (!SHA256_HEX.test(sha256) || !SUPPORTED_ICON_TYPES.includes(mimeType)) return undefined;
  return { sha256, mimeType: mimeType as Icon['mimeType'] };
}

function iconUrlOf(event: NostrEvent, manifest: NappletManifest): string | undefined {
  const server = manifest.servers[0];
  const icon = iconOf(event, manifest);
  return icon && server ? `${server.replace(/\/+$/, '')}/${icon.sha256}` : undefined;
}


/**
 * Read a store entry from a manifest event.
 *
 * The signature is checked so a relay cannot list an applet under someone
 * else's name; the artifact is not fetched. Malformed manifests yield nothing.
 *
 * @param event - A candidate manifest event.
 * @param relays - Relay hints for the entry's address.
 * @returns The entry, or undefined when the event is not a valid signed manifest.
 * @example
 * ```ts
 * toCatalogEntry(event)?.topics; // ['game', 'puzzle']
 * ```
 */
export function toCatalogEntry(event: NostrEvent, relays: readonly string[] = []): CatalogEntry | undefined {
  let manifest: NappletManifest;
  try {
    if (!verifyManifestSignature(event)) return undefined;
    manifest = parseNappletManifest(event);
  } catch {
    return undefined;
  }
  const iconUrl = iconUrlOf(event, manifest);
  return Object.freeze({
    catalogId: manifest.catalogId,
    address: addressOf(event, relays),
    kind: event.kind,
    publisher: event.pubkey,
    title: manifest.title ?? (manifest.dTag || 'Untitled applet'),
    description: manifest.description ?? '',
    topics: topicsOf(event),
    requires: unique(manifest.requires),
    archetypes: unique(manifest.archetypeSlugs ?? manifest.archetypes.map((entry) => entry.slug)),
    conventions: unique(manifest.archetypes.map((entry) => entry.convention)),
    ...(iconUrl ? { iconUrl } : {}),
    publishedAt: event.created_at,
  });
}

/**
 * Keep the newest entry per catalogue id, newest first.
 *
 * Named and root applets are replaced on every release, so relays may hold
 * several versions; the store lists one.
 *
 * @param entries - Entries in any order, possibly repeated.
 * @returns One entry per applet.
 * @example
 * ```ts
 * newestEntries([older, newer]); // [newer]
 * ```
 */
export function newestEntries(entries: readonly CatalogEntry[]): readonly CatalogEntry[] {
  const newest = new Map<string, CatalogEntry>();
  for (const entry of entries) {
    const current = newest.get(entry.catalogId);
    if (!current || entry.publishedAt > current.publishedAt) newest.set(entry.catalogId, entry);
  }
  return Object.freeze([...newest.values()].sort((a, b) => b.publishedAt - a.publishedAt));
}
