<script lang="ts">
  import type { CatalogEntry, ShellKernl } from './contract';
  import PersonName from './PersonName.svelte';
  import { authorsOf } from './store';

  interface Props {
    kernl: ShellKernl;
    /** Show one author's applets. */
    onauthor: (pubkey: string) => void;
  }

  const { kernl, onauthor }: Props = $props();

  const PAGE = 40;
  let shown = $state(PAGE);
  let entries = $state.raw<readonly CatalogEntry[] | null>(null);
  let finished = $state(false);
  let failed = $state(false);
  const authors = $derived(entries ? authorsOf(entries) : []);

  $effect(() => {
    // The same listing the Store tab shows, so the authors are the people behind the applets listed there.
    const listing = kernl.catalog.listing().subscribe({
      next: (found) => {
        if (found.entries.length > 0 || found.state !== 'running') entries = found.entries;
        finished = found.state !== 'running';
      },
      error: () => {
        failed = !entries?.length;
        finished = true;
        entries ??= [];
      },
    });
    return () => listing.unsubscribe();
  });
</script>

<div class="authors">
  {#if entries === null}
    <p class="shell-muted" role="status">Looking for authors…</p>
  {:else if failed}
    <p class="shell-error" role="alert">The store could not be reached.</p>
  {:else if authors.length === 0}
    <p class="shell-muted" role="status">No authors yet.{finished ? '' : ' More may still arrive.'}</p>
  {:else}
    <p class="shell-muted small">{authors.length} {authors.length === 1 ? 'author' : 'authors'}{finished ? '' : ' so far'}</p>
    <ul class="shell-list" aria-label="Authors">
      {#each authors.slice(0, shown) as author (author.pubkey)}
        <li class="shell-card row">
          <button type="button" class="who" onclick={() => onauthor(author.pubkey)}>
            <PersonName {kernl} pubkey={author.pubkey} avatar />
          </button>
          <span class="shell-muted small">{author.applets} {author.applets === 1 ? 'applet' : 'applets'}</span>
        </li>
      {/each}
    </ul>
    {#if authors.length > shown}
      <button type="button" class="shell-button quiet more" onclick={() => (shown += PAGE)}>Show more ({authors.length - shown} left)</button>
    {/if}
  {/if}
</div>

<style>
  .authors {
    display: grid;
    gap: 0.75rem;
    width: 100%;
  }

  .authors > ul > li {
    max-width: none;
  }

  p {
    margin: 0;
  }

  .row {
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
  }

  .who {
    font: inherit;
    font-weight: 600;
    color: var(--ink);
    background: none;
    border: 0;
    padding: 0;
    cursor: pointer;
    text-align: left;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .who:hover {
    color: var(--accent);
  }

  .small {
    font-size: 0.82rem;
  }

  .more {
    justify-self: center;
  }
</style>
