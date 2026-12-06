<script lang="ts">
  import type { Ask, FilePickAnswer, KernlFiles } from '@kernlize/core';
  import { shortId } from './contract';
  import { trapFocus } from './focus-trap';

  interface Props {
    ask: Ask<'fs.pick'>;
    files: Pick<KernlFiles, 'list' | 'importFile'>;
    onanswer: (answer: FilePickAnswer | undefined) => void;
  }

  interface Row {
    readonly name: string;
    readonly path: string;
    readonly kind: string;
    readonly size?: number;
  }

  const { ask, files, onanswer }: Props = $props();
  const mode = $derived(ask.facts.mode);
  let folder = $state('/files');
  let rows = $state<Row[]>([]);
  let picked = $state<string[]>([]);
  let name = $state('');
  let problem = $state('');
  let cancelButton = $state<HTMLButtonElement | null>(null);
  let device = $state<HTMLInputElement | null>(null);

  $effect(() => {
    name = ask.facts.suggestedName ?? 'untitled';
  });

  async function open(path: string): Promise<void> {
    try {
      const listed = await files.list(path);
      rows = [...listed].sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'directory' ? -1 : 1));
      folder = path;
      problem = '';
    } catch {
      problem = 'That folder could not be opened.';
    }
  }

  $effect(() => {
    void open('/files');
  });

  const crumbs = $derived(folder.split('/').slice(1).map((segment, index, all) => ({ label: index === 0 ? 'Files' : segment, path: `/${all.slice(0, index + 1).join('/')}` })));
  const nameOk = $derived(name.trim() !== '' && !name.includes('/') && name.trim() !== '.' && name.trim() !== '..');
  const ready = $derived(mode === 'directory' || (mode === 'save' ? nameOk : mode === 'file' ? picked.length === 1 : picked.length > 0));
  const size = (bytes: number | undefined): string => (bytes === undefined ? '' : bytes < 1024 ? `${bytes} B` : `${Math.ceil(bytes / 1024)} KB`);

  function toggle(row: Row): void {
    if (row.kind === 'directory') {
      void open(row.path);
      return;
    }
    if (mode === 'save') name = row.name;
    else if (mode === 'files') picked = picked.includes(row.path) ? picked.filter((path) => path !== row.path) : [...picked, row.path];
    else if (mode === 'file') picked = [row.path];
  }

  async function bring(list: FileList | null): Promise<void> {
    const added: string[] = [];
    for (const file of list ?? []) {
      try {
        added.push(await files.importFile(folder, file.name, new Uint8Array(await file.arrayBuffer())));
      } catch {
        problem = `${file.name} could not be added.`;
      }
    }
    await open(folder);
    if (mode === 'files') picked = [...picked, ...added];
    else if (mode === 'file' && added.length > 0) picked = [added.at(-1)!];
  }

  function choose(): void {
    if (!ready) return;
    const paths = mode === 'directory' ? [folder] : mode === 'save' ? [`${folder}/${name.trim()}`] : picked;
    onanswer({ paths });
  }
</script>

