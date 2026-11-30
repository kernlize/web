import { afterEach, describe, expect, it } from 'vitest';
import { PrivateKeySigner } from 'applesauce-signers';
import { PasskeyIdentity, PasskeySigner, usePasskeyIdentity, type PasskeyCredentials } from './passkey.js';
import { detectSignIn, type SignInScope } from './sign-in-detection.js';
import { discoverMetaMask, type Eip6963Scope } from './snap-signer.js';
import { OneKeyIdentity, WalletProviderSigner, checkedWalletEvent, type WalletNostrProvider } from './wallet-signers.js';

const never = <T>(): Promise<T> => new Promise<T>(() => {});

function announcing(...details: unknown[]): Eip6963Scope {
  const target = new EventTarget();
  target.addEventListener('eip6963:requestProvider', () => {
    for (const detail of details) target.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail }));
  });
  return target;
}

function authenticator(get: PasskeyCredentials['get']): PasskeyCredentials {
  return { create: async () => null, get };
}

const realNavigator = Object.getOwnPropertyDescriptor(globalThis.navigator, 'credentials');
afterEach(() => {
  if (realNavigator) Object.defineProperty(globalThis.navigator, 'credentials', realNavigator);
  else delete (globalThis.navigator as unknown as Record<string, unknown>).credentials;
});

describe('wallet signers at their edges', () => {
  it('refuses anything that is not an event', () => {
    expect(() => checkedWalletEvent(null)).toThrow('invalid:wallet-signature');
    expect(() => checkedWalletEvent('signed')).toThrow('invalid:wallet-signature');
  });

  it('encrypts through the wallet while it can, and says so when it stopped', async () => {
    const key = new PrivateKeySigner();
    const peer = await new PrivateKeySigner().getPublicKey();
    let provider: Partial<WalletNostrProvider> | undefined = { getPublicKey: () => key.getPublicKey(), signEvent: (t) => key.signEvent(t), nip04: key.nip04 };
    const signer = new WalletProviderSigner(() => provider as WalletNostrProvider | undefined);
    expect(await signer.nip04!.decrypt(peer, await signer.nip04!.encrypt(peer, 'hi'))).toBe('hi');
    provider = { getPublicKey: () => key.getPublicKey() };
    await expect(signer.nip04!.encrypt(peer, 'hi')).rejects.toThrow('unavailable:wallet-cannot-encrypt');
    provider = undefined;
    await expect(signer.nip04!.decrypt(peer, 'x')).rejects.toThrow('unavailable:wallet-missing');
  });

  it('restores a remembered wallet identity with its name', () => {
    const json = { id: 'a', type: 'onekey', pubkey: 'ab'.repeat(32), signer: undefined, metadata: { name: 'alice' } };
    expect(OneKeyIdentity.fromJSON(json).metadata).toEqual({ name: 'alice' });
  });
});

describe('MetaMask discovery', () => {
  it('ignores other wallets and gives up after the wait', async () => {
    const scope = announcing({ info: { rdns: 'io.rabby' }, provider: { request: async () => null } }, { provider: { request: async () => null } }, undefined);
    expect(await discoverMetaMask(scope, 10)).toBeUndefined();
  });
});

describe('passkey signers at their edges', () => {
  it('treats a dismissed or aborted prompt as cancelled and passes other failures on', async () => {
    await expect(usePasskeyIdentity(authenticator(async () => null))).rejects.toThrow('denied:passkey-cancelled');
    await expect(usePasskeyIdentity(authenticator(async () => Promise.reject(new DOMException('gone', 'AbortError'))))).rejects.toThrow('denied:passkey-cancelled');
    await expect(usePasskeyIdentity(authenticator(async () => Promise.reject(new DOMException('bad', 'SecurityError'))))).rejects.toThrow('bad');
    await expect(usePasskeyIdentity(authenticator(async () => Promise.reject(new Error('broken'))))).rejects.toThrow('broken');
  });

  it('refuses a passkey that gives no secret', async () => {
    const credential = { rawId: new Uint8Array([1]).buffer, getClientExtensionResults: () => ({}) };
    await expect(usePasskeyIdentity(authenticator(async () => credential as unknown as Credential))).rejects.toThrow('unavailable:passkey-secret');
  });

  it('encrypts only while unlocked and knows its key while locked', async () => {
    const key = new PrivateKeySigner();
    const signer = new PasskeySigner('AQ', await key.getPublicKey());
    const peer = await new PrivateKeySigner().getPublicKey();
    expect(await signer.getPublicKey()).toBe(await key.getPublicKey());
    await expect(signer.nip44.encrypt(peer, 'hi')).rejects.toThrow('denied:passkey-locked');
    await expect(signer.nip04.decrypt(peer, 'x')).rejects.toThrow('denied:passkey-locked');
    signer.hold(key.key);
    expect(await signer.nip44.decrypt(peer, await signer.nip44.encrypt(peer, 'hi'))).toBe('hi');
    expect(await signer.nip04.decrypt(peer, await signer.nip04.encrypt(peer, 'hi'))).toBe('hi');
  });

  it('unlocks a remembered identity through navigator.credentials by default', async () => {
    const identity = PasskeyIdentity.fromJSON({ id: 'p', type: 'passkey', pubkey: 'ab'.repeat(32), signer: { credentialId: 'AQ' } });
    Object.defineProperty(globalThis.navigator, 'credentials', { value: authenticator(async () => null), configurable: true });
    await expect(identity.unlock()).rejects.toThrow('denied:passkey-cancelled');
  });
});

describe('sign-in detection at its edges', () => {
  it('reads the page itself when given nothing', async () => {
    expect(await detectSignIn()).toEqual({ extension: false, metamask: 'missing', onekey: 'missing', okx: 'missing', passkey: 'unsupported' });
  });

  it('gives passkeys the chance when the browser cannot say, slowly or at all', async () => {
    const failing: SignInScope = { PublicKeyCredential: { getClientCapabilities: () => Promise.reject(new Error('no')) } };
    const slow: SignInScope = { PublicKeyCredential: { getClientCapabilities: never } };
    expect((await detectSignIn({ scope: failing })).passkey).toBe('ready');
    expect((await detectSignIn({ scope: slow, waitMs: 10 })).passkey).toBe('ready');
  });

  it('calls MetaMask outdated when it does not answer about Snaps in time', async () => {
    const scope = announcing({ info: { rdns: 'io.metamask.flask' }, provider: { request: never } }) as SignInScope;
    expect((await detectSignIn({ scope, snapId: 'npm:x', waitMs: 10 })).metamask).toBe('outdated');
  });
});
