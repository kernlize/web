import { BaseAccount } from 'applesauce-accounts';
import type { SerializedAccount } from 'applesauce-accounts';
import { isHexKey } from 'applesauce-core/helpers';
import { verifyEvent, type EventTemplate, type NostrEvent } from 'applesauce-core/helpers/event';
import type { ISigner } from 'applesauce-signers';

/**
 * The signing surface a wallet injects into the page for this protocol: the
 * browser-extension shape, which OneKey and OKX expose under their own names.
 *
 * @example
 * ```ts
 * const provider: WalletNostrProvider = window.$onekey.nostr;
 * ```
 */
export type WalletNostrProvider = ISigner;

/** Where the page keeps the wallets' providers; `globalThis` in a browser. */
export interface WalletScope {
  readonly nostr?: unknown;
  readonly $onekey?: { readonly nostr?: WalletNostrProvider };
  readonly okxwallet?: { readonly nostr?: WalletNostrProvider };
}

/**
 * A key a wallet handed back, checked before anything trusts it.
 *
 * @param key - What the wallet returned.
 * @returns The key, when it is 64 hex characters.
 * @throws `invalid:wallet-key` otherwise.
 */
export function checkedWalletKey(key: unknown): string {
  if (typeof key !== 'string' || !isHexKey(key)) throw new Error('invalid:wallet-key');
  return key;
}

/**
 * An event a wallet signed, checked before anything publishes it.
 *
 * @param event - What the wallet returned.
 * @returns The event, when its id and signature verify.
 * @throws `invalid:wallet-signature` otherwise.
 */
export function checkedWalletEvent(event: unknown): NostrEvent {
  if (!event || typeof event !== 'object') throw new Error('invalid:wallet-signature');
  // A fresh object: applesauce caches a passed check on the event itself, and a wallet's object could carry that mark.
  const { id, pubkey, created_at, kind, tags, content, sig } = event as NostrEvent;
  const fresh: NostrEvent = { id, pubkey, created_at, kind, tags, content, sig };
  if (!verifyEvent(fresh)) throw new Error('invalid:wallet-signature');
  return fresh;
}

/**
 * Copy a remembered identity's id and name onto a restored one, as applesauce's
 * `loadCommonFields` does. Its typing asks for an `IAccount`, which no
 * `BaseAccount` satisfies under `exactOptionalPropertyTypes`.
 *
 * @param account - The restored identity.
 * @param json - What its `toJSON` wrote.
 * @returns The same identity.
 */
export function restoreCommonFields<A extends { id: string }>(account: A, json: { readonly id: string; readonly metadata?: unknown }): A {
  account.id = json.id;
  if (json.metadata) (account as { metadata?: unknown }).metadata = json.metadata;
  return account;
}

/**
 * A signer that forwards to a wallet's injected provider. The provider is
 * looked up on every call, as applesauce's extension signer does, so an
 * identity restored before the wallet finished injecting still finds it.
 *
 * @example
 * ```ts
 * const signer = new WalletProviderSigner(() => window.$onekey?.nostr);
 * const pubkey = await signer.getPublicKey();
 * ```
 */
export class WalletProviderSigner implements ISigner {
  private pubkey: string | undefined;

  /** The wallet's legacy encryption; absent when the wallet offers none. */
  declare readonly nip04?: NonNullable<ISigner['nip04']>;

  /** The wallet's current encryption; absent when the wallet offers none, so messaging that needs it says so (D-015). */
  declare readonly nip44?: NonNullable<ISigner['nip44']>;

  /**
   * @param locate - Returns the wallet's provider, or nothing when the wallet is not in the page.
   */
  constructor(private readonly locate: () => WalletNostrProvider | undefined) {
    // Which ciphers exist is read once, as wallets inject before the page runs; each call still finds the provider anew.
    const found = locate();
    if (found?.nip04) this.nip04 = this.cipher('nip04');
    if (found?.nip44) this.nip44 = this.cipher('nip44');
  }

  private cipher(name: 'nip04' | 'nip44'): NonNullable<ISigner['nip44']> {
    const live = (): NonNullable<ISigner['nip44']> => {
      const cipher = this.provider()[name];
      if (!cipher) throw new Error('unavailable:wallet-cannot-encrypt');
      return cipher;
    };
    return { encrypt: async (pubkey, plaintext) => live().encrypt(pubkey, plaintext), decrypt: async (pubkey, ciphertext) => live().decrypt(pubkey, ciphertext) };
  }

  private provider(): WalletNostrProvider {
    const provider = this.locate();
    if (!provider) throw new Error('unavailable:wallet-missing');
    return provider;
  }

