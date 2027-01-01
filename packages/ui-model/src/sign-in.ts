import type { SignInDetection, WalletState } from '@kernlize/kernel';

/**
 * A way to sign in, as the sign-in list names it.
 *
 * @example
 * ```ts
 * const method: SignInMethod = 'passkey';
 * ```
 */
export type SignInMethod = 'extension' | 'metamask' | 'onekey' | 'okx' | 'passkey' | 'remote' | 'create' | 'readonly' | 'look';

/**
 * How strongly a row is drawn: the person's most likely choice, a likely one, or the rest.
 *
 * @example
 * ```ts
 * const emphasis: SignInEmphasis = 'top';
 * ```
 */
export type SignInEmphasis = 'top' | 'likely' | 'quiet';

/** One row of the sign-in list. */
export interface SignInOption {
  readonly method: SignInMethod;
  readonly emphasis: SignInEmphasis;
  /** False for a row shown disabled; its `link` says where to get or read about it. */
  readonly usable: boolean;
  /** Why a disabled row cannot be used here. */
  readonly state?: Exclude<WalletState, 'ready'>;
  readonly link?: { readonly kind: 'download' | 'info'; readonly href: string };
}

/** The sign-in list: what is shown, and what waits behind "Other sign-in options". */
export interface SignInPlan {
  readonly shown: readonly SignInOption[];
  readonly others: readonly SignInOption[];
}

type Wallet = 'metamask' | 'onekey' | 'okx';
const WALLETS: readonly Wallet[] = ['metamask', 'onekey', 'okx'];

const DOWNLOADS: Readonly<Record<Wallet, string>> = {
  metamask: 'https://metamask.io/download/',
  onekey: 'https://onekey.so/download/',
  okx: 'https://web3.okx.com/download',
};

const INFO: Readonly<Record<Wallet | 'passkey' | 'extension', string>> = {
  metamask: 'https://docs.metamask.io/snaps/',
  onekey: 'https://onekey.so/download/',
  okx: 'https://web3.okx.com/build/docs/sdks/chains/nostr/provider',
  passkey: 'https://passkeys.dev/',
  extension: 'https://github.com/nostr-protocol/nips/blob/master/07.md',
};

const row = (method: SignInMethod, emphasis: SignInEmphasis): SignInOption => ({ method, emphasis, usable: true });

/** A wallet that cannot be used: to its download page when missing or old, to an explanation when it cannot sign this way. */
function unusableWallet(wallet: Wallet, state: Exclude<WalletState, 'ready'>): SignInOption {
  const link = state === 'unsupported' ? { kind: 'info' as const, href: INFO[wallet] } : { kind: 'download' as const, href: DOWNLOADS[wallet] };
  return { method: wallet, emphasis: 'quiet', usable: false, state, link };
}

const NO_EXTENSION: SignInOption = { method: 'extension', emphasis: 'quiet', usable: false, state: 'missing', link: { kind: 'info', href: INFO.extension } };
const NO_PASSKEY: SignInOption = { method: 'passkey', emphasis: 'quiet', usable: false, state: 'unsupported', link: { kind: 'info', href: INFO.passkey } };

/**
 * Order the ways to sign in: the remote signer leads, then the signing extension
 * (shown disabled when absent), then any wallet that is ready, a passkey when the
 * device has one, a new local identity, looking around and a read-only identity. A
 * wallet or passkey that cannot be used here moves to `others`, linked to its
 * download page or an explanation (D-098).
 *
 * @param detection - What `detectSignIn` found.
 * @returns The list and the rows behind "Other sign-in options".
 * @example
 * ```ts
 * const plan = planSignIn(await detectSignIn({ snapId }));
 * plan.shown[0]; // { method: 'remote', emphasis: 'top', usable: true }
 * ```
 */
export function planSignIn(detection: SignInDetection): SignInPlan {
  const ready = WALLETS.filter((wallet) => detection[wallet] === 'ready');
  const passkey = detection.passkey === 'ready';
  const others: SignInOption[] = WALLETS.flatMap((wallet) => {
    const state = detection[wallet];
    return state === 'ready' ? [] : [unusableWallet(wallet, state)];
  });
  if (!passkey) others.push(NO_PASSKEY);

  const shown: SignInOption[] = [
    row('remote', 'top'),
    detection.extension ? row('extension', 'likely') : NO_EXTENSION,
    ...ready.map((wallet) => row(wallet, 'likely')),
    ...(passkey ? [row('passkey', 'likely')] : []),
    row('create', 'likely'),
    row('look', 'likely'),
    row('readonly', 'quiet'),
  ];
  return { shown, others };
}