<div class="backdrop">
  <section class="dialog" role="dialog" aria-modal="true" aria-labelledby="file-pick-title" {@attach trapFocus(() => cancelButton)}>
    <h2 id="file-pick-title">{ask.defaultText.title}</h2>
    <dl class="lines">
      {#if ask.applet}<div><dt>Applet</dt><dd><span class="shell-badge">{shortId(ask.applet.hash)}</span></dd></div>{/if}
      {#if ask.facts.description}<div><dt>Says</dt><dd class="quoted">{ask.facts.description}</dd></div>{/if}
      {#if ask.facts.accept}<div><dt>Takes</dt><dd>{ask.facts.accept.join(', ')}</dd></div>{/if}
    </dl>
    <nav class="crumbs" aria-label="Folder">
      {#each crumbs as crumb (crumb.path)}
        <button type="button" class="shell-button quiet" aria-current={crumb.path === folder ? 'location' : undefined} onclick={() => open(crumb.path)}>{crumb.label}</button>
      {/each}
    </nav>
    <ul class="rows" aria-label="In {crumbs.at(-1)?.label}">
      {#each rows as row (row.path)}
        <li>
          <button type="button" class="row" class:picked={picked.includes(row.path)} aria-pressed={row.kind === 'file' && mode !== 'directory' ? picked.includes(row.path) : undefined} disabled={row.kind === 'file' && mode === 'directory'} onclick={() => toggle(row)}>
            <span aria-hidden="true">{row.kind === 'directory' ? '▸' : '·'}</span>
            <span class="name">{row.name}</span>
            <span class="shell-muted">{row.kind === 'directory' ? 'Folder' : size(row.size)}</span>
          </button>
        </li>
      {:else}
        <li class="shell-muted empty">Empty</li>
      {/each}
    </ul>
    {#if mode === 'save'}
      <label class="save">Name <input class="shell-input" bind:value={name} /></label>
    {/if}
    {#if problem}<p class="problem" role="alert">{problem}</p>{/if}
    <input bind:this={device} type="file" multiple={mode === 'files'} hidden onchange={(event) => bring(event.currentTarget.files)} />
    <div class="shell-actions">
      {#if mode === 'file' || mode === 'files'}
        <button type="button" class="shell-button quiet" onclick={() => device?.click()}>Add from this device</button>
      {/if}
      <button type="button" class="shell-button" bind:this={cancelButton} onclick={() => onanswer(undefined)}>Cancel</button>
      <button type="button" class="shell-button primary" disabled={!ready} onclick={choose}>{mode === 'save' ? 'Save' : mode === 'directory' ? 'Use this folder' : 'Choose'}</button>
    </div>
  </section>
</div>

<style>
  .backdrop {
    position: absolute;
    inset: 0;
    z-index: 300;
    background: color-mix(in srgb, var(--bg-sunken) 70%, transparent);
    display: grid;
    place-items: center;
    padding: 1rem;
  }

  .dialog {
    width: min(100%, 32rem);
    max-height: 100%;
    overflow: auto;
    background: var(--bg-raised);
    border: 1px solid var(--line-strong);
    border-top: 3px solid var(--accent);
    border-radius: var(--radius);
    padding: 1.25rem 1.5rem 1.5rem;
    display: grid;
    gap: 0.8rem;
    box-shadow: 0 30px 80px rgba(0, 0, 0, 0.45);
  }

  h2 {
    margin: 0;
    font-size: 1.3rem;
  }

  .lines {
    margin: 0;
    display: grid;
    gap: 0.3rem;
  }

  .lines div {
    display: grid;
    grid-template-columns: 5rem 1fr;
    gap: 0.5rem;
  }

  .lines dt {
    color: var(--ink-muted);
  }

  .lines dd {
    margin: 0;
    overflow-wrap: anywhere;
  }

  .quoted {
    font-style: italic;
  }

  .crumbs {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
  }

  .crumbs [aria-current] {
    font-weight: 600;
  }

  .rows {
    list-style: none;
    margin: 0;
    padding: 0;
    max-height: 16rem;
    overflow: auto;
    border: 1px solid var(--line);
    border-radius: var(--radius);
  }

  .row {
    width: 100%;
    display: grid;
    grid-template-columns: 1rem 1fr auto;
    gap: 0.5rem;
    align-items: center;
    padding: 0.45rem 0.7rem;
    background: none;
    border: 0;
    border-bottom: 1px solid var(--line);
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .row:disabled {
    cursor: default;
    opacity: 0.5;
  }

  .row.picked {
    background: color-mix(in srgb, var(--accent) 18%, transparent);
  }

  .name {
    overflow-wrap: anywhere;
  }

  .empty {
    padding: 0.6rem 0.7rem;
  }

  .save {
    display: grid;
    gap: 0.3rem;
  }

  .problem {
    margin: 0;
    color: var(--danger, #e66);
  }
</style>
