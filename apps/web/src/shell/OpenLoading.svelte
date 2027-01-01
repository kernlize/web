<script lang="ts">
  import type { AppletStack, ShellKernl } from './contract';
  import { abbreviate } from './contract';
  import PersonName from './PersonName.svelte';
  import { openLinkName, relayHintWords, stackMemberWords, type OpenLinkTarget } from './open-link';
  import { entryPointsOf } from './stack-link';
  import type { StackLookupProgress } from './stack-opening';

  interface Props {
    kernl: ShellKernl;
    /** What the link named before any lookup answered. */
    target: OpenLinkTarget;
    /** The stack, once its address answered. */
    stack?: AppletStack | undefined;
    /** Each applet lookup that has settled, in the stack's order. */
    looked: readonly StackLookupProgress[];
  }

  const { kernl, target, stack, looked }: Props = $props();

  const name = $derived(openLinkName(target));
  const hints = $derived(relayHintWords(target.relays));
  const appletKind = $derived(target.builtin ? 'Comes with kernl' : target.pinned ? 'Pinned version' : target.identifier === '' ? 'Root applet' : 'Published applet');
  const heading = $derived(target.kind === 'stack' ? (stack ? `Looking up the applets in ${stack.title}` : `Looking for ${name}`) : target.builtin ? 'Opening an applet that comes with kernl' : `Looking for ${name}`);
  const lede = $derived(
    target.kind === 'stack'
      ? stack
        ? 'Every applet the stack names is checked before its permissions are shown. Nothing is installed or opened until you say so.'
        : 'Once the stack is found, the shell checks every applet it names before showing what they ask for. Nothing is installed or opened until you say so.'
      : target.builtin
        ? 'This applet is built into the shell. It starts from the copy kernl ships, and asks for your answer before anything runs.'
        : "The shell is asking the applet's relays for its signed release, then checking who published it and what it asks for. Nothing runs until you say so.",
  );

  const checked = $derived(looked.length);
  const missed = $derived(looked.filter((step) => step.missed).length);
  const percent = $derived(stack && stack.members.length > 0 ? Math.round((checked / stack.members.length) * 100) : 0);
  const relayWords = $derived(
    target.kind === 'stack'
      ? hints
        ? `${hints} (then the shell's stack relays)`
        : "The shell's stack relays"
      : target.builtin
        ? 'None needed'
        : hints
          ? `${hints} (then the shell's applet relays)`
          : "The shell's applet relays",
  );

  function stepOf(ref: string): StackLookupProgress | undefined {
    return looked.find((step) => step.member.ref === ref);
  }

  function stateWords(index: number, done: StackLookupProgress | undefined): string {
    if (done) return done.missed ? 'Not found' : 'Checked';
    return index === checked ? 'Checking…' : 'Waiting';
  }
</script>

