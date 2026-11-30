<script lang="ts">
  import { listedRows } from '@kernlize/ui-model';
  import type { ShellNotifications } from './notifications.svelte';

  interface Props {
    notifications: ShellNotifications;
    onallsettings: () => void;
  }

  const { notifications, onallsettings }: Props = $props();
  const settings = $derived(notifications.settings);
  const preferences = $derived(notifications.preferences);
  const rows = $derived(listedRows(notifications.rows, notifications.items));
  const outsideNote = $derived(notifications.system === 'denied' ? 'Blocked by your browser' : notifications.system === 'granted' ? 'Allowed by your browser' : notifications.system === 'unsupported' ? 'Not in this browser' : 'Your browser asks once');
</script>

<div class="quick">
  <label class="shell-toggle">
    <span class="text">Do not disturb<small>Nothing pops up.</small></span>
    <input type="checkbox" checked={preferences.doNotDisturb} onchange={(event) => settings.configure({ doNotDisturb: event.currentTarget.checked })} />
  </label>
  <label class="shell-toggle">
    <span class="text">Pop-ups in kernl</span>
    <input type="checkbox" checked={preferences.popups} onchange={(event) => settings.configure({ popups: event.currentTarget.checked })} />
  </label>
  <label class="shell-toggle">
    <span class="text">Outside kernl<small>{outsideNote}</small></span>
    <input type="checkbox" checked={preferences.outside && notifications.system === 'granted'} disabled={notifications.system === 'denied' || notifications.system === 'unsupported'} onchange={(event) => (event.currentTarget.checked && notifications.system !== 'granted' ? void settings.requestSystem() : settings.configure({ outside: event.currentTarget.checked }))} />
  </label>
  <label class="shell-toggle">
    <span class="text">Group by</span>
    <select class="shell-select compact" value={preferences.groupBy} onchange={(event) => settings.configure({ groupBy: event.currentTarget.value })}>
      {#each settings.groupers as grouper (grouper.id)}
        <option value={grouper.id}>{grouper.label}</option>
      {/each}
    </select>
  </label>
  <label class="shell-toggle">
    <span class="text">List opens as</span>
    <select class="shell-select compact" value={preferences.layout} onchange={(event) => settings.configure({ layout: event.currentTarget.value === 'drawer' ? 'drawer' : 'dropdown' })}>
      <option value="dropdown">Dropdown</option>
      <option value="drawer">Drawer</option>
    </select>
  </label>
  {#if rows.length}
    <p class="sub">In this list</p>
    {#each rows as row (row.key)}
      <label class="shell-toggle">
        <span class="text">{row.label}<small>{row.kinds.map((kind) => kind.label).join(', ')}</small></span>
        <input type="checkbox" checked={row.enabled} onchange={(event) => settings.setSource(row.key, event.currentTarget.checked)} aria-label="Notifications from {row.label}" />
      </label>
    {/each}
  {/if}
</div>
<div class="foot">
  <button type="button" class="shell-button quiet small" onclick={onallsettings}>All notification settings →</button>
</div>

<style>
  .quick {
    padding: 0.25rem 1rem 0.5rem;
    overflow: auto;
  }

  .quick .shell-toggle:first-child {
    border-top: 0;
  }

  .shell-select.compact {
    width: auto;
    font-family: var(--font-mono);
    font-size: 0.78rem;
    padding: 0.35rem 0.5rem;
  }

  .sub {
    margin: 0.9rem 0 0.1rem;
    font-family: var(--font-mono);
    font-size: 0.68rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--ink-muted);
  }

  .foot {
    display: flex;
    justify-content: flex-end;
    padding: 0.4rem 0.6rem;
    border-top: 1px solid var(--line);
  }

  .shell-button.small {
    font-size: 0.75rem;
    padding: 0.4rem 0.65rem;
  }
</style>
