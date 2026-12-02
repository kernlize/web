<script lang="ts">
  import { GUARD_OFF } from '@kernlize/guard';
  import type { MitigationDescription } from '@kernlize/guard';
  import type { GuardFacade } from '@kernlize/kernel';
  import { describeGuardEvent, type GuardLog } from './guard-log.svelte';
  import { observe } from './observe.svelte';
  import Overlay from './Overlay.svelte';
  import type { WindowStore } from './window-store.svelte';

  interface Props {
    guard: GuardFacade;
    guardLog: GuardLog;
    windows: WindowStore;
    onclose: () => void;
  }

  const { guard, guardLog, windows, onclose }: Props = $props();
  const setting = observe(guard.profile$, guard.setting);
  $effect(() => setting.stop);
  const mitigations = $derived.by(() => {
    void setting.value;
    return guard.mitigations();
  });
  const limits = $derived(mitigations.filter((mitigation) => mitigation.scope === 'limit'));
  const always = $derived(mitigations.filter((mitigation) => mitigation.scope === 'always'));
  const choices = $derived([...guard.profiles.map(({ id, summary }) => ({ id, summary })), { id: GUARD_OFF, summary: 'No limits.' }]);

  const PROVIDERS = { kehto: 'built into the toolkit', kernl: 'added by kernl', both: 'toolkit and kernl' } as const;
  // Wide enough for both lists side by side: the protections that are always on start open there, and folded on a phone.
  const sideBySide = typeof matchMedia === 'function' && matchMedia('(min-width: 900px)').matches;

  const titleOf = (windowId: string): string => windows.get(windowId)?.plan.summary.title ?? windowId;
  const timeOf = (at: number): string => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
</script>

{#snippet row(mitigation: MitigationDescription, badge: string)}
  <details class="shell-card mitigation">
    <summary><span class="title">{mitigation.title}</span><span class="shell-badge" class:on={badge !== 'off'}>{badge}</span></summary>
    <p>{mitigation.summary}</p>
    <span class="shell-badge provider">{PROVIDERS[mitigation.provider]}</span>
  </details>
{/snippet}

<Overlay title="Guard" {onclose} wide>
  <section class="shell-section">
    <h3>Profile</h3>
    <fieldset class="profiles">
      <legend class="visually-hidden">Guard profile</legend>
      {#each choices as candidate (candidate.id)}
        <label class="profile" class:active={setting.value === candidate.id}>
          <input type="radio" name="guard-profile" value={candidate.id} checked={setting.value === candidate.id} onchange={() => guard.setProfile(candidate.id)} />
          <span class="name">{candidate.id}</span>
          <small>{candidate.summary}</small>
        </label>
      {/each}
    </fieldset>
    <p class="shell-muted remembered">Remembered on this device. Starts at {guard.initial}.</p>
  </section>
  <div class="protections">
    <section class="shell-section">
      <h3>Limits <span class="shell-muted aside">· set by the profile</span></h3>
      <ul class="shell-list rows" data-testid="guard-limits">
        {#each limits as mitigation (mitigation.id)}
          <li class:off={!mitigation.enabled}>{@render row(mitigation, mitigation.enabled ? (mitigation.limit ?? 'on') : 'off')}</li>
        {/each}
      </ul>
    </section>
    <section class="shell-section">
      <h3>Always on <span class="shell-muted aside">· whatever the setting</span></h3>
      <details class="always" open={sideBySide}>
        <summary class="shell-muted">{always.length} protections</summary>
        <ul class="shell-list rows" data-testid="mitigations">
          {#each always as mitigation (mitigation.id)}
            <li>{@render row(mitigation, 'on')}</li>
          {/each}
        </ul>
      </details>
    </section>
  </div>
  <section class="shell-section">
    <h3>Recent events <span class="shell-muted count">({guardLog.total} this session)</span></h3>
    {#if guardLog.events.length}
      <ol class="shell-list log" aria-live="polite">
        {#each guardLog.events as event, index (`${event.at}-${index}`)}
          <li><time datetime={new Date(event.at).toISOString()}>{timeOf(event.at)}</time> {describeGuardEvent(event, titleOf(event.windowId))}</li>
        {/each}
      </ol>
    {:else}
      <p class="shell-muted">Nothing yet. The guard records what it holds, flags, refuses or quarantines here.</p>
    {/if}
  </section>
</Overlay>

<style>
  .profiles {
    border: 0;
    padding: 0;
    margin: 0;
    display: grid;
    gap: 0.5rem;
  }

  @media (min-width: 640px) {
    .profiles {
      grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
    }
  }

  .remembered {
    margin: 0.5rem 0 0;
    font-size: 0.8rem;
  }

  .protections {
    display: grid;
    align-items: start;
    gap: 1.5rem;
    margin: 1.5rem 0;
  }

  .protections .shell-section + .shell-section {
    margin-top: 0;
  }

  @media (min-width: 900px) {
    .protections {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  .aside {
    font-size: 0.8rem;
    font-weight: 400;
  }

  .rows {
    gap: 0.4rem;
  }

  .mitigation {
    display: block;
    padding: 0.55rem 0.8rem;
  }

  .mitigation summary {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 0.3rem 0.6rem;
    min-height: 2rem;
    cursor: pointer;
    list-style: none;
  }

  .mitigation summary::-webkit-details-marker {
    display: none;
  }

  .mitigation .title {
    flex: 1 1 12rem;
    font-size: 0.88rem;
  }

  .mitigation summary .shell-badge {
    max-width: 100%;
    white-space: normal;
    border-radius: 8px;
  }

  .mitigation p {
    margin: 0.5rem 0;
    font-size: 0.85rem;
    color: var(--ink-muted);
  }

  .off .mitigation {
    border-style: dashed;
  }

  .off .mitigation .title {
    color: var(--ink-muted);
  }

  .always summary {
    cursor: pointer;
    font-size: 0.85rem;
    margin-bottom: 0.5rem;
  }

  .profile {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 0.25rem 0.6rem;
    align-items: center;
    align-content: start;
    padding: 0.75rem 0.9rem;
    border: 1px solid var(--line);
    border-radius: 12px;
    cursor: pointer;
  }

  .profile.active {
    border-color: var(--accent);
    background: var(--accent-soft);
  }

  .profile input {
    margin: 0;
    accent-color: var(--accent);
  }

  .profile .name {
    font-family: var(--font-mono);
    font-size: 0.85rem;
  }

  .profile small {
    grid-column: 2;
    color: var(--ink-muted);
    font-size: 0.8rem;
  }


  .count {
    font-size: 0.8rem;
    font-weight: 400;
  }

  .log {
    font-size: 0.88rem;
    gap: 0.3rem;
  }

  .log li {
    max-width: none;
  }

  time {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--ink-muted);
    margin-right: 0.4rem;
  }
</style>
