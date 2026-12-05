import { ExtensionAccount, NostrConnectAccount, PasswordAccount, ReadonlyAccount } from 'applesauce-accounts/accounts';
import { NostrConnectSigner, PasswordSigner } from 'applesauce-signers';
import { OkxIdentity, OneKeyIdentity, PasskeyIdentity, SnapIdentity, createPasskeyIdentity, createThrowawayIdentity, detectSignIn, needsUnlock, usePasskeyIdentity } from '@kernlize/core';
import { planSignIn } from '@kernlize/ui-model';
import type { SignerContext, SignerModule, SignerSession } from './contract';
import { MIN_PASSWORD, OFFLINE_PAIRING, SNAP_ID, SNAP_OPTIONS, pairingRelays, throwawayName } from './shared';

/** The scheme of a signer-issued pairing code; checked, never shown. */
const REMOTE_SCHEME = 'bunker';

function open(context: SignerContext): SignerSession {
  return {
    plan: async () => planSignIn(await detectSignIn(SNAP_OPTIONS)),
    async connect(method) {
      if (method === 'extension') return ExtensionAccount.fromExtension();
      // No Snap named: an empty id, which MetaMask refuses (D-080).
      if (method === 'metamask') return SnapIdentity.connect([SNAP_ID].join(''));
      if (method === 'onekey') return OneKeyIdentity.connect();
      if (method === 'okx') return OkxIdentity.connect();
      // A key that is never written down: gone on reload, and never offered again once signed out (D-044).
      return createThrowawayIdentity(throwawayName(context));
    },
    usePasskey: () => usePasskeyIdentity(),
    createPasskey: (name) => createPasskeyIdentity(name),
    async connectRemote(code) {
      if (!code.startsWith(`${REMOTE_SCHEME}://`)) throw new Error('invalid:pairing-code');
      const signer = await NostrConnectSigner.fromBunkerURI(code, {});
      return new NostrConnectAccount(await signer.getPublicKey(), signer);
    },
    async pairRemote(show, signal) {
      const signer = new NostrConnectSigner({ relays: pairingRelays(context), ...(context.mode === 'preview' ? OFFLINE_PAIRING : {}) });
      show(signer.getNostrConnectURI({ name: 'kernl', url: location.origin }));
      try {
        await signer.waitForSigner(signal);
      } catch (reason) {
        // Back was pressed: the person stopped waiting, which is not an error.
        if (signal.aborted) return undefined;
        throw reason;
      }
      return new NostrConnectAccount(await signer.getPublicKey(), signer);
    },
    readonly: async (person) => ReadonlyAccount.fromPubkey(await context.kernl.people.locate(person)),
    async createLocal(password, confirm) {
      if (password.length < MIN_PASSWORD) throw new Error(`Use at least ${MIN_PASSWORD} characters.`);
      if (password !== confirm) throw new Error('invalid:password-mismatch');
      const signer = new PasswordSigner();
      signer.key = crypto.getRandomValues(new Uint8Array(32));
      await signer.setPassword(password);
      return new PasswordAccount(await signer.getPublicKey(), signer);
    },
    async unlock(account, password) {
      if (account instanceof PasswordAccount) return account.unlock(password ?? '');
      if (account instanceof PasskeyIdentity) return account.unlock();
    },
  };
}

/**
 * kernl's own signer: the kernel's identity types and kernl's detection. The shell signs in
 * through it unless a build or the page asks for another (D-089).
 *
 * @example
 * ```ts
 * const session = kernlSigner.open({ kernl, mode: 'live' });
 * await kernl.login(await session.connect('extension'));
 * ```
 */
export const kernlSigner: SignerModule = {
  id: 'kernl',
  unlockOf(account) {
    if (!needsUnlock(account)) return undefined;
    return account instanceof PasswordAccount ? 'password' : 'prompt';
  },
  open,
};
