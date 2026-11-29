import { auditTime, catchError, EMPTY, map, type Observable, scan, takeUntil, tap, timer } from 'rxjs';
import { NAPPLET_KIND_NAMED, NAPPLET_KIND_ROOT, NAPPLET_KIND_SNAPSHOT, parseNappletManifest, verifyManifestSignature, type NappletManifest } from '@kehto/nip/5d';
import type { NostrEvent, NostrFilter } from '@napplet/core';
import { addressOf, asFilters, type ApplesaucePool, type RelayTiers } from '@kernlize/kernel';
import { CATALOG_EMIT_MS, CATALOG_TIMEOUT_MS, catalogRelays, hintsFor } from './fetch.js';

/** One published version of an applet, as the store can open it again. */
export interface AppletVersion {
  /** The manifest event's id. */
  readonly id: string;
  /** `naddr1…` for the applet's own manifest, `nevent1…` for a pinned version. */
  readonly address: string;
  readonly publishedAt: number;
  /** The signed hash of its bytes; the same as a running applet's identity hash when it is that version. */
  readonly hash: string;
  /** The applet's own manifest, the one its address always opens; every other version is pinned. */
  readonly latest: boolean;
  /** The source commit the manifest names, when it names one. */
  readonly sourceCommit?: string;
}

/** Options for {@link streamVersions}. */
export interface VersionOptions {
  /** The outer bound on a relay that never finishes; {@link CATALOG_TIMEOUT_MS} by default. */
  readonly timeoutMs?: number;
  /** How often the list emits at most; {@link CATALOG_EMIT_MS} by default. */
  readonly emitMs?: number;
  /** Where found manifests are kept, so the event cache holds them for the next visit. */
  readonly store?: { add(event: NostrEvent): unknown };
}

interface Coordinate {
  readonly kind: number;
  readonly pubkey: string;
  readonly identifier: string;
}

const HEX_KEY = /^[0-9a-f]{64}$/;

function parseCoordinate(coordinate: string): Coordinate | undefined {
  const [kind, pubkey = '', ...rest] = coordinate.split(':');
  const parsed = { kind: Number(kind), pubkey, identifier: rest.join(':') };
  const versioned = parsed.kind === NAPPLET_KIND_NAMED || parsed.kind === NAPPLET_KIND_ROOT;
  return versioned && HEX_KEY.test(pubkey) ? parsed : undefined;
}

/**
 * The applet a manifest is a version of, as the `kind:pubkey:d` coordinate its
 * pinned versions point back to. A pinned version (NIP-5D snapshot) names its
 * applet in its `a` tag, or its `A` root when it has no parent.
 *
 * @param manifest - A parsed manifest.
 * @returns The coordinate, or undefined for a pinned version that names no applet.
 * @example
 * ```ts
 * versionCoordinate(summary.manifest); // '35129:<publisher>:notes'
 * ```
 */
export function versionCoordinate(manifest: Pick<NappletManifest, 'kind' | 'pubkey' | 'dTag' | 'parent' | 'root'>): string | undefined {
  if (manifest.kind !== NAPPLET_KIND_SNAPSHOT) return `${manifest.kind}:${manifest.pubkey}:${manifest.dTag}`;
  return manifest.parent ?? manifest.root;
}

function versionFilters(target: Coordinate, coordinate: string): NostrFilter[] {
  const own: NostrFilter = { kinds: [target.kind], authors: [target.pubkey], ...(target.kind === NAPPLET_KIND_NAMED ? { '#d': [target.identifier] } : {}) };
  return [own, { kinds: [NAPPLET_KIND_SNAPSHOT], authors: [target.pubkey], '#a': [coordinate] }, { kinds: [NAPPLET_KIND_SNAPSHOT], authors: [target.pubkey], '#A': [coordinate] }];
}

function readManifest(event: NostrEvent): NappletManifest | undefined {
  try {
    return verifyManifestSignature(event) ? parseNappletManifest(event) : undefined;
  } catch {
    return undefined;
  }
}

// NIP-5D: a snapshot's `a` is the immediate antecedent and `A` the root its line began at. One whose
// antecedent is another applet is that applet's version, so the root counts only when no antecedent is named.
function belongs(manifest: NappletManifest, target: Coordinate, coordinate: string): boolean {
  if (manifest.pubkey !== target.pubkey) return false;
  if (manifest.kind === NAPPLET_KIND_SNAPSHOT) return (manifest.parent ?? manifest.root) === coordinate;
  return manifest.kind === target.kind && manifest.dTag === target.identifier;
}

type Found = ReadonlyMap<string, { readonly event: NostrEvent; readonly manifest: NappletManifest }>;

function listVersions(found: Found, relays: readonly string[]): readonly AppletVersion[] {
  const all = [...found.values()];
  // The applet's own manifest is replaceable: only its newest copy is the one its address opens.
  const own = all.filter(({ event }) => event.kind !== NAPPLET_KIND_SNAPSHOT).sort((a, b) => b.event.created_at - a.event.created_at)[0];
  const listed = [...(own ? [own] : []), ...all.filter(({ event }) => event.kind === NAPPLET_KIND_SNAPSHOT)];
  const versions = listed.map(({ event, manifest }): AppletVersion =>
    Object.freeze({
      id: event.id,
      address: addressOf(event, hintsFor(event, relays)),
      publishedAt: event.created_at,
      hash: manifest.aggregateHash,
      latest: event === own?.event,
      ...(manifest.sourceCommit ? { sourceCommit: manifest.sourceCommit } : {}),
    }),
  );
  return Object.freeze(versions.sort((a, b) => Number(b.latest) - Number(a.latest) || b.publishedAt - a.publishedAt));
}

/**
 * Stream every version of one applet its publisher put on the store's relays:
 * the applet's own manifest and each pinned version that names it.
 *
 * A pinned version counts when its antecedent (`a`) is the applet, or, when
 * it names none, its root (`A`). Only manifests whose signature verifies and
 * that the applet's publisher signed are listed, so nobody else can add a version to someone's applet.
 * The list grows as relays answer and completes when every relay has
 * finished, or at the outer bound; a relay that fails contributes nothing.
 *
 * @param pool - The shared applesauce pool.
 * @param tiers - The shell's relay tiers.
 * @param coordinate - The applet, as {@link versionCoordinate} gives it.
 * @param options - Outer bound, emit rate and where to keep what is found.
 * @returns The applet's own manifest first, then pinned versions newest first; empty for a coordinate that names no applet.
 * @example
 * ```ts
 * streamVersions(pool, tiers, '35129:<publisher>:notes').subscribe((versions) => render(versions));
 * ```
 */
export function streamVersions(pool: ApplesaucePool, tiers: RelayTiers, coordinate: string, options: VersionOptions = {}): Observable<readonly AppletVersion[]> {
  const target = parseCoordinate(coordinate);
  if (!target) return EMPTY;
  const relays = catalogRelays(tiers);
  return pool.request([...relays], asFilters(versionFilters(target, coordinate))).pipe(
    takeUntil(timer(options.timeoutMs ?? CATALOG_TIMEOUT_MS)),
    catchError(() => EMPTY),
    tap((event) => options.store?.add(event)),
    scan((found: Found, event): Found => {
      if (found.has(event.id)) return found;
      const manifest = readManifest(event);
      return manifest && belongs(manifest, target, coordinate) ? new Map(found).set(event.id, { event, manifest }) : found;
    }, new Map()),
    auditTime(options.emitMs ?? CATALOG_EMIT_MS),
    map((found) => listVersions(found, relays)),
  );
}
