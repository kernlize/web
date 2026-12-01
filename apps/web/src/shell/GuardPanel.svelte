<script lang="ts">
  import { GUARD_OFF } from '@kernlize/guard';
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

  const titleOf = (windowId: string): string => windows.get(windowId)?.plan.summary.title ?? windowId;
  const timeOf = (at: number): string => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
</script>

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
      <ul class="shell-list" data-testid="guard-limits">
        {#each limits as mitigation (mitigation.id)}
          <li class="shell-card mitigation" class:off={!mitigation.enabled}>
            <h4>{mitigation.title}</h4>
            <p>{mitigation.summary}</p>
            <div class="meta">
              {#if mitigation.limit}<span class="shell-badge">{mitigation.limit}</span>{/if}
              {#if mitigation.enabled}<span class="shell-badge on">{PROVIDERS[mitigation.provider]}</span>{:else}<span class="shell-badge">off</span>{/if}
            </div>
          </li>
        {/each}
      </ul>
    </section>
    <section class="shell-section">
      <h3>Always on <span class="shell-muted aside">· whatever the setting</span></h3>
      <ul class="shell-list" data-testid="mitigations">
        {#each always as mitigation (mitigation.id)}
          <li class="shell-card mitigation">
            <h4>{mitigation.title}</h4>
            <p>{mitigation.summary}</p>
            <div class="meta"><span class="shell-badge on">{PROVIDERS[mitigation.provider]}</span></div>
          </li>
        {/each}
      </ul>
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

  .mitigation.off {
    border-style: dashed;
  }

  .mitigation.off h4,
  .mitigation.off p {
    color: var(--ink-muted);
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

  .mitigation .meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }

  .mitigation .meta .shell-badge {
    white-space: normal;
    max-width: 100%;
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
