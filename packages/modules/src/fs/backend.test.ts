import { describe, expect, it, vi } from 'vitest';
import type { FsBackendChange } from '@kehto/services';
import type { FilePickAnswer, FilePickQuestion, StorageLike } from '@kernlize/kernel';
import { createFilesBackend, type FilesBackendOptions } from './backend.js';
import { decodeBase64, encodeBase64 } from './base64.js';
import { createFilesSwitch, FILES_SETTING_KEY, shellFiles } from './files.js';
import { createMemoryFolder } from './memory.js';
import { createFilesStore, FILES_LIMITS } from './store.js';
import { fsReason } from './tree.js';
import { createTreeWatches } from './watches.js';

const b64 = (value: string): string => encodeBase64(new TextEncoder().encode(value));

async function reason(promise: unknown): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return fsReason(error);
  }
  return 'resolved';
}

function memoryStorage(): StorageLike & { readonly items: Map<string, string> } {
  const items = new Map<string, string>();
  return { items, getItem: (key) => items.get(key) ?? null, setItem: (key, value) => void items.set(key, value), removeItem: (key) => void items.delete(key) };
}

function setup(overrides: Partial<FilesBackendOptions> = {}) {
  const watches = createTreeWatches(2);
  const store = createFilesStore(async () => createMemoryFolder('files', () => 7), watches);
  let enabled = true;
  const asked: FilePickQuestion[] = [];
  let answer: FilePickAnswer | undefined;
  const backend = createFilesBackend({
    store,
    watches,
    enabled: () => enabled,
    knows: (windowId) => windowId !== 'stranger',
    pick: async (_windowId, question) => {
      asked.push(question);
      return answer;
    },
    ...overrides,
  });
  return { backend, store, watches, asked, answer: (next: FilePickAnswer | undefined) => (answer = next), off: () => (enabled = false) };
}

