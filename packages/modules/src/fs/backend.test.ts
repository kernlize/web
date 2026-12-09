import { describe, expect, it, vi } from 'vitest';
import type { FsBackendChange } from '@kehto/services';
import type { FilePickAnswer, FilePickQuestion, StorageLike } from '@kernlize/kernel';
import { createFilesBackend, type FilesBackendOptions } from './backend.js';
import { decodeBase64, encodeBase64 } from './base64.js';
import { createFilesSwitch, FILES_SETTING_KEY, shellFiles } from './files.js';
import { createBufferedFile, createMemoryFolder } from './memory.js';
import { createPickedMounts, readOnlyFile, readOnlyFolder } from './picked.js';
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
  const mounts = createPickedMounts();
  let shared = true;
  const asked: FilePickQuestion[] = [];
  let answer: FilePickAnswer | undefined;
  const backend = createFilesBackend({
    store,
    watches,
    mounts,
    shared: () => shared,
    knows: (windowId) => windowId !== 'stranger',
    pick: async (_windowId, question) => {
      asked.push(question);
      return answer;
    },
    ...overrides,
  });
  return { backend, store, watches, mounts, asked, answer: (next: FilePickAnswer | undefined) => (answer = next), off: () => (shared = false) };
}

const device = (text: string, lastModified = 3) => {
  const bytes = new TextEncoder().encode(text);
  return { size: bytes.length, lastModified, slice: (start?: number, end?: number) => ({ arrayBuffer: async () => bytes.slice(start, end).buffer as ArrayBuffer }) };
};
const textOf = async (result: Promise<{ data: string }> | { data: string }): Promise<string> => new TextDecoder().decode(decodeBase64((await result).data));

