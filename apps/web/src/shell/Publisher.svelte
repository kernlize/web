<script lang="ts">
  import type { ShellKernl } from './contract';
  import { isBuiltInApplet } from './contract';
  import PersonName from './PersonName.svelte';

  interface Props {
    kernl: ShellKernl;
    applet: { readonly address: string; readonly publisher: string };
    /** Show who published it; without it the name is plain text. */
    onperson?: ((pubkey: string) => void) | undefined;
    /** Show their picture in a circle before the name. */
    avatar?: boolean;
  }

  const { kernl, applet, onperson, avatar = false }: Props = $props();
</script>

{#if isBuiltInApplet(applet.address)}comes with kernl{:else if onperson}by <button type="button" class="person-link" onclick={() => onperson(applet.publisher)} title="Show their profile"><PersonName {kernl} pubkey={applet.publisher} {avatar} /></button>{:else}by <PersonName {kernl} pubkey={applet.publisher} {avatar} />{/if}

<style>
  .person-link {
    font: inherit;
    color: var(--ink);
    background: none;
    border: 0;
    padding: 0;
    cursor: pointer;
    text-decoration: underline;
    text-decoration-color: var(--line-strong);
    text-underline-offset: 0.2em;
  }

  .person-link:hover {
    color: var(--accent);
    text-decoration-color: currentColor;
  }
</style>