  /**
   * The wallet's public key, asked once and remembered.
   *
   * @returns The hex public key.
   * @throws `unavailable:wallet-missing` or `invalid:wallet-key`.
   */
  async getPublicKey(): Promise<string> {
    this.pubkey ??= checkedWalletKey(await this.provider().getPublicKey());
    return this.pubkey;
  }

  /**
   * Have the wallet sign an event.
   *
   * @param template - The event to sign.
   * @returns The signed event.
   * @throws `unavailable:wallet-missing` or `invalid:wallet-signature`.
   */
  async signEvent(template: EventTemplate): Promise<NostrEvent> {
    return checkedWalletEvent(await this.provider().signEvent(template));
  }
}

/**
 * OneKey's provider in a page, when the wallet injected one.
 *
 * @param scope - The page; `globalThis` by default.
 * @returns The provider, or `undefined`.
 * @example
 * ```ts
 * if (oneKeyProvider()) await OneKeyIdentity.connect();
 * ```
 */
export function oneKeyProvider(scope: WalletScope = globalThis as WalletScope): WalletNostrProvider | undefined {
  return scope.$onekey?.nostr;
}

/**
 * OKX Wallet's provider in a page, when the wallet injected one.
 *
 * @param scope - The page; `globalThis` by default.
 * @returns The provider, or `undefined`.
 * @example
 * ```ts
 * if (okxProvider()) await OkxIdentity.connect();
 * ```
 */
export function okxProvider(scope: WalletScope = globalThis as WalletScope): WalletNostrProvider | undefined {
  return scope.okxwallet?.nostr;
}

/**
 * An identity whose key OneKey holds. It is remembered by type and public key
 * only; on restore it signs through whatever OneKey provider the page has.
 *
 * @example
 * ```ts
 * const identity = await OneKeyIdentity.connect();
 * accounts.addAccount(identity);
 * ```
 */
export class OneKeyIdentity extends BaseAccount<WalletProviderSigner, undefined, unknown> {
  static readonly type = 'onekey';

  /**
   * The remembered form: no key, nothing about the wallet.
   *
   * @returns The serialised identity.
   */
  override toJSON(): SerializedAccount<undefined, unknown> {
    return this.saveCommonFields({ signer: undefined });
  }

  /**
   * Restore a remembered identity.
   *
   * @param json - What `toJSON` wrote.
   * @returns The identity, signing through the page's OneKey provider.
   */
  static fromJSON(json: SerializedAccount<undefined, unknown>): OneKeyIdentity {
    return restoreCommonFields(new OneKeyIdentity(json.pubkey, new WalletProviderSigner(() => oneKeyProvider())), json);
  }

  /**
   * Ask OneKey for its identity.
   *
   * @param scope - The page; `globalThis` by default.
   * @returns The identity.
   * @throws `unavailable:wallet-missing` or `invalid:wallet-key`.
   */
  static async connect(scope?: WalletScope): Promise<OneKeyIdentity> {
    const signer = new WalletProviderSigner(() => oneKeyProvider(scope));
    return new OneKeyIdentity(await signer.getPublicKey(), signer);
  }
}

/**
 * An identity whose key OKX Wallet holds, remembered like `OneKeyIdentity`.
 *
 * @example
 * ```ts
 * const identity = await OkxIdentity.connect();
 * accounts.addAccount(identity);
 * ```
 */
export class OkxIdentity extends BaseAccount<WalletProviderSigner, undefined, unknown> {
  static readonly type = 'okx';

  /**
   * The remembered form: no key, nothing about the wallet.
   *
   * @returns The serialised identity.
   */
  override toJSON(): SerializedAccount<undefined, unknown> {
    return this.saveCommonFields({ signer: undefined });
  }

  /**
   * Restore a remembered identity.
   *
   * @param json - What `toJSON` wrote.
   * @returns The identity, signing through the page's OKX provider.
   */
  static fromJSON(json: SerializedAccount<undefined, unknown>): OkxIdentity {
    return restoreCommonFields(new OkxIdentity(json.pubkey, new WalletProviderSigner(() => okxProvider())), json);
  }

  /**
   * Ask OKX Wallet for its identity.
   *
   * @param scope - The page; `globalThis` by default.
   * @returns The identity.
   * @throws `unavailable:wallet-missing` or `invalid:wallet-key`.
   */
  static async connect(scope?: WalletScope): Promise<OkxIdentity> {
    const signer = new WalletProviderSigner(() => okxProvider(scope));
    return new OkxIdentity(await signer.getPublicKey(), signer);
  }
}
