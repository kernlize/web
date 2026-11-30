import { BaseAccount } from 'applesauce-accounts';
import type { SerializedAccount } from 'applesauce-accounts';
import type { EventTemplate, NostrEvent } from 'applesauce-core/helpers/event';
import type { ISigner } from 'applesauce-signers';
import { checkedWalletEvent, checkedWalletKey, restoreCommonFields } from './wallet-signers.js';

/**
 * A wallet's request channel (EIP-1193).
 *
 * @example
 * ```ts
 * await provider.request({ method: 'wallet_getSnaps' });
 * ```
 */
export interface Eip1193Provider {
  request(args: { method: string; params?: unknown }): Promise<unknown>;
}

/** The page events EIP-6963 discovery uses; a `window` in a browser. */
export interface Eip6963Scope {
  addEventListener(type: string, listener: (event: Event) => void): void;
  removeEventListener(type: string, listener: (event: Event) => void): void;
  dispatchEvent(event: Event): boolean;
}

/** What a wallet announces about itself (EIP-6963). */
interface Eip6963Announcement {
  readonly info?: { readonly rdns?: string };
  readonly provider?: Eip1193Provider;
}

/** MetaMask's reverse-domain names: the release build and the developer build (Flask). */
const METAMASK_RDNS: readonly string[] = ['io.metamask', 'io.metamask.flask'];

/**
 * Find MetaMask among the wallets in a page without prompting. It asks every
 * wallet to announce itself (EIP-6963) and keeps MetaMask's announcement; the
 * injected `window.ethereum` is not used, because other wallets claim it.
 *
 * @param scope - The page; `globalThis` by default.
 * @param waitMs - How long to wait for announcements.
 * @returns MetaMask's provider, or `undefined`.
 * @example
 * ```ts
 * const metamask = await discoverMetaMask();
 * ```
 */
export function discoverMetaMask(scope: Eip6963Scope = globalThis as unknown as Eip6963Scope, waitMs = 300): Promise<Eip1193Provider | undefined> {
  return new Promise((resolve) => {
    const finish = (provider: Eip1193Provider | undefined): void => {
      scope.removeEventListener('eip6963:announceProvider', onAnnounce);
      clearTimeout(timer);
      resolve(provider);
    };
    const onAnnounce = (event: Event): void => {
      const detail = (event as CustomEvent<Eip6963Announcement>).detail;
      if (detail?.provider && METAMASK_RDNS.includes(detail.info?.rdns ?? '')) finish(detail.provider);
    };
    const timer = setTimeout(() => finish(undefined), waitMs);
    scope.addEventListener('eip6963:announceProvider', onAnnounce);
    scope.dispatchEvent(new Event('eip6963:requestProvider'));
  });
}

/**
 * A signer whose key lives in a MetaMask Snap. Every call goes through
 * `wallet_invokeSnap`; the Snap answers `getPublicKey`, `signEvent`,
 * `nip04.encrypt`/`nip04.decrypt` and `nip44.encrypt`/`nip44.decrypt` with the
 * browser-extension shapes (D-080).
 *
 * @example
 * ```ts
 * const signer = new SnapSigner('npm:@example/identity-snap');
 * await signer.install();
 * const pubkey = await signer.getPublicKey();
 * ```
 */
export class SnapSigner implements ISigner {
  private pubkey: string | undefined;

  /** Legacy encryption through the Snap. */
  readonly nip04: NonNullable<ISigner['nip04']>;

  /** Current encryption through the Snap. */
  readonly nip44: NonNullable<ISigner['nip44']>;

  /**
   * @param snapId - The Snap that holds the key, such as `npm:@example/identity-snap`.
   * @param resolve - Finds MetaMask; EIP-6963 discovery by default.
   */
  constructor(
    readonly snapId: string,
    private readonly resolve: () => Promise<Eip1193Provider | undefined> = () => discoverMetaMask(),
  ) {
    this.nip04 = this.cipher('nip04');
    this.nip44 = this.cipher('nip44');
  }

