import { FsServiceError } from '@kehto/services';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const CANONICAL = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/**
 * Encode bytes as standard padded base64, as NAP-FS carries them on the wire.
 *
 * @param bytes - The bytes.
 * @returns RFC 4648 base64 with padding; `''` for no bytes.
 * @example
 * ```ts
 * encodeBase64(new TextEncoder().encode('Hi')); // 'SGk='
 * ```
 */
export function encodeBase64(bytes: Uint8Array): string {
  let out = '';
  for (let at = 0; at < bytes.length; at += 3) {
    const [a, b, c] = [bytes[at]!, bytes[at + 1], bytes[at + 2]];
    out += ALPHABET[a >> 2]! + ALPHABET[((a & 3) << 4) | ((b ?? 0) >> 4)]!;
    out += b === undefined ? '==' : ALPHABET[((b & 15) << 2) | ((c ?? 0) >> 6)]! + (c === undefined ? '=' : ALPHABET[c & 63]!);
  }
  return out;
}

/**
 * Decode NAP-FS base64, refusing everything but the canonical form: the standard alphabet, padding
 * present, no whitespace, no base64url, and no stray bits in the last character.
 *
 * @param text - What the applet sent.
 * @returns The decoded bytes.
 * @throws `FsServiceError('invalid-data')` for anything else.
 * @example
 * ```ts
 * decodeBase64('SGk='); // Uint8Array [72, 105]
 * decodeBase64('SGk'); // throws invalid-data
 * ```
 */
export function decodeBase64(text: unknown): Uint8Array {
  if (typeof text !== 'string' || text.length % 4 !== 0 || !CANONICAL.test(text)) throw new FsServiceError('invalid-data');
  const padding = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0;
  const bytes = new Uint8Array((text.length / 4) * 3 - padding);
  let at = 0;
  for (let index = 0; index < text.length; index += 4) {
    const [a, b, c, d] = [0, 1, 2, 3].map((offset) => ALPHABET.indexOf(text[index + offset]!));
    const triple = (a! << 18) | (b! << 12) | (Math.max(c!, 0) << 6) | Math.max(d!, 0);
    for (const shift of [16, 8, 0]) if (at < bytes.length) bytes[at++] = (triple >> shift) & 255;
  }
  // A canonical encoding leaves the bits past the last byte zero; anything else names the same bytes twice.
  if (encodeBase64(bytes) !== text) throw new FsServiceError('invalid-data');
  return bytes;
}
