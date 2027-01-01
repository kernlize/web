import { createHmac, randomBytes } from 'node:crypto';
import { expect, vi } from 'vitest';
import { After, Given, Then, When } from 'quickpickle';
import type { AccountManager, IAccount } from 'applesauce-accounts';
import { createKernlAccounts, detectSignIn, type SignInScope } from '@kernlize/core';
import { planSignIn } from '@kernlize/ui-model';
import { checkedWalletEvent, type PageScope } from '@sigport/core';
import type { ShellKernl, StorageLike } from '../../src/shell/contract.ts';
import { signerIdFor, type SignerId, type SignerModule, type SignerSession } from '../../src/shell/signers/index.ts';
import { kernlSigner } from '../../src/shell/signers/kernl.ts';
import { sigportPlan, sigportSigner } from '../../src/shell/signers/sigport.ts';
import { sigportPanelSigner } from '../../src/shell/signers/sigport-panel.ts';

interface SignerWorld {
  signerScope?: Record<string, unknown>;
  signerStorage?: StorageLike & { readonly entries: Map<string, string> };
  signerAccounts?: AccountManager;
  signerMade?: IAccount;
  signerPairing?: string;
}

const SIGNERS: Readonly<Record<SignerId, SignerModule>> = { kernl: kernlSigner, sigport: sigportSigner, 'sigport-panel': sigportPanelSigner };

/** Neither session reads the shell for the work these scenarios do: no relays, no people. */
const session = (id: string): SignerSession => SIGNERS[id as SignerId].open({ kernl: {} as ShellKernl, mode: 'live' });

function memoryStorage(): StorageLike & { readonly entries: Map<string, string> } {
  const entries = new Map<string, string>();
  return { entries, getItem: (key) => entries.get(key) ?? null, setItem: (key, value) => void entries.set(key, value), removeItem: (key) => void entries.delete(key) };
}

/** The account manager a shell restarted with this signer has: the signer's own, else the kernel's. */
const restart = (id: string, storage: StorageLike): AccountManager => SIGNERS[id as SignerId].accounts?.(storage, 'live') ?? createKernlAccounts(storage);

/** A signing extension (NIP-07), as an extension injects one. */
const signingProvider = (): Record<string, unknown> => ({ getPublicKey: async () => 'ab'.repeat(32), signEvent: async () => ({}) });

/** MetaMask announcing itself (EIP-6963) on a page that can carry events. */
function withMetaMask(scope: Record<string, unknown>): Record<string, unknown> {
  const page = new EventTarget();
  const provider = { request: async ({ method }: { method: string }) => (method === 'wallet_getSnaps' ? {} : null) };
  page.addEventListener('eip6963:requestProvider', () => {
    page.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: { info: { rdns: 'io.metamask', name: 'MetaMask', uuid: 'test', icon: '' }, provider } }));
  });
  return Object.assign(scope, { addEventListener: page.addEventListener.bind(page), removeEventListener: page.removeEventListener.bind(page), dispatchEvent: page.dispatchEvent.bind(page) });
}

const BROWSERS: Readonly<Record<string, () => Record<string, unknown>>> = {
  nothing: () => ({ PublicKeyCredential: {} }),
  'no passkeys': () => ({}),
  'a signing extension': () => ({ PublicKeyCredential: {}, nostr: signingProvider() }),
  'a signing extension and OneKey': () => ({ PublicKeyCredential: {}, nostr: signingProvider(), $onekey: { nostr: signingProvider() } }),
  // OneKey puts one provider both under its own name and where a signing extension goes.
  OneKey: () => {
    const provider = signingProvider();
    return { PublicKeyCredential: {}, nostr: provider, $onekey: { nostr: provider } };
  },
  'OneKey and OKX Wallet': () => ({ PublicKeyCredential: {}, $onekey: { nostr: signingProvider() }, okxwallet: { nostr: signingProvider() } }),
  'OKX Wallet that cannot sign': () => ({ PublicKeyCredential: {}, okxwallet: { nostr: {} } }),
  MetaMask: () => withMetaMask({ PublicKeyCredential: {} }),
};

