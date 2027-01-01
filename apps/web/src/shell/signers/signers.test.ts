import { afterEach, describe, expect, it, vi } from 'vitest';
import { ExtensionAccount, PasswordAccount, ReadonlyAccount } from 'applesauce-accounts/accounts';
import { NostrConnectSigner } from 'applesauce-signers';
import { firstValueFrom, isObservable } from 'rxjs';
import type { ShellKernl } from '../contract';
import { loadSigner } from './index';
import { kernlSigner } from './kernl';
import { OFFLINE_PAIRING, OFFLINE_POOL, PAIRING_RELAYS, PREVIEW_OFFLINE, explainSignIn, pairingRelays, throwawayName } from './shared';
import { act, connectWith, kernlDetection, kernlPlan, rowsOf, sigportPlan, sigportSigner } from './sigport';

const PUBKEY = 'ab'.repeat(32);
const relays = (outbox: string[], discovery: string[]) => ({ get: () => ({ outbox, discovery }) });
const shell = (extra: Record<string, unknown> = {}) => ({ relays: relays([], ['wss://discovery.test']), people: { locate: vi.fn(async () => PUBKEY) }, ...extra }) as unknown as ShellKernl;
const SIGNERS = [kernlSigner, sigportSigner] as const;

// MetaMask announces itself on the page, and its discovery stops listening after the test is over; Node's page cannot stop listening.
(globalThis as { removeEventListener?: unknown }).removeEventListener ??= () => undefined;

/** A signing extension (NIP-07) at `window.nostr`, which both signers' one-click rows reach. */
const extension = { getPublicKey: async () => PUBKEY, signEvent: async (event: object) => event };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('choosing the signer', () => {
  it('loads each signer as its own module', async () => {
    expect((await loadSigner(new URLSearchParams())).id).toBe('kernl');
    expect((await loadSigner(new URLSearchParams('signer=sigport'))).id).toBe('sigport');
    expect((await loadSigner(new URLSearchParams('signer=sigport-panel'))).id).toBe('sigport-panel');
  });
});

describe('what both signers share', () => {
  it('pairs on relays that carry NIP-46 whatever the shell tiers hold, and names a throwaway by mode', () => {
    expect(pairingRelays()).toEqual([...PAIRING_RELAYS]);
    expect(pairingRelays()).not.toContain('wss://purplepag.es');
    expect(throwawayName({ kernl: shell(), mode: 'preview' })).toBe('Preview identity');
    expect(throwawayName({ kernl: shell(), mode: 'live' })).toBe('Just looking');
  });

  it("says what went wrong in the shell's words, never as a code", () => {
    expect(explainSignIn(new Error('invalid:pairing-code'), 'live')).toMatch(/^That is not a pairing code/);
    expect(explainSignIn('invalid:wallet-signature', 'live')).toBe('The wallet answered with something that does not check out.');
    expect(explainSignIn(new Error('relay timeout'), 'preview')).toBe(PREVIEW_OFFLINE);
    expect(explainSignIn(new Error('relay timeout'), 'live')).toBe('The signer did not answer. Check that it is open, then try again.');
    expect(explainSignIn(new Error('invalid:password-short'), 'live')).toBe('That did not work. Check what you entered and try again.');
    expect(explainSignIn(new Error('NIP-46 said no'), 'live')).toBe('That did not work. Check what you entered and try again.');
    expect(explainSignIn(new Error('Use at least 12 characters.'), 'live')).toBe('Use at least 12 characters.');
  });

  it('reaches no relay in the preview', async () => {
    expect(isObservable(OFFLINE_PAIRING.subscriptionMethod())).toBe(true);
    expect(OFFLINE_POOL.subscription).toBe(OFFLINE_PAIRING.subscriptionMethod);
    await expect(OFFLINE_PAIRING.publishMethod()).resolves.toBeUndefined();
  });
});

