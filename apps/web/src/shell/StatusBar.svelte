<script lang="ts">
  import type { BootMode, Session } from './contract';
  import type { ListedWindow, WindowStore } from './window-store.svelte';
  import StackTab from './StackTab.svelte';
  import NotificationBell from './NotificationBell.svelte';
  import type { ShellNotifications } from './notifications.svelte';

  interface Props {
    windows: WindowStore;
    session: Session;
    mode: BootMode;
    /** The guard setting, or `null` for a shell built without a guard. */
    profile: string | null;
    guardEvents: number;
    unread: number;
    onlauncher: () => void;
    onpanel: (kind: 'guard' | 'firewall' | 'messages' | 'settings' | 'downloads') => void;
    onsignout: () => void;
    /** The bell and its list; none when no module draws notifications. */
    notifications?: ShellNotifications | undefined;
    onnotificationsettings?: () => void;
  }

  const { windows, session, mode, profile, guardEvents, unread, onlauncher, onpanel, onsignout, notifications, onnotificationsettings = () => undefined }: Props = $props();
  // Off counts nothing, so the bar shows no count beside it.
  const guardLabel = $derived(profile === 'off' ? 'Guard · off' : `Guard · ${profile} · ${guardEvents}`);

  /** Below this width the empty workspace keeps the only launcher. */
  const COMPACT_QUERY = '(max-width: 720px)';

  let narrow = $state(false);
  // Wider than a phone the full bar can still not fit (a long name, every service, a preview badge);
  // then it drops words before it folds, so a crowded desktop keeps every control (D-084).
  let tight = $state(false);
  let crowded = $state(false);
  const compact = $derived(narrow || crowded);
  let bar: HTMLElement | undefined = $state();
  // The width each wider layout asked for, so the bar only leaves a state that has room for it.
  let fullNeeded = 0;
  let tightNeeded = 0;
  let menuOpen = $state(false);
  let accountOpen = $state(false);
  let tabs: HTMLUListElement | undefined = $state();
  const windowCount = $derived(`${windows.listed.length} ${windows.listed.length === 1 ? 'window' : 'windows'}`);

  const groups = $derived.by(() => {
    const grouped = new Map<string, ListedWindow[]>();
    for (const win of windows.listed) {
      const key = win.stack ? `stack:${win.stack.id}` : `window:${win.id}`;
      const members = grouped.get(key);
      if (members) members.push(win);
      else grouped.set(key, [win]);
    }
    return grouped;
  });

  $effect(() => {
    const query = matchMedia(COMPACT_QUERY);
    const update = (): void => {
      narrow = query.matches;
    };
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  });

  /**
   * A bar that does not fit drops words before it folds: the wordmark and the launcher's label go
   * first, then the controls fold into Menu. Each state is left only at a width that holds the
   * wider layout it returns to, so the bar cannot flip between two layouts that each want the room
   * the other frees (D-084).
   */
  function fit(): void {
    if (!bar || narrow) return;
    const overflows = bar.scrollWidth > bar.clientWidth + 1;
    if (crowded) {
      if (bar.clientWidth >= tightNeeded) crowded = false;
      return;
    }
    if (!tight) {
      if (!overflows) return;
      fullNeeded = bar.scrollWidth;
      tight = true;
      return;
    }
    if (overflows) {
      tightNeeded = bar.scrollWidth;
      crowded = true;
      return;
    }
    if (bar.clientWidth >= fullNeeded) tight = false;
  }

  $effect(() => {
    // Dropping words and folding both swap the bar's children, so the observer follows `compact`
    // and `tight` and watches the new ones.
    void compact;
    void tight;
    if (!bar) return;
    const observer = new ResizeObserver(fit);
    observer.observe(bar);
    for (const part of bar.children) observer.observe(part);
    return () => observer.disconnect();
  });

  $effect(() => {
    if (!compact) menuOpen = false;
  });

  $effect(() => {
    if (windows.focusedId !== null) tabs?.querySelector('.window-tab[aria-current="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });

  function closeMenus(): void {
    menuOpen = false;
    accountOpen = false;
  }

  function choose(action: () => void): void {
    closeMenus();
    action();
  }
</script>

{#snippet previewBadge()}
  {#if mode === 'preview'}<span class="shell-badge warn" title="Nothing here reaches the network">preview</span>{/if}
{/snippet}
{#snippet guardButton()}
  {#if profile}
    <button type="button" class="shell-button quiet" onclick={() => choose(() => onpanel('guard'))} aria-label="Guard: {profile}, {guardEvents} events">{guardLabel}</button>
  {/if}
{/snippet}
{#snippet firewallButton()}
  <button type="button" class="shell-button quiet" onclick={() => choose(() => onpanel('firewall'))}>Firewall</button>
{/snippet}
{#snippet messagesButton()}
  <button type="button" class="shell-button quiet" onclick={() => choose(() => onpanel('messages'))} aria-label="Messages, {unread} unread">Messages{#if unread} <span class="count">{unread}</span>{/if}</button>
{/snippet}
{#snippet downloadsButton()}
  <button type="button" class="shell-button quiet" onclick={() => choose(() => onpanel('downloads'))}>Downloads</button>
{/snippet}
{#snippet launchAndTabs()}
  <div class="launch-and-tabs" class:populated={windows.listed.length > 0}>
    <button type="button" class="shell-button primary" onclick={() => choose(onlauncher)} aria-keyshortcuts="Alt+/" aria-label="Open an applet"><span class="launch-word">{compact ? 'Open' : 'Open an applet'}</span><span class="launch-plus" aria-hidden="true">+</span></button>
    {#if windows.listed.length}
      <ul class="window-tabs" aria-label="Open windows" bind:this={tabs}>
        {#each groups as [key, members] (key)}
          {@const win = members[0]!}
          <li>
            {#if win.stack}
              <StackTab title={win.stack.title} {members} {windows} onopen={closeMenus} />
            {:else}
              {@const badge = windows.badgeOf(win.id)}
              <button type="button" class="shell-button window-tab" class:minimised={win.minimised} aria-current={windows.focusedId === win.id ? 'true' : undefined} title={win.title} onclick={() => choose(() => windows.focus(win.id))}>
                <span class="window-title">{win.title}</span>{#if badge}<span class="count">{badge}</span>{/if}
              </button>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  </div>
{/snippet}
{#snippet bell()}
  {#if notifications}<NotificationBell {notifications} {compact} onallsettings={onnotificationsettings} />{/if}
{/snippet}
<header class="status-bar" class:compact class:tight tabindex="-1" bind:this={bar}>
  <span class="shell-wordmark" aria-hidden="true">kernl</span>
  {#if compact}
    {@render launchAndTabs()}
    <div class="compact-right">
      {@render previewBadge()}
      {@render bell()}
      <button type="button" class="shell-button quiet" aria-expanded={menuOpen} aria-controls="shell-menu" aria-label="Menu{unread ? `, ${unread} unread` : ''}" onclick={() => (menuOpen = !menuOpen)}><span aria-hidden="true">☰</span>{#if !narrow} Menu{/if}{#if unread} <span class="count">{unread}</span>{/if}</button>
    </div>
    {#if menuOpen}
      <nav id="shell-menu" class="sheet" aria-label="Shell menu">
        <p class="shell-muted who">Workspace 1 · {windowCount}</p>
        {#if windows.canSwitchLayout}
          <button type="button" class="shell-button quiet" onclick={() => choose(() => windows.setLayout(windows.nextLayout.id))}>Layout: {windows.layout.label}</button>
        {/if}
        {@render guardButton()}
        {@render firewallButton()}
        {@render messagesButton()}
        {@render downloadsButton()}
        <p class="shell-muted who">{session.label}{#if session.readOnly} · read-only{/if}</p>
        <button type="button" class="shell-button quiet" onclick={() => choose(() => onpanel('settings'))}>Settings</button>
        <button type="button" class="shell-button quiet" onclick={() => choose(onsignout)}>Sign out</button>
      </nav>
    {/if}
  {:else}
    {@render launchAndTabs()}
    <div class="workspace" aria-label="Workspace">
      <span class="shell-muted">Workspace 1 · {windowCount}</span>
      {#if windows.canSwitchLayout}
        <button type="button" class="shell-button quiet" onclick={() => windows.setLayout(windows.nextLayout.id)} aria-label="Layout: {windows.layout.label}. Switch to {windows.nextLayout.label}">{windows.layout.label}</button>
      {/if}
    </div>
    <div class="right">
      {@render previewBadge()}
      {@render guardButton()}
      {@render firewallButton()}
      {@render messagesButton()}
      {@render downloadsButton()}
      {@render bell()}
      <details class="account" bind:open={accountOpen}>
        <summary class="shell-button quiet">{session.label}{#if session.readOnly} <span class="shell-badge">read-only</span>{/if}</summary>
        <div class="menu">
          <button type="button" class="shell-button quiet" onclick={() => choose(() => onpanel('settings'))}>Settings</button>
          <button type="button" class="shell-button quiet" onclick={() => choose(onsignout)}>Sign out</button>
        </div>
      </details>
    </div>
  {/if}
</header>

<style>
  .status-bar {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.4rem 0.75rem;
    min-height: 3rem;
    min-width: 0;
    background: color-mix(in srgb, var(--bg) 92%, transparent);
    border-bottom: 1px solid var(--line);
    z-index: 300;
    position: relative;
  }

  .status-bar.compact {
    gap: 0.5rem;
  }

  .shell-wordmark {
    font-family: var(--font-mono);
    font-weight: 500;
    letter-spacing: -0.02em;
  }

  .shell-button {
    white-space: nowrap;
  }

  .workspace {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-family: var(--font-mono);
    font-size: 0.78rem;
    /* Let fit() measure the controls before two groups can overlap inside the bar (D-084). */
    min-width: max-content;
    white-space: nowrap;
  }

  .launch-and-tabs {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    min-width: max-content;
  }

  .launch-and-tabs.populated {
    /* Room for the launcher and every tab: the strip never shrinks to a sliver, so a bar that
       cannot hold them drops words and then folds rather than hiding a tab (D-084). */
    flex: 1 0 auto;
    min-width: max-content;
  }

  /* A folded bar keeps the launcher and the tabs on the wordmark's row; the strip
     narrows and scrolls instead of pushing the controls into a second row (D-084). */
  .compact .launch-and-tabs {
    flex: 1 1 0;
    min-width: 0;
  }

  .compact .launch-and-tabs.populated {
    min-width: 0;
  }

  .compact .window-tabs {
    flex: 1 1 auto;
  }

  /* A tab is never wider than the room left beside the launcher and the services, so the
     strip always shows one whole tab and scrolls to the rest rather than drawing a sliver. */
  .compact .window-tabs > li {
    flex: 0 0 auto;
    min-width: 0;
    max-width: 100%;
  }

  .compact .window-tabs :global(.window-tab) {
    max-width: 100%;
  }

  .compact-right {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-shrink: 0;
    margin-left: auto;
  }

  .launch-and-tabs > .shell-button {
    flex-shrink: 0;
  }

  /* Switch launchers at the same breakpoint as the desktop, without waiting for matchMedia. */
  @media (max-width: 720px) {
    .launch-and-tabs:not(.populated) > .shell-button {
      display: none;
    }
  }

  .launch-plus {
    display: none;
  }

  /* A crowded bar keeps every control and drops the words that repeat what is already on screen:
     the wordmark, and the launcher's label becomes the plus it already carries (D-084). */
  .status-bar.tight:not(.compact) {
    gap: 0.5rem;
  }

  .status-bar.tight:not(.compact) .shell-wordmark {
    display: none;
  }

  .status-bar.tight:not(.compact) .launch-word {
    display: none;
  }

  .status-bar.tight:not(.compact) .launch-plus {
    display: inline;
  }

  /* Narrower than a tab and the word: the launcher keeps its meaning as a plus, and the
     strip gets the room to show one whole tab rather than a sliver (D-084). */
  @media (max-width: 400px) {
    .compact .launch-word {
      display: none;
    }

    .compact .launch-plus {
      display: inline;
    }
  }

  .window-tabs {
    list-style: none;
    display: flex;
    gap: 0.25rem;
    margin: 0;
    padding: 3px;
    min-width: 0;
    overflow-x: auto;
  }

  .window-tabs :global(.window-tab) {
    max-width: 10rem;
    border-radius: 0.6rem 0.6rem 0.3rem 0.3rem;
  }

  .window-tabs :global(.window-tab[aria-current='true']) {
    background: var(--accent-soft);
    border-color: var(--accent);
  }

  .window-tabs :global(.window-tab.minimised) {
    color: var(--ink-muted);
  }

  .window-title {
    line-height: 1.4;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .right {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    flex-shrink: 0;
    margin-left: auto;
  }

  .account summary {
    max-width: 14rem;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .count, .window-tabs :global(.count) {
    background: var(--accent);
    color: var(--accent-ink);
    border-radius: 999px;
    padding: 0 0.4rem;
    font-size: 0.7rem;
  }

  .account {
    position: relative;
  }

  .account summary {
    list-style: none;
  }

  .account summary::-webkit-details-marker {
    display: none;
  }

  .menu {
    position: absolute;
    right: 0;
    top: calc(100% + 0.25rem);
    display: grid;
    gap: 0.1rem;
    min-width: 10rem;
    padding: 0.3rem;
    background: var(--bg-raised);
    border: 1px solid var(--line-strong);
    border-radius: 12px;
    box-shadow: 0 12px 30px rgba(0, 0, 0, 0.3);
  }

  .sheet {
    position: absolute;
    left: 0;
    right: 0;
    top: 100%;
    display: grid;
    gap: 0.15rem;
    padding: 0.5rem 0.75rem 0.75rem;
    max-height: calc(100dvh - 100%);
    overflow: auto;
    background: var(--bg-raised);
    border-bottom: 1px solid var(--line-strong);
    box-shadow: 0 16px 30px rgba(0, 0, 0, 0.3);
  }

  .sheet .shell-button, .who {
    white-space: normal;
    overflow-wrap: anywhere;
    text-align: start;
  }

  .compact :global(.shell-button) {
    min-height: 44px;
  }

  .who {
    margin: 0 0 0.25rem;
    font-family: var(--font-mono);
    font-size: 0.78rem;
  }

  .menu .shell-button,
  .sheet .shell-button {
    justify-content: flex-start;
  }
</style>