describe('the files backend', () => {
  it('offers one shared root and its limits', async () => {
    const { backend } = setup();
    const info = await backend.info('w1');
    expect(info.roots).toEqual([expect.objectContaining({ path: '/files', name: 'Files', permissions: ['read', 'list', 'write', 'create', 'delete', 'watch'] })]);
    expect(info.limits).toEqual(FILES_LIMITS);
  });

  it('refuses everything while switched off, and a window the shell does not know', async () => {
    const { backend, off } = setup();
    expect(await reason(backend.list('stranger', '/files'))).toBe('policy-denied');
    off();
    expect(await reason((async () => backend.info('w1'))())).toBe('policy-denied');
    expect(await reason(backend.read('w1', '/files/a'))).toBe('policy-denied');
  });

  it('shows the visible root as holding the files root and nothing an applet may change', async () => {
    const { backend } = setup();
    expect(await backend.stat('w1', '/')).toEqual({ path: '/', kind: 'directory', permissions: ['list'] });
    expect(await backend.list('w1', '/')).toEqual([{ name: 'files', path: '/files', kind: 'directory' }]);
    expect(await reason(backend.write('w1', '/top.txt', b64('x')))).toBe('not-found');
    expect(await reason(backend.mkdir('w1', '/'))).toBe('policy-denied');
    expect(await reason(backend.read('w1', '/files-private/a'))).toBe('not-found');
    expect(await reason(backend.stat('w1', '/files/a‮'))).toBe('invalid-path');
  });

  it('carries every operation through to the store', async () => {
    const { backend } = setup();
    await backend.mkdir('w1', '/files/docs/deep', { recursive: true });
    expect(await backend.write('w1', '/files/docs/a.txt', b64('hello'))).toEqual({ bytesWritten: 5, size: 5 });
    expect(new TextDecoder().decode(decodeBase64((await backend.read('w1', '/files/docs/a.txt')).data))).toBe('hello');
    expect((await backend.stat('w1', '/files/docs/a.txt')).size).toBe(5);
    expect(await backend.list('w1', '/files/docs')).toHaveLength(2);
    await backend.move('w1', '/files/docs/a.txt', '/files/b.txt');
    await backend.remove('w1', '/files/b.txt');
    await backend.remove('w1', '/files/docs', true);
    expect(await backend.list('w1', '/files')).toEqual([]);
    expect(await reason(backend.write('w1', '/files/c.txt', 'not base64!'))).toBe('invalid-data');
    expect(await reason(backend.write('w1', '/files/big.bin', encodeBase64(new Uint8Array(FILES_LIMITS.maxWriteBytes + 1))))).toBe('too-large');
    await backend.mkdir('w1', '/files/solo');
    expect(await reason(backend.remove('w1', '/files/solo/missing'))).toBe('not-found');
  });

  it('tells watchers about the changes they cover, and lets a window hold only so many', async () => {
    const { backend } = setup();
    const heard: FsBackendChange[] = [];
    const rootHeard: FsBackendChange[] = [];
    const watch = await backend.watch('w1', '/files', undefined, (change) => void heard.push(change));
    await backend.watch('w1', '/', { recursive: true }, (change) => void rootHeard.push(change));
    expect(await reason(backend.watch('w1', '/files', undefined, () => undefined))).toBe('quota-exceeded');
    expect(await reason(backend.watch('w2', '/files/missing', undefined, () => undefined))).toBe('not-found');
    await backend.write('w1', '/files/a.txt', b64('x'));
    await backend.mkdir('w1', '/files/d');
    await backend.write('w1', '/files/d/deep.txt', b64('x'));
    await backend.move('w1', '/files/d/deep.txt', '/files/moved.txt');
    expect(heard).toEqual([
      { path: '/files/a.txt', kind: 'created' },
      { path: '/files/d', kind: 'created' },
      { path: '/files/moved.txt', kind: 'moved', fromPath: '/files/d/deep.txt' },
    ]);
    expect(rootHeard).toHaveLength(4);
    await watch.close();
    await backend.write('w1', '/files/a.txt', b64('y'));
    expect(heard).toHaveLength(3);
    backend.onWindowDestroyed?.('w1');
    await backend.write('w1', '/files/a.txt', b64('z'));
    expect(rootHeard).toHaveLength(5);
    await backend.watch('w1', '/files', undefined, () => undefined);
    backend.close?.();
  });

  it('hears a move out of a watched folder, keeps other windows\' watches, and ignores what it does not cover', async () => {
    const { backend } = setup();
    await backend.mkdir('w1', '/files/inbox');
    await backend.write('w1', '/files/inbox/a.txt', b64('x'));
    const inbox: FsBackendChange[] = [];
    const other: FsBackendChange[] = [];
    await backend.watch('w1', '/files/inbox', undefined, (change) => void inbox.push(change));
    await backend.watch('w2', '/files', undefined, (change) => void other.push(change));
    await backend.write('w1', '/files/elsewhere.txt', b64('x'));
    await backend.move('w1', '/files/inbox/a.txt', '/files/a.txt');
    expect(inbox).toEqual([{ path: '/files/a.txt', kind: 'moved', fromPath: '/files/inbox/a.txt' }]);
    backend.onWindowDestroyed?.('w1');
    await backend.remove('w2', '/files/a.txt');
    expect(other.at(-1)).toEqual({ path: '/files/a.txt', kind: 'deleted' });
  });
});

