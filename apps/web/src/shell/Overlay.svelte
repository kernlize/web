<script lang="ts">
  import type { Snippet } from 'svelte';
  import { trapFocus } from './focus-trap';

  interface Props {
    title: string;
    onclose: () => void;
    wide?: boolean;
    active?: boolean;
    closeDisabled?: boolean;
    coverBar?: boolean;
    children: Snippet;
  }

  const { title, onclose, wide = false, active = true, closeDisabled = false, coverBar = false, children }: Props = $props();
  const headingId = `overlay-${Math.random().toString(36).slice(2, 8)}`;
</script>

<div class="backdrop" class:coverBar inert={!active} onpointerdown={(event) => !closeDisabled && event.target === event.currentTarget && onclose()}>
  <section class="panel" class:wide role="dialog" aria-modal="true" aria-labelledby={headingId} {@attach active ? trapFocus() : undefined}>
    <header>
      <h2 id={headingId}>{title}</h2>
      <button type="button" class="shell-button quiet" onclick={onclose} disabled={closeDisabled} aria-label="Close {title}">Close</button>
    </header>
    <div class="body">
      {@render children()}
    </div>
  </section>
</div>

<style>
  .backdrop {
    position: absolute;
    inset: 0;
    z-index: 200;
    background: color-mix(in srgb, var(--bg-sunken) 55%, transparent);
    backdrop-filter: blur(3px);
    display: grid;
    /* One track the size of the backdrop, so a tall panel scrolls inside itself and is never cut off. */
    grid-template: minmax(0, 1fr) / minmax(0, 1fr);
    place-items: start center;
    padding: 4.5rem 1rem 1rem;
    overflow: hidden;
  }

  .panel {
    width: min(100%, 34rem);
    max-height: 100%;
    min-height: 0;
    display: grid;
    grid-template-rows: auto 1fr;
    grid-template-columns: minmax(0, 1fr);
    background: var(--bg-raised);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius);
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.35);
    animation: rise 200ms var(--ease);
  }

  .panel.wide {
    width: min(100%, 52rem);
  }

  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 1rem 1.25rem 0.75rem;
    border-bottom: 1px solid var(--line);
  }

  h2 {
    font-size: 1.15rem;
    margin: 0;
  }

  .body {
    padding: 1rem 1.25rem 1.25rem;
    overflow: auto;
    min-width: 0;
  }

  /* Narrow screens: every panel is a full-screen sheet over the desktop. */
  @media (max-width: 720px) {
    .backdrop {
      padding: 0;
      place-items: stretch;
      overflow: hidden;
    }

    /* The status bar would otherwise intercept a full-screen review's Close button. */
    .backdrop.coverBar {
      z-index: 300;
    }

    .panel,
    .panel.wide {
      width: 100%;
      max-height: none;
      height: 100%;
      min-height: 0;
      border-radius: 0;
      border-width: 0;
      animation: none;
    }

    header {
      padding: 0.75rem 1rem 0.6rem;
    }

    .body {
      padding: 0.75rem 1rem 1.5rem;
      min-height: 0;
    }
  }

  @keyframes rise {
    from {
      opacity: 0;
      transform: translateY(8px);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .panel {
      animation: none;
    }
  }
</style>
