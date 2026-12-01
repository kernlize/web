<script lang="ts">
  import PersonName from './PersonName.svelte';
  import type { IAccount } from 'applesauce-accounts';
  import { ExtensionAccount, NostrConnectAccount, PasswordAccount, ReadonlyAccount } from 'applesauce-accounts/accounts';
  import { OkxIdentity, OneKeyIdentity, PasskeyIdentity, SnapIdentity, THROWAWAY_IDENTITY_TYPE, createPasskeyIdentity, createThrowawayIdentity, detectSignIn, needsUnlock, usePasskeyIdentity } from '@kernlize/core';
  import { planSignIn, type SignInMethod, type SignInPlan } from '@kernlize/ui-model';
  import { onMount } from 'svelte';
  import { NostrConnectSigner, PasswordSigner } from 'applesauce-signers';
  import { NEVER } from 'rxjs';
  import type { BootMode, ShellKernl } from './contract';
  import { abbreviate } from './contract';
  import { observe } from './observe.svelte';
  import PairingCode from './PairingCode.svelte';
  import SignInOptions from './SignInOptions.svelte';
  import { namesProtocol } from './vocabulary';

  const { kernl, mode }: { kernl: ShellKernl; mode: BootMode } = $props();

  type Method = 'remote' | 'readonly' | 'create' | 'unlock' | 'passkey';
  const MIN_PASSWORD = 12;
  /** The scheme of a signer-issued pairing code; checked, never shown. */
  const REMOTE_SCHEME = 'bunker';
  /** The MetaMask Snap that holds identities; MetaMask stays unavailable until a build names one (D-080). */
  const SNAP_ID: string | undefined = import.meta.env.PUBLIC_KERNL_IDENTITY_SNAP || undefined;

  const accounts = observe(kernl.accounts.accounts$, kernl.accounts.accounts);
  $effect(() => accounts.stop);

  let method = $state<Method | null>(null);
  let busy = $state(false);
  let error = $state<string | null>(null);
  let password = $state('');
  let confirm = $state('');
  let remoteCode = $state('');
  let pairingCode = $state('');
  let readonlyId = $state('');
  let unlocking = $state.raw<PasswordAccount | null>(null);
  let passkeyName = $state('kernl');
  let plan = $state.raw<SignInPlan | null>(null);

  // Settled once before the list shows, so rows never move under the pointer.
  onMount(() => {
    void detectSignIn(SNAP_ID ? { snapId: SNAP_ID } : {}).then((found) => (plan = planSignIn(found)));
  });
  let pairing: AbortController | null = null;

  const kinds: Readonly<Record<string, string>> = {
    extension: 'browser extension',
    'nostr-connect': 'remote signer',
    ncryptsec: 'local identity',
    readonly: 'read-only',
    onekey: 'OneKey',
    okx: 'OKX Wallet',
    'metamask-snap': 'MetaMask',
    passkey: 'passkey',
  };
  const labelOf = (account: IAccount): string => (account.metadata as { name?: string } | undefined)?.name ?? abbreviate(account.pubkey);

  function explain(reason: unknown): string {
    const message = reason instanceof Error ? reason.message : String(reason);
    if (message === 'invalid:person') return 'That is not an identity. Paste one as it was shared with you, or as 64 letters and digits.';
    if (message === 'denied:passkey-cancelled') return 'The passkey was not used.';
    if (message === 'denied:passkey-mismatch') return 'That passkey belongs to a different identity.';
    if (message === 'unavailable:passkey-secret') return 'This passkey cannot sign here. Try another one, or another way to sign in.';
    if (message === 'unavailable:wallet-missing') return 'The wallet is not in this browser any more.';
    if (message.startsWith('invalid:wallet')) return 'The wallet answered with something that does not check out.';
    const network = /pool|subscription|publish|relay|connect|timeout/i.test(message);
    if (network && mode === 'preview') return 'This needs the network, which the preview never reaches.';
    if (network) return 'The signer did not answer. Check that it is open, then try again.';
    // Library errors can name the protocol; the user sees plain words (D-006).
    if (namesProtocol(message)) return 'That did not work. Check what you entered and try again.';
    return message;
  }

  async function attempt(work: () => Promise<void>): Promise<void> {
    busy = true;
    error = null;
    try {
      await work();
    } catch (reason) {
      error = explain(reason);
    } finally {
      busy = false;
    }
  }

  async function adopt(account: IAccount): Promise<void> {
    // Signing in the same way again makes a new account object for the same identity; it replaces the remembered one.
    const twin = kernl.accounts.accounts.find((other) => other.id !== account.id && other.type === account.type && other.pubkey === account.pubkey);
    if (twin) kernl.accounts.removeAccount(twin);
    if (!kernl.accounts.getAccount(account.id)) kernl.accounts.addAccount(account);
    await kernl.login(account);
  }

  function choose(account: IAccount): void {
    if (account instanceof PasswordAccount && !account.unlocked) {
      unlocking = account;
      method = 'unlock';
      password = '';
      return;
    }
    // A passkey prompt needs the click that asked for it, so it is shown from here and not on reload.
    if (account instanceof PasskeyIdentity && needsUnlock(account)) {
      void attempt(async () => (await account.unlock(), adopt(account)));
      return;
    }
    void attempt(() => adopt(account));
  }

  const unlock = (): Promise<void> =>
    attempt(async () => {
      if (!unlocking) return;
      await unlocking.unlock(password);
      await adopt(unlocking);
    });

  const useExtension = (): Promise<void> => attempt(async () => adopt(await ExtensionAccount.fromExtension()));
  const useSnap = (): Promise<void> => attempt(async () => adopt(await SnapIdentity.connect(SNAP_ID ?? '')));
  const useNewPasskey = (): Promise<void> => attempt(async () => adopt(await createPasskeyIdentity(passkeyName.trim() || 'kernl')));
  const useExistingPasskey = (): Promise<void> => attempt(async () => adopt(await usePasskeyIdentity()));

  /** What each row of the list does. */
  function start(choice: SignInMethod): void {
    if (choice === 'extension') void useExtension();
    else if (choice === 'metamask') void useSnap();
    else if (choice === 'onekey') void attempt(async () => adopt(await OneKeyIdentity.connect()));
    else if (choice === 'okx') void attempt(async () => adopt(await OkxIdentity.connect()));
    else if (choice === 'look') void tryIt();
    else pick(choice);
  }

  const connectRemote = (): Promise<void> =>
    attempt(async () => {
      const code = remoteCode.trim();
      if (!code.startsWith(`${REMOTE_SCHEME}://`)) throw new Error('That is not a pairing code. Copy the whole code from your signer app and paste it again.');
      const signer = await NostrConnectSigner.fromBunkerURI(code, {});
      await adopt(new NostrConnectAccount(await signer.getPublicKey(), signer));
    });

  const pair = (): Promise<void> =>
    attempt(async () => {
      pairing?.abort();
      const controller = new AbortController();
      pairing = controller;
      const tiers = kernl.relays.get();
      const relays = tiers.outbox.length ? tiers.outbox : tiers.discovery;
      // The preview has no network: its signer listens on nothing, so the code shows but nobody answers.
      const offline = mode === 'preview' ? { subscriptionMethod: () => NEVER, publishMethod: async () => undefined } : {};
      const signer = new NostrConnectSigner({ relays, ...offline });
      pairingCode = signer.getNostrConnectURI({ name: 'kernl', url: location.origin });
      try {
        await signer.waitForSigner(controller.signal);
      } catch (reason) {
        // Back was pressed: the person stopped waiting, which is not an error.
        if (controller.signal.aborted) return;
        throw reason;
      }
      await adopt(new NostrConnectAccount(await signer.getPublicKey(), signer));
    });

  const useReadonly = (): Promise<void> => attempt(async () => adopt(ReadonlyAccount.fromPubkey(await kernl.people.locate(readonlyId))));

  const create = (): Promise<void> =>
    attempt(async () => {
      if (password.length < MIN_PASSWORD) throw new Error(`Use at least ${MIN_PASSWORD} characters.`);
      if (password !== confirm) throw new Error('The two passwords differ.');
      const signer = new PasswordSigner();
      signer.key = crypto.getRandomValues(new Uint8Array(32));
      await signer.setPassword(password);
      await adopt(new PasswordAccount(await signer.getPublicKey(), signer));
    });

  /** A key that is never written down: gone on reload, and never offered again once signed out (D-044). */
  const tryIt = (): Promise<void> => attempt(() => adopt(createThrowawayIdentity(mode === 'preview' ? 'Preview identity' : 'Just looking')));

  function pick(next: Method): void {
    method = next;
    error = null;
    password = '';
    confirm = '';
  }

  function cancel(): void {
    pairing?.abort();
    pairingCode = '';
    method = null;
    error = null;
  }

  const remembered = $derived(accounts.value.filter((account) => account.type !== THROWAWAY_IDENTITY_TYPE));
