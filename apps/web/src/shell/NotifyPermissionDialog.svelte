<script lang="ts">
  import type { Ask, NotifyPermissionAnswer } from '@kernlize/kernel';
  import { shortId } from './contract';
  import { trapFocus } from './focus-trap';

  interface Props {
    ask: Ask<'notify.permission'>;
    onanswer: (answer: NotifyPermissionAnswer) => void;
  }

  const { ask, onanswer }: Props = $props();
  let laterButton = $state<HTMLButtonElement | null>(null);
</script>

<div class="backdrop">
  <section class="dialog" role="dialog" aria-modal="true" aria-labelledby="notify-ask-title" aria-describedby="notify-ask-body" {@attach trapFocus(() => laterButton)}>
    <h2 id="notify-ask-title">{ask.defaultText.title}</h2>
    <p id="notify-ask-body" class="body">{ask.defaultText.body}</p>
    <dl class="lines">
      {#if ask.facts.kind}<div><dt>Kind</dt><dd>{ask.facts.kind.label}</dd></div>{/if}
      {#if ask.applet}<div><dt>Applet</dt><dd><span class="shell-badge">{shortId(ask.applet.hash)}</span></dd></div>{/if}
    </dl>
    <div class="shell-actions">
      <button type="button" class="shell-button quiet" onclick={() => onanswer('never')}>Never</button>
      <button type="button" class="shell-button" bind:this={laterButton} onclick={() => onanswer('later')}>Not now</button>
      <button type="button" class="shell-button primary" onclick={() => onanswer('allow')}>Allow</button>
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
    place-items: center;
    padding: 1rem;
  }

  .dialog {
    width: min(100%, 28rem);
    background: var(--bg-raised);
    border: 1px solid var(--line-strong);
    border-top: 3px solid var(--ok);
    border-radius: var(--radius);
    padding: 1.25rem 1.5rem 1.5rem;
    display: grid;
    gap: 0.8rem;
    box-shadow: 0 30px 80px rgba(0, 0, 0, 0.45);
  }

  h2 {
    margin: 0;
    font-size: 1.3rem;
  }

  .body {
    margin: 0;
    color: var(--ink-muted);
    font-size: 0.92rem;
  }

  .lines {
    margin: 0;
    display: grid;
  }

  .lines > div {
    display: grid;
    grid-template-columns: 6rem 1fr;
    gap: 1rem;
    padding: 0.5rem 0;
    border-top: 1px solid var(--line);
  }

  dt {
    color: var(--ink-muted);
    font-size: 0.9rem;
  }

  dd {
    margin: 0;
    font-family: var(--font-mono);
    font-size: 0.82rem;
  }

  .shell-actions {
    justify-content: flex-end;
  }
</style>
