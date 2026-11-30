import { expect } from 'vitest';
import { After, Given, Then, When } from 'quickpickle';
import type { AccountManager, IAccount } from 'applesauce-accounts';
import { PasswordAccount } from 'applesauce-accounts/accounts';
import { verifyEvent, type EventTemplate, type NostrEvent } from 'applesauce-core/helpers/event';
import { PrivateKeySigner } from 'applesauce-signers';
import { createHmac } from 'node:crypto';
import {
  OkxIdentity,
  OneKeyIdentity,
  PasskeyIdentity,
  SnapIdentity,
  createPasskeyIdentity,
  detectSignIn,
  needsUnlock,
  usePasskeyIdentity,
  type SignInDetection,
  type WalletNostrProvider,
} from '@kernlize/core';
import { attempt, passwordSigner, scratch, type CoreWorld } from './world.js';

/** What a scenario put on the page, so it can be taken off again. */
const PAGE_KEYS = ['nostr', '$onekey', 'okxwallet', 'PublicKeyCredential', 'addEventListener', 'removeEventListener', 'dispatchEvent'] as const;

interface WalletScratch {
  wallet: PrivateKeySigner;
  identity?: IAccount;
  second?: IAccount;
  restored?: IAccount;
  installed: string[];
  detection?: SignInDetection;
  authenticatorSeed: Uint8Array;
}

const walletWorld = new WeakMap<CoreWorld, WalletScratch>();

function wallets(world: CoreWorld): WalletScratch {
  let value = walletWorld.get(world);
  if (!value) {
    value = { wallet: new PrivateKeySigner(), installed: [], authenticatorSeed: new Uint8Array(32).fill(7) };
    walletWorld.set(world, value);
  }
  return value;
}

/** Put something on the page the way a wallet injects itself. */
function inject(key: (typeof PAGE_KEYS)[number], value: unknown): void {
  Reflect.set(globalThis, key, value);
}

function accounts(world: CoreWorld): AccountManager {
  const value = scratch(world).accounts as AccountManager | undefined;
  if (!value) throw new Error('create accounts first');
  return value;
}

function identity(world: CoreWorld): IAccount {
  const value = wallets(world).identity;
  if (!value) throw new Error('connect an identity first');
  return value;
}

function restored(world: CoreWorld): IAccount {
  const value = wallets(world).restored ?? accounts(world).accounts[0];
  if (!value) throw new Error('restore an identity first');
  return value;
}

After(() => {
  for (const key of PAGE_KEYS) Reflect.deleteProperty(globalThis, key);
  Reflect.deleteProperty(globalThis.navigator, 'credentials');
});

/** A wallet's provider over a key the scenario holds. */
function provider(world: CoreWorld, options: { forge?: boolean; badKey?: boolean; nip44?: boolean } = {}): WalletNostrProvider {
  const signer = wallets(world).wallet;
  const base: WalletNostrProvider = {
    getPublicKey: async () => (options.badKey ? 'not-a-key' : signer.getPublicKey()),
    signEvent: async (template: EventTemplate) => {
      const event = await signer.signEvent(template);
      return options.forge ? { ...event, content: `${event.content} (altered)` } : event;
    },
    nip04: signer.nip04,
  };
  return options.nip44 ? { ...base, nip44: signer.nip44 } : base;
}

/** MetaMask over EIP-1193, answering for one Snap that holds the scenario's key. */
function metamask(world: CoreWorld, options: { snaps: boolean; forge?: boolean }): void {
  const target = new EventTarget();
  const signer = wallets(world).wallet;
  const snap = async (method: string, params: Record<string, string> & { event?: EventTemplate }): Promise<unknown> => {
    if (method === 'getPublicKey') return signer.getPublicKey();
    if (method === 'signEvent') {
      const event = await signer.signEvent(params.event as EventTemplate);
      return options.forge ? { ...event, content: 'altered' } : event;
    }
    const [scheme, verb] = method.split('.') as ['nip04' | 'nip44', 'encrypt' | 'decrypt'];
    return verb === 'encrypt' ? signer[scheme].encrypt(params.pubkey!, params.plaintext!) : signer[scheme].decrypt(params.pubkey!, params.ciphertext!);
  };
  const request = async ({ method, params }: { method: string; params?: unknown }): Promise<unknown> => {
    if (method === 'wallet_getSnaps') {
      if (!options.snaps) throw new Error('The method "wallet_getSnaps" does not exist');
      return {};
    }
    if (method === 'wallet_requestSnaps') {
      wallets(world).installed.push(...Object.keys(params as object));
      return {};
    }
    const call = params as { request: { method: string; params?: Record<string, string> } };
    return snap(call.request.method, call.request.params ?? {});
  };
  target.addEventListener('eip6963:requestProvider', () => {
    target.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: { info: { rdns: 'io.metamask' }, provider: { request } } }));
  });
  inject('addEventListener', target.addEventListener.bind(target));
  inject('removeEventListener', target.removeEventListener.bind(target));
  inject('dispatchEvent', target.dispatchEvent.bind(target));
}

