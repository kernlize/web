<script lang="ts">
  import type { SignInMethod, SignInOption, SignInPlan } from '@kernlize/ui-model';
  import { href } from '../lib/site';
  import type { BootMode } from './contract';

  const { plan, mode, busy, onchoose }: { plan: SignInPlan; mode: BootMode; busy: boolean; onchoose: (method: SignInMethod) => void } = $props();

  let showOthers = $state(false);

  interface Face {
    readonly label: string;
    readonly note: string;
    readonly logo?: string;
    /** Stroke paths for a drawn icon, 24 by 24. */
    readonly icon?: readonly string[];
    readonly tile?: string;
  }

  const KEY = ['M4 15a4 4 0 1 0 8 0a4 4 0 1 0-8 0', 'M11 12l9-9', 'M17 6l3 3', 'M15 8l2 2'];
  const FACES: Readonly<Record<SignInMethod, Face>> = {
    extension: { label: 'Browser extension', note: 'Signer in this browser', icon: KEY, tile: 'extension' },
    metamask: { label: 'MetaMask', note: 'Key from your wallet', logo: href('wallets/metamask.svg') },
    onekey: { label: 'OneKey', note: 'Key from your wallet', logo: href('wallets/onekey.svg') },
    okx: { label: 'OKX Wallet', note: 'Key from your wallet', logo: href('wallets/okx.svg') },
    passkey: { label: 'Passkey', note: "Use your device's screen lock", icon: ['M5 7a4 4 0 1 0 8 0a4 4 0 1 0-8 0', 'M2 21v-1a6 6 0 0 1 9-5.2', 'M14.5 14a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0', 'M17 16.5V22', 'M17 19.5h2'], tile: 'passkey' },
    remote: { label: 'Remote signer', note: 'Key stays on another device', icon: ['M9 2h6a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z', 'M11 18h2'], tile: 'remote' },
    create: { label: 'Create a local identity', note: 'New key, kept in this browser', icon: ['M12 5v14', 'M5 12h14'] },
    readonly: { label: 'Read-only', note: 'See as anyone, sign nothing', icon: ['M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z', 'M9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0'] },
    look: { label: 'Just look around', note: 'Throwaway, gone when this tab closes', icon: ['M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0', 'M15.5 8.5l-2 5-5 2 2-5z'], tile: 'look' },
  };
  const PREVIEW_LOOK: Face = { ...FACES.look, label: 'Try the preview', note: 'Nothing leaves this tab' };

  const STATE_NOTES: Readonly<Record<string, string>> = {
    'extension:missing': 'None found',
    'metamask:unsupported': 'Not ready yet',
    'okx:unsupported': "Can't sign here",
    'onekey:unsupported': "Can't sign here",
    'passkey:unsupported': 'Not supported here',
  };

  function face(method: SignInMethod): Face {
    return method === 'look' && mode === 'preview' ? PREVIEW_LOOK : FACES[method];
  }

  function noteFor(option: SignInOption): string {
    if (option.usable) return face(option.method).note;
    if (option.state === 'outdated') return 'Needs an update';
    return STATE_NOTES[`${option.method}:${option.state}`] ?? 'Not installed';
  }

  const linkLabel = (option: SignInOption): string => `${option.link?.kind === 'download' ? 'Get' : 'About'} ${face(option.method).label}`;
</script>

{#snippet row(option: SignInOption)}
  {@const look = face(option.method)}
  <li class="option">
    <button type="button" class="row {option.emphasis}" class:look={option.method === 'look'} disabled={busy || !option.usable} onclick={() => onchoose(option.method)} data-method={option.method}>
      {#if look.logo}
        <img class="tile" src={look.logo} alt="" width="34" height="34" />
      {:else}
        <span class="tile {look.tile ?? 'plain'}" aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            {#each look.icon ?? [] as d (d)}<path {d} />{/each}
          </svg>
        </span>
      {/if}
      <span class="words"><span class="label">{look.label}</span> <span class="note">{noteFor(option)}</span></span>
    </button>
    {#if option.link}
      <a class="side" href={option.link.href} target="_blank" rel="noopener noreferrer" aria-label={linkLabel(option)} title={linkLabel(option)}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          {#if option.link.kind === 'download'}<path d="M12 4v12" /><path d="M6 11l6 6 6-6" /><path d="M5 20h14" />{:else}<path d="M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0" /><path d="M12 11v5" /><path d="M12 8h.01" />{/if}
        </svg>
      </a>
    {/if}
  </li>
{/snippet}

<ul class="options" aria-label="Ways to sign in">
  {#each plan.shown as option (option.method)}{@render row(option)}{/each}
  {#if plan.others.length}
    <li class="toggle">
      <button type="button" class="shell-button quiet" aria-expanded={showOthers} onclick={() => (showOthers = !showOthers)}>
        Other sign-in options ({plan.others.length})
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={showOthers ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'} /></svg>
      </button>
    </li>
    {#if showOthers}
      {#each plan.others as option (option.method)}{@render row(option)}{/each}
    {/if}
  {/if}
</ul>

<style>
  .options {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.5rem;
  }

  .option {
    display: flex;
    gap: 0.5rem;
  }

  .toggle {
    display: flex;
    justify-content: center;
  }

  .row {
    flex: 1;
    min-height: 3.75rem;
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.6rem 0.9rem;
    border-radius: 12px;
    font: inherit;
    text-align: left;
    cursor: pointer;
    color: var(--ink);
    background: var(--bg);
    border: 1px solid var(--line-strong);
    transition: border-color 160ms var(--ease);
  }

  .row:hover:not(:disabled) {
    border-color: var(--accent);
  }

  .row.top {
    background: var(--accent-soft);
    border-color: var(--accent);
  }

  .row.quiet {
    background: transparent;
    border-color: var(--line);
    color: var(--ink-muted);
  }

  .row.look {
    background: transparent;
    border: 1px dashed color-mix(in srgb, var(--accent) 55%, transparent);
    color: var(--ink);
  }

  .row.look.top {
    background: var(--accent-soft);
  }

  .row:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .tile {
    flex: none;
    width: 2.125rem;
    height: 2.125rem;
    border-radius: 9px;
    display: grid;
    place-items: center;
  }

  .tile.plain {
    background: var(--bg-raised);
    color: var(--ink-muted);
  }

  .tile.extension {
    background: #8e30eb;
    color: #fff;
  }

  .tile.remote {
    background: color-mix(in srgb, #8e30eb 22%, var(--bg));
    color: #c08af5;
  }

  .tile.passkey {
    background: var(--ink);
    color: var(--bg);
  }

  .tile.look {
    background: var(--accent);
    color: var(--accent-ink);
  }

  .words {
    display: grid;
    gap: 0.125rem;
  }

  .label {
    font-weight: 700;
    font-size: 1rem;
  }

  .note {
    font-size: 0.82rem;
    color: var(--ink-muted);
  }

  .side {
    flex: none;
    width: 3.75rem;
    aspect-ratio: 1;
    display: grid;
    place-items: center;
    border: 1px solid var(--line-strong);
    border-radius: 12px;
    background: var(--bg-raised);
    color: var(--ink);
    transition: border-color 160ms var(--ease);
  }

  .side:hover {
    border-color: var(--accent);
  }
</style>
