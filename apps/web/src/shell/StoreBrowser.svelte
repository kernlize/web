<script lang="ts">
  import { onMount } from 'svelte';
  import type { CatalogEntry, ShellKernl } from './contract';
  import { abbreviate } from './contract';
  import { acceptsWords, looksLikeAddress, missingDomains, toggleTopic, topicBubbles } from './store';
  import type { CatalogListing } from '@kernlize/modules/catalog';
  import ScrollChip from './ScrollChip.svelte';
  import Publisher from './Publisher.svelte';

  interface Props {
    kernl: ShellKernl;
    /** Only applets that accept this convention, for the handler chooser. */
    convention?: string;
    busy?: boolean;
    /** Pre-filled search text, such as an address passed in the link. */
    initialText?: string;
    onpick: (entry: CatalogEntry) => void;
    onaddress: (address: string) => void;
    /** Open the Scrolls tab; given only where the store shows which scroll lists it. */
    onchangescroll?: () => void;
    /** Show who published an applet; without it their name is plain text. */
    onperson?: (pubkey: string) => void;
    /** Only this person's applets, asked of the catalogue relays for them rather than read from the store's scroll. */
    publisher?: string;
  }

  const { kernl, convention, busy = false, initialText = '', onpick, onaddress, onchangescroll, onperson, publisher }: Props = $props();

  type CoreSearch = Pick<typeof import('@kernlize/core'), 'searchCatalog' | 'popularTopics'>;

  const PAGE = 40;
  let text = $state(initialText);
  let topics = $state<string[]>([]);
  // Only applets this shell can fully run are listed until the person asks for the rest (D-059).
  let showIncompatible = $state(false);
  let shown = $state(PAGE);
  let entries = $state.raw<readonly CatalogEntry[] | null>(null);
  let failed = $state(false);
  let search = $state.raw<CoreSearch | null>(null);

  const available = $derived([...kernl.grants.availableDomains(), ...kernl.grants.baselineDomains()]);
  const pasted = $derived(looksLikeAddress(text));
  const base = $derived(convention === undefined ? {} : { convention });
  const all = $derived(search && entries ? search.searchCatalog(entries, { ...base, text: pasted ? '' : text, topics }) : []);
  const working = $derived(search && entries ? search.searchCatalog(entries, { ...base, text: pasted ? '' : text, topics, available }) : []);
  const results = $derived(showIncompatible ? all : working);
  const limited = $derived(all.length - working.length);
  const bubbles = $derived(search && entries ? topicBubbles(search.popularTopics(search.searchCatalog(entries, base), 14), topics) : []);

  let finished = $state(false);
  let current = $state.raw<CatalogListing | null>(null);
  let attempt = $state(0);

  // An empty list says "nothing yet" only after a moment, or once the scroll has finished.
  const SETTLE_MS = 3000;

  /** A listing that failed says so only when it found nothing first. */
  function fail(): void {
    failed = entries === null || entries.length === 0;
    finished = true;
    entries ??= [];
  }

  function follow(): () => void {
    entries = null;
    finished = false;
    failed = false;
    const settle = setTimeout(() => (entries ??= []), SETTLE_MS);
    if (publisher !== undefined) {
      const theirs = kernl.catalog.stream({ publishers: [publisher] }).subscribe({
        next: (found) => (entries = found.filter((entry) => entry.publisher === publisher)),
        error: fail,
        complete: () => {
          finished = true;
          entries ??= [];
        },
      });
      return () => {
        clearTimeout(settle);
        theirs.unsubscribe();
      };
    }
    // Applets are listed as the store's scroll displays them; the list never waits for the slowest relay (D-077).
    const listing = kernl.catalog.listing().subscribe({
      next: (found) => {
        current = found;
        if (found.entries.length > 0 || found.state !== 'running') entries = found.entries;
        finished = found.state !== 'running';
      },
      error: fail,
    });
    return () => {
      clearTimeout(settle);
      listing.unsubscribe();
    };
  }

  onMount(() => {
    // The search helpers come from the core on first use, so it stays out of the shell's first chunk.
    void import('@kernlize/core').then((core) => (search = core));
  });

  $effect(() => {
    void attempt;
    return follow();
  });

  function submit(event: SubmitEvent): void {
    event.preventDefault();
    if (pasted) onaddress(text.trim());
  }

  function pickTopic(topic: string): void {
    topics = toggleTopic(topics, topic);
    shown = PAGE;
  }
</script>

