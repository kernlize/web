<script lang="ts">
  import type { BootMode, Session } from './contract';
  import type { WindowStore } from './window-store.svelte';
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

  /** Below this width the bar leaves the launcher to the workspace. */
  const COMPACT_QUERY = '(max-width: 720px)';

  let narrow = $state(false);
  // Wider than a phone the full bar can still not fit (a long name, every service, a preview badge);
  // then it folds too, so nothing on it is ever pushed past the edge of the window (D-084).
  let crowded = $state(false);
  const compact = $derived(narrow || crowded);
  let bar: HTMLElement | undefined = $state();
  let needed = 0;
  let menuOpen = $state(false);
  let accountOpen = $state(false);
  const minimised = $derived(windows.listed.filter((win) => win.minimised));
  const windowCount = $derived(`${windows.listed.length} ${windows.listed.length === 1 ? 'window' : 'windows'}`);

  $effect(() => {
    const query = matchMedia(COMPACT_QUERY);
    const update = (): void => {
      narrow = query.matches;
    };
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  });

  /** Fold when the full bar overflows; unfold once the bar is as wide as the full bar needed. */
  function fit(): void {
    if (!bar) return;
    if (!crowded && !narrow && bar.scrollWidth > bar.clientWidth + 1) {
      needed = bar.scrollWidth;
      crowded = true;
    } else if (crowded && bar.clientWidth >= needed) {
      crowded = false;
    }
  }

  $effect(() => {
    // Folding swaps the bar's children, so the observer follows `compact` and watches the new ones.
    void compact;
    if (!bar) return;
    const observer = new ResizeObserver(fit);
    observer.observe(bar);
    for (const part of bar.children) observer.observe(part);
    return () => observer.disconnect();
  });

  $effect(() => {
    if (!compact) menuOpen = false;
  });

  function choose(action: () => void): void {
    menuOpen = false;
    accountOpen = false;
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
{#snippet bell()}
  {#if notifications}<NotificationBell {notifications} {compact} onallsettings={onnotificationsettings} />{/if}
{/snippet}
{#snippet dock()}
  {#if minimised.length}
    {#if compact}<p class="shell-muted who">Minimised windows</p>{/if}
    <ul class="dock" aria-label="Minimised windows">
      {#each minimised as win (win.id)}
        <li><button type="button" class="shell-button quiet" onclick={() => choose(() => windows.focus(win.id))}>{win.title}{#if windows.badgeOf(win.id)} <span class="count">{windows.badgeOf(win.id)}</span>{/if}</button></li>
      {/each}
    </ul>
  {/if}
{/snippet}

<header class="status-bar" class:compact tabindex="-1" bind:this={bar}>
  <span class="wordmark" aria-hidden="true">kernl</span>
  {#if compact}
    <span class="spacer"></span>
    {@render previewBadge()}
    {@render bell()}
    <button type="button" class="shell-button quiet" aria-expanded={menuOpen} aria-controls="shell-menu" onclick={() => (menuOpen = !menuOpen)}><span aria-hidden="true">☰</span> Menu{#if unread} <span class="count">{unread}</span>{/if}</button>
    {#if menuOpen}
      <nav id="shell-menu" class="sheet" aria-label="Shell menu">
        {#if windows.listed.length}
          <button type="button" class="shell-button primary" onclick={() => choose(onlauncher)} aria-keyshortcuts="Alt+/" aria-label="Open an applet">Open an applet</button>
        {/if}
        <p class="shell-muted who">Workspace 1 · {windowCount}</p>
        {#if windows.canSwitchLayout}
          <button type="button" class="shell-button quiet" onclick={() => choose(() => windows.setLayout(windows.nextLayout.id))}>Layout: {windows.layout.label}</button>
        {/if}
        {#each windows.listed.filter((win) => !win.minimised) as win (win.id)}
          <button type="button" class="shell-button quiet" aria-label="Switch to {win.title}" onclick={() => choose(() => windows.focus(win.id))}>{win.title}{#if windows.badgeOf(win.id)} <span class="count">{windows.badgeOf(win.id)}</span>{/if}</button>
        {/each}
        {@render dock()}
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
    <button type="button" class="shell-button primary" onclick={() => choose(onlauncher)} aria-keyshortcuts="Alt+/" aria-label="Open an applet">Open an applet</button>
    <div class="workspace" aria-label="Workspace">
      <span class="shell-muted">Workspace 1 · {windowCount}</span>
      {#if windows.canSwitchLayout}
        <button type="button" class="shell-button quiet" onclick={() => windows.setLayout(windows.nextLayout.id)} aria-label="Layout: {windows.layout.label}. Switch to {windows.nextLayout.label}">{windows.layout.label}</button>
      {/if}
      {@render dock()}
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

  .wordmark {
    font-family: var(--font-mono);
    font-weight: 500;
    letter-spacing: -0.02em;
  }

  .shell-button {
    white-space: nowrap;
  }

  .spacer {
    flex: 1;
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
    flex: 1;
  }

  .dock {
    list-style: none;
    margin: 0;
    padding: 0 0 0 0.5rem;
    display: flex;
    gap: 0.25rem;
    border-left: 1px solid var(--line);
    overflow-x: auto;
  }

  /* In the folded bar the dock is a list in the sheet: the chip it cannot fit in the row is still one click away. */
  .sheet .dock {
    display: grid;
    gap: 0.15rem;
    padding: 0;
    border-left: 0;
    overflow-x: visible;
  }

  .right {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    flex-shrink: 0;
  }

  .account summary {
    max-width: 14rem;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .count {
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
