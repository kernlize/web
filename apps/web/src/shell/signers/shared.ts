import { NEVER } from 'rxjs';
import type { BootMode } from '../contract';
import { namesProtocol } from '../vocabulary';
import type { SignerContext } from './contract';

/** The shortest password a local identity takes. */
export const MIN_PASSWORD = 12;

/** The MetaMask Snap that holds identities; MetaMask stays unavailable until a build names one (D-080). */
export const SNAP_ID: string | undefined = import.meta.env.PUBLIC_KERNL_IDENTITY_SNAP || undefined;

/** The Snap as both signers' MetaMask options take it: named when the build names one, else absent. */
export const SNAP_OPTIONS: { readonly snapId?: string } = Object.fromEntries(Object.entries({ snapId: SNAP_ID }).filter(([, value]) => value));

/**
 * Relays that carry NIP-46 (kind 24133). The shell's lookup and outbox tiers may refuse
 * that kind, so a pairing code names these whatever the shell's own tiers hold.
 */
export const PAIRING_RELAYS: readonly string[] = Object.freeze([
  'wss://bucket.coracle.social',
  'wss://relay.primal.net',
  'wss://relay.ditto.pub',
]);

/** The relays a pairing code names, a fresh list each time. */
export function pairingRelays(): string[] {
  return [...PAIRING_RELAYS];
}

/** The preview has no network: its signer listens on nothing, so the code shows but nobody answers. */
export const OFFLINE_PAIRING = { subscriptionMethod: () => NEVER, publishMethod: async () => undefined } as const;

/** The same, as a relay pool, for a signer that takes one. */
export const OFFLINE_POOL = { subscription: OFFLINE_PAIRING.subscriptionMethod, publish: OFFLINE_PAIRING.publishMethod } as const;

/** What a throwaway identity is called (D-044). */
export const throwawayName = (context: SignerContext): string => (context.mode === 'preview' ? 'Preview identity' : 'Just looking');

/** What the preview says while its pairing code waits: nobody can answer it. */
export const PREVIEW_WAITING = 'The preview never reaches the network, so no signer can answer here.';

/** What the preview says when a way in needs the network. */
export const PREVIEW_OFFLINE = 'This needs the network, which the preview never reaches.';

/** The reasons a signer module gives, in the shell's words; one it does not know is said plainly (D-006). */
export const SIGN_IN_REASONS: Readonly<Record<string, string>> = {
  'invalid:person': 'That is not an identity. Paste one as it was shared with you, or as 64 letters and digits.',
  'invalid:pairing-code': 'That is not a pairing code. Copy the whole code from your signer app and paste it again.',
  'invalid:password-mismatch': 'The two passwords differ.',
  'denied:passkey-cancelled': 'The passkey was not used.',
  'denied:passkey-mismatch': 'That passkey belongs to a different identity.',
  'unavailable:passkey-secret': 'This passkey cannot sign here. Try another one, or another way to sign in.',
  'unavailable:wallet-missing': 'The wallet is not in this browser any more.',
};

/** What went wrong, in the shell's words: a reason it knows, else plain words, never a code or the protocol's (D-006). */
export function explainSignIn(reason: unknown, mode: BootMode): string {
  const message = reason instanceof Error ? reason.message : String(reason);
  const known = SIGN_IN_REASONS[message];
  if (known) return known;
  if (message.startsWith('invalid:wallet')) return 'The wallet answered with something that does not check out.';
  const network = /pool|subscription|publish|relay|connect|timeout/i.test(message);
  if (network && mode === 'preview') return PREVIEW_OFFLINE;
  if (network) return 'The signer did not answer. Check that it is open, then try again.';
  // Library errors can name the protocol, and a reason code is not words.
  if (namesProtocol(message) || /^(denied|invalid|unavailable):/.test(message)) return 'That did not work. Check what you entered and try again.';
  return message;
}
