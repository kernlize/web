<script lang="ts">
  import type { Ask, FilePickAnswer, KernlFiles } from '@kernlize/core';
  import { readOnlyFile, readOnlyFolder, type FileHandleLike, type HandleLike } from '@kernlize/modules/fs';
  import { shortId } from './contract';
  import type { DeviceSaves } from './device-saves';
  import { trapFocus } from './focus-trap';

  interface Props {
    ask: Ask<'fs.pick'>;
    files: Pick<KernlFiles, 'list' | 'importFile' | 'mount' | 'supported' | 'enabled'>;
    saves: DeviceSaves;
    onanswer: (answer: FilePickAnswer | undefined) => void;
  }

  interface Row {
    readonly name: string;
    readonly path: string;
    readonly kind: string;
    readonly size?: number;
  }

  type SavePicker = (options?: { suggestedName?: string }) => Promise<FileHandleLike>;

  const { ask, files, saves, onanswer }: Props = $props();
  const mode = $derived(ask.facts.mode);
  // The device is always a place to pick from. Shared files are a second one, while the person has them on.
  const shared = $derived(files.supported && files.enabled());
  const savePicker = (window as { showSaveFilePicker?: SavePicker }).showSaveFilePicker;
  // A browser with no save picker: the person names the file here, and saves it once the applet has written it.
  const named = $derived(mode === 'save' && !savePicker);
  let chosen = $state<'device' | 'shared' | undefined>(undefined);
  const view = $derived(chosen ?? (shared ? 'where' : 'device'));
  let folder = $state('/files');
  let rows = $state<Row[]>([]);
  let picked = $state<string[]>([]);
  let name = $state('');
  let problem = $state('');
  let cancelButton = $state<HTMLButtonElement | null>(null);
  let device = $state<HTMLInputElement | null>(null);
  /** Whether the browser's picker was opened for the person, so closing it answers the applet. */
  let unasked = false;
  let opened = false;
  /** False once this dialog has gone: the browser's picker can outlive it, and must not answer the next question. */
  let here = true;
  $effect(() => () => {
    here = false;
  });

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
    if (view === 'shared') void open('/files');
  });

  $effect(() => {
    // The applet's click still counts as the person's own here, so the browser's picker opens without a second one.
    if (view !== 'device' || named || opened || !device || !navigator.userActivation?.isActive) return;
    unasked = true;
    browse();
  });

  const crumbs = $derived(folder.split('/').slice(1).map((segment, index, all) => ({ label: index === 0 ? 'Shared files' : segment, path: `/${all.slice(0, index + 1).join('/')}` })));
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

  /** Show the applet what the person picked from their device, and answer with where it is. */
  function hand(handles: readonly HandleLike[]): void {
    if (!here) return;
    try {
      onanswer({ paths: files.mount(ask.windowId ?? '', mode, handles) });
    } catch {
      problem = 'That could not be opened.';
    }
  }

  /** The person closed the browser's picker without picking. */
  function declined(): void {
    if (here && unasked) onanswer(undefined);
  }

  /** Open the browser's own picker. */
  function browse(): void {
    opened = true;
    if (mode !== 'save') device?.click();
    else void savePicker?.(ask.facts.suggestedName ? { suggestedName: ask.facts.suggestedName } : {}).then((handle) => hand([handle]), declined);
  }

  function fromDevice(list: File[]): void {
    if (list.length === 0) declined();
    else if (mode !== 'directory') hand(list.map((file) => readOnlyFile(file.name, file)));
    // A phone's picker hands over loose files where a folder was asked for.
    else if (!list[0]!.webkitRelativePath) problem = 'This browser cannot pick a folder.';
    else hand([readOnlyFolder(list[0]!.webkitRelativePath.split('/')[0]!, list.map((file) => ({ path: file.webkitRelativePath.split('/').slice(1), file })))]);
  }

  async function bring(list: File[]): Promise<void> {
    const added: string[] = [];
    for (const file of list) {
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

  function taken(input: HTMLInputElement): void {
    const list = [...(input.files ?? [])];
    input.value = '';
    if (view === 'shared') void bring(list);
    else fromDevice(list);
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
    {#if view === 'where'}
      <div class="places" role="group" aria-label={mode === 'save' ? 'Save to' : 'Choose from'}>
        <button type="button" class="shell-card place" onclick={() => { chosen = 'device'; if (!named) browse(); }}>This device</button>
        <button type="button" class="shell-card place" onclick={() => (chosen = 'shared')}>Shared files</button>
      </div>
    {:else if view === 'shared'}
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
    {/if}
    {#if mode === 'save' && (view === 'shared' || (view === 'device' && named))}
      <label class="save">Name <input class="shell-input" bind:value={name} /></label>
    {/if}
    {#if problem}<p class="problem" role="alert">{problem}</p>{/if}
    <input bind:this={device} type="file" hidden multiple={mode === 'files'} accept={view === 'device' ? ask.facts.accept?.join(',') : undefined} {...(mode === 'directory' ? { webkitdirectory: true } : {})} onchange={(event) => taken(event.currentTarget)} oncancel={declined} />
    <div class="shell-actions">
      {#if shared && view !== 'where'}
        <button type="button" class="shell-button quiet" onclick={() => { chosen = undefined; picked = []; }}>Back</button>
      {/if}
      {#if view === 'shared' && (mode === 'file' || mode === 'files')}
        <button type="button" class="shell-button quiet" onclick={() => device?.click()}>Add from this device</button>
      {/if}
      <button type="button" class="shell-button" bind:this={cancelButton} onclick={() => onanswer(undefined)}>Cancel</button>
      {#if view === 'shared'}
        <button type="button" class="shell-button primary" disabled={!ready} onclick={choose}>{mode === 'save' ? 'Save' : mode === 'directory' ? 'Use this folder' : 'Choose'}</button>
      {:else if view === 'device' && named}
        <button type="button" class="shell-button primary" disabled={!nameOk} onclick={() => hand([saves.create(name.trim())])}>Save</button>
      {:else if view === 'device'}
        <button type="button" class="shell-button primary" onclick={browse}>{mode === 'save' ? 'Save…' : 'Browse…'}</button>
      {/if}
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

  .places {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.6rem;
  }

  .place {
    padding: 1rem;
    color: inherit;
    font: inherit;
    text-align: center;
    cursor: pointer;
    max-width: none;
  }

  .place:hover,
  .place:focus-visible {
    border-color: var(--accent);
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
