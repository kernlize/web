<script lang="ts">
  import type { FirewallChoice, FirewallPrompt } from './contract';
  import { shortId } from './contract';
  import { choiceWords, firewallLines, firewallNote, firewallTitle } from './firewall-words';
  import { trapFocus } from './focus-trap';

  interface Props {
    prompt: Pick<FirewallPrompt, 'summary'>;
    /** How many more questions wait behind this one. */
    waiting: number;
    onanswer: (choice: FirewallChoice | undefined) => void;
  }

  const { prompt, waiting, onanswer }: Props = $props();
  const summary = $derived(prompt.summary);
  const allows = $derived(summary.choices.filter((choice) => choice !== 'deny'));
  let denyButton = $state<HTMLButtonElement | null>(null);
</script>

<div class="backdrop">
  <section class="dialog" role="dialog" aria-modal="true" aria-labelledby="firewall-title" aria-describedby="firewall-lines firewall-note" data-kind={summary.kind} {@attach trapFocus(() => denyButton)}>
    <div class="body">
      <p class="who">
        <span class="shell-badge">{shortId(summary.applet.identity.hash)}</span>
        {summary.applet.title} wants to
        <span class="shell-badge warn">firewall</span>
      </p>
      <h2 id="firewall-title">{firewallTitle(summary)}</h2>
      <dl id="firewall-lines" class="lines">
        {#each firewallLines(summary) as line, index (index)}
          <div><dt>{line.label}</dt><dd>{line.value}</dd></div>
        {/each}
      </dl>
      <p id="firewall-note" class="shell-muted note">{firewallNote(summary.kind)}</p>
      {#if waiting > 0}<p class="shell-muted note" role="status">{waiting} more {waiting === 1 ? 'question is' : 'questions are'} waiting.</p>{/if}
    </div>
    <div class="shell-actions">
      <button type="button" class="shell-button" bind:this={denyButton} onclick={() => onanswer('deny')}>{choiceWords('deny', summary.kind)}</button>
      {#each allows as choice, index (choice)}
        <button type="button" class="shell-button" class:primary={index === 0} onclick={() => onanswer(choice)}>{choiceWords(choice, summary.kind)}</button>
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

  /* Applets choose the hosts and names a question shows, so nothing in it may widen the dialog or push the answers off screen: text wraps anywhere, and the body scrolls above actions that stay put. */
  .dialog {
    width: min(100%, 30rem);
    max-height: 100%;
    display: grid;
    grid-template: minmax(0, 1fr) auto / minmax(0, 1fr);
    overflow-wrap: anywhere;
    background: var(--bg-raised);
    border: 1px solid var(--line-strong);
    border-top: 3px solid var(--accent);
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
    grid-template-columns: 6rem 1fr;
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
  }

  .note {
    margin: 0;
    font-size: 0.85rem;
  }

  .shell-actions {
    padding: 0.9rem 1.5rem 1.5rem;
    justify-content: flex-end;
  }
</style>
