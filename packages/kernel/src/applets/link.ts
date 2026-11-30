import { decodeAddressPointer } from 'applesauce-core/helpers';
import { NAPPLET_KIND_NAMED } from '@kehto/nip/5d';
import { isBlockedHostname, isPrivateAddress } from '@kernlize/bridges';
import type { AppletPointer } from '../types.js';

/** A named applet's address as a link: the scheme, one `naddr`, and nothing after it. */
const APPLET_LINK = /^nostr:(naddr1[02-9ac-hj-np-z]+)$/i;

/** An applet a link names, by its shareable address. */
export type AppletLinkPointer = Extract<AppletPointer, { kind: 'address' }>;

/**
 * The relay hints a link may add to the shell's own: secure, public and dialable. Hints are text a
 * stranger wrote, so `ws://`, a loopback address and a local name are dropped rather than dialled,
 * and one spelling is kept per relay (D-056).
 */
function hintRelays(relays: readonly string[]): string[] {
  const kept = new Map<string, string>();
  for (const relay of relays) {
    if (!/^wss:\/\//i.test(relay) || !URL.canParse(relay)) continue;
    const { hostname, href } = new URL(relay);
    const host = hostname.replace(/^\[|\]$/g, '');
    if (isPrivateAddress(host) || isBlockedHostname(host)) continue;
    if (!kept.has(href)) kept.set(href, relay);
  }
  return [...kept.values()];
}

/**
 * Read a link as a named applet's address, and nothing else: a profile, a note, a kind that is not
 * a manifest, an address with a query or fragment, or text around the address is not one. Relay
 * hints are filtered to secure, public hosts, so the address a link carries can only point the
 * shell at relays a person could reach anyway (D-077).
 *
 * @param href - The link, as the applet sent it.
 * @returns The pointer, with its usable relay hints; undefined when the link names no named applet.
 * @example
 * ```ts
 * appletLinkTarget('nostr:naddr1…'); // { kind: 'address', eventKind: 35129, pubkey: '…', identifier: '…', relays: ['wss://nos.lol'] }
 * appletLinkTarget('nostr:npub1…'); // undefined
 * ```
 */
export function appletLinkTarget(href: string): AppletLinkPointer | undefined {
  const encoded = APPLET_LINK.exec(href)?.[1];
  if (!encoded) return undefined;
  const pointer = decodeAddressPointer(encoded);
  if (!pointer || pointer.kind !== NAPPLET_KIND_NAMED) return undefined;
  // A decoded address always carries its hints, empty when it names none; nostr-tools types the field as optional.
  return { kind: 'address', pubkey: pointer.pubkey, identifier: pointer.identifier, eventKind: pointer.kind, relays: hintRelays(pointer.relays as string[]) };
}
