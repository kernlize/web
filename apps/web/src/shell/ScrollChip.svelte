<script lang="ts">
  import type { CatalogListing } from '@kernlize/modules/catalog';
  import { abbreviate } from './contract';
  import { requestSteps, scrollFailureText, scrollSize, shortHash } from './scrolls';

  interface Props {
    listing: CatalogListing;
    /** Point the store back at the built-in scroll. */
    onreset: () => void;
    /** Run the same scroll again. */
    onretry: () => void;
    /** Open the Scrolls tab to pick another. */
    onchange: () => void;
  }

  const { listing, onreset, onretry, onchange }: Props = $props();

  let open = $state(false);
  let showRequests = $state(false);

  const scroll = $derived(listing.scroll);
  const name = $derived(scroll?.name ?? 'The store’s scroll');
  const steps = $derived(requestSteps(listing.requests));
</script>

<div class="scroll-chip">
  <button type="button" class="chip" class:custom={scroll && !scroll.builtIn} aria-expanded={open} onclick={() => (open = !open)}>
    Listed by <b>{name}</b>{scroll?.builtIn ? ' · built-in' : ''} {open ? '▴' : '▾'}
  </button>

  {#if open}
    <div class="shell-card menu" role="group" aria-label="The store’s scroll">
      {#if showRequests}
        <button type="button" class="shell-button quiet back" onclick={() => (showRequests = false)}>← Back</button>
        <h4>Requests {name} made</h4>
        {#each steps as step (step.step)}
          <p class="shell-muted small">Step {step.step} · {step.relays.length ? step.relays.map((relay) => relay.replace(/^wss?:\/\//, '')).join(', ') : 'the store’s relays'}</p>
          <pre class="req">{step.filters.join('\n')}</pre>
        {:else}
          <p class="shell-muted small">No requests yet.</p>
        {/each}
        <p class="shell-muted small">{listing.received} events in · {listing.entries.length} listed · {listing.ignored} ignored (not applets)</p>
      {:else}
        <div class="head">
          <div>
            <h4>{name}</h4>
            {#if scroll && !scroll.builtIn}<p class="mono shell-muted">by {abbreviate(scroll.pubkey)}</p>{/if}
          </div>
          <span class="state" data-state={listing.state}>{listing.state === 'running' ? 'running' : listing.state === 'done' ? 'done' : 'stopped'}</span>
        </div>
        {#if scroll?.sha256}<p class="mono shell-muted">{scrollSize(scroll.size)} · sha256 {shortHash(scroll.sha256)}</p>{/if}
        <div class="shell-actions">
          <button type="button" class="shell-button" onclick={() => ((open = false), onchange())}>Change scroll</button>
          {#if scroll && !scroll.builtIn}<button type="button" class="shell-button quiet" onclick={() => ((open = false), onreset())}>Use built-in</button>{/if}
          <button type="button" class="shell-button quiet" onclick={() => (showRequests = true)}>Requests</button>
        </div>
      {/if}
    </div>
  {/if}

  {#if listing.state === 'failed' && listing.reason}
    <p class="shell-error" role="alert">{scrollFailureText(name, listing.reason)}</p>
    <div class="shell-actions">
      {#if listing.reason !== 'unavailable:scroll-not-found' && !listing.reason.startsWith('invalid:')}<button type="button" class="shell-button" onclick={onretry}>Try again</button>{/if}
      {#if !scroll?.builtIn}<button type="button" class="shell-button primary" onclick={onreset}>Use built-in</button>{/if}
    </div>
  {:else if listing.state === 'done' && listing.entries.length === 0 && listing.ignored > 0}
    <p class="shell-muted" role="status">{name} listed no applets. {listing.received} events came back; none were applets.</p>
  {/if}
</div>

<style>
  .scroll-chip {
    display: grid;
    gap: 0.6rem;
    justify-items: start;
  }

  .chip {
    font-family: var(--font-mono);
    font-size: 0.76rem;
    border: 1px solid var(--line-strong);
    border-radius: 999px;
    padding: 0.35rem 0.75rem;
    background: var(--bg-raised);
    color: var(--ink);
    cursor: pointer;
  }

  .chip.custom {
    border-color: var(--accent);
    color: var(--accent);
  }

  .menu {
    display: grid;
    gap: 0.55rem;
    justify-self: stretch;
  }

  .head {
    display: flex;
    justify-content: space-between;
    align-items: start;
    gap: 0.5rem;
  }

  h4 {
    margin: 0;
  }

  .state {
    font-family: var(--font-mono);
    font-size: 0.72rem;
    border: 1px solid var(--line-strong);
    border-radius: 999px;
    padding: 0.15rem 0.55rem;
  }

  .state[data-state='running'],
  .state[data-state='done'] {
    border-color: var(--ok);
    color: var(--ok);
  }

  .mono {
    font-family: var(--font-mono);
    font-size: 0.76rem;
    margin: 0;
  }

  .small {
    font-size: 0.8rem;
    margin: 0;
  }

  .back {
    justify-self: start;
  }

  .req {
    margin: 0;
    padding: 0.55rem 0.7rem;
    border-radius: 10px;
    background: var(--bg-sunken);
    border: 1px solid var(--line);
    font-family: var(--font-mono);
    font-size: 0.72rem;
    line-height: 1.45;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
</style>