</script>

<section class="signin" aria-labelledby="signin-title">
  <div class="card">
    <p class="label">kernl</p>
    <h2 id="signin-title">Who is at the keyboard?</h2>
    <p class="shell-muted lede">Your identity stays with you. Applets only ever see what you grant, for as long as you grant it.</p>

    {#if remembered.length}
      <section class="shell-section">
        <h3>Remembered identities</h3>
        <ul class="shell-list">
          {#each remembered as account (account.id)}
            <li class="shell-card row">
              <div>
                <h4><PersonName {kernl} pubkey={account.pubkey} known={(account.metadata as { name?: string } | undefined)?.name} /></h4>
                <p>{kinds[account.type] ?? account.type}</p>
              </div>
              <div class="shell-actions">
                <button type="button" class="shell-button" onclick={() => choose(account)} disabled={busy}>Sign in</button>
                <button type="button" class="shell-button quiet" onclick={() => kernl.accounts.removeAccount(account)} aria-label="Forget {labelOf(account)}">Forget</button>
              </div>
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if method === null}
      {#if plan}
        <SignInOptions {plan} {mode} {busy} onchoose={start} />
      {:else}
        <p class="shell-muted looking" role="status">Looking for ways to sign in…</p>
      {/if}
    {:else}
      <section class="shell-section method">
        {#if method === 'unlock' && unlocking}
          <h3>Unlock {labelOf(unlocking)}</h3>
          <form onsubmit={(event) => (event.preventDefault(), unlock())}>
            <label class="shell-field"><span>Password</span><input class="shell-input" type="password" bind:value={password} autocomplete="current-password" /></label>
            <div class="shell-actions"><button type="submit" class="shell-button primary" disabled={busy || !password}>Unlock</button><button type="button" class="shell-button quiet" onclick={cancel}>Back</button></div>
          </form>
        {:else if method === 'passkey'}
          <h3>Passkey</h3>
          <div class="shell-actions"><button type="button" class="shell-button primary" onclick={useExistingPasskey} disabled={busy}>Use my passkey</button></div>
          <form onsubmit={(event) => (event.preventDefault(), useNewPasskey())}>
            <label class="shell-field"><span>Name for a new passkey</span><input class="shell-input" type="text" bind:value={passkeyName} autocomplete="off" /></label>
            <div class="shell-actions"><button type="submit" class="shell-button" disabled={busy}>Make a new passkey</button><button type="button" class="shell-button quiet" onclick={cancel}>Back</button></div>
          </form>
        {:else if method === 'remote'}
          <h3>Connect a remote signer</h3>
          <form onsubmit={(event) => (event.preventDefault(), connectRemote())}>
            <label class="shell-field"><span>Pairing code from your signer app</span><input class="shell-input mono" type="text" bind:value={remoteCode} placeholder="paste the code your signer shows" autocomplete="off" spellcheck="false" /></label>
            <div class="shell-actions">
              <button type="submit" class="shell-button primary" disabled={busy || !remoteCode.trim()}>Connect</button>
              <button type="button" class="shell-button" onclick={pair} disabled={busy}>Or pair from the signer</button>
              <button type="button" class="shell-button quiet" onclick={cancel}>Back</button>
            </div>
          </form>
          {#if pairingCode}
            <PairingCode code={pairingCode} />
            <p class="shell-muted">{mode === 'preview' ? 'The preview never reaches the network, so no signer can answer here.' : 'Waiting for the signer to accept…'}</p>
          {/if}
        {:else if method === 'readonly'}
          <h3>Read-only</h3>
          <form onsubmit={(event) => (event.preventDefault(), useReadonly())}>
            <label class="shell-field"><span>Identity</span><input class="shell-input mono" type="text" bind:value={readonlyId} autocomplete="off" spellcheck="false" placeholder="Paste any form of it" /></label>
            <div class="shell-actions"><button type="submit" class="shell-button primary" disabled={busy || !readonlyId.trim()}>Continue</button><button type="button" class="shell-button quiet" onclick={cancel}>Back</button></div>
          </form>
        {:else if method === 'create'}
          <h3>Create a local identity</h3>
          <form onsubmit={(event) => (event.preventDefault(), create())}>
            <label class="shell-field"><span>Password (at least {MIN_PASSWORD} characters)</span><input class="shell-input" type="password" bind:value={password} autocomplete="new-password" /></label>
            <label class="shell-field"><span>Repeat the password</span><input class="shell-input" type="password" bind:value={confirm} autocomplete="new-password" /></label>
            <p class="shell-muted">The key is generated here and encrypted with this password. Lose the password and the identity is gone; nobody can reset it.</p>
            <div class="shell-actions"><button type="submit" class="shell-button primary" disabled={busy || !password || !confirm}>Create and sign in</button><button type="button" class="shell-button quiet" onclick={cancel}>Back</button></div>
          </form>
        {/if}
      </section>
    {/if}
    {#if error}<p class="shell-error" role="alert">{error}</p>{/if}
  </div>
</section>

<style>
  /* The shell root hides overflow, so the screen is exactly its height and scrolls itself (D-084). */
  .signin {
    height: 100%;
    display: grid;
    place-items: center;
    padding: 2rem 1rem;
    overflow: auto;
  }

  .card {
    width: min(100%, 34rem);
    display: grid;
    gap: 1.25rem;
    background: var(--bg-raised);
    border: 1px solid var(--line);
    border-radius: var(--radius);
    padding: clamp(1.25rem, 4vw, 2.25rem);
  }

  .label {
    margin: 0;
  }

  h2 {
    margin: 0;
    font-size: clamp(1.6rem, 4vw, 2.2rem);
  }

  .lede {
    margin: 0;
  }


  .row {
    grid-template-columns: 1fr auto;
    align-items: center;
  }

  .looking {
    margin: 0;
    min-height: 3.75rem;
  }

  .method form {
    display: grid;
    gap: 0.75rem;
  }

  .mono {
    font-family: var(--font-mono);
    font-size: 0.8rem;
  }
</style>
