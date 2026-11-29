import { hexToBytes } from 'applesauce-core/helpers';
import type { NostrEvent } from '@napplet/core';
import type { ScrollParam, ScrollParamValue } from './types.js';

const HEX_KEY = /^[0-9a-f]{64}$/;
const encoder = new TextEncoder();

function lengthPrefixed(text: string): Uint8Array {
  const bytes = encoder.encode(text);
  const out = new Uint8Array(4 + bytes.length);
  new DataView(out.buffer).setUint32(0, bytes.length, true);
  out.set(bytes, 4);
  return out;
}

function u32(value: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setInt32(0, value, true);
  return out;
}

function encodeOne(param: ScrollParam, value: ScrollParamValue, eventHandle: (event: NostrEvent) => number): Uint8Array {
  switch (param.type) {
    case 'public_key':
      if (typeof value !== 'string' || !HEX_KEY.test(value)) throw new Error(`invalid:scroll-param:${param.name}`);
      return hexToBytes(value);
    case 'event':
      if (typeof value !== 'object') throw new Error(`invalid:scroll-param:${param.name}`);
      if (param.kinds && !param.kinds.includes(value.kind)) throw new Error(`invalid:scroll-param-kind:${param.name}`);
      return u32(eventHandle(value));
    case 'number':
    case 'timestamp':
      if (typeof value !== 'number' || !Number.isInteger(value)) throw new Error(`invalid:scroll-param:${param.name}`);
      return u32(value);
    default:
      if (typeof value !== 'string') throw new Error(`invalid:scroll-param:${param.name}`);
      return lengthPrefixed(value);
  }
}

/**
 * Encode the buffer `run()` takes: each parameter in tag order, after a presence byte (NIP-5C
 * "Parameter Passing"). Numbers and length prefixes are little-endian, as the spec's numbers
 * convention says; its worked string example reads the other way, and the convention wins.
 *
 * @param params - The scroll's parameters, in tag order.
 * @param values - Values by parameter name; a missing one is sent as absent.
 * @param eventHandle - Registers an `event` value and returns its handle.
 * @returns The bytes to copy into the scroll's memory.
 * @throws `invalid:scroll-param-missing:<name>` for an absent required parameter, before the scroll runs.
 * @example
 * ```ts
 * encodeParams([{ name: 'limit', description: '', type: 'number', required: false }], { limit: 500 }, register);
 * // Uint8Array [1, 0xf4, 0x01, 0, 0]
 * ```
 */
export function encodeParams(params: readonly ScrollParam[], values: Readonly<Record<string, ScrollParamValue>>, eventHandle: (event: NostrEvent) => number): Uint8Array {
  const parts: Uint8Array[] = [];
  for (const param of params) {
    const value = values[param.name];
    if (value === undefined) {
      if (param.required) throw new Error(`invalid:scroll-param-missing:${param.name}`);
      parts.push(Uint8Array.of(0));
      continue;
    }
    parts.push(Uint8Array.of(1), encodeOne(param, value, eventHandle));
  }
  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
