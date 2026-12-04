import { NEVER } from 'rxjs';
import type { SignerContext } from './contract';

/** The shortest password a local identity takes. */
export const MIN_PASSWORD = 12;

/** The MetaMask Snap that holds identities; MetaMask stays unavailable until a build names one (D-080). */
export const SNAP_ID: string | undefined = import.meta.env.PUBLIC_KERNL_IDENTITY_SNAP || undefined;

/** The Snap as both signers' MetaMask options take it: named when the build names one, else absent. */
export const SNAP_OPTIONS: { readonly snapId?: string } = Object.fromEntries(Object.entries({ snapId: SNAP_ID }).filter(([, value]) => value));

/** The relays a pairing code names: the person's outbox, else the discovery relays. */
export function pairingRelays({ kernl }: SignerContext): string[] {
  const tiers = kernl.relays.get();
  return [...(tiers.outbox.length ? tiers.outbox : tiers.discovery)];
}

/** The preview has no network: its signer listens on nothing, so the code shows but nobody answers. */
export const OFFLINE_PAIRING = { subscriptionMethod: () => NEVER, publishMethod: async () => undefined } as const;

/** The same, as a relay pool, for a signer that takes one. */
export const OFFLINE_POOL = { subscription: OFFLINE_PAIRING.subscriptionMethod, publish: OFFLINE_PAIRING.publishMethod } as const;

/** What a throwaway identity is called (D-044). */
export const throwawayName = (context: SignerContext): string => (context.mode === 'preview' ? 'Preview identity' : 'Just looking');
