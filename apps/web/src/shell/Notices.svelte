<script lang="ts">
  import type { NoticeStore } from './notice-store.svelte';
  import type { ShellNotifications } from './notifications.svelte';

  interface Props {
    notices: NoticeStore;
    /** The notifications module's pop-ups, once the shell is up. */
    notifications?: ShellNotifications | undefined;
  }

  const { notices, notifications }: Props = $props();
</script>

<div class="notices" aria-live="polite" aria-relevant="additions">
  {#each notifications?.popups ?? [] as popup (popup.id)}
    <article class="notice popup" class:warning={popup.priority === 'high' || popup.priority === 'urgent'} data-notification-id={popup.id}>
      <button type="button" class="text open" onclick={() => notifications?.center.activate(popup.id)} aria-label="Open notification: {popup.title}">
        <span class="who">{popup.sourceLabel} · {popup.kindLabel}</span>
        <strong>{popup.title}</strong>
        {#if popup.body}<span class="body">{popup.body}</span>{/if}
      </button>
      <button type="button" class="shell-button quiet" onclick={() => notifications?.center.dismissPopup(popup.id)} aria-label="Dismiss notification: {popup.title}">×</button>
      {#if popup.actions.length}
        <div class="actions">
          {#each popup.actions as action (action.id)}
            <button type="button" class="shell-button small" onclick={() => notifications?.center.activate(popup.id, action.id)}>{action.label}</button>
          {/each}
        </div>
      {/if}
    </article>
  {/each}
  {#each notices.items as notice (notice.id)}
    <article class="notice" class:warning={notice.tone === 'warning'}>
      <div class="text">
        <strong>{notice.title}</strong>
        {#if notice.body}<p>{notice.body}</p>{/if}
      </div>
      <button type="button" class="shell-button quiet" onclick={() => notices.dismiss(notice.id)} aria-label="Dismiss notice: {notice.title}">Dismiss</button>
    </article>
  {/each}
</div>

<style>
  .notices {
    position: absolute;
    right: 1rem;
    bottom: 1rem;
    z-index: 400;
    display: grid;
    gap: 0.5rem;
    width: min(22rem, calc(100% - 2rem));
    pointer-events: none;
  }

  .notice {
    pointer-events: auto;
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 0.5rem;
    align-items: start;
    background: var(--bg-raised);
    border: 1px solid var(--line-strong);
    border-left: 3px solid var(--ok);
    border-radius: 12px;
    padding: 0.75rem 0.75rem 0.75rem 1rem;
    box-shadow: 0 12px 30px rgba(0, 0, 0, 0.3);
    animation: slide 200ms var(--ease);
  }

  .notice.warning {
    border-left-color: var(--accent);
  }

  .text {
    display: grid;
    gap: 0.2rem;
    font-size: 0.92rem;
  }

  .open {
    all: unset;
    display: grid;
    gap: 0.15rem;
    font-size: 0.92rem;
    cursor: pointer;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .open:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
    border-radius: 4px;
  }

  .who {
    font-family: var(--font-mono);
    font-size: 0.7rem;
    color: var(--ink-muted);
  }

  .body,
  p {
    margin: 0;
    color: var(--ink-muted);
    font-size: 0.85rem;
  }

  .actions {
    grid-column: 1 / -1;
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
  }

  .shell-button.small {
    font-size: 0.72rem;
    padding: 0.35rem 0.6rem;
  }

  @keyframes slide {
    from {
      opacity: 0;
      transform: translateY(6px);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .notice {
      animation: none;
    }
  }
</style>