Then('the page {string} in a build that names {string} signs in through {string}', (_world: SignerWorld, page: string, build: string, signer: string) => {
  expect(signerIdFor(new URLSearchParams(page), build || undefined)).toBe(signer);
});

Given('a browser for signing in with {}', (world: SignerWorld, what: string) => {
  const browser = BROWSERS[what];
  if (!browser) throw new Error(`no browser "${what}"`);
  world.signerScope = browser();
});

/** kernl's session plans exactly so, over the page it runs in. */
const kernlPlan = async (scope: Record<string, unknown>) => planSignIn(await detectSignIn({ scope: scope as SignInScope }));

Then('the {string} and {string} signers list the same ways to sign in', async (world: SignerWorld) => {
  const scope = world.signerScope ?? {};
  expect(await sigportPlan(scope as PageScope)).toEqual(await kernlPlan(scope));
});

Then('the first way to sign in is {string}', async (world: SignerWorld, method: string) => {
  const plan = await sigportPlan((world.signerScope ?? {}) as PageScope);
  expect(plan.shown[0]?.method).toBe(method);
});

async function signs(account: IAccount): Promise<void> {
  const signed = await account.signEvent({ kind: 1, content: 'hello', tags: [], created_at: 1_700_000_000 });
  expect(signed.pubkey).toBe(account.pubkey);
  // Throws unless the id and the signature check out.
  expect(checkedWalletEvent(signed).sig).toBe(signed.sig);
}

Given('a local identity made with {string} through the {string} signer', async (world: SignerWorld, password: string, from: string) => {
  const storage = memoryStorage();
  world.signerStorage = storage;
  const accounts = restart(from, storage);
  const account = await session(from).createLocal(password, password);
  accounts.addAccount(account);
  accounts.setActive(account);
  world.signerMade = account;
});

When('the shell restarts with the {string} signer', (world: SignerWorld, to: string) => {
  if (!world.signerStorage) throw new Error('make an identity first');
  world.signerAccounts = restart(to, world.signerStorage);
});

Then('the identity is remembered as a local identity that asks for its password', (world: SignerWorld) => {
  const account = world.signerAccounts?.active;
  expect(account).toMatchObject({ type: 'ncryptsec', pubkey: world.signerMade?.pubkey });
  expect(kernlSigner.unlockOf(account!) ?? sigportSigner.unlockOf(account!)).toBe('password');
});

Then('unlocking it through the {string} signer with {string} lets it sign', async (world: SignerWorld, to: string, password: string) => {
  const account = world.signerAccounts!.active!;
  expect(SIGNERS[to as SignerId].unlockOf(account)).toBe('password');
  await session(to).unlock(account, password);
  expect(SIGNERS[to as SignerId].unlockOf(account)).toBeUndefined();
  await signs(account);
});

Given('a {string} identity kept by the {string} signer', (world: SignerWorld, type: string, from: string) => {
  const storage = memoryStorage();
  const saved = { id: 'kept', type, pubkey: 'cd'.repeat(32), signer: type === 'metamask-snap' ? { snapId: 'npm:@example/identity-snap' } : undefined, metadata: { name: 'Wallet' } };
  storage.setItem('kernl:accounts:v1', JSON.stringify([saved]));
  // Read back and written again by the signer that keeps it, so what is stored is that signer's own form.
  const accounts = restart(from, storage);
  const kept = accounts.getAccount('kept');
  if (!kept) throw new Error(`the ${from} signer could not read a ${type} identity`);
  accounts.removeAccount(kept);
  accounts.addAccount(kept);
  world.signerStorage = storage;
  world.signerMade = kept;
});

Then('the {string} identity is remembered as it was kept', (world: SignerWorld, type: string) => {
  const account = world.signerAccounts?.getAccount('kept');
  expect(account).toMatchObject({ type, pubkey: world.signerMade?.pubkey, metadata: { name: 'Wallet' } });
  expect(account?.toJSON()).toEqual(world.signerMade?.toJSON());
});

const bytes = (value: unknown): Buffer => Buffer.from(ArrayBuffer.isView(value) ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength) : new Uint8Array(value as ArrayBuffer));
const base64url = (value: Buffer): string => value.toString('base64url');

