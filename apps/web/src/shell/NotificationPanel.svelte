<script lang="ts">
  import { trapFocus } from './focus-trap';
  import NotificationItem from './NotificationItem.svelte';
  import NotificationQuickSettings from './NotificationQuickSettings.svelte';
  import type { ShellNotifications } from './notifications.svelte';

  interface Props {
    notifications: ShellNotifications;
    /** A drawer down the side, or a dropdown under the bell. */
    drawer: boolean;
    onallsettings: () => void;
  }

  const { notifications, drawer, onallsettings }: Props = $props();
  const center = $derived(notifications.center);
  const view = $derived(notifications.view);
  const grouped = $derived(notifications.preferences.groupBy !== 'none');
  const bySource = $derived(notifications.preferences.groupBy === 'applet');

  async function turnOn(): Promise<void> {
    await center.turnOnOutside();
  }
</script>

{#snippet body()}
  {#if notifications.panel === 'settings'}
    <header class="head">
      <button type="button" class="shell-button quiet small" onclick={() => center.showPanel('list')} aria-label="Back to notifications">← Back</button>
      <h2>Notification settings</h2>
    </header>
    <NotificationQuickSettings {notifications} {onallsettings} />
  {:else}
    <header class="head">
      <h2>Notifications</h2>
      {#if view.unread}<button type="button" class="shell-button quiet small" onclick={() => center.markAllRead()}>Mark all read</button>{/if}
      <button type="button" class="shell-button quiet small gear" onclick={() => center.showPanel('settings')} aria-label="Notification settings">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"></path></svg>
      </button>
    </header>
    {#if view.banner === 'ask'}
      <div class="banner" role="note">
        <span>Show notifications outside kernl?</span>
        <span class="banner-actions">
          <button type="button" class="shell-button primary small" onclick={() => void turnOn()}>Turn on</button>
          <button type="button" class="shell-button quiet small" onclick={() => center.dismissBanner()}>Not now</button>
        </span>
      </div>
    {:else if view.banner === 'blocked'}
      <div class="banner blocked" role="note">
        <span>Your browser blocks kernl's notifications. Allow them in the site settings.</span>
        <span class="banner-actions"><button type="button" class="shell-button quiet small" onclick={() => center.dismissBanner()}>Dismiss</button></span>
      </div>
    {/if}
    <div class="list">
      {#if view.empty}
        <p class="empty">Nothing new.</p>
      {:else}
        {#each view.groups as group (group.key)}
          <div class="group">
            {#if grouped}
              <h3 class="group-head">
                <span class="name">{group.label}</span><span>{group.items.length + group.items.reduce((sum, item) => sum + item.folded, 0)}</span>
                {#if bySource && group.items[0]?.source.origin === 'applet'}<button type="button" class="shell-button quiet small mute" onclick={() => notifications.settings.setSource(group.key, false)} aria-label="Mute {group.label}">Mute</button>{/if}
              </h3>
            {/if}
            <ul role="list">
              {#each group.items as item (item.id)}
                <NotificationItem {item} now={notifications.now} showSource={!bySource} onopen={(actionId) => center.activate(item.id, actionId)} onremove={() => center.remove(item.id)} />
              {/each}
            </ul>
          </div>
        {/each}
      {/if}
    </div>
    <footer class="foot">
      <button type="button" class="shell-button quiet small" disabled={view.empty} onclick={() => center.clear()}>Clear all</button>
      <button type="button" class="shell-button quiet small" onclick={onallsettings}>All settings</button>
    </footer>
  {/if}
{/snippet}

<!-- A drawer holds the keyboard as a dialog does; a dropdown is left to Tab like a menu. -->
{#if drawer}
  <section class="panel drawer" id="notification-panel" aria-label="Notifications" {@attach trapFocus()}>{@render body()}</section>
{:else}
  <section class="panel" id="notification-panel" aria-label="Notifications">{@render body()}</section>
{/if}

<style>
  .panel {
    position: absolute;
    right: 0;
    top: calc(100% + 0.4rem);
    width: min(25rem, calc(100vw - 1.5rem));
    max-height: min(36rem, calc(100dvh - 4.5rem));
    display: flex;
    flex-direction: column;
    background: var(--bg-raised);
    border: 1px solid var(--line-strong);
    border-radius: 14px;
    box-shadow: 0 18px 40px rgba(0, 0, 0, 0.35);
    overflow: hidden;
    z-index: 320;
    font-family: var(--font-display);
    text-align: left;
  }

  .panel.drawer {
    position: fixed;
    top: 3rem;
    right: 0;
    bottom: 0;
    max-height: none;
    width: min(25rem, 100vw);
    border-radius: 0;
    border-width: 0 0 0 1px;
  }

  .head {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.6rem 0.6rem 0.55rem 1rem;
    border-bottom: 1px solid var(--line);
  }

  h2 {
    margin: 0;
    font-size: 1rem;
    flex: 1;
  }

  .shell-button.small {
    font-size: 0.75rem;
    padding: 0.4rem 0.65rem;
  }

  .gear {
    padding: 0.35rem 0.45rem;
  }

  .banner {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 0.5rem;
    align-items: center;
    margin: 0.6rem 0.75rem 0.25rem;
    padding: 0.6rem 0.75rem;
    border: 1px solid var(--accent);
    background: var(--accent-soft);
    border-radius: 12px;
    font-size: 0.88rem;
  }

  .banner.blocked {
    border-color: var(--line-strong);
    background: var(--bg-sunken);
  }

  .banner-actions {
    display: flex;
    gap: 0.25rem;
  }

  .list {
    overflow: auto;
    flex: 1;
    min-height: 0;
  }

  .empty {
    margin: 0;
    padding: 2.25rem 1rem;
    text-align: center;
    color: var(--ink-muted);
  }

  .group {
    padding: 0.35rem 0 0.25rem;
  }

  .group-head {
    display: flex;
    gap: 0.5rem;
    margin: 0;
    padding: 0.35rem 1rem;
    font-family: var(--font-mono);
    font-size: 0.72rem;
    font-weight: 400;
    color: var(--ink-muted);
  }

  .group-head {
    align-items: center;
  }

  .mute {
    margin-left: auto;
    padding: 0.25rem 0.5rem;
  }

  .group-head .name {
    color: var(--ink);
    font-weight: 500;
  }

  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .foot {
    display: flex;
    justify-content: space-between;
    padding: 0.4rem 0.6rem;
    border-top: 1px solid var(--line);
  }

  @media (max-width: 720px) {
    .banner {
      grid-template-columns: 1fr;
    }
  }
</style>
