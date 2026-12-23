<script lang="ts">
  import type { ConsentQuestion } from './consent-queue.svelte';
  import type { AskAnswer } from './contract';
  import { shortId } from './contract';
  import { trapFocus } from './focus-trap';
  import { eventDetails } from './event-details';
  import { leaseWords } from './lease-words';

  interface Props {
    prompt: ConsentQuestion;
    appletTitle: string;
    /** The active account's key; records it signs read "your account". */
    accountKey?: string | undefined;
    onanswer: (answer: AskAnswer<ConsentQuestion['kind']>) => void;
  }

  const { prompt, appletTitle, accountKey, onanswer }: Props = $props();
  const summary = $derived(prompt.summary);
  // A routine write may be allowed for 5 minutes, 10 minutes, an hour or a day; a replacing or erasing one is asked about every time (D-092).
  const timedChoices = $derived(prompt.kind === 'sign.replace' ? prompt.leaseChoicesMs ?? [] : []);
  // Signing takes three answers, the other three kinds take yes or no (D-092).
  const refusal = $derived<'deny' | false>(prompt.kind === 'sign.replace' ? 'deny' : false);
  const allowance = $derived<'once' | true>(prompt.kind === 'sign.replace' ? 'once' : true);
  let denyButton = $state<HTMLButtonElement | null>(null);
  let advanced = $state(false);
</script>

<div class="backdrop">
  <section
    class="dialog"
    class:destructive={summary.severity === 'destructive'}
    role="dialog"
    aria-modal="true"
    aria-labelledby="consent-title"
    aria-describedby="consent-lines"
    {@attach trapFocus(() => denyButton)}
  >
    <div class="body">
      <p class="who">
        <span class="shell-badge">{shortId(summary.applet.hash)}</span>
        {appletTitle} wants to
        {#if summary.severity === 'destructive'}<span class="shell-badge warn">destructive</span>{/if}
        {#if summary.severity === 'public'}<span class="shell-badge warn">public</span>{/if}
        {#if summary.severity === 'direct'}<span class="shell-badge warn">direct</span>{/if}
      </p>
      <h2 id="consent-title">{summary.title}</h2>
      <dl id="consent-lines" class="lines">
        {#each summary.lines as line, index (index)}
          <div>
            <dt>{line.label}</dt>
            <dd>
              {#if line.before !== undefined}<s>{line.before}</s>{/if}
              {#if line.after !== undefined}<span>{line.after}</span>{/if}
            </dd>
          </div>
        {/each}
      </dl>
      {#if summary.event}
        <details bind:open={advanced}>
          <summary>Advanced: the exact record</summary>
          <dl class="record">
            {#each eventDetails(summary.event, accountKey) as row, index (index)}
              <div><dt>{row.label}</dt><dd>{row.value}</dd></div>
            {/each}
          </dl>
        </details>
      {/if}
    </div>
    <div class="shell-actions">
      {#if timedChoices.length > 0}
        <p class="timed-note">A timed answer also covers this applet’s other routine writes until it runs out.</p>
      {/if}
      <button type="button" class="shell-button" bind:this={denyButton} onclick={() => onanswer(refusal)}>Deny</button>
      <button type="button" class="shell-button primary" onclick={() => onanswer(allowance)}>Allow</button>
      {#each timedChoices as leaseMs (leaseMs)}
        <button type="button" class="shell-button" onclick={() => onanswer({ leaseMs })}>Allow for {leaseWords(leaseMs)}</button>
      {/each}
    </div>
  </section>
</div>

<style>
  .backdrop {
    position: absolute;
    inset: 0;
    z-index: 300;
    background: color-mix(in srgb, var(--bg-sunken) 70%, transparent);
    display: grid;
    grid-template: minmax(0, 1fr) / minmax(0, 1fr);
    place-items: center;
    padding: 1rem;
  }

  /* Applets choose the words in a summary, so nothing in it may widen the dialog or push the answers off screen: text wraps anywhere, and the body scrolls above actions that stay put. */
  .dialog {
    width: min(100%, 30rem);
    max-height: 100%;
    display: grid;
    grid-template: minmax(0, 1fr) auto / minmax(0, 1fr);
    overflow-wrap: anywhere;
    background: var(--bg-raised);
    border: 1px solid var(--line-strong);
    border-top: 3px solid var(--ok);
    border-radius: var(--radius);
    box-shadow: 0 30px 80px rgba(0, 0, 0, 0.45);
  }

  .body {
    overflow: auto;
    padding: 1.25rem 1.5rem 0;
    display: grid;
    align-content: start;
    gap: 0.9rem;
  }

  .dialog.destructive {
    border-top-color: var(--accent);
  }

  .who {
    margin: 0;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.5rem;
    font-size: 0.9rem;
    color: var(--ink-muted);
  }

  h2 {
    margin: 0;
    font-size: 1.4rem;
  }

  .lines {
    margin: 0;
    display: grid;
    border-top: 1px solid var(--line);
  }

  .lines > div {
    display: grid;
    grid-template-columns: 7rem 1fr;
    gap: 1rem;
    padding: 0.55rem 0;
    border-bottom: 1px solid var(--line);
  }

  dt {
    color: var(--ink-muted);
    font-size: 0.9rem;
  }

  dd {
    margin: 0;
    display: grid;
    gap: 0.2rem;
  }

  s {
    color: var(--ink-muted);
  }

  details {
    font-size: 0.85rem;
  }

  summary {
    cursor: pointer;
    font-family: var(--font-mono);
    color: var(--ink-muted);
  }

  .record {
    margin: 0.5rem 0 0;
    max-height: 12rem;
    overflow: auto;
    font-family: var(--font-mono);
    font-size: 0.75rem;
    background: var(--bg-sunken);
    border-radius: 8px;
    padding: 0.75rem;
    display: grid;
    gap: 0.35rem;
  }

  .record div {
    display: grid;
    grid-template-columns: 7rem 1fr;
    gap: 0.75rem;
  }

  .record dt {
    color: var(--ink-muted);
  }

  .shell-actions {
    padding: 0.9rem 1.5rem 1.5rem;
    justify-content: flex-end;
  }

  .timed-note {
    flex-basis: 100%;
    margin: 0;
    font-size: 0.85rem;
    color: var(--ink-muted);
  }
</style>
