import { afterEach, describe, expect, it, vi } from 'vitest';
import type { IAccount } from 'applesauce-accounts';
import type { Adapter, View } from '@sigport/core';
import type { ShellKernl, StorageLike } from '../contract';
import { PAIRING_RELAYS, PREVIEW_OFFLINE, PREVIEW_WAITING, SIGN_IN_REASONS } from './shared';
import { APP } from './sigport';
import { KERNL_PARTS, KERNL_STRINGS, KERNL_VIEWS } from './sigport-skin';

// The element registers itself in a browser; here the panel is a plain object the test can read.
vi.mock('@sigport/elements/define', () => ({}));

const PUBKEY = 'ab'.repeat(32);
const kernl = (outbox: string[]) => ({ relays: { get: () => ({ outbox, discovery: ['wss://discovery.test'] }) } }) as unknown as ShellKernl;

function memory(): StorageLike {
  const entries = new Map<string, string>();
  return { getItem: (key) => entries.get(key) ?? null, setItem: (key, value) => void entries.set(key, value), removeItem: (key) => void entries.delete(key) };
}

interface FakeElement {
  id?: string;
  className?: string;
  sigport?: unknown;
  strings?: Record<string, string>;
  listeners: Record<string, (event: Event) => void>;
  addEventListener(type: string, listener: (event: Event) => void): void;
  remove(): void;
  [key: string]: unknown;
}

/** A page with a head the skin goes into, and the elements the panel makes. */
function page() {
  const made: FakeElement[] = [];
  const head: FakeElement[] = [];
  const document = {
    createElement: (tag: string): FakeElement => {
      const element: FakeElement = { tag, listeners: {}, addEventListener: (type, listener) => void (element.listeners[type] = listener), remove: vi.fn() };
      made.push(element);
      return element;
    },
    getElementById: (id: string) => head.find((element) => element.id === id) ?? null,
    head: { append: (element: FakeElement) => void head.push(element) },
  };
  vi.stubGlobal('document', document);
  return { made, head };
}

/** A fresh module, so each test starts with no session and no screen drawn. */
const fresh = async () => {
  vi.resetModules();
  return import('./sigport-panel');
};

/** An adapter's view as kernl introduces itself. */
const viewOf = (adapter: Adapter | undefined): View => {
  const view = adapter?.view;
  return (typeof view === 'function' ? view(APP()) : view)!;
};
const pairingStart = { values: {}, signal: new AbortController().signal, scope: globalThis as never, app: APP() };

