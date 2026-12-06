<script lang="ts">
  import type { BootMode, ShellKernl } from '../contract';
  import { observe } from '../observe.svelte';

  interface Props {
    kernl: ShellKernl;
    mode: BootMode;
  }

  const { kernl, mode }: Props = $props();
  // The preview composes no files module, so it has nothing to switch.
  const files = kernl.fs;
  const enabled = files ? observe(files.enabled$, files.enabled()) : undefined;
  $effect(() => enabled?.stop);
  const waiting = $derived(!!files && !!enabled?.value && !files.offered);
</script>

<section class="shell-section" aria-labelledby="files-heading">
  <h3 id="files-heading">Files</h3>
  {#if !files || mode === 'preview'}
    <p class="shell-muted small">The preview keeps no files.</p>
  {:else if !files.supported}
    <p class="shell-muted small">This browser cannot keep files.</p>
  {:else}
    <label class="shell-card choice" class:active={enabled?.value}>
      <input type="checkbox" checked={enabled?.value} onchange={(event) => files.setEnabled(event.currentTarget.checked)} />
      <span>Let applets keep files in this browser</span>
    </label>
    {#if waiting}
      <p class="shell-muted small" role="status">Applets get them after a reload. <button type="button" class="shell-link" onclick={() => location.reload()}>Reload</button></p>
    {/if}
  {/if}
</section>

<style>
  .small {
    font-size: 0.85rem;
    margin: 0.5rem 0 0;
  }

  .choice {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    cursor: pointer;
    max-width: none;
  }

  .choice.active {
    border-color: var(--accent);
  }

  .shell-link {
    background: none;
    border: 0;
    padding: 0;
    color: var(--accent);
    text-decoration: underline;
    cursor: pointer;
    font: inherit;
  }
</style>
