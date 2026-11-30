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

/** Rows after the top pick, each `likely` until the cut, `quiet` from there. */
function ranked(methods: readonly SignInMethod[], likely: number): SignInOption[] {
  return methods.map((method, index) => row(method, index === 0 ? 'top' : index <= likely ? 'likely' : 'quiet'));
}

/**
 * Order the ways to sign in by what the page offers. A signing extension
 * means the person has an identity already, so it and the remote signer lead;
 * a wallet without an extension puts the wallets first; nothing at all puts a
 * passkey first, then looking around. The extension always stays in the list,
 * disabled when absent. A wallet or passkey that cannot be used moves to
 * `others`, linked to its download page or an explanation.
 *
 * @param detection - What `detectSignIn` found.
 * @returns The list and the rows behind "Other sign-in options".
 * @example
 * ```ts
 * const plan = planSignIn(await detectSignIn({ snapId }));
 * plan.shown[0]; // { method: 'extension', emphasis: 'top', usable: true }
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
  const withPasskey = (methods: readonly SignInMethod[]): SignInMethod[] => methods.filter((method) => passkey || method !== 'passkey');

  if (detection.extension) {
    return { shown: ranked(withPasskey(['extension', 'remote', ...ready, 'passkey', 'create', 'readonly', 'look']), 1 + ready.length), others };
  }
  if (ready.length) {
    const order = withPasskey([...ready, 'passkey', 'look', 'create', 'remote', 'readonly']);
    return { shown: [...ranked(order, order.indexOf('look')), NO_EXTENSION], others };
  }
  const order = withPasskey(['passkey', 'look', 'create', 'remote', 'readonly']);
  return { shown: [...ranked(order, order.indexOf('create')), NO_EXTENSION], others };
}
