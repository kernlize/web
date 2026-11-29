<script lang="ts">
  import type { ShellKernl } from './contract';
  import { abbreviate } from './contract';
  import { observe } from './observe.svelte';

  interface Props {
    kernl: ShellKernl;
    pubkey: string;
    /** A name the shell already holds, such as an account's own label; wins over the profile. */
    known?: string | undefined;
    /** Show the person's picture in a circle before the name, once their profile has one. */
    avatar?: boolean;
  }

  const { kernl, pubkey, known, avatar = false }: Props = $props();
  // A person is shown by the name they published; the short key stands in until it arrives, never instead of looking.
  const card = $derived(observe(kernl.profiles.card$(pubkey), kernl.profiles.card(pubkey)));
  $effect(() => card.stop);
  const name = $derived(known ?? (card.value.found ? card.value.name : abbreviate(pubkey)));
  let broken = $state(false);
  const picture = $derived(avatar && !broken ? card.value.picture : undefined);
</script>

<span class="person" class:pictured={avatar} class:mono={known === undefined && !card.value.found} title={card.value.nip05 ?? undefined}
  >{#if picture}<img class="avatar" src={picture} alt="" loading="lazy" referrerpolicy="no-referrer" onerror={() => (broken = true)} />{/if}{name}</span
>

<style>
  /* Only a name that may carry a picture is laid out around one; every other call site keeps plain inline text. */
  .pictured {
    display: inline-flex;
    align-items: center;
    gap: 0.35em;
    vertical-align: bottom;
    min-width: 0;
  }

  .avatar {
    width: 1.35em;
    height: 1.35em;
    border-radius: 50%;
    object-fit: cover;
    flex: none;
    background: var(--accent-soft);
  }
</style>
