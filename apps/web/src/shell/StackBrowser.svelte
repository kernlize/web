<script lang="ts">
  import type { AppletStack, ShellKernl, StackMember } from './contract';
  import PersonName from './PersonName.svelte';
  import { abbreviate } from './contract';
  import { entryPointsOf, stackAddress, stackLink } from './stack-link';
  import { stackInstallLabel, stackInstallWords, stackOpenLabel, stackOpenWords } from './stack-words';

  interface Props {
    kernl: ShellKernl;
    busy?: boolean;
    /** The `id` of the stack whose applets are being looked up, if one is. */
    opening?: string | null;
    /** Open the applets this stack has ticked; the rest are installed, not opened. */
    onopenstack: (stack: AppletStack, chosen: readonly StackMember[]) => void;
    /** Install every applet of a stack and open none of them. */
    oninstallstack: (stack: AppletStack) => void;
    /** Open one applet of a stack on its own, through the review that single applets get. */
    onopenmember: (stack: AppletStack, member: StackMember) => void;
    /** Install one applet of a stack on its own, opening nothing. */
    oninstallmember: (stack: AppletStack, member: StackMember) => void;
  }

  const { kernl, busy = false, opening = null, onopenstack, oninstallstack, onopenmember, oninstallmember }: Props = $props();

  let stacks = $state.raw<readonly AppletStack[] | null>(null);
  let failed = $state(false);
  /** Stacks whose applet list is showing. */
  let open = $state<readonly string[]>([]);
  /** What the person ticked, where they changed it; a stack's entry points are ticked until they do. */
  let ticks = $state<Readonly<Record<string, readonly string[]>>>({});
  /** Stacks whose address is showing, so a link can be had without leaving the tab. */
  let shared = $state<readonly string[]>([]);
  /** The last thing copied, as `<stack id>:<what>`, so its button says it went. */
  let copied = $state('');

  $effect(() => {
    const listing = kernl.stacks.stream().subscribe({
      next: (found) => (stacks = found),
      error: () => {
        failed = stacks === null || stacks.length === 0;
        stacks ??= [];
      },
      complete: () => (stacks ??= []),
    });
    return () => listing.unsubscribe();
  });

  function toggle(id: string): void {
    open = open.includes(id) ? open.filter((entry) => entry !== id) : [...open, id];
  }

  function toggleAddress(id: string): void {
    shared = shared.includes(id) ? shared.filter((entry) => entry !== id) : [...shared, id];
  }

  /** Hand over a stack's address, or a link that opens it, on the clipboard (D-006). */
  async function copy(stack: AppletStack, what: 'address' | 'link'): Promise<void> {
    await navigator.clipboard?.writeText(what === 'address' ? stackAddress(stack) : stackLink(stack, location.origin));
    copied = `${stack.id}:${what}`;
  }

  /** A member named the way its publisher named it: the manifest's `d`, or its key for a root applet. */
  const memberWords = (member: StackMember): string => (member.identifier === '' ? abbreviate(member.pubkey) : member.identifier);

  /** The applets to tick: the stack's entry points, or every member when its publisher marked none (D-073). */
  const defaultsOf = (stack: AppletStack): readonly string[] => entryPointsOf(stack).map((member) => member.ref);

  const chosenOf = (stack: AppletStack): readonly string[] => ticks[stack.id] ?? defaultsOf(stack);
  const isMarked = (stack: AppletStack): boolean => stack.members.some((member) => member.start);

  function tick(stack: AppletStack, member: StackMember, on: boolean): void {
    const chosen = chosenOf(stack);
    const next = on ? [...chosen, member.ref] : chosen.filter((ref) => ref !== member.ref);
    ticks = { ...ticks, [stack.id]: next };
  }

  function chosenMembers(stack: AppletStack): readonly StackMember[] {
    const chosen = chosenOf(stack);
    return stack.members.filter((member) => chosen.includes(member.ref));
  }

  const stackWords = (stack: AppletStack): string => `${stack.members.length} ${stack.members.length === 1 ? 'applet' : 'applets'}`;
</script>