describe('the files backend', () => {
  it('always offers what the person picked, and the shared files only while they are on', async () => {
    const { backend, off } = setup();
    const info = await backend.info('w1');
    expect(info.roots).toEqual([
      expect.objectContaining({ path: '/picked', name: 'Picked', permissions: ['read', 'list'] }),
      expect.objectContaining({ path: '/files', name: 'Files', permissions: ['read', 'list', 'write', 'create', 'delete', 'watch'] }),
    ]);
    expect(info.limits).toEqual(FILES_LIMITS);
    expect(await backend.list('w1', '/')).toEqual([{ name: 'picked', path: '/picked', kind: 'directory' }, { name: 'files', path: '/files', kind: 'directory' }]);
    await backend.write('w1', '/files/a.txt', b64('x'));
    off();
    expect((await backend.info('w1')).roots.map((root) => root.path)).toEqual(['/picked']);
    expect(await backend.list('w1', '/')).toEqual([{ name: 'picked', path: '/picked', kind: 'directory' }]);
    expect(await backend.list('w1', '/picked')).toEqual([]);
    expect(await reason(backend.read('w1', '/files/a.txt'))).toBe('not-found');
    expect(await reason(backend.list('w1', '/files'))).toBe('not-found');
  });

  it('refuses a window the shell does not know', async () => {
    const { backend } = setup();
    expect(await reason((async () => backend.info('stranger'))())).toBe('policy-denied');
    expect(await reason(backend.list('stranger', '/'))).toBe('policy-denied');
    expect(await reason(backend.stat('stranger', '/'))).toBe('policy-denied');
    expect(await reason(backend.list('stranger', '/files'))).toBe('policy-denied');
    expect(await reason(backend.watch('stranger', '/', undefined, () => undefined))).toBe('policy-denied');
    expect(await reason(backend.pickFile('stranger'))).toBe('policy-denied');
  });

  it('shows the visible root as holding the two roots and nothing an applet may change', async () => {
    const { backend } = setup();
    expect(await backend.stat('w1', '/')).toEqual({ path: '/', kind: 'directory', permissions: ['list'] });
    expect(await backend.stat('w1', '/picked')).toEqual({ path: '/picked', kind: 'directory', permissions: ['list'] });
    expect(await reason(backend.write('w1', '/top.txt', b64('x')))).toBe('not-found');
    expect(await reason(backend.mkdir('w1', '/'))).toBe('policy-denied');
    expect(await reason(backend.mkdir('w1', '/picked'))).toBe('permission-denied');
    expect(await reason(backend.read('w1', '/files-private/a'))).toBe('not-found');
    expect(await reason(backend.stat('w1', '/files/a‮'))).toBe('invalid-path');
  });

  it('carries every operation through to the shared store', async () => {
    const { backend } = setup();
    await backend.mkdir('w1', '/files/docs/deep', { recursive: true });
    expect(await backend.write('w1', '/files/docs/a.txt', b64('hello'))).toEqual({ bytesWritten: 5, size: 5 });
    expect(await textOf(backend.read('w1', '/files/docs/a.txt'))).toBe('hello');
    expect(await backend.stat('w1', '/files/docs/a.txt')).toMatchObject({ size: 5, permissions: ['read', 'list', 'write', 'create', 'delete', 'watch'] });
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
    expect(await reason(backend.watch('w2', '/picked', undefined, () => undefined))).toBe('permission-denied');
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

describe('what the person picked from their device', () => {
  it('lets the window that asked read a picked file in place, and nothing more', async () => {
    const { backend, mounts, off } = setup();
    off();
    expect(mounts.mount('w1', 'file', [readOnlyFile('notes.md', device('# hi'))])).toEqual(['/picked/notes.md']);
    expect(await textOf(backend.read('w1', '/picked/notes.md'))).toBe('# hi');
    expect(await backend.stat('w1', '/picked/notes.md')).toEqual({ path: '/picked/notes.md', kind: 'file', size: 4, modifiedAt: 3, permissions: ['read'] });
    expect(await backend.list('w1', '/picked')).toEqual([{ name: 'notes.md', path: '/picked/notes.md', kind: 'file', size: 4, modifiedAt: 3 }]);
    expect(await reason(backend.write('w1', '/picked/notes.md', b64('x')))).toBe('permission-denied');
    expect(await reason(backend.remove('w1', '/picked/notes.md'))).toBe('permission-denied');
    expect(await reason(backend.list('w1', '/picked/notes.md'))).toBe('permission-denied');
    expect(await reason(backend.read('w1', '/picked'))).toBe('permission-denied');
    expect(await reason(backend.read('w1', '/picked/other.md'))).toBe('not-found');
    expect(await reason(backend.read('w2', '/picked/notes.md'))).toBe('not-found');
    expect(await backend.list('w2', '/picked')).toEqual([]);
  });

  it('names a second pick of the same name apart, and makes a device name safe to send back', () => {
    const { mounts } = setup();
    expect(mounts.mount('w1', 'files', [readOnlyFile('a.txt', device('1')), readOnlyFile('A.TXT', device('2')), readOnlyFile('50% off?.txt', device('3'))])).toEqual(['/picked/a.txt', '/picked/A (2).TXT', '/picked/50_ off_.txt']);
    expect(mounts.mount('w2', 'files', ['', '.', '..', 'a/b\\c'].map((name) => readOnlyFile(name, device('x'))))).toEqual(['/picked/_', '/picked/_ (2)', '/picked/_ (3)', '/picked/a_b_c']);
    expect(() => mounts.mount('w1', 'directory', [readOnlyFile('a.txt', device('1'))])).toThrow('invalid:handle');
    expect(() => mounts.mount('w1', 'file', [readOnlyFolder('photos', [])])).toThrow('invalid:handle');
  });

  it('lets an applet list and read a picked folder, and change nothing in it', async () => {
    const { backend, mounts } = setup();
    const folder = readOnlyFolder('photos', [
      { path: ['a.txt'], file: device('a') },
      { path: ['trip', 'b.txt'], file: device('b') },
      { path: ['trip', 'day 1', 'c#1.txt'], file: device('c') },
      { path: ['trip'], file: device('a file named like the folder') },
      { path: [], file: device('nowhere') },
    ]);
    expect(mounts.mount('w1', 'directory', [folder])).toEqual(['/picked/photos']);
    expect((await backend.list('w1', '/picked/photos')).map((entry) => `${entry.kind} ${entry.path}`).sort()).toEqual(['directory /picked/photos/trip (2)', 'file /picked/photos/a.txt', 'file /picked/photos/trip']);
    expect(await textOf(backend.read('w1', '/picked/photos/trip (2)/day 1/c_1.txt'))).toBe('c');
    expect(await backend.stat('w1', '/picked/photos/trip (2)')).toEqual({ path: '/picked/photos/trip (2)', kind: 'directory', permissions: ['read', 'list'] });
    expect(await reason(backend.write('w1', '/picked/photos/new.txt', b64('x')))).toBe('permission-denied');
    expect(await reason(backend.mkdir('w1', '/picked/photos/new'))).toBe('permission-denied');
    expect(await reason(backend.move('w1', '/picked/photos/a.txt', '/files/a.txt'))).toBe('permission-denied');
    // The tree itself refuses too, whatever the backend let through.
    await expect(folder.getFileHandle('new.txt', { create: true })).rejects.toMatchObject({ name: 'NotAllowedError' });
    await expect(folder.getFileHandle('missing.txt')).rejects.toMatchObject({ name: 'NotFoundError' });
    await expect(folder.getFileHandle('trip (2)')).rejects.toMatchObject({ name: 'TypeMismatchError' });
    await expect(folder.getDirectoryHandle('trip (2)')).resolves.toMatchObject({ kind: 'directory', name: 'trip (2)' });
    await expect(folder.removeEntry('a.txt')).rejects.toMatchObject({ name: 'NotAllowedError' });
    await expect((await folder.getFileHandle('a.txt')).createWritable()).rejects.toMatchObject({ name: 'NotAllowedError' });
  });

  it('writes a place to save in place, whole, in as many chunks as it takes', async () => {
    const { backend, mounts } = setup();
    let commits = 0;
    const file = createBufferedFile('export.csv', 12, () => (commits += 1));
    expect(mounts.mount('w1', 'save', [file])).toEqual(['/picked/export.csv']);
    expect(await backend.write('w1', '/picked/export.csv', b64('one,'))).toEqual({ bytesWritten: 4, size: 4 });
    await backend.write('w1', '/picked/export.csv', b64('two,'), { mode: 'append' });
    await backend.write('w1', '/picked/export.csv', b64('3'), { mode: 'append' });
    expect(commits).toBe(3);
    expect(await textOf(backend.read('w1', '/picked/export.csv'))).toBe('one,two,3');
    expect(new TextDecoder().decode(await (await file.getFile()).slice().arrayBuffer())).toBe('one,two,3');
    expect(await reason(backend.write('w1', '/picked/export.csv', b64('four'), { mode: 'append' }))).toBe('quota-exceeded');
    expect(await textOf(backend.read('w1', '/picked/export.csv'))).toBe('one,two,3');
    expect(commits).toBe(3);
    expect(await reason(backend.mkdir('w1', '/picked/export.csv'))).toBe('already-exists');
    expect(await reason(backend.remove('w1', '/picked/export.csv'))).toBe('permission-denied');
    expect(await reason(backend.watch('w1', '/picked/export.csv', undefined, () => undefined))).toBe('permission-denied');
    await backend.write('w1', '/files/a.txt', b64('x'));
    expect(await reason(backend.move('w1', '/files/a.txt', '/picked/export.csv'))).toBe('unsupported');
  });

  it('forgets a window\'s picks when it closes, when its grant goes, and when the backend does', async () => {
    const { backend, mounts } = setup();
    const pick = (windowId: string) => mounts.mount(windowId, 'file', [readOnlyFile('a.txt', device('a'))]);
    pick('w1');
    backend.onWindowDestroyed?.('w1');
    expect(await reason(backend.read('w1', '/picked/a.txt'))).toBe('not-found');
    pick('w1');
    backend.onPermissionRevoked?.('w1');
    expect(await reason(backend.read('w1', '/picked/a.txt'))).toBe('not-found');
    pick('w1');
    backend.close?.();
    expect(await reason(backend.read('w1', '/picked/a.txt'))).toBe('not-found');
  });
});

describe('the pickers', () => {
  it('passes the applet\'s hints as capped text and returns what the person picked from their device', async () => {
    const { backend, mounts, asked, answer, off } = setup();
    off();
    answer({ paths: mounts.mount('w1', 'file', [readOnlyFile('notes.md', device('# hi'))]) });
    const result = await backend.pickFile('w1', { accept: [{ extension: '.md' }, { mime: 'text/plain' }, {}, { extension: '  ' }], description: ` ${'x'.repeat(300)} `, suggestedName: 'ignored.md' });
    expect(asked[0]).toEqual({ mode: 'file', accept: ['.md', 'text/plain'], description: 'x'.repeat(200), suggestedName: 'ignored.md' });
    expect(result.entries).toEqual([{ path: '/picked/notes.md', kind: 'file', name: 'notes.md', permissions: ['read'], size: 4, modifiedAt: 3 }]);
    answer({ paths: mounts.mount('w1', 'files', [readOnlyFile('a.txt', device('a')), readOnlyFile('b.txt', device('b'))]) });
    expect((await backend.pickFiles('w1')).entries.map((entry) => entry.path)).toEqual(['/picked/a.txt', '/picked/b.txt']);
    expect(asked[1]).toEqual({ mode: 'files' });
    answer({ paths: mounts.mount('w1', 'directory', [readOnlyFolder('photos', [])]) });
    expect((await backend.pickDirectory('w1')).entries).toEqual([{ path: '/picked/photos', kind: 'directory', name: 'photos', permissions: ['read', 'list'] }]);
    answer({ paths: mounts.mount('w1', 'save', [createBufferedFile('out.json', 8, () => undefined)]) });
    expect((await backend.pickSaveFile('w1')).entries).toEqual([expect.objectContaining({ path: '/picked/out.json', kind: 'file', name: 'out.json', permissions: ['read', 'write', 'create'], size: 0 })]);
  });

  it('returns what the person picked from the shared files', async () => {
    const { backend, store, answer } = setup();
    await store.write(['notes.md'], new TextEncoder().encode('# hi'));
    await store.mkdir(['docs'], false);
    answer({ paths: ['/files/notes.md'] });
    expect((await backend.pickFile('w1')).entries).toEqual([{ path: '/files/notes.md', kind: 'file', name: 'notes.md', permissions: ['read', 'list', 'write', 'create', 'delete', 'watch'], size: 4, modifiedAt: 7 }]);
    answer({ paths: ['/files'] });
    expect((await backend.pickDirectory('w1')).entries).toEqual([expect.objectContaining({ path: '/files', kind: 'directory', name: 'files' })]);
    answer({ paths: ['/files/docs/new.json'] });
    expect((await backend.pickSaveFile('w1', { suggestedName: 'new.json' })).entries).toEqual([expect.objectContaining({ path: '/files/docs/new.json', kind: 'file', name: 'new.json' })]);
  });

  it('cancels when the person does, or when the answer breaks the picker\'s contract', async () => {
    const { backend, store, mounts, answer, off } = setup();
    await store.mkdir(['docs'], false);
    await store.write(['a.txt'], new Uint8Array());
    mounts.mount('w1', 'directory', [readOnlyFolder('photos', [{ path: ['a.txt'], file: device('a') }])]);
    mounts.mount('w2', 'file', [readOnlyFile('theirs.txt', device('x'))]);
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
      [backend.pickFile, ['relative.txt']],
      [backend.pickDirectory, ['/picked']],
      [backend.pickFile, ['/picked/photos/a.txt']],
      [backend.pickFile, ['/picked/theirs.txt']],
      [backend.pickFile, ['/']],
    ] as const) {
      answer({ paths });
      expect(await reason(pick('w1'))).toBe('cancelled');
    }
    off();
    answer({ paths: ['/files/a.txt'] });
    expect(await reason(backend.pickFile('w1'))).toBe('cancelled');
    expect(await reason(createFilesBackend({ store, watches: createTreeWatches(1), mounts, shared: () => true, knows: () => true }).pickFile('w1'))).toBe('cancelled');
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
