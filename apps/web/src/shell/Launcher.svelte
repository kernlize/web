<script lang="ts">
  import Publisher from './Publisher.svelte';
  import type { AppletPointer, AppletStack, AppletSummary, BootMode, CatalogEntry, MountPlan, ShellKernl, StackMember, StorageLike } from './contract';
  import AppletReview from './AppletReview.svelte';
  import AuthorsBrowser from './AuthorsBrowser.svelte';
  import AuthorView from './AuthorView.svelte';
  import InstalledApplets from './InstalledApplets.svelte';
  import { explainOpenFailure } from './launcher-reasons';
  import { forgetRecent, readRecent, rememberRecent, type RecentApplet } from './recent';
  import StackBrowser from './StackBrowser.svelte';
  import { stackMembers, startingStackChoices, type StackChoices, type StackGrantMember } from './stack-grants';
  import type { GrantChoices } from '@kernlize/ui-model';
  import { installStack, missedWords, openStack, resolveStack, type StackLookupProgress } from './stack-opening';
  import { entryPointsOf, isStackPointer, stackPointerOf, type StackAddress } from './stack-link';
  import StackReview from './StackReview.svelte';
  import StoreBrowser from './StoreBrowser.svelte';
  import ScrollBrowser from './ScrollBrowser.svelte';
  import OpenLoading from './OpenLoading.svelte';
  import { openLinkTarget, readOpenLink, type OpenLinkTarget } from './open-link';
  import type { WindowStack } from './window-store.svelte';

  interface Props {
    kernl: ShellKernl;
    mode: BootMode;
    storage: StorageLike;
    initialAddress?: string;
    onopen: (plan: MountPlan, stack?: WindowStack) => void;
    onopenmember: (member: StackGrantMember, choice: GrantChoices, remember: boolean, stack: WindowStack) => Promise<void>;
    onopenall: (problem: string | null) => void;
    /** Open Settings at the servers, where the scroll relays are. */
    onrelays?: () => void;
    /** Open someone's profile in the person's profile applet. */
    onperson?: (pubkey: string) => void;
  }

  const { kernl, mode, storage, initialAddress = '', onopen, onopenmember, onopenall, onrelays, onperson }: Props = $props();

  type Tab = 'store' | 'authors' | 'stacks' | 'scrolls' | 'installed' | 'recent';

  // The address the shell resolves stays in state; the search field is cleared once an applet is
  // found, so a raw address is never echoed back in the summary (D-006).
  let tab = $state<Tab>('store');
  let review = $state.raw<{ summary: AppletSummary; address: string; stack?: WindowStack | undefined } | null>(null);
  // A stack waiting for the person's answer: its applets are resolved and installed, none is planned yet.
  // `deferred` holds the support applets a link has not installed yet; they are installed on confirm (D-093).
  let pending = $state.raw<{ stack: AppletStack; members: readonly StackGrantMember[]; missed: number; deferred: readonly AppletSummary[] } | null>(null);
  let info = $state<string | null>(null);
  let busy = $state(false);
  /** The stack being looked up to open applets, not an install-only lookup. */
  let openingStack = $state<string | null>(null);
  let error = $state<string | null>(null);
  let recent = $state.raw<readonly RecentApplet[]>(readRecent(storage));
  // Whose applets the store shows, after their name was clicked in a listing or under Authors.
  let author = $state<string | null>(null);

  interface OpeningState {
    readonly target: OpenLinkTarget;
    readonly stack?: AppletStack | undefined;
    readonly looked: readonly StackLookupProgress[];
  }

  function openingOf(address: string): OpeningState | null {
    const target = readOpenLink(address, (input) => kernl.decodePointer(input));
    return target ? { target, looked: [] } : null;
  }

  /** The detailed loading screen a `?open=` link shows while its lookup runs (D-096). */
  let opening = $state.raw<OpeningState | null>(initialAddress ? openingOf(initialAddress) : null);
  const showAuthor = (pubkey: string): void => {
    info = null;
    error = null;
    author = pubkey;
  };

  /** Look up one applet and put it in front of the person, as the review that single applets get. */
  async function look(pointer: AppletPointer, shown: string, stack?: WindowStack): Promise<void> {
    info = null;
    error = null;
    busy = true;
    try {
      const summary = await kernl.resolve(pointer);
      review = { summary, address: pointer.kind === 'event' ? shown : summary.address, stack };
    } catch (reason) {
      error = explainOpenFailure(reason);
    } finally {
      busy = false;
    }
  }

  async function resolve(target: string, fromLink = false): Promise<void> {
    const address = target.trim();
    let pointer: AppletPointer;
    try {
      pointer = kernl.decodePointer(address);
    } catch (reason) {
      opening = null;
      error = explainOpenFailure(reason);
      return;
    }
    if (fromLink) opening = { target: openLinkTarget(pointer), looked: [] };
    try {
      if (isStackPointer(pointer)) await openStackAddress(pointer);
      else await look(pointer, address);
    } finally {
      if (fromLink) opening = null;
    }
  }

  /**
   * A stack shared as a link: look it up by its address and put the stack's own review in front of
   * the person, with the applets its publisher marked to start ticked. The same screen and the same
   * rule as the Stacks tab, so a link can open nothing the tab would not (D-093), but nothing is
   * installed until the person confirms: following a link is not choosing to install its applets.
   */
  async function openStackAddress(pointer: StackAddress): Promise<void> {
    info = null;
    error = null;
    busy = true;
    tab = 'stacks';
    try {
      const stack = await kernl.stacks.find(stackPointerOf(pointer));
      if (!stack) {
        error = explainOpenFailure('unavailable:stack');
        return;
      }
      if (opening) opening = { ...opening, stack };
      await reviewStack(stack, entryPointsOf(stack), true, (step) => {
        if (opening) opening = { ...opening, looked: [...opening.looked, step] };
      });
    } catch (reason) {
      error = explainOpenFailure(reason);
    } finally {
      busy = false;
    }
  }

  async function run(found: AppletSummary, address: string, stack?: WindowStack): Promise<void> {
    const plan = await kernl.plan(found);
    recent = rememberRecent(storage, { address, title: found.title, publisher: found.publisher });
    onopen(plan, stack);
  }

  /**
   * A stack the person picked in the Stacks tab. The button they pressed counted the applets that
   * open and the ones installed behind them, so the whole stack is installed now.
   */
  async function pickStack(stack: AppletStack, chosen: readonly StackMember[]): Promise<void> {
    await reviewStack(stack, chosen, false);
  }

  /**
   * Resolve every applet a stack names and put its review in front of the person. A stack picked in
   * the tab is installed at once; one that arrived in a link holds its installs until the person
   * confirms, so backing out of a link leaves Yours, and the intent handlers, as they were.
   */
  async function reviewStack(stack: AppletStack, chosen: readonly StackMember[], holds: boolean, onprogress?: (step: StackLookupProgress) => void): Promise<void> {
    review = null;
    info = null;
    error = null;
    busy = true;
    openingStack = chosen.length > 0 ? stack.id : null;
    try {
      const { found, missed } = await resolveStack(kernl, stack, onprogress);
      if (found.length === 0) {
        error = missedWords({ opened: 0, missed }, stack) ?? null;
        return;
      }
      const ticked = found.filter((entry) => chosen.some((member) => member.catalogId === entry.manifest.catalogId));
      if (!holds) installStack(kernl, found);
      const deferred = holds ? found.filter((entry) => !ticked.includes(entry)) : [];
      if (ticked.length === 0) {
        if (holds) {
          // The applets the publisher marked to start did not resolve, and a link does not install the rest unheard.
          error = missedWords({ opened: 0, missed: found.length }, stack) ?? null;
          return;
        }
        info = `${found.length} ${found.length === 1 ? 'applet is' : 'applets are'} installed. Open one from Yours, or let another applet ask for it.`;
        error = missed > 0 ? `${missed} of ${stack.members.length} applets could not be installed.` : null;
        return;
      }
      pending = { stack, members: stackMembers(kernl, ticked), missed, deferred };
    } catch (reason) {
      error = explainOpenFailure(reason);
    } finally {
      busy = false;
      openingStack = null;
    }
  }

  /** Open one applet of a stack on its own, through the review a single applet gets. */
  async function openMember(stack: AppletStack, member: StackMember): Promise<void> {
    await look({ kind: 'address', pubkey: member.pubkey, identifier: member.identifier, eventKind: member.eventKind, relays: member.relays }, member.ref, { id: stack.id, title: stack.title });
  }

  /** Install every applet of a stack, opening none of them: the whole stack waits in Yours. */
  async function installAll(stack: AppletStack): Promise<void> {
    await pickStack(stack, []);
  }

  /** Install one applet of a stack on its own, opening nothing. */
  async function installMember(_stack: AppletStack, member: StackMember): Promise<void> {
    info = null;
    error = null;
    busy = true;
    try {
      const summary = await kernl.resolve({ kind: 'address', pubkey: member.pubkey, identifier: member.identifier, eventKind: member.eventKind, relays: member.relays });
      kernl.install(summary);
      info = `${summary.title} is installed. Open it from Yours, or let another applet ask for it.`;
    } catch (reason) {
      error = explainOpenFailure(reason);
    } finally {
      busy = false;
    }
  }

  /** The person answered for the stack: write its grants and open the ticked applets in turn. */
  async function openPending(choices: StackChoices, remember: boolean): Promise<void> {
    const stack = pending;
    if (!stack) return;
    const { id, title } = stack.stack;
    const opening = await openStack(stack.members, (member, index) => onopenmember(member, choices[index]!, remember, { id, title }));
    // A stack from a link installs its support applets only here, once the person has answered for the ones that open.
    installStack(kernl, stack.deferred);
    pending = null;
    error = missedWords({ opened: opening.opened, missed: opening.missed + stack.missed }, stack.stack) ?? null;
    if (opening.opened > 0) onopenall(error);
  }

  $effect(() => {
    if (initialAddress) void resolve(initialAddress, true);
  });
