<script lang="ts">
  import { createNotificationSettings, type DeliveryPlace } from '@kernlize/ui-model';
  import type { ShellKernl } from '../contract';
  import { observe } from '../observe.svelte';

  interface Props {
    kernl: ShellKernl;
  }

  const { kernl }: Props = $props();
  const settings = createNotificationSettings(kernl.notifications);
  const rows = observe(settings.rows$, []);
  const preferences = observe(settings.preferences$, kernl.notifications.preferences());
  const system = observe(settings.system$, 'unsupported');
  $effect(() => () => {
    rows.stop();
    preferences.stop();
    system.stop();
  });

  const PLACES: readonly { readonly id: DeliveryPlace; readonly label: string }[] = [
    { id: 'list', label: 'List' },
    { id: 'popup', label: 'Pop-up' },
    { id: 'outside', label: 'Outside' },
  ];

  const outsideState = $derived(system.value === 'granted' ? 'Allowed' : system.value === 'denied' ? 'Blocked by your browser' : system.value === 'unsupported' ? 'Not in this browser' : undefined);
</script>

<section class="shell-section" aria-labelledby="notifications-heading">
  <h3 id="notifications-heading">Notifications</h3>
  <label class="shell-toggle">
    <span class="text">Do not disturb<small>The list still fills. Nothing pops up.</small></span>
    <input type="checkbox" checked={preferences.value.doNotDisturb} onchange={(event) => settings.configure({ doNotDisturb: event.currentTarget.checked })} />
  </label>
  <label class="shell-toggle">
    <span class="text">Pop-ups in kernl</span>
    <input type="checkbox" checked={preferences.value.popups} onchange={(event) => settings.configure({ popups: event.currentTarget.checked })} />
  </label>
  <label class="shell-toggle">
    <span class="text">Urgent ones still pop up</span>
    <input type="checkbox" checked={preferences.value.urgentBreaksThrough} onchange={(event) => settings.configure({ urgentBreaksThrough: event.currentTarget.checked })} />
  </label>
  <div class="shell-toggle">
    <span class="text">Outside kernl<small>Only while this tab is out of view.</small></span>
    {#if outsideState === 'Allowed'}
      <input type="checkbox" checked={preferences.value.outside} onchange={(event) => settings.configure({ outside: event.currentTarget.checked })} aria-label="Notifications outside kernl" />
    {:else if outsideState}
      <span class="shell-badge">{outsideState}</span>
    {:else}
      <button type="button" class="shell-button primary" onclick={() => void settings.requestSystem()}>Allow in browser</button>
    {/if}
  </div>
  <label class="shell-toggle">
    <span class="text">Show message text outside kernl</span>
    <input type="checkbox" checked={preferences.value.showSealedText} onchange={(event) => settings.configure({ showSealedText: event.currentTarget.checked })} />
  </label>

  <fieldset class="choices">
    <legend>Group the list by</legend>
    {#each settings.groupers as grouper (grouper.id)}
      <label class="shell-card choice" class:active={preferences.value.groupBy === grouper.id}>
        <input type="radio" name="notification-group" value={grouper.id} checked={preferences.value.groupBy === grouper.id} onchange={() => settings.configure({ groupBy: grouper.id })} />
        <span>{grouper.label}</span>
      </label>
    {/each}
  </fieldset>
  <label class="shell-toggle">
    <span class="text">Fold repeats from one applet</span>
    <input type="checkbox" checked={preferences.value.foldRepeats} onchange={(event) => settings.configure({ foldRepeats: event.currentTarget.checked })} />
  </label>
  <label class="shell-toggle">
    <span class="text">List opens as</span>
    <select class="shell-select compact" value={preferences.value.layout} onchange={(event) => settings.configure({ layout: event.currentTarget.value === 'drawer' ? 'drawer' : 'dropdown' })}>
      <option value="dropdown">Dropdown</option>
      <option value="drawer">Drawer</option>
    </select>
  </label>

  <h4>What reaches you</h4>
  {#if rows.value.length === 0}
    <p class="shell-muted small">Applets show here once they notify.</p>
  {:else}
    <table class="matrix">
      <thead><tr><th scope="col">Source · kind</th>{#each PLACES as place (place.id)}<th scope="col">{place.label}</th>{/each}</tr></thead>
      <tbody>
        {#each rows.value as row (row.key)}
          <tr class="source" class:off={!row.enabled}>
            <th scope="row">
              {row.label}
              {#if row.denied}<span class="shell-badge">never</span>{:else if row.allowed}<span class="shell-badge on">allowed</span>{/if}
            </th>
            <td colspan="3" class="switch">
              {#if row.origin === 'applet'}
                <label class="shell-toggle bare"><input type="checkbox" checked={row.enabled} onchange={(event) => settings.setSource(row.key, event.currentTarget.checked)} aria-label="Notifications from {row.label}" /></label>
              {/if}
            </td>
          </tr>
          {#each row.kinds as kind (kind.id)}
            <tr class="kind" class:off={!row.enabled}>
              <th scope="row">{kind.label}</th>
              {#each PLACES as place (place.id)}
                <td><input type="checkbox" checked={kind.delivery[place.id]} disabled={!row.enabled} onchange={(event) => settings.setPlace(row.key, kind.id, place.id, event.currentTarget.checked)} aria-label="{row.label}, {kind.label}: {place.label}" /></td>
              {/each}
            </tr>
          {/each}
        {/each}
      </tbody>
    </table>
  {/if}
  <div class="reset"><button type="button" class="shell-button quiet" onclick={() => settings.reset()}>Reset to defaults</button></div>
</section>

<style>
  .small {
    font-size: 0.85rem;
    margin: 0;
  }

  h4 {
    margin: 1rem 0 0.25rem;
    font-family: var(--font-mono);
    font-size: 0.72rem;
    font-weight: 500;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--ink-muted);
  }

  .choices {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(7rem, 1fr));
    gap: 0.5rem;
    border: 0;
    padding: 0;
    margin: 0.75rem 0 0;
  }

  .choices legend {
    padding: 0;
    margin-bottom: 0.4rem;
    font-size: 0.85rem;
    color: var(--ink-muted);
  }

  .choice {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    cursor: pointer;
    max-width: none;
  }

  .choice.active {
    border-color: var(--accent);
  }

  .shell-select.compact {
    width: auto;
    font-family: var(--font-mono);
    font-size: 0.78rem;
    padding: 0.35rem 0.5rem;
  }

  .matrix {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.9rem;
  }

  .matrix th,
  .matrix td {
    border-top: 1px solid var(--line);
    padding: 0.45rem 0.25rem;
    text-align: center;
  }

  .matrix thead th {
    font-family: var(--font-mono);
    font-size: 0.7rem;
    font-weight: 500;
    color: var(--ink-muted);
    border-top: 0;
  }

  .matrix th:first-child {
    text-align: left;
  }

  .matrix tr.source th {
    font-weight: 600;
    padding-top: 0.8rem;
  }

  .matrix tr.kind th {
    font-weight: 400;
    padding-left: 1.25rem;
  }

  .matrix .switch {
    text-align: right;
  }

  .matrix tr.off th {
    color: var(--ink-muted);
  }

  .shell-toggle.bare {
    border-top: 0;
    padding: 0;
    justify-content: flex-end;
  }

  .matrix input[type='checkbox']:not(.shell-toggle input) {
    width: 1rem;
    height: 1rem;
    accent-color: var(--accent);
  }

  .reset {
    display: flex;
    justify-content: flex-end;
    margin-top: 0.75rem;
  }
</style>
