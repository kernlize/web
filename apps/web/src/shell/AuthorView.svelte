<script lang="ts">
  import type { CatalogEntry, ShellKernl } from './contract';
  import { abbreviate } from './contract';
  import { observe } from './observe.svelte';
  import StoreBrowser from './StoreBrowser.svelte';
  import { nip05Words } from './store';

  interface Props {
    kernl: ShellKernl;
    pubkey: string;
    busy?: boolean;
    onpick: (entry: CatalogEntry) => void;
    onaddress: (address: string) => void;
    /** Open their profile in the person's profile applet. */
    onprofile: (pubkey: string) => void;
    onback: () => void;
  }

  const { kernl, pubkey, busy = false, onpick, onaddress, onprofile, onback }: Props = $props();
  const card = $derived(observe(kernl.profiles.card$(pubkey), kernl.profiles.card(pubkey)));
  $effect(() => card.stop);
  let broken = $state(false);
  let status = $state<'valid' | 'invalid' | 'unreachable' | 'checking'>('checking');

  $effect(() => {
    const address = card.value.nip05;
    status = 'checking';
    if (!address) return;
    let current = true;
    void kernl.profiles.verifyNip05(address, pubkey).then((found) => {
      if (current) status = found;
    });
    return () => {
      current = false;
    };
  });
</script>

<div class="author">
  <button type="button" class="shell-button quiet back" onclick={onback}>← Back</button>
  <section class="shell-card profile" aria-label="Author">
    <div class="avatar" aria-hidden="true">
      {#if card.value.picture && !broken}<img src={card.value.picture} alt="" referrerpolicy="no-referrer" onerror={() => (broken = true)} />{:else}{card.value.name.charAt(0).toUpperCase()}{/if}
    </div>
    <div class="about">
      <h3 class:mono={!card.value.found}>{card.value.found ? card.value.name : abbreviate(pubkey)}</h3>
      {#if card.value.nip05}
        <p class="small nip05">
          <span>{card.value.nip05}</span>
          <span class="shell-badge" class:on={status === 'valid'} role="status">{nip05Words(status)}</span>
        </p>
      {/if}
      {#if card.value.about}<p class="description">{card.value.about}</p>{/if}
    </div>
    <button type="button" class="shell-button" onclick={() => onprofile(pubkey)}>View profile</button>
  </section>
  <StoreBrowser {kernl} {busy} {onpick} {onaddress} publisher={pubkey} />
</div>

<style>
  .author {
    display: grid;
    gap: 0.9rem;
    width: 100%;
    min-width: 0;
  }

  .back {
    justify-self: start;
    padding-inline: 0;
  }

  .profile {
    grid-template-columns: 3.5rem minmax(0, 1fr) auto;
    align-items: start;
    gap: 0.9rem;
  }

  .avatar {
    width: 3.5rem;
    height: 3.5rem;
    border-radius: 50%;
    overflow: hidden;
    display: grid;
    place-items: center;
    background: var(--accent-soft);
    color: var(--accent);
    font-size: 1.4rem;
    font-weight: 700;
  }

  .avatar img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .about {
    display: grid;
    gap: 0.3rem;
    min-width: 0;
  }

  h3,
  p {
    margin: 0;
  }

  h3 {
    font-size: 1.15rem;
    overflow-wrap: anywhere;
  }

  .mono {
    font-family: var(--font-mono);
  }

  .nip05 {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem;
    color: var(--ink-muted);
    overflow-wrap: anywhere;
  }

  .description {
    display: -webkit-box;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
    white-space: pre-line;
    overflow-wrap: anywhere;
  }

  .small {
    font-size: 0.82rem;
  }

  @media (max-width: 720px) {
    .profile {
      grid-template-columns: 3rem minmax(0, 1fr);
    }

    .avatar {
      width: 3rem;
      height: 3rem;
    }

    .profile > .shell-button {
      grid-column: 2;
      justify-self: start;
    }
  }
</style>