</script>

<div class="launcher">
  {#if opening}
    <OpenLoading {kernl} target={opening.target} stack={opening.stack} looked={opening.looked} />
  {:else if pending}
    <StackReview
      stack={pending.stack}
      members={pending.members}
      choices={startingStackChoices(pending.members)}
      installs={pending.deferred.length}
      {storage}
      onback={() => (pending = null)}
      onconfirm={openPending}
    />
  {:else if review}
    {@const { summary, address, stack } = review}
    {#key review}
      <AppletReview {kernl} {summary} {storage} {onperson} action="Run" onback={() => (review = null)} onconfirm={(found) => run(found, address, stack)} />
    {/key}
  {:else if author}
    {#if error}<p class="shell-error" role="alert">{error}</p>{/if}
    {#key author}
      <AuthorView {kernl} pubkey={author} {busy} onpick={(entry: CatalogEntry) => resolve(entry.address)} onaddress={resolve} onprofile={(pubkey) => onperson?.(pubkey)} onback={() => (author = null)} />
    {/key}
  {:else}
    <div class="tabs" role="tablist" aria-label="Applets">
      <button type="button" role="tab" aria-selected={tab === 'store'} class:on={tab === 'store'} onclick={() => (tab = 'store')}>Store</button>
      <button type="button" role="tab" aria-selected={tab === 'authors'} class:on={tab === 'authors'} onclick={() => (tab = 'authors')}>Authors</button>
      <button type="button" role="tab" aria-selected={tab === 'stacks'} class:on={tab === 'stacks'} onclick={() => (tab = 'stacks')}>Stacks</button>
      <button type="button" role="tab" aria-selected={tab === 'scrolls'} class:on={tab === 'scrolls'} onclick={() => (tab = 'scrolls')}>Scrolls</button>
      <button type="button" role="tab" aria-selected={tab === 'installed'} class:on={tab === 'installed'} onclick={() => (tab = 'installed')}>Yours</button>
      {#if recent.length}
        <button type="button" role="tab" aria-selected={tab === 'recent'} class:on={tab === 'recent'} onclick={() => (tab = 'recent')}>Recent</button>
      {/if}
    </div>
    {#if error}<p class="shell-error" role="alert">{error}</p>{/if}
    {#if info}<p class="shell-muted" role="status">{info}</p>{/if}

    {#if tab === 'store'}
      {#if mode === 'preview'}<p class="shell-muted" role="note">The preview never reaches the network, so the store shows its three sample applets. Sign in to the live shell to browse every published applet.</p>{/if}
      <StoreBrowser {kernl} {busy} onpick={(entry: CatalogEntry) => resolve(entry.address)} onaddress={resolve} onchangescroll={() => (tab = 'scrolls')} onperson={showAuthor} />
    {:else if tab === 'authors'}
      <AuthorsBrowser {kernl} onauthor={showAuthor} />
    {:else if tab === 'scrolls'}
      {#if mode === 'preview'}<p class="shell-muted" role="note">The preview never reaches the network, so Scrolls shows the built-in and two samples.</p>{/if}
      <ScrollBrowser {kernl} {onrelays} onused={() => (tab = 'store')} />
    {:else if tab === 'stacks'}
      <StackBrowser {kernl} {busy} opening={openingStack} onopenstack={pickStack} oninstallstack={installAll} onopenmember={openMember} oninstallmember={installMember} />
    {:else if tab === 'installed'}
      <InstalledApplets {kernl} {mode} {busy} onopen={resolve} />
    {:else}
      <ul class="shell-list">
        {#each recent as entry (entry.address)}
          <li class="shell-card row">
            <div>
              <h4>{entry.title}</h4>
              <p class="shell-muted"><Publisher {kernl} applet={entry} onperson={showAuthor} avatar /></p>
            </div>
            <div class="shell-actions">
              <button type="button" class="shell-button" onclick={() => resolve(entry.address)} disabled={busy}>Open</button>
              <button type="button" class="shell-button quiet" onclick={() => (recent = forgetRecent(storage, entry.address))} aria-label="Forget {entry.title}">Forget</button>
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
</div>

<style>
  /* The window centres what it holds; the launcher fills it, so a short list keeps the window's width. */
  .launcher {
    width: 100%;
  }

  .tabs {
    display: flex;
    gap: 0.25rem;
    border-bottom: 1px solid var(--line);
    margin-bottom: 1rem;
    /* Six tabs are wider than a phone: the row scrolls sideways rather than pushing the window wider. */
    overflow-x: auto;
    scrollbar-width: none;
  }

  .tabs button {
    font: inherit;
    background: transparent;
    color: var(--ink-muted);
    border: 0;
    border-bottom: 2px solid transparent;
    padding: 0.4rem 0.75rem;
    cursor: pointer;
    flex: none;
  }

  .tabs button.on {
    color: var(--ink);
    border-bottom-color: var(--accent);
  }

  .mono {
    font-family: var(--font-mono);
    font-size: 0.8rem;
  }

  .row {
    grid-template-columns: 1fr auto;
    align-items: center;
  }
</style>
