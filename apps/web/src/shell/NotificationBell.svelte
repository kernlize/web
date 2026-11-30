<script lang="ts">
  import NotificationPanel from './NotificationPanel.svelte';
  import type { ShellNotifications } from './notifications.svelte';

  interface Props {
    notifications: ShellNotifications;
    /** The bar is narrow: the list is always a drawer. */
    compact: boolean;
    onallsettings: () => void;
  }

  const { notifications, compact, onallsettings }: Props = $props();
  const view = $derived(notifications.view);
  const open = $derived(notifications.open);
  const drawer = $derived(compact || view.layout === 'drawer');
  let root = $state<HTMLElement | null>(null);
  let button = $state<HTMLButtonElement | null>(null);
  let wasOpen = false;

  // Closing the list from inside it, by Escape or a choice, gives the keyboard back to the bell.
  $effect(() => {
    if (wasOpen && !open && (document.activeElement === document.body || root?.contains(document.activeElement))) button?.focus();
    wasOpen = open;
  });

  // A press anywhere outside the bell and its list closes it, as a menu does.
  $effect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent): void => {
      if (root && !root.contains(event.target as Node)) notifications.center.close();
    };
    window.addEventListener('pointerdown', onPointer, true);
    return () => window.removeEventListener('pointerdown', onPointer, true);
  });

  function allSettings(): void {
    notifications.center.close();
    onallsettings();
  }
</script>

<div class="bell-root" bind:this={root}>
  <button
    type="button"
    class="shell-button quiet bell"
    bind:this={button}
    class:open
    aria-expanded={open}
    aria-controls="notification-panel"
    aria-label={view.unread ? `Notifications, ${view.unread} new` : 'Notifications'}
    onclick={() => notifications.center.toggle()}
  >
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9"></path><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"></path></svg>
    {#if view.badge}<span class="count" aria-hidden="true">{view.badge}</span>{/if}
  </button>
  {#if open}
    <NotificationPanel {notifications} {drawer} onallsettings={allSettings} />
  {/if}
</div>

<style>
  .bell-root {
    position: relative;
  }

  .bell {
    position: relative;
    padding: 0.4rem 0.55rem;
  }

  .bell.open {
    background: var(--accent-soft);
  }

  .count {
    position: absolute;
    top: -0.15rem;
    right: -0.25rem;
    background: var(--accent);
    color: var(--accent-ink);
    border-radius: 999px;
    padding: 0 0.35rem;
    font-size: 0.66rem;
    line-height: 1.35;
  }
</style>