/** A passkey authenticator whose secret is an HMAC over the salt, so one passkey always gives one secret. */
function authenticator(world: CoreWorld, mode: 'supports' | 'on-use' | 'without' | 'cancelled'): void {
  const rawId = new Uint8Array([1, 2, 3, 4]).buffer;
  const secret = (salt: BufferSource): ArrayBuffer => new Uint8Array(createHmac('sha256', wallets(world).authenticatorSeed).update(new Uint8Array(salt as ArrayBuffer)).digest()).buffer;
  const saltOf = (options: CredentialCreationOptions | CredentialRequestOptions): BufferSource => {
    const extensions = options.publicKey?.extensions as { prf: { eval: { first: BufferSource } } } | undefined;
    if (!extensions) throw new Error('the shell asked for no passkey secret');
    return extensions.prf.eval.first;
  };
  const credentials = {
    create: async (options: CredentialCreationOptions) => {
      const prf = mode === 'supports' ? { enabled: true, results: { first: secret(saltOf(options)) } } : { enabled: mode === 'on-use' };
      return { rawId, getClientExtensionResults: () => ({ prf }) };
    },
    get: async (options: CredentialRequestOptions) => {
      if (mode === 'cancelled') throw new DOMException('The operation either timed out or was not allowed.', 'NotAllowedError');
      return { rawId, getClientExtensionResults: () => ({ prf: { results: { first: secret(saltOf(options)) } } }) };
    },
  };
  Object.defineProperty(globalThis.navigator, 'credentials', { value: credentials, configurable: true });
}

Given('a page with no wallets', () => {});

Given('a page with a signing extension', (world: CoreWorld) => {
  inject('nostr', provider(world));
});

Given('a page with a OneKey wallet', (world: CoreWorld) => {
  const onekey = provider(world);
  inject('$onekey', { nostr: onekey });
  inject('nostr', onekey);
});

Given('a page with a OneKey wallet and a signing extension', (world: CoreWorld) => {
  inject('$onekey', { nostr: provider(world) });
  inject('nostr', provider(world));
});

Given('a page with a OneKey wallet that forges signatures', (world: CoreWorld) => {
  inject('$onekey', { nostr: provider(world, { forge: true }) });
});

Given('a page with a OneKey wallet that returns a malformed key', (world: CoreWorld) => {
  inject('$onekey', { nostr: provider(world, { badKey: true }) });
});

Given('a page with an OKX wallet', (world: CoreWorld) => {
  inject('okxwallet', { nostr: provider(world, { nip44: true }) });
});

Given('a page with an OKX wallet without event signing', (world: CoreWorld) => {
  inject('okxwallet', { nostr: { getPublicKey: provider(world).getPublicKey } });
});

Given('a page with MetaMask and the identity Snap {string}', (world: CoreWorld, _snapId: string) => {
  metamask(world, { snaps: true });
});

Given('a page with MetaMask and an identity Snap that forges signatures', (world: CoreWorld) => {
  metamask(world, { snaps: true, forge: true });
});

Given('a page with MetaMask with Snaps', (world: CoreWorld) => {
  metamask(world, { snaps: true });
});

Given('a page with MetaMask without Snaps', (world: CoreWorld) => {
  metamask(world, { snaps: false });
});

Given('a page with passkey secrets', () => {
  inject('PublicKeyCredential', { getClientCapabilities: async () => ({ 'extension:prf': true }) });
});

Given('a page with passkeys of unknown ability', () => {
  inject('PublicKeyCredential', {});
});