<div class="store">
  <form class="search" onsubmit={submit} role="search">
    <label class="shell-field">
      <span>{publisher === undefined ? 'Find an applet' : 'Find one of their applets'}</span>
      <input class="shell-input" type="search" bind:value={text} oninput={() => (shown = PAGE)} placeholder="Search, or paste an applet address" autocomplete="off" spellcheck="false" />
    </label>
  </form>

  {#if onchangescroll && current}
    <ScrollChip listing={current} onchange={onchangescroll} onreset={() => kernl.scrolls.slots.reset('store')} onretry={() => attempt++} />
  {/if}

  {#if pasted}
    <div class="shell-card row pasted">
      <div>
        <h4>Open this address</h4>
        <p class="mono">{abbreviate(text.trim())}</p>
      </div>
      <button type="button" class="shell-button primary" onclick={() => onaddress(text.trim())} disabled={busy}>{busy ? 'Checking…' : 'Look up'}</button>
    </div>
  {/if}

  {#if bubbles.length}
    <div class="bubbles" role="group" aria-label="Topics">
      {#each bubbles as bubble (bubble.topic)}
        <button type="button" class="bubble" class:on={bubble.on} aria-pressed={bubble.on} onclick={() => pickTopic(bubble.topic)}>
          {bubble.topic}<span class="count">{bubble.count}</span>
        </button>
      {/each}
    </div>
  {/if}

  {#if entries !== null && search !== null && !failed && (results.length > 0 || limited > 0)}
    <div class="bar">
      {#if results.length > 0}<p class="shell-muted small tally">{results.length} {results.length === 1 ? 'applet' : 'applets'}{finished ? '' : ' so far'}</p>{/if}
      {#if limited > 0}
        <label class="shell-toggle works" title="Applets that need something this shell does not offer">
          <span class="small">Show incompatible ({limited})</span>
          <input type="checkbox" bind:checked={showIncompatible} />
        </label>
      {/if}
    </div>
  {/if}

  {#if entries === null || search === null}
    <p class="shell-muted" role="status">Looking for applets…</p>
  {:else if current?.state === 'failed' && results.length === 0}
    <p class="shell-muted" role="status">You can still paste an applet address above.</p>
  {:else if failed}
    <p class="shell-error" role="alert">The store could not be reached. You can still paste an applet address above.</p>
  {:else if results.length === 0}
    <p class="shell-muted" role="status">{convention ? 'No listed applet can do this yet.' : 'No applets match.'}{finished ? '' : ' More may still arrive.'}</p>
  {:else}
    <ul class="shell-list results" aria-label="Applets">
      {#each results.slice(0, shown) as entry (entry.catalogId)}
        {@const missing = missingDomains(entry, available)}
        <li class="shell-card entry">
          <div class="icon" aria-hidden="true">
            {#if entry.iconUrl}<img src={entry.iconUrl} alt="" loading="lazy" referrerpolicy="no-referrer" />{:else}{entry.title.charAt(0).toUpperCase()}{/if}
          </div>
          <div class="text">
            <h4>{entry.title}</h4>
            <p class="shell-muted small by"><Publisher {kernl} applet={entry} {onperson} avatar /></p>
            {#if entry.description}<p class="description">{entry.description}</p>{/if}
            {#if entry.conventions.length}<p class="shell-muted small">Takes requests to {acceptsWords(entry.conventions)}.</p>{/if}
            {#if missing.length}<p class="small needs">Needs {missing.join(', ')}, which this shell does not offer.</p>{/if}
            {#if entry.topics.length}
              <div class="tags">
                {#each entry.topics.slice(0, 5) as topic (topic)}
                  <button type="button" class="tag" onclick={() => pickTopic(topic)}>{topic}</button>
                {/each}
              </div>
            {/if}
          </div>
          <button type="button" class="shell-button" onclick={() => onpick(entry)} disabled={busy} aria-label="Open {entry.title}">Open</button>
        </li>
      {/each}
    </ul>
    {#if !finished}<p class="shell-muted small" role="status">Still hearing from the network; more applets may appear.</p>{/if}
    {#if results.length > shown}
      <button type="button" class="shell-button quiet more" onclick={() => (shown += PAGE)}>Show more ({results.length - shown} left)</button>
    {/if}
  {/if}
</div>

<style>
  /* The site caps a list item at a reading measure; a card fills the window it is in. */
  .results > li {
    max-width: none;
  }

  .store {
    display: grid;
    width: 100%;
    gap: 0.9rem;
    min-width: 0;
  }

  .search {
    display: grid;
  }

  .row {
    grid-template-columns: 1fr auto;
    align-items: center;
  }

  .mono {
    font-family: var(--font-mono);
    font-size: 0.8rem;
  }

  .bubbles,
  .tags {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }

  .bubble,
  .tag {
    font: inherit;
    font-size: 0.82rem;
    border: 1px solid var(--line-strong);
    background: transparent;
    color: var(--ink);
    border-radius: 999px;
    padding: 0.2rem 0.65rem;
    cursor: pointer;
    display: inline-flex;
    gap: 0.4rem;
    align-items: baseline;
  }

  .tag {
    font-size: 0.75rem;
    padding: 0.05rem 0.5rem;
    color: var(--ink-muted);
  }

  .bubble:hover,
  .tag:hover {
    border-color: var(--accent);
  }

  .bubble.on {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--accent-ink);
  }

  .count {
    font-family: var(--font-mono);
    font-size: 0.7rem;
    opacity: 0.75;
  }

  .bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
  }

  .bar .tally {
    margin: 0;
  }

  .works {
    justify-content: flex-end;
    gap: 0.5rem;
    padding: 0;
    border-top: 0;
    margin-left: auto;
  }

  .entry {
    grid-template-columns: 2.75rem minmax(0, 1fr) auto;
    align-items: start;
    gap: 0.85rem;
  }

  .icon {
    width: 2.75rem;
    height: 2.75rem;
    border-radius: 10px;
    background: var(--accent-soft);
    color: var(--accent);
    display: grid;
    place-items: center;
    font-weight: 700;
    overflow: hidden;
  }

  .icon img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .text {
    display: grid;
    gap: 0.3rem;
    min-width: 0;
  }

  .description {
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .small {
    font-size: 0.82rem;
  }

  .text h4,
  .by {
    margin: 0;
  }

  .needs {
    color: var(--accent);
  }

  .more {
    justify-self: center;
  }

  @media (max-width: 720px) {
    .entry {
      grid-template-columns: 2.25rem minmax(0, 1fr);
    }

    .icon {
      width: 2.25rem;
      height: 2.25rem;
    }

    .entry > .shell-button {
      grid-column: 2;
      justify-self: start;
    }
  }
</style>