describe.each(SIGNERS)('the $id signer', (signer) => {
  const open = (mode: 'live' | 'preview' = 'live', kernl = shell()) => signer.open({ kernl, mode });

  it('signs in with a browser extension and a throwaway in one click', async () => {
    vi.stubGlobal('nostr', extension);
    vi.stubGlobal('window', { nostr: extension });
    expect(await open().connect('extension')).toMatchObject({ type: 'extension', pubkey: PUBKEY });
    expect((await open('preview').connect('look')).metadata).toEqual({ name: 'Preview identity' });
  });

  it('signs in with a wallet through its own provider', async () => {
    vi.stubGlobal('$onekey', { nostr: extension });
    vi.stubGlobal('okxwallet', { nostr: extension });
    expect(await open().connect('onekey')).toMatchObject({ type: 'onekey', pubkey: PUBKEY });
    expect(await open().connect('okx')).toMatchObject({ type: 'okx', pubkey: PUBKEY });
  });

  it('plans the list from the page, with the remote signer first, and asks the device for a passkey', async () => {
    vi.stubGlobal('navigator', { credentials: { create: async () => null, get: async () => null } });
    expect((await open().plan()).shown[0]).toMatchObject({ method: 'remote', emphasis: 'top' });
    await expect(open().createPasskey('alice')).rejects.toThrow('denied:passkey-cancelled');
    await expect(open().usePasskey()).rejects.toThrow('denied:passkey-cancelled');
  });

  it('refuses MetaMask while no build names its Snap', async () => {
    await expect(open().connect('metamask')).rejects.toThrow();
  });

  it('finds a read-only identity through the shell', async () => {
    const kernl = shell();
    expect(await open('live', kernl).readonly('npub1example')).toBeInstanceOf(ReadonlyAccount);
    expect(kernl.people.locate).toHaveBeenCalledWith('npub1example');
  });

  it('connects with a pairing code from the signer app', async () => {
    const remote = { getPublicKey: async () => PUBKEY };
    vi.spyOn(NostrConnectSigner, 'fromBunkerURI').mockResolvedValue(remote as never);
    expect(await open().connectRemote('bunker://abc?relay=wss://r.test')).toMatchObject({ type: 'nostr-connect', pubkey: PUBKEY });
  });

  it('shows a pairing code, signs in when the signer answers, and stops quietly when asked', async () => {
    vi.stubGlobal('location', { origin: 'https://kernl.test' });
    vi.spyOn(NostrConnectSigner.prototype, 'getPublicKey').mockResolvedValue(PUBKEY);
    const wait = vi.spyOn(NostrConnectSigner.prototype, 'waitForSigner').mockResolvedValue(undefined);
    const shown: string[] = [];
    const account = await open('preview').pairRemote((code) => shown.push(code), new AbortController().signal);
    expect(account).toMatchObject({ type: 'nostr-connect', pubkey: PUBKEY });
    expect(shown[0]).toMatch(/^nostrconnect:\/\//);
    expect(new URL(shown[0]!).searchParams.getAll('relay')).toEqual([...PAIRING_RELAYS]);

    // The live shell lends its pool to every remote signer at boot.
    Object.assign(NostrConnectSigner, { subscriptionMethod: OFFLINE_PAIRING.subscriptionMethod, publishMethod: OFFLINE_PAIRING.publishMethod });
    try {
      await expect(open('live').pairRemote(() => undefined, new AbortController().signal)).resolves.toMatchObject({ pubkey: PUBKEY });
    } finally {
      Object.assign(NostrConnectSigner, { subscriptionMethod: undefined, publishMethod: undefined });
    }

    const stopped = new AbortController();
    wait.mockImplementation(async () => (stopped.abort(), Promise.reject(new Error('aborted'))));
    await expect(open('preview').pairRemote(() => undefined, stopped.signal)).resolves.toBeUndefined();

    wait.mockRejectedValue(new Error('relay down'));
    await expect(open('preview').pairRemote(() => undefined, new AbortController().signal)).rejects.toThrow('relay down');
  });

  it('asks nothing of an identity that can sign as it is', async () => {
    const account = ExtensionAccount.fromJSON({ id: 'x', type: 'extension', pubkey: PUBKEY, signer: undefined } as never);
    expect(signer.unlockOf(account)).toBeUndefined();
    await expect(open().unlock(account)).resolves.toBeUndefined();
  });

  it('asks a locked local identity for its password', async () => {
    const made = await open().createLocal('correct horse battery', 'correct horse battery');
    const locked = PasswordAccount.fromJSON(made.toJSON() as never);
    expect(signer.unlockOf(locked)).toBe('password');
    await expect(open().unlock(locked)).rejects.toThrow();
    await open().unlock(locked, 'correct horse battery');
    expect(signer.unlockOf(locked)).toBeUndefined();
  });
});

describe('the sigport signer', () => {
  it('makes a pairing code reach nothing in the preview', async () => {
    const code: string[] = [];
    const stopped = new AbortController();
    const waiting = sigportSigner.open({ kernl: shell(), mode: 'preview' }).pairRemote((shown) => (code.push(shown), stopped.abort()), stopped.signal);
    await expect(waiting).resolves.toBeUndefined();
    expect(code).toHaveLength(1);
  });

  it('runs a view action and refuses one it does not have or that makes nothing', async () => {
    const adapter = { id: 'x', kind: 'look', label: 'X', note: '', view: { title: 'X', actions: [{ id: 'nothing', label: 'Nothing', run: async () => undefined }] } } as const;
    await expect(act(adapter, 'missing')).rejects.toThrow('unavailable:x-missing');
    await expect(act(adapter, 'nothing')).rejects.toThrow('unavailable:x-nothing');
    await expect(act({ ...adapter, view: undefined } as never, 'nothing')).rejects.toThrow('unavailable:x-nothing');
  });

  it('refuses a one-click sign-in an adapter does not offer', async () => {
    await expect(connectWith('local')).rejects.toThrow('unavailable:local');
  });

  it('leaves out a row its list has no place for, and keeps only the state and link a row has', () => {
    const link = { kind: 'info', href: 'https://example.org' } as const;
    expect(rowsOf([{ id: 'elsewhere', kind: 'look', emphasis: 'quiet', usable: true }, { id: 'local', kind: 'create', emphasis: 'likely', usable: true }, { id: 'passkey', kind: 'passkey', emphasis: 'quiet', usable: false, state: 'unsupported', link }])).toEqual([
      { method: 'create', emphasis: 'likely', usable: true },
      { method: 'passkey', emphasis: 'quiet', usable: false, state: 'unsupported', link },
    ]);
  });

  it("reads what sigport's adapters found in kernl's terms", () => {
    expect(
      kernlDetection([
        { id: 'extension', kind: 'extension', availability: 'ready' },
        { id: 'metamask', kind: 'wallet', availability: 'outdated' },
        { id: 'onekey', kind: 'wallet', availability: 'possible' },
        { id: 'okx', kind: 'wallet', availability: 'unsupported' },
        { id: 'passkey', kind: 'passkey', availability: 'ready' },
      ]),
    ).toEqual({ extension: true, metamask: 'outdated', onekey: 'missing', okx: 'unsupported', passkey: 'ready' });
    expect(kernlDetection([{ id: 'extension', kind: 'extension', availability: 'missing' }])).toEqual({ extension: false, metamask: 'missing', onekey: 'missing', okx: 'missing', passkey: 'unsupported' });
  });

  it("draws kernl's list in kernl's order as rows of sigport's panel", () => {
    const found = [
      { id: 'extension', kind: 'extension', availability: 'missing' },
      { id: 'metamask', kind: 'wallet', availability: 'unsupported' },
      { id: 'onekey', kind: 'wallet', availability: 'ready' },
      { id: 'okx', kind: 'wallet', availability: 'missing' },
      { id: 'passkey', kind: 'passkey', availability: 'ready' },
      { id: 'remote', kind: 'remote', availability: 'ready' },
      { id: 'local', kind: 'create', availability: 'ready' },
      { id: 'readonly', kind: 'readonly', availability: 'ready' },
      { id: 'guest', kind: 'look', availability: 'ready' },
    ] as const;
    const plan = kernlPlan(found);
    expect(plan.shown).toEqual([
      { id: 'remote', kind: 'remote', emphasis: 'top', usable: true },
      { id: 'extension', kind: 'extension', emphasis: 'quiet', usable: false, state: 'missing', link: { kind: 'info', href: 'https://github.com/nostr-protocol/nips/blob/master/07.md' } },
      { id: 'onekey', kind: 'wallet', emphasis: 'likely', usable: true },
      { id: 'passkey', kind: 'passkey', emphasis: 'likely', usable: true },
      { id: 'local', kind: 'create', emphasis: 'likely', usable: true },
      { id: 'guest', kind: 'look', emphasis: 'likely', usable: true },
      { id: 'readonly', kind: 'readonly', emphasis: 'quiet', usable: true },
    ]);
    expect(plan.others).toEqual([
      { id: 'metamask', kind: 'wallet', emphasis: 'quiet', usable: false, state: 'unsupported', link: { kind: 'info', href: 'https://docs.metamask.io/snaps/' } },
      { id: 'okx', kind: 'wallet', emphasis: 'quiet', usable: false, state: 'missing', link: { kind: 'download', href: 'https://web3.okx.com/download' } },
    ]);
    // A signer the page was not asked about has no row to draw.
    expect(kernlPlan([])).toEqual({ shown: [], others: [] });
  });

  it('counts a way in whose detection throws as unsupported', async () => {
    const scope = { get PublicKeyCredential(): never { throw new Error('blocked'); } };
    const plan = await sigportPlan(scope as never);
    expect(plan.others).toContainEqual(expect.objectContaining({ method: 'passkey', state: 'unsupported' }));
  });

  it('tells a signer app where kernl runs, when the page has an address', async () => {
    vi.stubGlobal('location', { origin: 'https://kernl.test' });
    vi.spyOn(NostrConnectSigner.prototype, 'waitForSigner').mockRejectedValue(new Error('down'));
    let code = '';
    await expect(sigportSigner.open({ kernl: shell(), mode: 'preview' }).pairRemote((shown) => (code = shown), new AbortController().signal)).rejects.toThrow('down');
    expect(decodeURIComponent(code)).toContain('https://kernl.test');
  });

  it('keeps identities where kernl keeps them', () => {
    const entries = new Map<string, string>();
    const accounts = sigportSigner.accounts!({ getItem: (key) => entries.get(key) ?? null, setItem: (key, value) => void entries.set(key, value), removeItem: (key) => void entries.delete(key) }, 'live');
    accounts.addAccount(ReadonlyAccount.fromPubkey(PUBKEY));
    expect(JSON.parse(entries.get('kernl:accounts:v1') ?? '[]')).toEqual([expect.objectContaining({ type: 'readonly', pubkey: PUBKEY })]);
  });
});

it('the offline subscription never emits', async () => {
  const race = await Promise.race([firstValueFrom(OFFLINE_PAIRING.subscriptionMethod()).then(() => 'emitted'), new Promise((done) => setTimeout(() => done('silent'), 20))]);
  expect(race).toBe('silent');
});
