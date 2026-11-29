<script lang="ts">
  import { versionCoordinate, type AppletVersion } from '@kernlize/modules/catalog';
  import type { AppletSummary, ShellKernl } from './contract';
  import { isBuiltInApplet } from './contract';
  import Overlay from './Overlay.svelte';
  import Publisher from './Publisher.svelte';
  import { versionWords } from './store';

  interface Props {
    kernl: ShellKernl;
    summary: AppletSummary;
    onperson: (pubkey: string) => void;
    /** Open a version in the store, to run it beside this one. */
    onopen: (address: string) => void;
    onclose: () => void;
  }

  const { kernl, summary, onperson, onopen, onclose }: Props = $props();
  const builtin = $derived(isBuiltInApplet(summary.address));
  const coordinate = $derived(builtin ? undefined : versionCoordinate(summary.manifest));
  // Shown a page at a time: an applet republished on every build can have dozens.
  const PAGE = 10;
  let shown = $state(PAGE);
  let versions = $state.raw<readonly AppletVersion[]>([]);
  let finished = $state(false);
  let copied = $state(false);

  $effect(() => {
    versions = [];
    finished = coordinate === undefined;
    if (coordinate === undefined) return;
    const listing = kernl.catalog.versions(coordinate).subscribe({
      next: (found) => (versions = found),
      error: () => (finished = true),
      complete: () => (finished = true),
    });
    return () => listing.unsubscribe();
  });

  async function copy(): Promise<void> {
    await navigator.clipboard?.writeText(summary.address);
    copied = true;
  }
</script>

<Overlay title="About {summary.title}" {onclose}>
  <div class="info">
    <dl>
      <dt>Author</dt>
      <dd><Publisher {kernl} applet={summary} {onperson} avatar /></dd>
      {#if summary.description}
        <dt>About</dt>
        <dd class="about">{summary.description}</dd>
      {/if}
      {#if !builtin}
        <dt>Address</dt>
        <!-- The address is handed over on the clipboard, never shown: it names the protocol (D-006). -->
        <dd><button type="button" class="shell-button quiet copy" onclick={copy}>{copied ? 'Copied' : 'Copy address'}</button></dd>
      {/if}
    </dl>
    {#if !builtin}
      <section aria-label="Versions">
        <h4>{versions.length ? `Versions (${versions.length})` : 'Versions'}</h4>
        {#if versions.length === 0}
          <p class="shell-muted small" role="status">{finished ? 'None found.' : 'Looking…'}</p>
        {:else}
          <ul class="shell-list versions">
            {#each versions.slice(0, shown) as version (version.id)}
              {@const running = version.hash === summary.identity.hash}
              <li class="row" class:running>
                <span class="when"><time datetime={new Date(version.publishedAt * 1000).toISOString()}>{new Date(version.publishedAt * 1000).toLocaleString()}</time></span>
                <span class="what shell-muted small">{versionWords(version)}</span>
                {#if running}
                  <span class="shell-muted small">Running</span>
                {:else}
                  <button type="button" class="shell-button quiet" onclick={() => onopen(version.address)} aria-label="Open the version from {new Date(version.publishedAt * 1000).toLocaleString()}">Open</button>
                {/if}
              </li>
            {/each}
          </ul>
          {#if versions.length > shown}
            <button type="button" class="shell-button quiet more" onclick={() => (shown += PAGE)}>Show more ({versions.length - shown} left)</button>
          {/if}
          {#if !finished}<p class="shell-muted small" role="status">More may still arrive.</p>{/if}
        {/if}
      </section>
    {/if}
  </div>
</Overlay>

<style>
  .info {
    display: grid;
    gap: 1rem;
  }

  dl {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 0.5rem 0.9rem;
    margin: 0;
    align-items: baseline;
  }

  dt {
    color: var(--ink-muted);
    font-size: 0.85rem;
  }

  dd {
    margin: 0;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
  }

  .about {
    display: block;
    white-space: pre-line;
    overflow-wrap: anywhere;
  }

  .copy {
    padding-inline: 0;
  }

  h4 {
    margin: 0 0 0.35rem;
    font-size: 0.85rem;
    color: var(--ink-muted);
    font-weight: 600;
  }

  p {
    margin: 0;
  }

  .small {
    font-size: 0.82rem;
  }

  .row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto auto;
    align-items: center;
    gap: 0.75rem;
    padding: 0.2rem 0;
    border-bottom: 1px solid var(--line);
    max-width: none;
  }

  .row.running .when {
    font-weight: 600;
  }

  .when {
    font-size: 0.85rem;
    font-variant-numeric: tabular-nums;
  }

  .more {
    justify-self: center;
    margin-top: 0.4rem;
  }
</style>
