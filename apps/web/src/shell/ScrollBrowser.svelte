<script lang="ts">
  import type { ScrollDescriptor, SlotChoice } from '@kernlize/modules/scrolls';
  import { unfilledParams } from '@kernlize/modules/scrolls';
  import type { ShellKernl } from './contract';
  import { abbreviate } from './contract';
  import { STORE_FILLS, fitText, looksLikeScrollAddress, matchScrolls } from './scrolls';
  import ScrollDetail from './ScrollDetail.svelte';

  interface Props {
    kernl: ShellKernl;
    /** The store now lists with the scroll the person chose. */
    onused: () => void;
    /** Open Settings at the servers section. */
    onrelays?: () => void;
  }

  const { kernl, onused, onrelays }: Props = $props();

  let text = $state('');
  let showAll = $state(false);
  let scrolls = $state.raw<readonly ScrollDescriptor[] | null>(null);
  let finished = $state(false);
  let open = $state.raw<ScrollDescriptor | null>(null);
  let looking = $state(false);
  let lookupError = $state<string | null>(null);
  let choice = $state.raw<SlotChoice>(kernl.scrolls.slots.get('store'));

  const pasted = $derived(looksLikeScrollAddress(text));
  const fitting = (scroll: ScrollDescriptor): boolean => unfilledParams(scroll.params, STORE_FILLS).length === 0;
  const matched = $derived(scrolls ? matchScrolls(scrolls, pasted ? '' : text) : []);
  const shown = $derived(showAll ? matched : matched.filter(fitting));
  const published = $derived(scrolls ? scrolls.filter((scroll) => !scroll.builtIn).length : 0);
  const inUse = (scroll: ScrollDescriptor): boolean => (choice.kind === 'built-in' ? scroll.builtIn : choice.id === scroll.id);

  $effect(() => {
    const listing = kernl.scrolls.browse().subscribe({
      next: (found) => (scrolls = found),
      complete: () => (finished = true),
      error: () => (finished = true),
    });
    const slot = kernl.scrolls.slots.changes('store').subscribe((next) => (choice = next));
    return () => {
      listing.unsubscribe();
      slot.unsubscribe();
    };
  });

  async function lookUp(): Promise<void> {
    looking = true;
    lookupError = null;
    try {
      open = await kernl.scrolls.resolve(text.trim());
    } catch (error) {
      lookupError = error instanceof Error && error.message === 'unavailable:scroll-not-found' ? 'That scroll could not be found on your scroll relays.' : 'That is not a scroll address.';
    } finally {
      looking = false;
    }
  }
</script>

{#if open}
  {#key open.id}
    <ScrollDetail {kernl} scroll={open} inUse={inUse(open)} onback={() => (open = null)} onused={() => ((open = null), onused())} />
  {/key}
{:else}
  <div class="scrolls">
    <form class="search" role="search" onsubmit={(event) => (event.preventDefault(), pasted && lookUp())}>
      <label class="shell-field">
        <span>Find a scroll</span>
        <input class="shell-input" type="search" bind:value={text} placeholder="Search, or paste a scroll address" autocomplete="off" spellcheck="false" />
      </label>
    </form>

    {#if pasted}
      <div class="shell-card row">
        <div>
          <h4>Open this scroll</h4>
          <p class="mono">{abbreviate(text.trim())}</p>
        </div>
        <button type="button" class="shell-button primary" onclick={lookUp} disabled={looking}>{looking ? 'Looking…' : 'Look up'}</button>
      </div>
      {#if lookupError}<p class="shell-error" role="alert">{lookupError}</p>{/if}
    {/if}

    {#if scrolls === null}
      <p class="shell-muted" role="status">Looking for scrolls…</p>
    {:else}
      <div class="bar">
        <p class="shell-muted small">{showAll ? `${matched.length} scrolls` : 'Fits the store'}</p>
        {#if matched.length > matched.filter(fitting).length || showAll}
          <label class="shell-toggle"><span class="small">Show all ({matched.length})</span><input type="checkbox" bind:checked={showAll} /></label>
        {/if}
      </div>
      <ul class="shell-list results" aria-label="Scrolls">
        {#each shown as scroll (scroll.id)}
          {@const misfit = fitText(unfilledParams(scroll.params, STORE_FILLS))}
          <li class="shell-card entry">
            <div class="icon" aria-hidden="true">{scroll.name.charAt(0).toUpperCase()}{#if scroll.icon}<img src={scroll.icon} alt="" loading="lazy" referrerpolicy="no-referrer" onerror={(event) => event.currentTarget.remove()} />{/if}</div>
            <div class="text">
              <h4>{scroll.name}</h4>
              {#if scroll.description}<p class="description">{scroll.description}</p>{/if}
              {#if !scroll.builtIn}<p class="mono shell-muted">{abbreviate(scroll.pubkey)}</p>{/if}
              {#if misfit}<p class="needs small">{misfit}</p>{/if}
            </div>
            {#if inUse(scroll)}
              <span class="in-use">in use</span>
            {:else}
              <button type="button" class="shell-button" onclick={() => (open = scroll)} aria-label="View {scroll.name}">View</button>
            {/if}
          </li>
        {/each}
      </ul>
      {#if finished && published === 0}
        <p class="shell-muted">No scrolls on your scroll relays yet.</p>
        {#if onrelays}<button type="button" class="shell-button quiet more" onclick={onrelays}>Scroll relays…</button>{/if}
      {:else if !finished}
        <p class="shell-muted small" role="status">Still hearing from the network; more scrolls may appear.</p>
      {/if}
    {/if}
  </div>
{/if}

<style>
  .scrolls {
    display: grid;
    width: 100%;
    gap: 0.9rem;
    min-width: 0;
  }

  .results > li {
    max-width: none;
  }

  .row,
  .entry {
    display: grid;
    grid-template-columns: auto 1fr auto;
    gap: 0.75rem;
    align-items: center;
  }

  .row {
    grid-template-columns: 1fr auto;
  }

  .bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
  }

  .icon {
    width: 2.4rem;
    height: 2.4rem;
    border-radius: 10px;
    background: var(--accent-soft);
    color: var(--accent);
    display: grid;
    place-items: center;
    font-weight: 700;
    overflow: hidden;
    position: relative;
  }

  /* Over the initial, which shows when the image cannot load. */
  .icon img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  h4 {
    margin: 0;
  }

  .description {
    margin: 0.15rem 0 0;
    font-size: 0.85rem;
    color: var(--ink-muted);
  }

  .mono {
    font-family: var(--font-mono);
    font-size: 0.74rem;
    margin: 0.15rem 0 0;
  }

  .small {
    font-size: 0.8rem;
    margin: 0;
  }

  .needs {
    color: var(--accent);
    margin-top: 0.2rem;
  }

  .in-use {
    font-family: var(--font-mono);
    font-size: 0.74rem;
    border: 1px solid var(--ok);
    color: var(--ok);
    border-radius: 999px;
    padding: 0.2rem 0.6rem;
  }

  .more {
    justify-self: start;
  }
</style>