Given('a page with passkeys without secrets', () => {
  inject('PublicKeyCredential', { getClientCapabilities: async () => ({ 'extension:prf': false }) });
});

When('the shell connects the OneKey identity', async (world: CoreWorld) => {
  wallets(world).identity = await OneKeyIdentity.connect();
});

When('the shell tries to connect the OneKey identity', async (world: CoreWorld) => {
  await attempt(world, async () => {
    wallets(world).identity = await OneKeyIdentity.connect();
  });
});

When('the shell connects the OKX identity', async (world: CoreWorld) => {
  wallets(world).identity = await OkxIdentity.connect();
});

When('the shell connects the OneKey identity and adds it', async (world: CoreWorld) => {
  accounts(world).addAccount(await OneKeyIdentity.connect());
});

When('the shell connects the OKX identity from an OKX wallet and adds it', async (world: CoreWorld) => {
  inject('okxwallet', { nostr: provider(world, { nip44: true }) });
  accounts(world).addAccount(await OkxIdentity.connect());
});

When('the shell connects the Snap identity', async (world: CoreWorld) => {
  wallets(world).identity = await SnapIdentity.connect('npm:@example/identity-snap');
});

When('the shell connects the Snap identity and adds it', async (world: CoreWorld) => {
  accounts(world).addAccount(await SnapIdentity.connect('npm:@example/identity-snap'));
});

When('the shell tries to connect the Snap identity {string}', async (world: CoreWorld, snapId: string) => {
  await attempt(world, () => SnapIdentity.connect(snapId, async () => undefined));
});

Then('MetaMask was asked to install {string}', (world: CoreWorld, snapId: string) => {
  expect(wallets(world).installed).toEqual([snapId]);
});

Then("the identity's public key is the wallet's", async (world: CoreWorld) => {
  expect(await identity(world).getPublicKey()).toBe(await wallets(world).wallet.getPublicKey());
});

Then('the identity signs a kind 1 event the wallet signed', async (world: CoreWorld) => {
  const event = await identity(world).signEvent({ kind: 1, content: 'hello', tags: [], created_at: 1 });
  expect(verifyEvent(event)).toBe(true);
  expect(event.pubkey).toBe(await wallets(world).wallet.getPublicKey());
});

Then('the identity offers nip04 and no nip44', (world: CoreWorld) => {
  expect(identity(world).signer.nip04).toBeDefined();
  expect(identity(world).signer.nip44).toBeUndefined();
});

Then('the Snap identity encrypts and decrypts with nip44 and nip04', async (world: CoreWorld) => {
  const peer = await new PrivateKeySigner().getPublicKey();
  for (const scheme of ['nip44', 'nip04'] as const) {
    const cipher = identity(world).signer[scheme]!;
    expect(await cipher.decrypt(peer, await cipher.encrypt(peer, 'secret'))).toBe('secret');
  }
});

Then('signing a kind 1 event fails with {string}', async (world: CoreWorld, reason: string) => {
  await expect(identity(world).signEvent({ kind: 1, content: 'hello', tags: [], created_at: 1 })).rejects.toThrow(reason);
});

Then('storage key {string} holds a {string} identity', (world: CoreWorld, key: string, type: string) => {
  const stored = JSON.parse(scratch(world).storage.getItem(key) ?? '[]') as Array<{ type: string }>;
  expect(stored.filter((entry) => entry.type === type)).toHaveLength(1);
});

Then('no stored account carries key material', (world: CoreWorld) => {
  const text = scratch(world).storage.getItem('kernl:accounts:v1') ?? '';
  const stored = JSON.parse(text) as Array<{ signer?: Record<string, unknown> }>;
  for (const entry of stored) expect(Object.keys(entry.signer ?? {}).every((field) => field === 'snapId' || field === 'credentialId')).toBe(true);
  expect(text).not.toMatch(/nsec|ncryptsec|"key"/);
});

Then('there are {int} remembered identities', (world: CoreWorld, count: number) => {
  expect(accounts(world).accounts).toHaveLength(count);
});

Then('the restored Snap identity signs through {string}', async (world: CoreWorld, snapId: string) => {
  const restoredSnap = restored(world) as SnapIdentity;
  expect(restoredSnap.signer.snapId).toBe(snapId);
  const event = await restoredSnap.signEvent({ kind: 1, content: 'back', tags: [], created_at: 2 });
  expect(event.pubkey).toBe(await wallets(world).wallet.getPublicKey());
});

