<script lang="ts">
  import { personAddress } from '@kernlize/modules/people';
  import type { CatalogEntry, ShellKernl } from './contract';
  import { abbreviate } from './contract';
  import { observe } from './observe.svelte';
  import Overlay from './Overlay.svelte';

  interface Props {
    kernl: ShellKernl;
    pubkey: string;
    /** Open one of their applets in the store. */
    onopen: (address: string) => void;
    onclose: () => void;
  }

  const { kernl, pubkey, onopen, onclose }: Props = $props();
  const card = $derived(observe(kernl.profiles.card$(pubkey), kernl.profiles.card(pubkey)));
  $effect(() => card.stop);
  const address = $derived(personAddress(pubkey));
  let broken = $state(false);
  let copied = $state(false);
  let applets = $state.raw<readonly CatalogEntry[] | null>(null);
  let finished = $state(false);

  $effect(() => {
    applets = null;
    finished = false;
    const listing = kernl.catalog.stream({ publishers: [pubkey] }).subscribe({
      next: (found) => (applets = found.filter((entry) => entry.publisher === pubkey)),
      error: () => (finished = true),
      complete: () => (finished = true),
    });
    return () => listing.unsubscribe();
  });

  async function copy(): Promise<void> {
    await navigator.clipboard?.writeText(address);
    copied = true;
  }
</script>

<Overlay title="Profile" {onclose}>
  <div class="person">
    <header>
      <div class="avatar" aria-hidden="true">
        {#if card.value.picture && !broken}<img src={card.value.picture} alt="" referrerpolicy="no-referrer" onerror={() => (broken = true)} />{:else}{card.value.name.charAt(0).toUpperCase()}{/if}
      </div>
      <div class="names">
        <h3 class:mono={!card.value.found}>{card.value.found ? card.value.name : abbreviate(pubkey)}</h3>
        {#if card.value.nip05}<p class="shell-muted small">{card.value.nip05}</p>{/if}
      </div>
    </header>
    {#if card.value.about}<p class="about">{card.value.about}</p>{/if}
    <dl>
      <dt>Identity</dt>
      <!-- The shareable identity is handed over on the clipboard, never shown: its encoding names the protocol (D-006). -->
      <dd><code>{abbreviate(pubkey)}</code><button type="button" class="shell-button quiet" onclick={copy}>{copied ? 'Copied' : 'Copy'}</button></dd>
    </dl>
    <section aria-label="Their applets">
      <h4>Applets</h4>
      {#if applets === null}
        <p class="shell-muted small" role="status">Looking…</p>
      {:else if applets.length === 0}
        <p class="shell-muted small" role="status">{finished ? 'None found.' : 'None yet.'}</p>
      {:else}
        <ul class="shell-list">
          {#each applets as applet (applet.catalogId)}
            <li class="row">
              <span class="title">{applet.title}</span>
              <button type="button" class="shell-button quiet" onclick={() => onopen(applet.address)} aria-label="Open {applet.title}">Open</button>
            </li>
          {/each}
        </ul>
      {/if}
    </section>
  </div>
</Overlay>

<style>
  .person {
    display: grid;
    gap: 0.9rem;
  }

  header {
    display: flex;
    align-items: center;
    gap: 0.85rem;
  }

  .avatar {
    width: 4rem;
    height: 4rem;
    flex: none;
    border-radius: 50%;
    overflow: hidden;
    display: grid;
    place-items: center;
    background: var(--accent-soft);
    color: var(--accent);
    font-size: 1.6rem;
    font-weight: 700;
  }

  .avatar img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .names {
    display: grid;
    gap: 0.15rem;
    min-width: 0;
  }

  h3,
  h4,
  p {
    margin: 0;
  }

  h3 {
    font-size: 1.3rem;
    overflow-wrap: anywhere;
  }

  h4 {
    font-size: 0.85rem;
    color: var(--ink-muted);
    font-weight: 600;
    margin-bottom: 0.35rem;
  }

  .mono,
  code {
    font-family: var(--font-mono);
  }

  .about {
    white-space: pre-line;
    overflow-wrap: anywhere;
    max-height: 9rem;
    overflow: auto;
  }

  .small {
    font-size: 0.82rem;
  }

  dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 0.4rem 0.75rem;
    margin: 0;
    align-items: center;
  }

  dt {
    color: var(--ink-muted);
    font-size: 0.85rem;
  }

  dd {
    margin: 0;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
  }

  code {
    font-size: 0.8rem;
    overflow-wrap: anywhere;
  }

  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.2rem 0;
    border-bottom: 1px solid var(--line);
    max-width: none;
  }

  .title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
