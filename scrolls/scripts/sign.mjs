// Signing for scroll events: a template from dist/index.json becomes a kind 1227 event.
import { finalizeEvent, getPublicKey, nip19 } from 'nostr-tools';
import { hexToBytes } from 'nostr-tools/utils';

/**
 * Read a secret key given as nsec or 64 hex characters.
 * @param {string} text
 * @returns {Uint8Array}
 */
export function secretKeyFrom(text) {
  const value = text.trim();
  if (value.startsWith('nsec1')) {
    const decoded = nip19.decode(value);
    if (decoded.type === 'nsec') return decoded.data;
  }
  if (/^[0-9a-f]{64}$/i.test(value)) return hexToBytes(value.toLowerCase());
  throw new Error('invalid:secret-key');
}

/**
 * Sign one scroll template.
 * @param {{ kind: number, content: string, tags: string[][] }} template
 * @param {Uint8Array} secretKey
 * @param {number} createdAt
 */
export function signScroll(template, secretKey, createdAt = Math.floor(Date.now() / 1000)) {
  return finalizeEvent({ kind: template.kind, content: template.content, tags: template.tags, created_at: createdAt }, secretKey);
}

/**
 * The npub a key signs as.
 * @param {Uint8Array} secretKey
 */
export function npubOf(secretKey) {
  return nip19.npubEncode(getPublicKey(secretKey));
}

/**
 * The address a person pastes to find a scroll.
 * @param {{ id: string, pubkey: string, kind: number }} event
 * @param {string[]} relays
 */
export function neventOf(event, relays) {
  return nip19.neventEncode({ id: event.id, author: event.pubkey, kind: event.kind, relays });
}
