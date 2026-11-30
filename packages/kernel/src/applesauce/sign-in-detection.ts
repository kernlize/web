import { discoverMetaMask, type Eip1193Provider, type Eip6963Scope } from './snap-signer.js';
import { okxProvider, oneKeyProvider, type WalletScope } from './wallet-signers.js';

/**
 * Whether a wallet can sign here: `ready`; `missing` when it is not in the
 * page; `outdated` when it is but too old for what kernl needs; `unsupported`
 * when it is but cannot sign this way at all.
 *
 * @example
 * ```ts
 * const state: WalletState = detection.metamask;
 * ```
 */
export type WalletState = 'ready' | 'missing' | 'outdated' | 'unsupported';

/**
 * What a page offers for signing in, found without a single prompt.
 *
 * @example
 * ```ts
 * const detection: SignInDetection = await detectSignIn({ snapId });
 * ```
 */
export interface SignInDetection {
  /** A signing extension that is not one of the wallets below wearing its other hat. */
  readonly extension: boolean;
  readonly metamask: WalletState;
  readonly onekey: WalletState;
  readonly okx: WalletState;
  readonly passkey: 'ready' | 'unsupported';
}

/** `PublicKeyCredential` as far as detection reads it. */
export interface PasskeySupport {
  getClientCapabilities?(): Promise<Record<string, boolean>>;
}

/** Where detection looks; `globalThis` in a browser. */
export type SignInScope = WalletScope & Partial<Eip6963Scope> & { readonly PublicKeyCredential?: PasskeySupport };

/** What `detectSignIn` is told. */
export interface DetectSignInOptions {
  /** The page; `globalThis` by default. */
  readonly scope?: SignInScope;
  /** The MetaMask Snap that holds identities; MetaMask is `unsupported` without one. */
  readonly snapId?: string;
  /** How long wallets get to announce themselves and answer; 300 ms by default. */
  readonly waitMs?: number;
}

function withinTime<T>(work: Promise<T>, waitMs: number, late: T): Promise<T> {
  return Promise.race([work, new Promise<T>((resolve) => setTimeout(() => resolve(late), waitMs))]);
}

async function metamaskState(scope: SignInScope, snapId: string | undefined, waitMs: number): Promise<WalletState> {
  const provider: Eip1193Provider | undefined = scope.dispatchEvent ? await discoverMetaMask(scope as Eip6963Scope, waitMs) : undefined;
  if (!provider) return 'missing';
  if (!snapId) return 'unsupported';
  const snaps = provider.request({ method: 'wallet_getSnaps' }).then(
    () => true,
    () => false,
  );
  return (await withinTime(snaps, waitMs, false)) ? 'ready' : 'outdated';
}

function providerState(provider: { signEvent?: unknown } | undefined): WalletState {
  if (!provider) return 'missing';
  return typeof provider.signEvent === 'function' ? 'ready' : 'unsupported';
}

async function passkeyState(scope: SignInScope, waitMs: number): Promise<'ready' | 'unsupported'> {
  const support = scope.PublicKeyCredential;
  if (!support) return 'unsupported';
  // A browser that cannot say what it supports is given the chance; making the passkey says no if it must.
  if (!support.getClientCapabilities) return 'ready';
  const unknown: Record<string, boolean> = {};
  const capabilities = await withinTime(
    support.getClientCapabilities().catch(() => unknown),
    waitMs,
    unknown,
  );
  return capabilities['extension:prf'] === false ? 'unsupported' : 'ready';
}

/**
 * Read what a page offers for signing in, without prompting: a signing
 * extension, MetaMask (and whether it runs Snaps), OneKey, OKX, and passkeys
 * with secrets (WebAuthn PRF). OneKey and OKX also put their provider where a
 * signing extension goes; that alone does not count as an extension.
 *
 * @param options - The page, the MetaMask Snap and how long to wait.
 * @returns What was found, settled once.
 * @example
 * ```ts
 * const detection = await detectSignIn({ snapId: 'npm:@example/identity-snap' });
 * if (detection.extension) showExtensionFirst();
 * ```
 */
export async function detectSignIn(options: DetectSignInOptions = {}): Promise<SignInDetection> {
  const scope = options.scope ?? (globalThis as SignInScope);
  const waitMs = options.waitMs ?? 300;
  const onekey = oneKeyProvider(scope);
  const okx = okxProvider(scope);
  const extension = Boolean(scope.nostr) && scope.nostr !== onekey && scope.nostr !== okx;
  const [metamask, passkey] = await Promise.all([metamaskState(scope, options.snapId, waitMs), passkeyState(scope, waitMs)]);
  return { extension, metamask, onekey: providerState(onekey), okx: providerState(okx), passkey };
}