/**
 * A platform authenticator with the PRF extension: each passkey has its own secret, and what it
 * gives back is that secret mixed with whatever the site asks it to mix in. Two signers give the
 * same key only if they ask the same way and derive the same way.
 */
function authenticator() {
  const secrets = new Map<string, Buffer>();
  const answer = (id: Buffer, salt: unknown) => ({
    type: 'public-key',
    rawId: new Uint8Array(id).buffer,
    getClientExtensionResults: () => ({ prf: { enabled: true, results: { first: new Uint8Array(createHmac('sha256', secrets.get(base64url(id))!).update(bytes(salt)).digest()).buffer } } }),
  });
  return {
    async create({ publicKey }: { publicKey: { extensions: { prf: { eval: { first: unknown } } } } }) {
      const id = randomBytes(16);
      secrets.set(base64url(id), randomBytes(32));
      return answer(id, publicKey.extensions.prf.eval.first);
    },
    async get({ publicKey }: { publicKey: { allowCredentials?: Array<{ id: unknown }>; extensions: { prf: { eval: { first: unknown } } } } }) {
      const asked = publicKey.allowCredentials?.[0]?.id;
      const id = asked ? bytes(asked) : Buffer.from([...secrets.keys()][0]!, 'base64url');
      return answer(id, publicKey.extensions.prf.eval.first);
    },
  };
}

Given('an authenticator that gives passkey secrets', (world: SignerWorld) => {
  vi.stubGlobal('navigator', { credentials: authenticator() });
  world.signerStorage = memoryStorage();
});

When('a passkey named {string} is made through the {string} signer', async (world: SignerWorld, name: string, from: string) => {
  const accounts = restart(from, world.signerStorage!);
  const account = await session(from).createPasskey(name);
  accounts.addAccount(account);
  accounts.setActive(account);
  world.signerMade = account;
});

Then('using that passkey through the {string} signer gives the same identity', async (world: SignerWorld, other: string) => {
  const account = await session(other).usePasskey();
  expect(account).toMatchObject({ type: 'passkey', pubkey: world.signerMade?.pubkey });
  await signs(account);
});

Then('a shell restarted with the {string} signer unlocks it with a prompt and signs as that identity', async (world: SignerWorld, to: string) => {
  const account = restart(to, world.signerStorage!).active!;
  expect(account.pubkey).toBe(world.signerMade?.pubkey);
  expect(SIGNERS[to as SignerId].unlockOf(account)).toBe('prompt');
  await session(to).unlock(account);
  await signs(account);
});

const REFUSALS: Readonly<Record<string, (session: SignerSession) => Promise<unknown>>> = {
  'a password of 11 characters': (session) => session.createLocal('a'.repeat(11), 'a'.repeat(11)),
  'two passwords that differ': (session) => session.createLocal('correct horse battery', 'correct horse battered'),
  'a pairing code without its scheme': (session) => session.connectRemote('abcdef?relay=wss://relay.example'),
};

When('the {string} signer shows a pairing code', async (world: SignerWorld, from: string) => {
  // The pairing code needs an origin only to name itself; the traffic stays in the preview.
  vi.stubGlobal('location', { origin: '' });
  const controller = new AbortController();
  let code = '';
  // The preview needs no network: its pairing signer listens on nothing, and aborting ends the wait.
  const waiting = SIGNERS[from as SignerId].open({ kernl: {} as ShellKernl, mode: 'preview' }).pairRemote((shown) => {
    code = shown;
    queueMicrotask(() => controller.abort());
  }, controller.signal);
  await waiting;
  world.signerPairing = code;
});

Then('the pairing code names the relays {string}', (world: SignerWorld, expected: string) => {
  expect(new URL(world.signerPairing ?? '').searchParams.getAll('relay')).toEqual(expected.split(','));
});

Then('the {string} and {string} signers both refuse {} as {string}', async (_world: SignerWorld, first: string, second: string, input: string, reason: string) => {
  const refuse = REFUSALS[input];
  if (!refuse) throw new Error(`no input "${input}"`);
  await expect(refuse(session(first))).rejects.toThrow(reason);
  await expect(refuse(session(second))).rejects.toThrow(reason);
});

After(() => {
  vi.unstubAllGlobals();
});
