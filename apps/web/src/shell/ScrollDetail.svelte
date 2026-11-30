<script lang="ts">
  import { lastValueFrom } from 'rxjs';
  import type { ScrollDescriptor } from '@kernlize/modules/scrolls';
  import { unfilledParams } from '@kernlize/modules/scrolls';
  import type { ShellKernl } from './contract';
  import { abbreviate } from './contract';
  import { STORE_FILLS, fitText, requestSteps, scrollSize, shortHash, type RequestStep } from './scrolls';

  interface Props {
    kernl: ShellKernl;
    scroll: ScrollDescriptor;
    /** Whether the store is listed by this scroll now. */
    inUse: boolean;
    onback: () => void;
    /** The store now lists with this scroll. */
    onused: () => void;
  }

  const { kernl, scroll, inUse, onback, onused }: Props = $props();

  const FILLED_BY: Readonly<Record<string, string>> = { me: 'you', limit: 'the store: 500', publishers: 'the store, when it narrows' };
  const misfit = $derived(fitText(unfilledParams(scroll.params, STORE_FILLS)));

  let confirming = $state(false);
  let preview = $state.raw<readonly RequestStep[] | null>(null);
  let previewError = $state<string | null>(null);
  let copied = $state(false);

  async function confirm(): Promise<void> {
    confirming = true;
    preview = null;
    previewError = null;
    const me = kernl.accounts.active?.pubkey;
    try {
      // Run without sending anything: each request is answered at once, empty, so only the first requests show.
      const run = await lastValueFrom(kernl.scrolls.run(scroll, { limit: 500, ...(me ? { me } : {}) }, { dryRun: true }));
      preview = requestSteps(run.requests.filter((request) => request.step === 1));
    } catch {
      previewError = 'It could not be run here.';
    }
  }

  function use(): void {
    kernl.scrolls.slots.use('store', scroll);
    onused();
  }

  async function copy(): Promise<void> {
    await navigator.clipboard?.writeText(scroll.id);
    copied = true;
  }
</script>

<div class="detail">
  {#if confirming}
    <h3>List the store with {scroll.name}?</h3>
    <p class="shell-muted">It runs here, sealed off. It can only ask relays and pick events.</p>
    <p class="shell-muted small">First requests</p>
    {#if preview}
      {#each preview as step (step.step)}<pre class="req">{step.filters.join('\n')}{step.relays.length ? `\n→ ${step.relays.map((relay) => relay.replace(/^wss?:\/\//, '')).join(', ')}` : ''}</pre>{:else}<p class="shell-muted small">None.</p>{/each}
      <p class="shell-muted small">Later requests depend on what comes back.</p>
    {:else if previewError}
      <p class="shell-error" role="alert">{previewError}</p>
    {:else}
      <p class="shell-muted small" role="status">Running it without the network…</p>
    {/if}
    <div class="shell-actions">
      <button type="button" class="shell-button primary" onclick={use} disabled={!preview}>Use it</button>
      <button type="button" class="shell-button quiet" onclick={() => (confirming = false)}>Back</button>
    </div>
  {:else}
    <button type="button" class="shell-button quiet back" onclick={onback}>← Scrolls</button>
    <div class="title">
      <div class="icon" aria-hidden="true">{scroll.name.charAt(0).toUpperCase()}{#if scroll.icon}<img src={scroll.icon} alt="" loading="lazy" referrerpolicy="no-referrer" onerror={(event) => event.currentTarget.remove()} />{/if}</div>
      <div>
        <h3>{scroll.name}</h3>
        {#if scroll.description}<p class="shell-muted">{scroll.description}</p>{/if}
      </div>
    </div>
    {#if scroll.params.length}
      <table class="params">
        <thead><tr><th>Takes</th><th>Type</th><th>Filled by</th></tr></thead>
        <tbody>
          {#each scroll.params as param (param.name)}
            <tr><td>{param.name}</td><td>{param.type === 'public_key' ? 'identity' : param.type}</td><td>{FILLED_BY[param.name] ?? (param.required ? 'nothing' : 'left out')}</td></tr>
          {/each}
        </tbody>
      </table>
    {/if}
    <p class="mono shell-muted">
      {#if scroll.builtIn}Ships with kernl{:else}by {abbreviate(scroll.pubkey)}{/if}<br />
      {scrollSize(scroll.size)} · sha256 {shortHash(scroll.sha256)}
      {#if scroll.relays.length}<br />seen on {scroll.relays.map((relay) => relay.replace(/^wss?:\/\//, '')).join(', ')}{/if}
    </p>
    {#if misfit}<p class="needs">{misfit}</p>{/if}
    <div class="shell-actions">
      {#if inUse}
        <span class="in-use">In use for the store</span>
      {:else}
        <button type="button" class="shell-button primary" onclick={confirm} disabled={Boolean(misfit)}>Use for the store</button>
      {/if}
      {#if !scroll.builtIn}<button type="button" class="shell-button quiet" onclick={copy}>{copied ? 'Copied' : 'Copy address'}</button>{/if}
    </div>
  {/if}
</div>

<style>
  .detail {
    display: grid;
    width: 100%;
    gap: 0.85rem;
  }

  h3 {
    margin: 0;
  }

  .back {
    justify-self: start;
  }

  .title {
    display: flex;
    gap: 0.8rem;
    align-items: center;
  }

  .title p {
    margin: 0.15rem 0 0;
  }

  .icon {
    width: 2.8rem;
    height: 2.8rem;
    flex: none;
    border-radius: 12px;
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

  .params {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.82rem;
  }

  .params th,
  .params td {
    text-align: left;
    padding: 0.35rem 0.4rem;
    border-bottom: 1px solid var(--line);
  }

  .params th {
    font-family: var(--font-mono);
    font-weight: 500;
    font-size: 0.7rem;
    color: var(--ink-muted);
  }

  .mono {
    font-family: var(--font-mono);
    font-size: 0.76rem;
    line-height: 1.6;
    margin: 0;
  }

  .small {
    font-size: 0.8rem;
    margin: 0;
  }

  .needs {
    color: var(--accent);
    font-size: 0.85rem;
    margin: 0;
  }

  .in-use {
    font-family: var(--font-mono);
    font-size: 0.76rem;
    color: var(--ok);
    align-self: center;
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
