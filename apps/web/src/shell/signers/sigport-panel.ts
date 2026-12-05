import type { IAccount } from 'applesauce-accounts';
import { createSigport, type Sigport } from '@sigport/core';
import type { StorageLike } from '../contract';
import type { SignerModule } from './contract';
import { ADAPTERS, APP, sigportSigner } from './sigport';
import { KERNL_PARTS, KERNL_STRINGS } from './sigport-skin';

let shared: { storage: StorageLike; sigport: Sigport } | undefined;

/** One sigport session per storage: the kernel keeps identities with its manager, and the panel signs in through it. */
function session(storage: StorageLike): Sigport {
  if (shared?.storage !== storage) shared = { storage, sigport: createSigport({ adapters: ADAPTERS, storage, namespace: 'kernl', app: APP() }) };
  return shared.sigport;
}

/**
 * sigport's own panel, `<sigport-signin>`, skinned to kernl's sign-in screen (D-089). The work behind
 * each way in is the `sigport` signer's; only the screen is sigport's.
 */
export const sigportPanelSigner: SignerModule = {
  ...sigportSigner,
  id: 'sigport-panel',
  accounts: (storage) => session(storage).manager,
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
