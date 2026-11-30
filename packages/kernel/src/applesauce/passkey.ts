import { BaseAccount, type IAccount, type SerializedAccount } from 'applesauce-accounts';
import { PasswordAccount } from 'applesauce-accounts/accounts';
import type { EventTemplate, NostrEvent } from 'applesauce-core/helpers/event';
import { getPublicKey } from 'applesauce-core/helpers/keys';
import { PrivateKeySigner, type ISigner } from 'applesauce-signers';
import { mapHashToField } from '@noble/curves/abstract/modular.js';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';
import { restoreCommonFields } from './wallet-signers.js';

/** The part of `navigator.credentials` a passkey identity uses. */
export type PasskeyCredentials = Pick<CredentialsContainer, 'create' | 'get'>;

/**
 * What the passkey is asked to mix into its secret (WebAuthn PRF). It is fixed,
 * so one passkey always yields one secret, and kernl-specific, so the secret is
 * of no use as another site's (D-080).
 */
const PRF_SALT: Uint8Array<ArrayBuffer> = sha256(utf8ToBytes('kernl passkey identity v1'));
const KEY_INFO: Uint8Array = utf8ToBytes('kernl secp256k1 key v1');

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

/**
 * Turn a passkey's secret into a key: HKDF to 48 bytes, then onto the curve
 * without bias (FIPS 186-5 A.2.1), so no secret is ever rejected.
 */
function keyFromSecret(secret: Uint8Array): Uint8Array {
  return mapHashToField(hkdf(sha256, secret, PRF_SALT, KEY_INFO, 48), secp256k1.Point.CURVE().n);
}

/** The secret a passkey returned with an assertion or a creation, when it returned one. */
function secretOf(credential: PublicKeyCredential): Uint8Array | undefined {
  const first = credential.getClientExtensionResults().prf?.results?.first;
  return first ? new Uint8Array(first as ArrayBuffer) : undefined;
}

/** Whether a creation turned the passkey's secret on, even without returning one yet. */
function secretEnabled(credential: PublicKeyCredential): boolean {
  return credential.getClientExtensionResults().prf?.enabled === true;
}

async function prompted<T>(ask: () => Promise<T | null>): Promise<T> {
  try {
    const answer = await ask();
    if (answer) return answer;
  } catch (reason) {
    if (!(reason instanceof DOMException && (reason.name === 'NotAllowedError' || reason.name === 'AbortError'))) throw reason;
  }
  throw new Error('denied:passkey-cancelled');
}

const defaultCredentials = (): PasskeyCredentials => globalThis.navigator.credentials;

/**
 * Use a passkey and read its secret.
 *
 * @param credentials - Where passkeys are asked for.
 * @param credentialId - The passkey to use; any of this site's passkeys when omitted.
 * @returns The passkey's id and the key its secret gives.
 */
async function assert(credentials: PasskeyCredentials, credentialId?: string): Promise<{ credentialId: string; key: Uint8Array }> {
  const allowCredentials = credentialId ? [{ type: 'public-key' as const, id: fromBase64url(credentialId) }] : [];
  const credential = await prompted(() =>
    credentials.get({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), allowCredentials, userVerification: 'required', extensions: { prf: { eval: { first: PRF_SALT } } } } }),
  );
  const passkey = credential as PublicKeyCredential;
  const secret = secretOf(passkey);
  if (!secret) throw new Error('unavailable:passkey-secret');
  return { credentialId: base64url(new Uint8Array(passkey.rawId)), key: keyFromSecret(secret) };
}

/**
 * A signer whose key exists only while unlocked: the passkey gives it back each
 * time it is used, and nothing writes it down.
 *
 * @example
 * ```ts
 * const signer = new PasskeySigner(credentialId, pubkey);
 * await signer.unlock();
 * ```
 */
export class PasskeySigner implements ISigner {
  private inner: PrivateKeySigner | undefined;

  /**
   * @param credentialId - The passkey, base64url.
   * @param pubkey - The public key it must give.
   */
  constructor(
    readonly credentialId: string,
    readonly pubkey: string,
  ) {}

  /** Whether the key is in memory. */
  get unlocked(): boolean {
    return this.inner !== undefined;
  }

  /** Legacy encryption; refuses while locked. */
  readonly nip04: NonNullable<ISigner['nip04']> = {
    encrypt: async (pubkey, plaintext) => this.held().nip04.encrypt(pubkey, plaintext),
    decrypt: async (pubkey, ciphertext) => this.held().nip04.decrypt(pubkey, ciphertext),
  };

  /** Current encryption; refuses while locked. */
  readonly nip44: NonNullable<ISigner['nip44']> = {
    encrypt: async (pubkey, plaintext) => this.held().nip44.encrypt(pubkey, plaintext),
    decrypt: async (pubkey, ciphertext) => this.held().nip44.decrypt(pubkey, ciphertext),
  };

  private held(): PrivateKeySigner {
    if (!this.inner) throw new Error('denied:passkey-locked');
    return this.inner;
  }

  /**
   * Hold a key for this signer, refusing one that is not its own.
   *
   * @param key - The key a passkey gave.
   * @throws `denied:passkey-mismatch` when the key belongs to someone else.
   */
  hold(key: Uint8Array): void {
    if (getPublicKey(key) !== this.pubkey) throw new Error('denied:passkey-mismatch');
    this.inner = new PrivateKeySigner(key);
  }