Given('an authenticator that supports passkey secrets', (world: CoreWorld) => authenticator(world, 'supports'));
Given('an authenticator that returns passkey secrets only on use', (world: CoreWorld) => authenticator(world, 'on-use'));
Given('an authenticator without passkey secrets', (world: CoreWorld) => authenticator(world, 'without'));
Given('an authenticator whose prompt is cancelled', (world: CoreWorld) => authenticator(world, 'cancelled'));

When("the authenticator's secret changes", (world: CoreWorld) => {
  wallets(world).authenticatorSeed = new Uint8Array(32).fill(9);
});

When('the shell makes a new passkey identity named {string}', async (world: CoreWorld, name: string) => {
  wallets(world).identity = await createPasskeyIdentity(name);
});

When('the shell tries to make a new passkey identity named {string}', async (world: CoreWorld, name: string) => {
  await attempt(world, () => createPasskeyIdentity(name));
});

When('the shell makes a new passkey identity named {string} and adds it', async (world: CoreWorld, name: string) => {
  accounts(world).addAccount(await createPasskeyIdentity(name));
});

When('the shell uses the existing passkey', async (world: CoreWorld) => {
  wallets(world).second = await usePasskeyIdentity();
});

When('the shell tries to use the existing passkey', async (world: CoreWorld) => {
  await attempt(world, () => usePasskeyIdentity());
});

Then('the identity signs a kind 1 event for its public key', async (world: CoreWorld) => {
  const event: NostrEvent = await identity(world).signEvent({ kind: 1, content: 'hello', tags: [], created_at: 1 });
  expect(verifyEvent(event)).toBe(true);
  expect(event.pubkey).toBe(identity(world).pubkey);
});

Then('the second identity has the same public key', (world: CoreWorld) => {
  expect(wallets(world).second?.pubkey).toBe(identity(world).pubkey);
});

Then('the restored passkey identity needs unlocking', (world: CoreWorld) => {
  expect(restored(world)).toBeInstanceOf(PasskeyIdentity);
  expect(needsUnlock(restored(world))).toBe(true);
});

Then('the restored passkey identity no longer needs unlocking', (world: CoreWorld) => {
  expect(needsUnlock(restored(world))).toBe(false);
});

Then('signing with the restored identity fails with {string}', async (world: CoreWorld, reason: string) => {
  await expect(restored(world).signEvent({ kind: 1, content: 'hello', tags: [], created_at: 1 })).rejects.toThrow(reason);
});

When('the restored passkey identity is unlocked', async (world: CoreWorld) => {
  await attempt(world, () => (restored(world) as PasskeyIdentity).unlock());
});

Then('the restored identity signs a kind 1 event for its public key', async (world: CoreWorld) => {
  const event = await restored(world).signEvent({ kind: 1, content: 'hello', tags: [], created_at: 1 });
  expect(event.pubkey).toBe(restored(world).pubkey);
});

Then('the active identity does not need unlocking', (world: CoreWorld) => {
  expect(needsUnlock(accounts(world).active!)).toBe(false);
});

When('the shell adds a locked password identity and makes it active', async (world: CoreWorld) => {
  const locked = PasswordAccount.fromNcryptsec(await passwordSigner.getPublicKey(), passwordSigner.ncryptsec!);
  accounts(world).addAccount(locked);
  accounts(world).setActive(locked);
});

Then('the active identity needs unlocking', (world: CoreWorld) => {
  expect(needsUnlock(accounts(world).active!)).toBe(true);
});

When('the shell looks for ways to sign in with the Snap {string}', async (world: CoreWorld, snapId: string) => {
  wallets(world).detection = await detectSignIn(snapId ? { snapId, waitMs: 50 } : { waitMs: 50 });
});

Then('the extension is {word}', (world: CoreWorld, presence: string) => {
  expect(wallets(world).detection?.extension).toBe(presence === 'present');
});

Then('MetaMask is {string}, OneKey is {string}, OKX is {string} and passkeys are {string}', (world: CoreWorld, metamask: string, onekey: string, okx: string, passkey: string) => {
  expect(wallets(world).detection).toEqual({ extension: wallets(world).detection?.extension, metamask, onekey, okx, passkey });
});
