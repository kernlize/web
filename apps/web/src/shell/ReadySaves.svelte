<script lang="ts">
  import type { ReadySave } from './device-saves';

  interface Props {
    /** Files an applet wrote that the person can save to their device now (D-090). */
    saves: readonly ReadySave[];
    onsave: (id: number) => void;
    ondiscard: (id: number) => void;
  }

  const { saves, onsave, ondiscard }: Props = $props();
  const size = (bytes: number): string => (bytes < 1024 ? `${bytes} B` : bytes < 1 << 20 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / (1 << 20)).toFixed(1)} MB`);
</script>

{#if saves.length > 0}
  <aside class="saves" aria-labelledby="ready-saves-title">
    <h2 id="ready-saves-title">Ready to save</h2>
    <ul aria-labelledby="ready-saves-title">
      {#each saves as file (file.id)}
        <li data-ready-save={file.name}>
          <span class="name">{file.name}</span>
          <span class="shell-muted">{size(file.size)}</span>
          <button type="button" class="shell-button small" onclick={() => onsave(file.id)} aria-label="Save {file.name}">Save</button>
          <button type="button" class="shell-button quiet" onclick={() => ondiscard(file.id)} aria-label="Discard {file.name}">×</button>
        </li>
      {/each}
    </ul>
  </aside>
{/if}

<style>
  /* Below every dialog, so a question is never covered by a file that can wait. */
  .saves {
    position: absolute;
    left: 1rem;
    bottom: 1rem;
    z-index: 290;
    width: min(24rem, calc(100% - 2rem));
    display: grid;
    gap: 0.4rem;
    background: var(--bg-raised);
    border: 1px solid var(--line-strong);
    border-left: 3px solid var(--ok);
    border-radius: 12px;
    padding: 0.7rem 0.75rem 0.75rem 1rem;
    box-shadow: 0 12px 30px rgba(0, 0, 0, 0.3);
  }

  h2 {
    margin: 0;
    font-size: 0.92rem;
  }

  /* However many files wait, the panel stays this tall and its list scrolls. */
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    max-height: 8.5rem;
    overflow-y: auto;
    display: grid;
    gap: 0.3rem;
  }

  li {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto auto auto;
    gap: 0.5rem;
    align-items: center;
    font-size: 0.88rem;
  }

  .name {
    overflow-wrap: anywhere;
  }
</style>
