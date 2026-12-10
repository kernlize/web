import type { IAccount } from 'applesauce-accounts';
import { DEFAULT_MESSAGES, createSigport, type Adapter, type Sigport } from '@sigport/core';
import { guest } from '@sigport/core/adapters/guest';
import { remote, type RemoteOptions } from '@sigport/core/adapters/remote';
import { OFFLINE_POOL, PREVIEW_WAITING, explainSignIn, pairingRelays } from './shared';
import type { BootMode, StorageLike } from '../contract';
import type { SignerContext, SignerModule } from './contract';
import { ADAPTERS, APP, sigportSigner } from './sigport';
import { KERNL_PARTS, KERNL_STRINGS, KERNL_VIEWS } from './sigport-skin';

let shared: { storage: StorageLike; sigport: Sigport } | undefined;
/** The screen the panel is drawn on, which names the relays a pairing code asks the signer to answer on. */
let drawn: SignerContext | undefined;

/**
 * sigport's remote signer, pairing the way kernl's own screen does: the code names the person's
 * relays, read when the code is made, and nothing checks them first. The view names no relays, so
 * sigport neither probes them nor draws a list of them. The preview's code goes through a pool that
 * reaches no relay.
 */
export function kernlRemote(mode: BootMode, relays: () => readonly string[]): Adapter {
  const make = (list: readonly string[]) => remote({ apps: false, relays: list, ...(mode === 'preview' ? { pool: OFFLINE_POOL as NonNullable<RemoteOptions['pool']> } : {}) });
  const base = make([]);
  return {
    ...base,
    view(app) {
      const view = base.view(app);
      return { ...view, pairing: { label: view.pairing.label, auto: view.pairing.auto, start: (context) => make(relays()).view(app).pairing.start(context) } };
    },
  };
}

/** The adapters a session signs in through: in the preview the throwaway row is the preview's way in, in kernl's words. */
export function panelAdapters(mode: BootMode, relays: () => readonly string[]): Adapter[] {
  return ADAPTERS.map((adapter) => {
    if (adapter.id === 'remote') return kernlRemote(mode, relays);
    if (adapter.id === 'guest' && mode === 'preview') return guest({ label: 'Try the preview', note: 'Nothing leaves this tab', name: 'Preview identity' });
    return adapter;
  });
}

/** Every reason sigport can give, in the words kernl's own screen uses for it. */
export function panelMessages(mode: BootMode): Readonly<Record<string, string>> {
  const words = Object.fromEntries(Object.keys(DEFAULT_MESSAGES).map((code) => [code, explainSignIn(code, mode)]));
  return { ...words, network: explainSignIn('relay timeout', mode), unknown: explainSignIn('unavailable:unknown', mode) };
}

/**
 * One sigport session per storage: the kernel keeps identities with its manager, and the panel signs in
 * through it. A pairing code asks for the relays of the screen the panel was last drawn on.
 */
export function panelSession(storage: StorageLike, mode: BootMode): Sigport {
  if (shared?.storage !== storage) {
    const adapters = panelAdapters(mode, () => (drawn ? pairingRelays(drawn) : []));
    shared = { storage, sigport: createSigport({ adapters, storage, namespace: 'kernl', app: APP(), messages: panelMessages(mode) }) };
  }
  return shared.sigport;
}

/**
 * sigport's own panel, `<sigport-signin>`, skinned to kernl's sign-in screen (D-089). The work behind
 * each way in is the `sigport` signer's; only the screen is sigport's.
 */
export const sigportPanelSigner: SignerModule = {
  ...sigportSigner,
  id: 'sigport-panel',
  accounts: (storage, mode) => panelSession(storage, mode).manager,
  screen(target, context, adopt) {
    let panel: HTMLElement | undefined;
    // Closed before the element has loaded: nothing is drawn after the screen is gone.
    let closed = false;
    drawn = context;
    const signedIn = (event: Event): void => void adopt((event as CustomEvent<{ account: IAccount }>).detail.account);
    void import('@sigport/elements/define').then(() => {
      if (closed) return;
      panel = Object.assign(document.createElement('sigport-signin'), {
        sigport: shared?.sigport,
        strings: context.mode === 'preview' ? { ...KERNL_STRINGS, waiting: PREVIEW_WAITING } : KERNL_STRINGS,
        hideApps: true,
        hideChevrons: true,
        hideFooter: true,
        sides: 'disabled',
        pasteFirst: true,
        manualPairing: true,
        keepHeader: true,
        back: 'actions',
        viewNote: 'before',
        views: KERNL_VIEWS,
        motion: 'none',
      });
      panel.className = 'kernl';
      if (!document.getElementById('sigport-kernl-skin')) document.head.append(Object.assign(document.createElement('style'), { id: 'sigport-kernl-skin', textContent: KERNL_PARTS }));
      panel.addEventListener('sigport-signin', signedIn);
      target.append(panel);
    });
    return () => {
      closed = true;
      panel?.remove();
    };
  },
};