<div class="stacks">
  {#if stacks === null}
    <p class="shell-muted" role="status">Looking for stacks…</p>
  {:else if failed}
    <p class="shell-error" role="alert">The stacks could not be reached. You can still open an applet by its address.</p>
  {:else if stacks.length === 0}
    <p class="shell-muted" role="status">No stacks of applets have been published yet. A stack is a list someone published that names several applets at once.</p>
  {:else}
    <p class="shell-muted small">{stacks.length} {stacks.length === 1 ? 'stack' : 'stacks'} shared by the people who publish applets. Every applet in a stack is installed; the ones you tick are opened.</p>
    <ul class="shell-list" aria-label="Stacks">
      {#each stacks as stack (stack.id)}
        {@const shown = open.includes(stack.id)}
        {@const chosen = chosenOf(stack)}
        <li class="shell-card stack">
          <div class="head">
            <div class="text">
              <div class="titled">
                <h4>{stack.title}</h4>
                <button
                  type="button"
                  class="shell-button quiet info"
                  aria-expanded={shared.includes(stack.id)}
                  aria-controls="address-{stack.id}"
                  aria-label="Info for {stack.title}"
                  onclick={() => toggleAddress(stack.id)}
                >
                  Info
                </button>
              </div>
              <p class="shell-muted">by <PersonName {kernl} pubkey={stack.publisher} /> · {stackWords(stack)}</p>
              {#if stack.description}<p class="description">{stack.description}</p>{/if}
            </div>
            <div class="shell-actions">
              <button
                type="button"
                class="shell-button primary"
                onclick={() => onopenstack(stack, chosenMembers(stack))}
                disabled={busy}
                aria-label={stackOpenLabel(stack.title, chosen.length, stack.members.length)}
              >
                {opening === stack.id ? 'Opening…' : stackOpenWords(chosen.length, stack.members.length)}
              </button>
              {#if chosen.length > 0}
                <button
                  type="button"
                  class="shell-button"
                  onclick={() => oninstallstack(stack)}
                  disabled={busy}
                  aria-label={stackInstallLabel(stack.title, stack.members.length)}
                >
                  {stackInstallWords(stack.members.length)}
                </button>
              {/if}
              <button type="button" class="shell-button quiet disclosure" aria-expanded={shown} aria-controls="members-{stack.id}" onclick={() => toggle(stack.id)}>
                <span class="caret" class:shown aria-hidden="true">▾</span> Show applets
              </button>
            </div>
          </div>
          {#if shared.includes(stack.id)}
            <div class="address" id="address-{stack.id}">
              <p class="shell-muted small">Its address opens this stack from a link, with the applets its publisher starts; nobody installs anything until they confirm.</p>
              <div class="shell-actions">
                <button type="button" class="shell-button quiet" onclick={() => copy(stack, 'address')} aria-label="Copy the address of {stack.title}">
                  {copied === `${stack.id}:address` ? 'Copied' : 'Copy address'}
                </button>
                <button type="button" class="shell-button quiet" onclick={() => copy(stack, 'link')} aria-label="Copy a link to {stack.title}">
                  {copied === `${stack.id}:link` ? 'Copied' : 'Copy link'}
                </button>
              </div>
            </div>
          {/if}
          {#if shown}
            <ul class="members" id="members-{stack.id}" aria-label="Applets in {stack.title}">
              {#each stack.members as member (member.ref)}
                {@const on = chosen.includes(member.ref)}
                <li>
                  <label class="pick">
                    <input type="checkbox" checked={on} onchange={(event) => tick(stack, member, event.currentTarget.checked)} />
                    <span class="mono">{memberWords(member)}</span>
                    {#if member.start}<span class="entry">starts</span>{/if}
                  </label>
                  <div class="shell-actions">
                    <button type="button" class="shell-button quiet open-one" onclick={() => onopenmember(stack, member)} disabled={busy} aria-label="Open {memberWords(member)} on its own">Open</button>
                    <button type="button" class="shell-button quiet open-one" onclick={() => oninstallmember(stack, member)} disabled={busy} aria-label="Install {memberWords(member)} without opening it">Install</button>
                  </div>
                </li>
              {/each}
            </ul>
            {#if isMarked(stack)}
              <p class="shell-muted small">Its publisher marked which applets to start with.</p>
            {/if}
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .stack {
    display: block;
  }

  .head {
    display: grid;
    grid-template-columns: 1fr auto;
    align-items: center;
    gap: 0.75rem;
  }

  /* The arrow turns when the list is showing, so the button keeps its words. */
  .caret {
    display: inline-block;
    transition: transform 140ms var(--ease);
  }

  @media (prefers-reduced-motion: reduce) {
    .caret { transition: none; }
  }

  @media (max-width: 540px) {
    .head { grid-template-columns: 1fr; }
  }

  .caret.shown {
    transform: rotate(180deg);
  }

  .address {
    display: grid;
    gap: 0.4rem;
    margin-top: 0.5rem;
    padding-top: 0.5rem;
    border-top: 1px solid var(--line);
    min-width: 0;
  }

  .address p {
    margin: 0;
    overflow-wrap: anywhere;
  }

  .titled {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    min-width: 0;
  }

  .titled h4 {
    margin: 0;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .info {
    padding: 0 0.45rem;
    font-size: 0.78rem;
    line-height: 1.6;
    flex: none;
  }

  .members {
    list-style: none;
    margin: 0.5rem 0 0;
    padding: 0;
    display: grid;
    gap: 0.2rem;
  }

  .members li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    border-top: 1px solid var(--line);
    padding: 0.25rem 0;
  }

  .pick {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    cursor: pointer;
  }

  .entry {
    font-size: 0.7rem;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--ink-muted);
  }

  .open-one {
    padding: 0.15rem 0.6rem;
    font-size: 0.8rem;
  }
</style>