describe('the pickers', () => {
  it('passes the applet\'s hints as capped text and returns what the person picked', async () => {
    const { backend, store, asked, answer } = setup();
    await store.write(['notes.md'], new TextEncoder().encode('# hi'));
    answer({ paths: ['/files/notes.md'] });
    const result = await backend.pickFile('w1', { accept: [{ extension: '.md' }, { mime: 'text/plain' }, {}, { extension: '  ' }], description: ` ${'x'.repeat(300)} `, suggestedName: 'ignored.md' });
    expect(asked[0]).toEqual({ mode: 'file', accept: ['.md', 'text/plain'], description: 'x'.repeat(200), suggestedName: 'ignored.md' });
    expect(result.entries).toEqual([{ path: '/files/notes.md', kind: 'file', name: 'notes.md', permissions: ['read', 'list', 'write', 'create', 'delete', 'watch'], size: 4, modifiedAt: 7 }]);
    await backend.pickFiles('w1');
    expect(asked[1]).toEqual({ mode: 'files' });
  });

  it('picks a folder, the root included, and a place to save', async () => {
    const { backend, store, answer } = setup();
    await store.mkdir(['docs'], false);
    answer({ paths: ['/files'] });
    expect((await backend.pickDirectory('w1')).entries).toEqual([expect.objectContaining({ path: '/files', kind: 'directory', name: 'files' })]);
    answer({ paths: ['/files/docs/new.json'] });
    expect((await backend.pickSaveFile('w1', { suggestedName: 'new.json' })).entries).toEqual([expect.objectContaining({ path: '/files/docs/new.json', kind: 'file', name: 'new.json' })]);
  });

  it('cancels when the person does, or when the answer breaks the picker\'s contract', async () => {
    const { backend, store, answer } = setup();
    await store.mkdir(['docs'], false);
    await store.write(['a.txt'], new Uint8Array());
    answer(undefined);
    expect(await reason(backend.pickFile('w1'))).toBe('cancelled');
    for (const [pick, paths] of [
      [backend.pickFile, ['/files/a.txt', '/files/docs']],
      [backend.pickFiles, []],
      [backend.pickFile, ['/files/docs']],
      [backend.pickDirectory, ['/files/a.txt']],
      [backend.pickSaveFile, ['/files/docs']],
      [backend.pickSaveFile, ['/files']],
      [backend.pickSaveFile, ['/files/missing/new.txt']],
      [backend.pickFile, ['/elsewhere/a.txt']],
    ] as const) {
      answer({ paths });
      expect(await reason(pick('w1'))).toBe('cancelled');
    }
    expect(await reason(createFilesBackend({ ...setup(), enabled: () => true, knows: () => true }).pickFile('w1'))).toBe('cancelled');
  });
});

describe('the switch and the shell\'s files', () => {
  it('is off until switched on, and remembers the choice', () => {
    const storage = memoryStorage();
    const toggle = createFilesSwitch(storage);
    const seen: boolean[] = [];
    toggle.enabled$.subscribe((on) => seen.push(on));
    expect(toggle.enabled()).toBe(false);
    toggle.setEnabled(true);
    expect(storage.items.get(FILES_SETTING_KEY)).toBe('on');
    expect(createFilesSwitch(storage).enabled()).toBe(true);
    toggle.setEnabled(false);
    expect(storage.items.has(FILES_SETTING_KEY)).toBe(false);
    expect(seen).toEqual([false, true, false]);
  });

  it('imports under a free name, lists and makes folders', async () => {
    const store = createFilesStore(async () => createMemoryFolder(), createTreeWatches(1));
    const shell = shellFiles(store);
    const bytes = new TextEncoder().encode('x');
    expect(await shell.importFile('/files', 'photo.png', bytes)).toBe('/files/photo.png');
    expect(await shell.importFile('/files', 'large.bin', new Uint8Array(FILES_LIMITS.maxWriteBytes * 3))).toBe('/files/large.bin');
    await expect(shell.importFile('/files', 'report #2.pdf', bytes)).rejects.toThrow('invalid:path');
    expect(await shell.importFile('/files', 'photo.png', bytes)).toBe('/files/photo (2).png');
    await shell.mkdir('/files/README');
    expect(await shell.importFile('/files', 'README', bytes)).toBe('/files/README (2)');
    expect((await shell.list('/files')).map((entry) => entry.name).sort()).toEqual(['README', 'README (2)', 'large.bin', 'photo (2).png', 'photo.png']);
    await expect(shell.list('/elsewhere')).rejects.toThrow('invalid:path');
    await expect(shell.list('relative')).rejects.toThrow('invalid:path');
    await expect(shell.importFile('/files', 'a/b', bytes)).rejects.toThrow('invalid:path');
    await expect(shell.importFile('/files/missing', 'a', bytes)).rejects.toMatchObject({ code: 'not-found' });
  });

  it('gives up on a name after a hundred tries', async () => {
    const store = createFilesStore(async () => createMemoryFolder(), createTreeWatches(1));
    const write = vi.spyOn(store, 'write').mockRejectedValue(Object.assign(new Error(), { code: 'conflict' }));
    await expect(shellFiles(store).importFile('/files', 'a', new Uint8Array())).rejects.toThrow('invalid:name-taken');
    expect(write).toHaveBeenCalledTimes(100);
  });
});
