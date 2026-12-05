<script lang="ts">
  import PersonName from './PersonName.svelte';
  import type { IAccount } from 'applesauce-accounts';
  import { THROWAWAY_IDENTITY_TYPE } from '@kernlize/core';
  import type { SignInMethod, SignInPlan } from '@kernlize/ui-model';
  import { onMount } from 'svelte';
  import type { BootMode, ShellKernl } from './contract';
  import { abbreviate } from './contract';
  import { observe } from './observe.svelte';
  import PairingCode from './PairingCode.svelte';
  import SignInOptions from './SignInOptions.svelte';
  import type { SignerModule } from './signers';
  import { MIN_PASSWORD } from './signers/shared';
  import { namesProtocol } from './vocabulary';

  const { kernl, mode, signer }: { kernl: ShellKernl; mode: BootMode; signer: SignerModule } = $props();

  type Method = 'remote' | 'readonly' | 'create' | 'unlock' | 'passkey';

  // The screen is the shell's; what each row does is the signer module's (D-089).
  const session = signer.open({ kernl, mode });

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
  let unlocking = $state.raw<IAccount | null>(null);
  let passkeyName = $state('kernl');
  let plan = $state.raw<SignInPlan | null>(null);

  // Settled once before the list shows, so rows never move under the pointer.
  onMount(() => {
    void session.plan().then((found) => (plan = found));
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

  /** The reasons a signer module gives, in the shell's words; one it does not know is said plainly (D-006). */
  const REASONS: Readonly<Record<string, string>> = {
    'invalid:person': 'That is not an identity. Paste one as it was shared with you, or as 64 letters and digits.',
    'invalid:pairing-code': 'That is not a pairing code. Copy the whole code from your signer app and paste it again.',
    'invalid:password-mismatch': 'The two passwords differ.',
    'denied:passkey-cancelled': 'The passkey was not used.',
    'denied:passkey-mismatch': 'That passkey belongs to a different identity.',
    'unavailable:passkey-secret': 'This passkey cannot sign here. Try another one, or another way to sign in.',
    'unavailable:wallet-missing': 'The wallet is not in this browser any more.',
  };

  function explain(reason: unknown): string {
    const message = reason instanceof Error ? reason.message : String(reason);
    const known = REASONS[message];
    if (known) return known;
    if (message.startsWith('invalid:wallet')) return 'The wallet answered with something that does not check out.';
    const network = /pool|subscription|publish|relay|connect|timeout/i.test(message);
    if (network && mode === 'preview') return 'This needs the network, which the preview never reaches.';
    if (network) return 'The signer did not answer. Check that it is open, then try again.';
    // Library errors can name the protocol, and a reason code is not words; the user sees plain words (D-006).
    if (namesProtocol(message) || /^(denied|invalid|unavailable):/.test(message)) return 'That did not work. Check what you entered and try again.';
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

  const signIn = (make: () => Promise<IAccount>): Promise<void> => attempt(async () => adopt(await make()));

  function choose(account: IAccount): void {
    const unlock = signer.unlockOf(account);
    if (unlock === 'password') {
      unlocking = account;
      method = 'unlock';
      password = '';
      return;
    }
    // A passkey prompt needs the click that asked for it, so it is shown from here and not on reload.
    if (unlock === 'prompt') {
      void attempt(async () => (await session.unlock(account), adopt(account)));
      return;
    }
    void attempt(() => adopt(account));
  }

  const unlock = (): Promise<void> =>
    attempt(async () => {
      if (!unlocking) return;
      await session.unlock(unlocking, password);
      await adopt(unlocking);
    });

  const useNewPasskey = (): Promise<void> => signIn(() => session.createPasskey(passkeyName.trim() || 'kernl'));
  const useExistingPasskey = (): Promise<void> => signIn(() => session.usePasskey());

  /** What each row of the list does. */
  function start(choice: SignInMethod): void {
    if (choice === 'extension' || choice === 'metamask' || choice === 'onekey' || choice === 'okx' || choice === 'look') void signIn(() => session.connect(choice));
    else pick(choice);
  }

  const connectRemote = (): Promise<void> => signIn(() => session.connectRemote(remoteCode.trim()));

  const pair = (): Promise<void> =>
    attempt(async () => {
      pairing?.abort();
      const controller = new AbortController();
      pairing = controller;
      const account = await session.pairRemote((code) => (pairingCode = code), controller.signal);
      if (account) await adopt(account);
    });

  const useReadonly = (): Promise<void> => signIn(() => session.readonly(readonlyId));

  const create = (): Promise<void> => signIn(() => session.createLocal(password, confirm));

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

{#if signer.screen}
  <section class="signin" data-signer={signer.id}>
    <div class="signer-screen" {@attach (target) => signer.screen?.(target, { kernl, mode }, adopt)}></div>
  </section>
{:else}
<section class="signin" aria-labelledby="signin-title" data-signer={signer.id}>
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
{/if}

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
