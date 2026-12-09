import type { IAccount } from 'applesauce-accounts';
import { createSigport, type Sigport } from '@sigport/core';
import { guest } from '@sigport/core/adapters/guest';
import { remote, type RemoteOptions } from '@sigport/core/adapters/remote';
import { OFFLINE_POOL } from './shared';
import type { BootMode, StorageLike } from '../contract';
import type { SignerModule } from './contract';
import { ADAPTERS, APP, sigportSigner } from './sigport';
import { KERNL_PARTS, KERNL_STRINGS, KERNL_VIEWS } from './sigport-skin';

let shared: { storage: StorageLike; sigport: Sigport } | undefined;

/** One sigport session per storage: the kernel keeps identities with its manager, and the panel signs in through it. */
function session(storage: StorageLike, mode: BootMode = 'live'): Sigport {
  // The throwaway row is the preview's way in while previewing, in kernl's words.
  const adapters = mode === 'preview' ? ADAPTERS.map((adapter) => (adapter.id === 'guest' ? guest({ label: 'Try the preview', note: 'Nothing leaves this tab', name: 'Preview identity' }) : adapter.id === 'remote' ? remote({ apps: false, pool: OFFLINE_POOL as unknown as NonNullable<RemoteOptions['pool']> }) : adapter)) : ADAPTERS;
  if (shared?.storage !== storage) shared = { storage, sigport: createSigport({ adapters, storage, namespace: 'kernl', app: APP() }) };
  return shared.sigport;
}

/**
 * sigport's own panel, `<sigport-signin>`, skinned to kernl's sign-in screen (D-089). The work behind
 * each way in is the `sigport` signer's; only the screen is sigport's.
 */
export const sigportPanelSigner: SignerModule = {
  ...sigportSigner,
  id: 'sigport-panel',
  accounts: (storage, mode) => session(storage, mode).manager,
  screen(target, context, adopt) {
    let panel: HTMLElement | undefined;
    const signedIn = (event: Event): void => void adopt((event as CustomEvent<{ account: IAccount }>).detail.account);
    void import('@sigport/elements/define').then(() => {
      panel = Object.assign(document.createElement('sigport-signin'), {
        sigport: shared?.sigport,
        strings: KERNL_STRINGS,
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
      void context;
    });
    return () => panel?.remove();
  },
};
