<script lang="ts">
  import { timeLabel } from '@kernlize/ui-model';
  import type { GroupedNotification } from '@kernlize/modules/notifications';

  interface Props {
    item: GroupedNotification;
    now: number;
    /** Name the source and kind on the item, when the group does not already. */
    showSource?: boolean;
    onopen: (actionId?: string) => void;
    onremove: () => void;
  }

  const { item, now, showSource = false, onopen, onremove }: Props = $props();
  const glyph = $derived(item.source.origin === 'shell' ? 'k' : (item.sourceLabel.trim()[0] ?? '?').toUpperCase());
</script>

<li class="item" class:unread={!item.read} data-notification-id={item.id}>
  <span class="glyph" class:shell={item.source.origin === 'shell'} aria-hidden="true">{glyph}</span>
  <div class="text">
    <button type="button" class="open" onclick={() => onopen()}>
      <span class="title">{item.title}</span>
      {#if item.body}<span class="body">{item.body}</span>{/if}
      {#if showSource}<span class="who">{item.sourceLabel} · {item.kindLabel}</span>{/if}
      {#if item.folded}<span class="who">+{item.folded} more from {item.sourceLabel}</span>{/if}
    </button>
    {#if item.actions.length}
      <div class="actions">
        {#each item.actions as action (action.id)}
          <button type="button" class="shell-button small" onclick={() => onopen(action.id)}>{action.label}</button>
        {/each}
      </div>
    {/if}
  </div>
  <div class="side">
    <time class="time" datetime={new Date(item.at).toISOString()}>{timeLabel(item.at, now)}</time>
    <button type="button" class="remove shell-button quiet" onclick={onremove} aria-label="Remove {item.title}">×</button>
  </div>
</li>

<style>
  .item {
    display: grid;
    grid-template-columns: 1.75rem 1fr auto;
    gap: 0.65rem;
    padding: 0.5rem 0.75rem 0.5rem 1rem;
    align-items: start;
  }

  .item.unread {
    background: linear-gradient(90deg, var(--accent-soft), transparent 60%);
  }

  .glyph {
    width: 1.75rem;
    height: 1.75rem;
    border-radius: 8px;
    background: var(--bg-sunken);
    border: 1px solid var(--line-strong);
    display: grid;
    place-items: center;
    font-family: var(--font-mono);
    font-size: 0.75rem;
  }

  .glyph.shell {
    border-color: var(--accent);
    color: var(--accent);
  }

  .text {
    min-width: 0;
    display: grid;
    gap: 0.35rem;
  }

  .open {
    all: unset;
    display: grid;
    gap: 0.1rem;
    cursor: pointer;
    min-width: 0;
  }

  .open:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
    border-radius: 4px;
  }

  .title {
    font-weight: 600;
    font-size: 0.9rem;
    overflow-wrap: anywhere;
  }

  .body {
    color: var(--ink-muted);
    font-size: 0.82rem;
    overflow-wrap: anywhere;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .who {
    font-family: var(--font-mono);
    font-size: 0.68rem;
    color: var(--ink-muted);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
  }

  .shell-button.small {
    font-size: 0.72rem;
    padding: 0.35rem 0.6rem;
  }

  .side {
    display: grid;
    justify-items: end;
    gap: 0.1rem;
  }

  .time {
    font-family: var(--font-mono);
    font-size: 0.68rem;
    color: var(--ink-muted);
  }

  .remove {
    padding: 0.2rem 0.45rem;
    opacity: 0.6;
  }

  .remove:hover,
  .remove:focus-visible {
    opacity: 1;
  }
</style>