  /**
   * Use the passkey to bring the key back. Call it from a click: browsers only
   * show a passkey prompt for a person's own action.
   *
   * @param credentials - Where passkeys are asked for; `navigator.credentials` by default.
   * @throws `denied:passkey-cancelled`, `unavailable:passkey-secret` or `denied:passkey-mismatch`.
   */
  async unlock(credentials: PasskeyCredentials = defaultCredentials()): Promise<void> {
    this.hold((await assert(credentials, this.credentialId)).key);
  }

  /**
   * The public key, known without the passkey.
   *
   * @returns The hex public key.
   */
  async getPublicKey(): Promise<string> {
    return this.pubkey;
  }

  /**
   * Sign with the key in memory.
   *
   * @param template - The event to sign.
   * @returns The signed event.
   * @throws `denied:passkey-locked` until `unlock` succeeded.
   */
  async signEvent(template: EventTemplate): Promise<NostrEvent> {
    return this.held().signEvent(template);
  }
}

/** What a remembered passkey identity keeps: which passkey, never a key. */
export interface PasskeyIdentityData {
  readonly credentialId: string;
}

/**
 * An identity whose key a passkey gives back. It is remembered by the
 * passkey's id and public key, and restored locked: the person uses the
 * passkey again to sign in.
 *
 * @example
 * ```ts
 * const identity = await createPasskeyIdentity('alice');
 * accounts.addAccount(identity);
 * ```
 */
export class PasskeyIdentity extends BaseAccount<PasskeySigner, PasskeyIdentityData, { name?: string }> {
  static readonly type = 'passkey';

  /** Whether the passkey was used since the page opened. */
  get unlocked(): boolean {
    return this.signer.unlocked;
  }

  /**
   * Use the passkey to bring the key back.
   *
   * @param credentials - Where passkeys are asked for; `navigator.credentials` by default.
   * @throws `denied:passkey-cancelled`, `unavailable:passkey-secret` or `denied:passkey-mismatch`.
   */
  unlock(credentials?: PasskeyCredentials): Promise<void> {
    return this.signer.unlock(credentials);
  }

  /**
   * The remembered form: the passkey's id.
   *
   * @returns The serialised identity.
   */
  override toJSON(): SerializedAccount<PasskeyIdentityData, { name?: string }> {
    return this.saveCommonFields({ signer: { credentialId: this.signer.credentialId } });
  }

  /**
   * Restore a remembered identity, locked.
   *
   * @param json - What `toJSON` wrote.
   * @returns The identity.
   */
  static fromJSON(json: SerializedAccount<PasskeyIdentityData, { name?: string }>): PasskeyIdentity {
    return restoreCommonFields(new PasskeyIdentity(json.pubkey, new PasskeySigner(json.signer.credentialId, json.pubkey)), json);
  }
}

// The passkey's label names the passkey in a password manager, not the identity: the identity's own profile names it.
function identityFor(credentialId: string, key: Uint8Array): PasskeyIdentity {
  const signer = new PasskeySigner(credentialId, getPublicKey(key));
  signer.hold(key);
  return new PasskeyIdentity(signer.pubkey, signer);
}

/**
 * Make a new passkey for this site and an identity from it. The passkey is
 * discoverable, so `usePasskeyIdentity` finds it again without its id.
 *
 * @param name - What the passkey is called in the person's password manager.
 * @param credentials - Where passkeys are made; `navigator.credentials` by default.
 * @returns The identity, unlocked.
 * @throws `denied:passkey-cancelled` or `unavailable:passkey-secret`.
 * @example
 * ```ts
 * await kernl.login(await createPasskeyIdentity('alice'));
 * ```
 */
export async function createPasskeyIdentity(name: string, credentials: PasskeyCredentials = defaultCredentials()): Promise<PasskeyIdentity> {
  const created = await prompted(() =>
    credentials.create({
      publicKey: {
        rp: { name: 'kernl' },
        user: { id: crypto.getRandomValues(new Uint8Array(16)), name, displayName: name },
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
        extensions: { prf: { eval: { first: PRF_SALT } } },
      },
    }),
  );
  const passkey = created as PublicKeyCredential;
  const credentialId = base64url(new Uint8Array(passkey.rawId));
  const secret = secretOf(passkey);
  if (secret) return identityFor(credentialId, keyFromSecret(secret));
  // Some authenticators turn the secret on at creation and only return it on use.
  if (!secretEnabled(passkey)) throw new Error('unavailable:passkey-secret');
  return identityFor(credentialId, (await assert(credentials, credentialId)).key);
}

/**
 * Sign in with a passkey this site made before; the browser lets the person pick it.
 *
 * @param credentials - Where passkeys are asked for; `navigator.credentials` by default.
 * @returns The identity, unlocked.
 * @throws `denied:passkey-cancelled` or `unavailable:passkey-secret`.
 * @example
 * ```ts
 * await kernl.login(await usePasskeyIdentity());
 * ```
 */
export async function usePasskeyIdentity(credentials: PasskeyCredentials = defaultCredentials()): Promise<PasskeyIdentity> {
  const { credentialId, key } = await assert(credentials);
  return identityFor(credentialId, key);
}

/**
 * Whether an identity has to be unlocked by the person before it can sign: a
 * password identity before its password, a passkey identity before its passkey.
 *
 * @param account - The identity.
 * @returns True while it is locked.
 * @example
 * ```ts
 * if (!needsUnlock(accounts.active)) await kernl.login(accounts.active);
 * ```
 */
export function needsUnlock(account: IAccount): boolean {
  return (account instanceof PasswordAccount || account instanceof PasskeyIdentity) && !account.unlocked;
}