  private cipher(name: 'nip04' | 'nip44'): NonNullable<ISigner['nip44']> {
    return {
      encrypt: async (pubkey, plaintext) => String(await this.invoke(`${name}.encrypt`, { pubkey, plaintext })),
      decrypt: async (pubkey, ciphertext) => String(await this.invoke(`${name}.decrypt`, { pubkey, ciphertext })),
    };
  }

  private async wallet(): Promise<Eip1193Provider> {
    const provider = await this.resolve();
    if (!provider) throw new Error('unavailable:wallet-missing');
    return provider;
  }

  private async invoke(method: string, params?: Record<string, unknown>): Promise<unknown> {
    const provider = await this.wallet();
    return provider.request({ method: 'wallet_invokeSnap', params: { snapId: this.snapId, request: { method, params } } });
  }

  /**
   * Ask MetaMask to install the Snap and connect it to this page. MetaMask
   * shows its own prompt; it is a no-op when both already happened.
   *
   * @returns Once MetaMask answered.
   * @throws `unavailable:wallet-missing`, or MetaMask's own refusal.
   */
  async install(): Promise<void> {
    const provider = await this.wallet();
    await provider.request({ method: 'wallet_requestSnaps', params: { [this.snapId]: {} } });
  }

  /**
   * The Snap's public key, asked once and remembered.
   *
   * @returns The hex public key.
   * @throws `unavailable:wallet-missing` or `invalid:wallet-key`.
   */
  async getPublicKey(): Promise<string> {
    this.pubkey ??= checkedWalletKey(await this.invoke('getPublicKey'));
    return this.pubkey;
  }

  /**
   * Have the Snap sign an event.
   *
   * @param template - The event to sign.
   * @returns The signed event.
   * @throws `unavailable:wallet-missing` or `invalid:wallet-signature`.
   */
  async signEvent(template: EventTemplate): Promise<NostrEvent> {
    return checkedWalletEvent(await this.invoke('signEvent', { event: template }));
  }
}

/** What a remembered Snap identity keeps: which Snap, never a key. */
export interface SnapIdentityData {
  readonly snapId: string;
}

/**
 * An identity whose key a MetaMask Snap holds. It is remembered by its Snap
 * id; on restore it finds MetaMask again by discovery.
 *
 * @example
 * ```ts
 * const identity = await SnapIdentity.connect('npm:@example/identity-snap');
 * accounts.addAccount(identity);
 * ```
 */
export class SnapIdentity extends BaseAccount<SnapSigner, SnapIdentityData, unknown> {
  static readonly type = 'metamask-snap';

  /** How a restored identity finds MetaMask; EIP-6963 discovery unless a host replaces it. */
  static locateWallet: () => Promise<Eip1193Provider | undefined> = () => discoverMetaMask();

  /**
   * The remembered form: the Snap id.
   *
   * @returns The serialised identity.
   */
  override toJSON(): SerializedAccount<SnapIdentityData, unknown> {
    return this.saveCommonFields({ signer: { snapId: this.signer.snapId } });
  }

  /**
   * Restore a remembered identity.
   *
   * @param json - What `toJSON` wrote.
   * @returns The identity, signing through the named Snap.
   */
  static fromJSON(json: SerializedAccount<SnapIdentityData, unknown>): SnapIdentity {
    return restoreCommonFields(new SnapIdentity(json.pubkey, new SnapSigner(json.signer.snapId, () => SnapIdentity.locateWallet())), json);
  }

  /**
   * Install the Snap if needed and ask it for its identity.
   *
   * @param snapId - The Snap that holds the key.
   * @param resolve - Finds MetaMask; EIP-6963 discovery by default.
   * @returns The identity.
   * @throws `unavailable:wallet-missing`, `invalid:wallet-key`, or MetaMask's refusal.
   */
  static async connect(snapId: string, resolve?: () => Promise<Eip1193Provider | undefined>): Promise<SnapIdentity> {
    const signer = new SnapSigner(snapId, resolve);
    await signer.install();
    return new SnapIdentity(await signer.getPublicKey(), signer);
  }
}
