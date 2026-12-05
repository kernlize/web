<script lang="ts">
  import type { ListedWindow, WindowStore } from './window-store.svelte';

  interface Props {
    title: string;
    members: readonly ListedWindow[];
    windows: WindowStore;
    onopen: () => void;
  }

  const { title, members, windows, onopen }: Props = $props();
  const id = $props.id();
  let button: HTMLButtonElement;
  let list: HTMLUListElement;
  let open = $state(false);
  let left = $state(0);
  let top = $state(0);
  // The manager already raises the last window used, even after focus leaves this stack.
  const current = $derived(members.find((item) => item.id === windows.focusedId) ?? members.reduce((front, item) => item.z > front.z ? item : front));
  const badge = $derived(members.reduce((sum, item) => sum + windows.badgeOf(item.id), 0));

  function place(): void {
    const rect = button.getBoundingClientRect();
    left = rect.left;
    top = rect.bottom + 4;
  }

  function beforeToggle(event: ToggleEvent): void {
    open = event.newState === 'open';
    if (!open) return;
    place();
    onopen();
  }

  $effect(() => {
    if (!open) return;
    const leave = (event: FocusEvent): void => {
      if (event.target !== button && !list.contains(event.target as Node)) list.hidePopover();
    };
    document.addEventListener('focusin', leave);
    window.addEventListener('resize', place);
    document.addEventListener('scroll', place, true);
    return () => {
      document.removeEventListener('focusin', leave);
      window.removeEventListener('resize', place);
      document.removeEventListener('scroll', place, true);
    };
  });

  function dismiss(event: KeyboardEvent): void {
    if (!open || event.key !== 'Escape') return;
    // The shell's own Escape would otherwise close a window behind the disclosure.
    event.stopPropagation();
    event.preventDefault();
    list.hidePopover();
    button.focus();
  }

  function select(member: ListedWindow): void {
    list.hidePopover();
    button.focus();
    windows.focus(member.id);
  }
</script>

<button type="button" class="shell-button window-tab" bind:this={button} class:minimised={current.minimised}
  aria-label="{title}, {current.title}{badge ? `, ${badge}` : ''}" title="{title}: {current.title}"
  aria-current={current.id === windows.focusedId ? 'true' : undefined} aria-controls={id} aria-expanded={open} popovertarget={id} onkeydown={dismiss}>
  <span class="labels"><small>{title}</small><span>{current.title}</span></span>
  {#if badge}<span class="count">{badge}</span>{/if}
  <span class="arrow" aria-hidden="true">▾</span>
</button>
<ul {id} bind:this={list} popover="auto" aria-label="Open applets in {title}" class="members" onbeforetoggle={beforeToggle}
  style:--tab-left={`${left}px`} style:--tab-bottom={`${top}px`}>
  {#each members as member (member.id)}
    {@const count = windows.badgeOf(member.id)}
    <li><button type="button" class="shell-button quiet" aria-current={current.id === member.id ? 'true' : undefined} onclick={() => select(member)} onkeydown={dismiss}>
      <span>{member.title}</span>{#if count}<span class="count">{count}</span>{/if}
      {#if current.id === member.id}<span aria-hidden="true" class="check">✓</span>{/if}
    </button></li>
  {/each}
</ul>

<style>
  .window-tab {
    padding: 0.25rem 0.5rem;
    gap: 0.25rem;
    text-align: start;
  }

  .labels {
    display: grid;
    gap: 2px;
    min-width: 0;
    line-height: 1.4;
  }

  .labels small, .labels span {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .labels small {
    font-size: 0.67rem;
    color: var(--ink-muted);
  }

  .arrow { flex: none; }
  [aria-expanded='true'] .arrow { transform: rotate(180deg); }

  /* The top layer escapes the tab strip's horizontal scroll clip. Clamp both axes to the viewport. */
  .members {
    --width: min(18rem, calc(100vw - 1rem));
    box-sizing: border-box;
    position: fixed;
    inset: var(--tab-bottom) auto auto clamp(0.5rem, var(--tab-left), calc(100vw - var(--width) - 0.5rem));
    width: var(--width);
    max-height: calc(100dvh - var(--tab-bottom) - 0.5rem);
    margin: 0;
    padding: 0.3rem;
    overflow: auto;
    overscroll-behavior: contain;
    list-style: none;
    color: var(--ink);
    background: var(--bg-raised);
    border: 1px solid var(--line-strong);
    border-radius: 12px;
    box-shadow: 0 12px 30px rgba(0, 0, 0, 0.3);
  }

  .members button {
    width: 100%;
    min-height: 44px;
    text-align: start;
    white-space: normal;
    overflow-wrap: anywhere;
  }

  .check { margin-left: auto; }
</style>
