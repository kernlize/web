<script lang="ts">
  import type { BootMode, ShellKernl } from '../contract';
  import { observe } from '../observe.svelte';

  interface Props {
    kernl: ShellKernl;
    mode: BootMode;
  }

  const { kernl, mode }: Props = $props();
  // The preview composes no files module. Everywhere else applets can ask for files; this switch adds the shared ones.
  const files = kernl.fs;
  const enabled = files ? observe(files.enabled$, files.enabled()) : undefined;
  $effect(() => enabled?.stop);
</script>

<section class="shell-section" aria-labelledby="files-heading">
  <h3 id="files-heading">Files</h3>
  {#if !files || mode === 'preview'}
    <p class="shell-muted small">The preview has no files.</p>
  {:else if !files.supported}
    <p class="shell-muted small">This browser cannot keep shared files.</p>
  {:else}
    <label class="shell-card choice" class:active={enabled?.value}>
      <input type="checkbox" checked={enabled?.value} onchange={(event) => files.setEnabled(event.currentTarget.checked)} />
      <span>Keep shared files in this browser</span>
    </label>
    <p class="shell-muted small">One folder for every applet you let use your files.</p>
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
</style>