/** Where a pairing code asks the signer to answer. */
const relaysOf = (uri: string): string[] => new URL(uri).searchParams.getAll('relay');

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("sigport's panel", () => {
  it('pairs on the relays it is given when the code is made, and checks none first', async () => {
    const { kernlRemote } = await fresh();
    const relays = vi.fn(() => ['wss://out.test']);
    const view = viewOf(kernlRemote('preview', relays));
    expect(view.pairing).not.toHaveProperty('relays');
    expect(relays).not.toHaveBeenCalled();
    const started = await view.pairing!.start(pairingStart);
    expect(relaysOf(started.uri)).toEqual(['wss://out.test']);
    expect(viewOf(kernlRemote('live', relays)).pairing).not.toHaveProperty('relays');
  });

  it("offers the preview's way in, in kernl's words, only in the preview", async () => {
    const { panelAdapters } = await fresh();
    const guest = (mode: 'live' | 'preview') => panelAdapters(mode, () => []).find((adapter) => adapter.id === 'guest')!;
    expect(guest('preview').label).toBe('Try the preview');
    expect(guest('live').label).not.toBe('Try the preview');
    expect(panelAdapters('live', () => []).map((adapter) => adapter.id)).toContain('remote');
  });

  it("says what went wrong in kernl's words, and the preview's own when the network is needed", async () => {
    const { panelMessages } = await fresh();
    expect(panelMessages('live')).toMatchObject(SIGN_IN_REASONS);
    expect(panelMessages('live')).toMatchObject({ 'invalid:password-short': 'That did not work. Check what you entered and try again.', 'invalid:wallet-key': 'The wallet answered with something that does not check out.' });
    expect(panelMessages('live').network).toBe('The signer did not answer. Check that it is open, then try again.');
    expect(panelMessages('preview').network).toBe(PREVIEW_OFFLINE);
    expect(panelMessages('live').unknown).toBe('That did not work. Check what you entered and try again.');
  });

  it('keeps one session per storage, whose manager is the kernel’s', async () => {
    const { sigportPanelSigner, panelSession } = await fresh();
    const storage = memory();
    const manager = sigportPanelSigner.accounts!(storage, 'live');
    expect(sigportPanelSigner.accounts!(storage, 'live')).toBe(manager);
    expect(panelSession(storage, 'live').manager).toBe(manager);
    expect(sigportPanelSigner.accounts!(memory(), 'live')).not.toBe(manager);
  });

  it('pairs on relays that carry NIP-46, whatever screen it is drawn on', async () => {
    const { sigportPanelSigner, panelSession } = await fresh();
    page();
    const sigport = panelSession(memory(), 'preview');
    const start = () => viewOf(sigport.adapter('remote')).pairing!.start(pairingStart);
    expect(relaysOf((await start()).uri)).toEqual([...PAIRING_RELAYS]);
    const target = { append: vi.fn() };
    sigportPanelSigner.screen!(target as unknown as HTMLElement, { kernl: kernl(['wss://out.test']), mode: 'preview' }, vi.fn());
    expect(relaysOf((await start()).uri)).toEqual([...PAIRING_RELAYS]);
    await vi.waitFor(() => expect(target.append).toHaveBeenCalledOnce());
  });

  it("draws sigport's panel in kernl's words and skin, and signs in through the shell", async () => {
    const { sigportPanelSigner } = await fresh();
    const { made, head } = page();
    const storage = memory();
    sigportPanelSigner.accounts!(storage, 'live');
    const target = { append: vi.fn() };
    const adopt = vi.fn(async () => undefined);
    const stop = sigportPanelSigner.screen!(target as unknown as HTMLElement, { kernl: kernl([]), mode: 'live' }, adopt);
    await vi.waitFor(() => expect(target.append).toHaveBeenCalledOnce());
    const panel = made.find((element) => element.tag === 'sigport-signin')!;
    expect(panel).toMatchObject({ className: 'kernl', strings: KERNL_STRINGS, views: KERNL_VIEWS, keepHeader: true, back: 'actions', motion: 'none' });
    expect(panel.sigport).toBeDefined();
    expect(head).toEqual([expect.objectContaining({ id: 'sigport-kernl-skin', textContent: KERNL_PARTS })]);

    const account = { pubkey: PUBKEY } as IAccount;
    panel.listeners['sigport-signin']!(new CustomEvent('sigport-signin', { detail: { account } }));
    expect(adopt).toHaveBeenCalledWith(account);

    // Drawn again, the skin is not added twice; the preview says nobody can answer its code.
    const again = { append: vi.fn() };
    sigportPanelSigner.screen!(again as unknown as HTMLElement, { kernl: kernl([]), mode: 'preview' }, adopt);
    await vi.waitFor(() => expect(again.append).toHaveBeenCalledOnce());
    expect(head).toHaveLength(1);
    expect(made.filter((element) => element.tag === 'sigport-signin')[1]!.strings).toEqual({ ...KERNL_STRINGS, waiting: PREVIEW_WAITING });

    stop();
    expect(panel.remove).toHaveBeenCalled();
  });

  it('draws nothing when closed before the panel has loaded', async () => {
    const { sigportPanelSigner } = await fresh();
    const { made } = page();
    const target = { append: vi.fn() };
    sigportPanelSigner.screen!(target as unknown as HTMLElement, { kernl: kernl([]), mode: 'live' }, vi.fn())();
    await import('@sigport/elements/define');
    await new Promise((settle) => setTimeout(settle, 0));
    expect(target.append).not.toHaveBeenCalled();
    expect(made).toEqual([]);
  });
});