<section class="opening" role="region" aria-label="Opening from a link" aria-busy="true" data-opening={target.kind}>
  <div class="lead">
    <span class="spinner" aria-hidden="true"></span>
    <p class="eyebrow">Opening from a link</p>
    <h3>{heading}</h3>
    <p class="lede">{lede}</p>
  </div>

  {#if target.kind === 'applet'}
    <dl class="facts">
      <div><dt>What</dt><dd>{appletKind}</dd></div>
      <div><dt>Name</dt><dd class="mono">{name}</dd></div>
      <div>
        <dt>Publisher</dt>
        <dd>
          {#if target.builtin}Comes with kernl
          {:else if target.publisher}<PersonName {kernl} pubkey={target.publisher} avatar />
          {:else}Named by the release's signature{/if}
        </dd>
      </div>
      <div><dt>Relays</dt><dd>{relayWords}</dd></div>
    </dl>
    <!-- Not `stage`: the landing page's motion stylesheet pins and hides any `.stage` element. -->
    <p class="status" role="status"><span class="pulse" aria-hidden="true"></span>{target.builtin ? 'Starting the signed copy…' : 'Looking for the signed release and checking its identity…'}</p>
  {:else if stack}
    {@const total = stack.members.length}
    {@const opens = entryPointsOf(stack).length}
    <div class="stack-head">
      <p class="by">by <PersonName {kernl} pubkey={stack.publisher} avatar /></p>
      {#if stack.description}<p class="description">{stack.description}</p>{/if}
      <p class="count">
        {total} {total === 1 ? 'applet' : 'applets'} · {opens} {opens === 1 ? 'opens' : 'open'} · {checked} of {total} checked{#if missed > 0} · {missed} not found{/if}
      </p>
      <div class="bar" role="progressbar" aria-label="Checking the stack's applets" aria-valuemin="0" aria-valuemax={total} aria-valuenow={checked}>
        <span style:width="{percent}%"></span>
      </div>
    </div>
    <ul class="members" aria-label="Applets in {stack.title}">
      {#each stack.members as member, index (member.ref)}
        {@const done = stepOf(member.ref)}
        <li class:checked={done && !done.missed} class:missed={done?.missed} class:checking={!done && index === checked}>
          <span class="name">{stackMemberWords(member, done?.summary?.title)}</span>
          {#if member.start}<span class="start">starts</span>{/if}
          <span class="state">{stateWords(index, done)}</span>
        </li>
      {/each}
    </ul>
    <p class="status" role="status">
      <span class="pulse" aria-hidden="true"></span>
      {checked < total ? `Checking applet ${Math.min(checked + 1, total)} of ${total}…` : 'Every applet is checked. Showing what they ask for…'}
    </p>
  {:else}
    <dl class="facts">
      <div><dt>What</dt><dd>Stack of applets</dd></div>
      <div><dt>Name</dt><dd class="mono">{name}</dd></div>
      <div>
        <dt>Publisher</dt>
        <dd>{#if target.publisher}<PersonName {kernl} pubkey={target.publisher} avatar />{:else}Named by the stack's signature{/if}</dd>
      </div>
      <div><dt>Relays</dt><dd>{relayWords}</dd></div>
    </dl>
    <p class="status" role="status"><span class="pulse" aria-hidden="true"></span>Looking for the stack…</p>
  {/if}
</section>

<style>
  .opening {
    display: grid;
    gap: 1rem;
    width: 100%;
    max-width: 44rem;
    margin: 0 auto;
    align-content: start;
    text-align: left;
  }

  .lead {
    display: grid;
    gap: 0.35rem;
    justify-items: start;
  }

  .spinner {
    width: 2rem;
    height: 2rem;
    border-radius: 50%;
    border: 3px solid var(--line-strong);
    border-top-color: var(--accent);
    animation: turn 800ms linear infinite;
  }

  .eyebrow {
    margin: 0.25rem 0 0;
    font-family: var(--font-mono);
    font-size: 0.72rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--ink-muted);
  }

  h3 {
    margin: 0;
    font-size: 1.35rem;
    overflow-wrap: anywhere;
  }

  .lede,
  .description,
  .by,
  .count,
  .status {
    margin: 0;
  }

  .lede,
  .description,
  .by,
  .count {
    color: var(--ink-muted);
    font-size: 0.92rem;
  }

  .description,
  .lede {
    overflow-wrap: anywhere;
  }

  .facts {
    margin: 0;
    display: grid;
    border-top: 1px solid var(--line);
  }

  .facts > div {
    display: grid;
    grid-template-columns: minmax(5.5rem, auto) minmax(0, 1fr);
    gap: 0.75rem;
    align-items: baseline;
    padding: 0.5rem 0;
    border-bottom: 1px solid var(--line);
  }

  .facts dt {
    color: var(--ink-muted);
    font-size: 0.82rem;
  }

  .facts dd {
    margin: 0;
    min-width: 0;
    font-size: 0.9rem;
    overflow-wrap: anywhere;
  }

  .mono {
    font-family: var(--font-mono);
    font-size: 0.82rem;
  }

  .status {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    font-family: var(--font-mono);
    font-size: 0.78rem;
    color: var(--ink-muted);
  }

  .pulse {
    width: 0.55rem;
    height: 0.55rem;
    flex: none;
    border-radius: 50%;
    background: var(--accent);
    animation: pulse 1s ease-in-out infinite;
  }

  .stack-head {
    display: grid;
    gap: 0.45rem;
  }

  .bar {
    height: 0.45rem;
    border-radius: 999px;
    background: var(--bg-sunken);
    border: 1px solid var(--line);
    overflow: hidden;
  }

  .bar span {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--accent);
    transition: width 180ms var(--ease);
  }

  .members {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    border-top: 1px solid var(--line);
  }

  .members li {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.35rem 0.5rem;
    padding: 0.5rem 0;
    border-bottom: 1px solid var(--line);
  }

  .members .name {
    min-width: 0;
    flex: 1;
    overflow-wrap: anywhere;
    font-size: 0.92rem;
  }

  .members .start {
    font-family: var(--font-mono);
    font-size: 0.66rem;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--accent);
  }

  .members .state {
    font-family: var(--font-mono);
    font-size: 0.72rem;
    color: var(--ink-muted);
    white-space: nowrap;
  }

  .members li.checked .state {
    color: var(--ok);
  }

  .members li.missed .state {
    color: #e07a5f;
  }

  .members li.checking .state {
    color: var(--accent);
  }

  @keyframes turn {
    to { transform: rotate(360deg); }
  }

  @keyframes pulse {
    50% { opacity: 0.25; }
  }

  @media (prefers-reduced-motion: reduce) {
    .spinner,
    .pulse {
      animation: none;
    }

    .bar span {
      transition: none;
    }
  }
</style>
