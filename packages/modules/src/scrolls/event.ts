import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from 'applesauce-core/helpers';
import type { NostrEvent } from '@napplet/core';
import type { ScrollDescriptor, ScrollKind, ScrollParam, ScrollParamType } from './types.js';

/**
 * The kind NIP-5C scrolls are published as.
 *
 * @example
 * ```ts
 * pool.request(relays, [{ kinds: [SCROLL_KIND], limit: 100 }]);
 * ```
 */
export const SCROLL_KIND: ScrollKind = 1227;

/**
 * The largest wasm kernl runs. Scrolls are meant to be a few kilobytes; one past this is refused unread.
 *
 * @example
 * ```ts
 * descriptor.size <= MAX_SCROLL_BYTES; // true for every scroll that parsed
 * ```
 */
export const MAX_SCROLL_BYTES = 256 * 1024;

const PARAM_TYPES: ReadonlySet<string> = new Set<ScrollParamType>(['public_key', 'event', 'string', 'number', 'timestamp', 'relay']);
const WASM_MAGIC = [0x00, 0x61, 0x73, 0x6d];

function tagValue(event: NostrEvent, name: string): string | undefined {
  const value = event.tags.find((tag) => tag[0] === name)?.[1];
  return value ? value : undefined;
}

function parseParam(tag: readonly string[]): ScrollParam {
  const [, name, description = '', type = '', required = '', kinds] = tag;
  if (!name || !PARAM_TYPES.has(type)) throw new Error('invalid:scroll-param-tag');
  const accepted = kinds ? kinds.split(',').map((kind) => Number(kind.trim())).filter(Number.isInteger) : [];
  return Object.freeze({
    name,
    description,
    type: type as ScrollParamType,
    required: required === 'required',
    ...(type === 'event' && accepted.length > 0 ? { kinds: Object.freeze(accepted) } : {}),
  });
}

function decodeBase64(content: string): Uint8Array {
  if (content.length > Math.ceil(MAX_SCROLL_BYTES / 3) * 4) throw new Error('invalid:scroll-too-large');
  let binary: string;
  try {
    binary = atob(content.trim());
  } catch {
    throw new Error('invalid:scroll-content');
  }
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  if (!WASM_MAGIC.every((byte, index) => bytes[index] === byte)) throw new Error('invalid:scroll-not-wasm');
  return bytes;
}

/**
 * Read a kind 1227 event as a scroll: its name, description, icon, parameters and wasm. The
 * event's signature is the caller's to check; the relay layer verifies events it delivers.
 *
 * @param event - The scroll event.
 * @param relays - Relays it was seen on.
 * @returns The descriptor.
 * @throws `invalid:scroll-kind`, `invalid:scroll-name`, `invalid:scroll-param-tag`, `invalid:scroll-content`, `invalid:scroll-not-wasm` or `invalid:scroll-too-large`.
 * @example
 * ```ts
 * const scroll = parseScroll(event, ['wss://nos.lol']);
 * scroll.params.map((param) => param.name); // ['me']
 * ```
 */
export function parseScroll(event: NostrEvent, relays: readonly string[] = []): ScrollDescriptor {
  if (event.kind !== SCROLL_KIND) throw new Error('invalid:scroll-kind');
  const name = tagValue(event, 'name');
  if (!name) throw new Error('invalid:scroll-name');
  const bytes = decodeBase64(event.content);
  const description = tagValue(event, 'description');
  const icon = tagValue(event, 'icon');
  return Object.freeze({
    id: event.id,
    pubkey: event.pubkey,
    name,
    ...(description ? { description } : {}),
    ...(icon ? { icon } : {}),
    params: Object.freeze(event.tags.filter((tag) => tag[0] === 'param').map(parseParam)),
    size: bytes.length,
    sha256: bytesToHex(sha256(bytes)),
    bytes,
    builtIn: false,
    relays: Object.freeze([...relays]),
    createdAt: event.created_at,
  });
}

/**
 * Parse a scroll, or undefined when the event is not one kernl can run.
 *
 * @param event - Any event.
 * @param relays - Relays it was seen on.
 * @returns The descriptor, or undefined.
 * @example
 * ```ts
 * events.map((event) => tryParseScroll(event)).filter(Boolean);
 * ```
 */
export function tryParseScroll(event: NostrEvent, relays: readonly string[] = []): ScrollDescriptor | undefined {
  try {
    return parseScroll(event, relays);
  } catch {
    return undefined;
  }
}
