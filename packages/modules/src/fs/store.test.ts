import { describe, expect, it } from 'vitest';
import { FsServiceError } from '@kehto/services';
import { decodeBase64, encodeBase64 } from './base64.js';
import { canKeepFiles, openOriginFolder, type DirectoryHandleLike, type FileHandleLike } from './handles.js';
import { createMemoryFolder } from './memory.js';
import { covers, filesPath, insideFiles, parsePath } from './paths.js';
import { createFilesStore, FILES_LIMITS } from './store.js';
import { fsReason } from './tree.js';
import { createTreeWatches, type TreeChange } from './watches.js';

const text = (value: string): Uint8Array => new TextEncoder().encode(value);
const words = (data: string): string => new TextDecoder().decode(decodeBase64(data));

async function reason(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return fsReason(error);
  }
  return 'resolved';
}

function setup(root: DirectoryHandleLike = createMemoryFolder('files', () => 42)) {
  const changes: TreeChange[] = [];
  const store = createFilesStore(async () => root, { emit: (change) => void changes.push(change) });
  return { root, store, changes };
}

describe('paths', () => {
  it('normalises to NFC and splits into segments', () => {
    expect(parsePath('/files/Café.md')).toEqual({ path: '/files/Café.md', segments: ['files', 'Café.md'] });
    expect(parsePath('/')).toEqual({ path: '/', segments: [] });
  });

  it.each([[42], ['files'], ['/files/'], ['/files//a'], ['/files/./a'], ['/files/../a'], ['/files\\a'], ['/files/a\u0007'], ['/files/‮name'], ['/files/a\u0085']])('refuses %j', (value) => {
    expect(() => parsePath(value)).toThrow(FsServiceError);
  });

  it('compares the files root by segment, never by prefix', () => {
    expect(insideFiles(parsePath('/files/a'))).toEqual(['a']);
    expect(insideFiles(parsePath('/files'))).toEqual([]);
    expect(insideFiles(parsePath('/files-private/a'))).toBeUndefined();
    expect(filesPath([])).toBe('/files');
    expect(filesPath(['a', 'b'])).toBe('/files/a/b');
  });

  it('covers a path, its direct children, and with recursion every descendant', () => {
    expect(covers(['files'], ['files'], false)).toBe(true);
    expect(covers(['files'], ['files', 'a'], false)).toBe(true);
    expect(covers(['files'], ['files', 'a', 'b'], false)).toBe(false);
    expect(covers(['files'], ['files', 'a', 'b'], true)).toBe(true);
    expect(covers(['files', 'a'], ['files'], true)).toBe(false);
    expect(covers(['files', 'a'], ['files', 'ab'], true)).toBe(false);
  });
});

describe('base64', () => {
  it('round-trips bytes of every length', () => {
    for (const value of ['', 'H', 'Hi', 'Hi!', 'Hello world!']) expect(words(encodeBase64(text(value)))).toBe(value);
    expect(encodeBase64(text('Hello world!'))).toBe('SGVsbG8gd29ybGQh');
  });

  it.each([['SGk'], ['SGk=\n'], ['SG k='], ['SGk-'], ['SGl='], [7], ['===='], ['S===']])('refuses %j as invalid-data', (value) => {
    expect(() => decodeBase64(value)).toThrow(expect.objectContaining({ code: 'invalid-data' }));
  });
});

describe('handles', () => {
  it('knows a browser that can keep files', () => {
    const navigator = { storage: { getDirectory: () => undefined } };
    expect(canKeepFiles({ navigator, FileSystemFileHandle: { prototype: { createWritable: () => undefined } } })).toBe(true);
    expect(canKeepFiles({ navigator, FileSystemFileHandle: { prototype: {} } })).toBe(false);
    expect(canKeepFiles({ navigator: {} })).toBe(false);
    expect(canKeepFiles({})).toBe(false);
    expect(typeof canKeepFiles()).toBe('boolean');
  });

  it('opens a folder of its own at the top of the private files', async () => {
    const top = createMemoryFolder('top');
    const folder = await openOriginFolder('kernl-files', { navigator: { storage: { getDirectory: async () => top } } });
    expect(folder.name).toBe('kernl-files');
    await expect(openOriginFolder('kernl-files', { navigator: {} })).rejects.toThrow('unavailable:opfs');
    await expect(openOriginFolder('kernl-files', {})).rejects.toThrow('unavailable:opfs');
  });

  it('names a reason for whatever the store throws', () => {
    expect(fsReason(new FsServiceError('conflict'))).toBe('conflict');
    expect(fsReason(Object.assign(new Error(), { name: 'QuotaExceededError' }))).toBe('quota-exceeded');
    expect(fsReason(Object.assign(new Error(), { name: 'Weird' }))).toBe('io-error');
    expect(fsReason(null)).toBe('io-error');
  });
});

describe('the files store', () => {
  it('writes, reads in ranges and reports each commit', async () => {
    const { store, changes } = setup();
    expect(await store.write(['a.txt'], text('Hello'))).toEqual({ bytesWritten: 5, size: 5 });
    expect(await store.write(['a.txt'], text(' world'), { mode: 'append' })).toEqual({ bytesWritten: 6, size: 11 });
    expect(await store.write(['a.txt'], text('J'), { mode: 'patch', offset: 0 })).toEqual({ bytesWritten: 1, size: 11 });
    expect(await store.write(['a.txt'], text('!'), { mode: 'patch', offset: 11 })).toEqual({ bytesWritten: 1, size: 12 });
    const read = await store.read(['a.txt'], { offset: 6, length: 3 });
    expect({ ...read, data: words(read.data) }).toEqual({ data: 'wor', offset: 6, bytesRead: 3, eof: false, size: 12 });
    expect(words((await store.read(['a.txt'])).data)).toBe('Jello world!');
    expect(await store.read(['a.txt'], { offset: 20 })).toEqual({ data: '', offset: 20, bytesRead: 0, eof: true, size: 12 });
    expect(changes.map((change) => change.kind)).toEqual(['created', 'modified', 'modified', 'modified']);
  });

  it('refuses writes NAP-FS forbids, leaving the file as it was', async () => {
    const { store } = setup();
    await store.write(['a.txt'], text('one'));
    expect(await reason(store.write(['a.txt'], text('x'), { mode: 'replace', offset: 1 }))).toBe('unsupported');
    expect(await reason(store.write(['a.txt'], text('x'), { mode: 'patch' }))).toBe('unsupported');
    expect(await reason(store.write(['a.txt'], text('x'), { mode: 'shred' as never }))).toBe('unsupported');
    expect(await reason(store.write(['a.txt'], text('x'), { ifRevision: 'r1' }))).toBe('unsupported');
    expect(await reason(store.write(['a.txt'], text('x'), { ifAbsent: true }))).toBe('conflict');
    expect(await reason(store.write(['a.txt'], text('x'), { mode: 'patch', offset: 9 }))).toBe('conflict');
    expect(await reason(store.write(['a.txt'], new Uint8Array(FILES_LIMITS.maxWriteBytes + 1)))).toBe('too-large');
    expect(await reason(store.write([], text('x')))).toBe('not-a-file');
    expect(await reason(store.write(['missing', 'a.txt'], text('x')))).toBe('not-found');
    expect(words((await store.read(['a.txt'])).data)).toBe('one');
  });

  it('refuses reads it cannot honour', async () => {
    const { store } = setup();
    await store.mkdir(['docs'], false);
    expect(await reason(store.read(['docs']))).toBe('not-a-file');
    expect(await reason(store.read([]))).toBe('not-a-file');
    expect(await reason(store.read(['nope']))).toBe('not-found');
    expect(await reason(store.read(['docs', 'nope', 'deeper']))).toBe('not-found');
    expect(await reason(store.read(['nope'], { length: FILES_LIMITS.maxReadBytes + 1 }))).toBe('too-large');
    expect(await reason(store.read(['nope'], { offset: -1 }))).toBe('unsupported');
  });

  it('makes folders, lists and stats them', async () => {
    const { store, changes } = setup();
    await store.mkdir(['a', 'b', 'c'], true);
    await store.mkdir(['a', 'b'], true);
    await store.write(['a', 'note.md'], text('hi'));
    expect(await store.list(['a'])).toEqual(expect.arrayContaining([{ name: 'b', path: '/files/a/b', kind: 'directory' }, { name: 'note.md', path: '/files/a/note.md', kind: 'file', size: 2, modifiedAt: 42 }]));
    expect(await store.stat(['a', 'note.md'])).toEqual(expect.objectContaining({ path: '/files/a/note.md', kind: 'file', size: 2 }));
    expect(await store.stat([])).toEqual(expect.objectContaining({ path: '/files', kind: 'directory' }));
    expect(await reason(store.stat(['nope']))).toBe('not-found');
    expect(await reason(store.list(['a', 'note.md']))).toBe('not-a-directory');
    expect(await reason(store.list(['a', 'note.md', 'x']))).toBe('not-found');
    expect(await reason(store.mkdir(['a'], false))).toBe('already-exists');
    expect(await reason(store.mkdir([], false))).toBe('already-exists');
    expect(await reason(store.mkdir(['a', 'note.md'], false))).toBe('already-exists');
    expect(await reason(store.mkdir(['a', 'note.md', 'x'], true))).toBe('not-a-directory');
    expect(await reason(store.mkdir(['A'], false))).toBe('conflict');
    expect(changes.filter((change) => change.kind === 'created').map((change) => change.segments.join('/'))).toEqual(['a', 'a/b', 'a/b/c', 'a/note.md']);
  });

  it('removes files and folders, recursively only when asked', async () => {
    const { store, changes } = setup();
    await store.mkdir(['a', 'b'], true);
    await store.mkdir(['empty'], false);
    await store.remove(['empty'], false);
    expect(await reason(store.remove(['a'], false))).toBe('conflict');
    await store.remove(['a'], true);
    expect(await store.list([])).toEqual([]);
    expect(await reason(store.remove(['a'], false))).toBe('not-found');
    expect(await reason(store.remove([], true))).toBe('policy-denied');
    expect(changes.filter((change) => change.kind === 'deleted')).toHaveLength(2);
  });

  it('moves files by copying where handles cannot move, and refuses folders there', async () => {
    const { store, changes } = setup();
    await store.mkdir(['docs'], false);
    await store.write(['a.txt'], text('moved'));
    await store.move(['a.txt'], ['docs', 'b.txt']);
    expect(words((await store.read(['docs', 'b.txt'])).data)).toBe('moved');
    expect(await store.kindOf(['a.txt'])).toBeUndefined();
    expect(changes.at(-1)).toEqual({ kind: 'moved', segments: ['docs', 'b.txt'], from: ['a.txt'] });
    expect(await reason(store.move(['docs'], ['elsewhere']))).toBe('unsupported');
    expect(await reason(store.move(['docs'], ['docs', 'inner']))).toBe('conflict');
    expect(await reason(store.move([], ['x']))).toBe('policy-denied');
    expect(await reason(store.move(['gone'], ['x']))).toBe('not-found');
    await store.write(['c.txt'], text('c'));
    expect(await reason(store.move(['c.txt'], ['docs', 'b.txt']))).toBe('already-exists');
    expect(await reason(store.move(['c.txt'], ['docs', 'B.txt']))).toBe('conflict');
  });

  it('moves with the handle where the browser can', async () => {
    const root = createMemoryFolder();
    const { store } = setup(root);
    await store.write(['a.txt'], text('x'));
    const handle = await root.getFileHandle('a.txt');
    const calls: string[] = [];
    Object.assign(handle, { move: async (_to: DirectoryHandleLike, name: string) => void calls.push(name) });
    await store.move(['a.txt'], ['b.txt']);
    expect(calls).toEqual(['b.txt']);
  });

  it('runs mutations one at a time, so appends never interleave', async () => {
    const { store } = setup();
    await store.write(['log'], text(''));
    await Promise.all(['a', 'b', 'c', 'd'].map((letter) => store.write(['log'], text(letter.repeat(3)), { mode: 'append' })));
    expect(words((await store.read(['log'])).data)).toBe('aaabbbcccddd');
  });

  it('leaves no file behind when a new file fails to commit', async () => {
    const root = createMemoryFolder();
    const original = root.getFileHandle.bind(root);
    root.getFileHandle = async (name, options) => {
      const handle = await original(name, options);
      return { ...handle, createWritable: async () => ({ seek: async () => undefined, write: async () => { throw Object.assign(new Error(), { name: 'QuotaExceededError' }); }, close: async () => undefined, abort: async () => { throw new Error('abort failed'); } }) } satisfies FileHandleLike;
    };
    const { store } = setup(root);
    expect(await reason(store.write(['big'], text('x')))).toBe('quota-exceeded');
    root.removeEntry = async () => {
      throw new Error('stuck');
    };
    expect(await reason(store.write(['stuck'], text('x')))).toBe('quota-exceeded');
    expect(await reason(store.move(['big'], ['x']))).toBe('not-found');
  });

  it('removes a half-made copy when a copy fails', async () => {
    const root = createMemoryFolder();
    const { store } = setup(root);
    await store.write(['a.txt'], text('x'));
    const original = root.getFileHandle.bind(root);
    root.getFileHandle = async (name, options) => {
      const handle = await original(name, options);
      return name === 'b.txt' ? { ...handle, createWritable: async () => { throw Object.assign(new Error(), { name: 'NotAllowedError' }); } } : handle;
    };
    expect(await reason(store.move(['a.txt'], ['b.txt']))).toBe('policy-denied');
    expect(await store.kindOf(['b.txt'])).toBeUndefined();
    expect(await store.kindOf(['a.txt'])).toBe('file');
    root.removeEntry = async () => {
      throw new Error('stuck');
    };
    expect(await reason(store.move(['a.txt'], ['b.txt']))).toBe('policy-denied');
  });

  it('keeps an existing file whole when a write to it fails', async () => {
    const root = createMemoryFolder();
    const { store } = setup(root);
    await store.write(['a.txt'], text('kept'));
    const entries = root.entries.bind(root);
    root.entries = async function* () {
      for await (const [name, handle] of entries()) yield [name, handle.kind === 'file' ? { ...handle, createWritable: async () => { throw Object.assign(new Error(), { name: 'QuotaExceededError' }); } } : handle];
    };
    expect(await reason(store.write(['a.txt'], text('lost'), { mode: 'append' }))).toBe('quota-exceeded');
    root.entries = entries;
    expect(words((await store.read(['a.txt'])).data)).toBe('kept');
  });

  it('tries to open its folder again after a failure', async () => {
    let attempts = 0;
    const store = createFilesStore(async () => {
      attempts += 1;
      if (attempts === 1) throw Object.assign(new Error(), { name: 'SecurityError' });
      return createMemoryFolder();
    }, createTreeWatches(1));
    expect(await reason(store.list([]))).toBe('io-error');
    expect(await store.list([])).toEqual([]);
  });

  it('says io-error when a listing breaks', async () => {
    const root = createMemoryFolder();
    root.entries = () => ({ [Symbol.asyncIterator]: () => ({ next: async () => { throw new Error('disk'); } }) });
    const { store } = setup(root);
    expect(await reason(store.list([]))).toBe('io-error');
  });
});

describe('the memory folder', () => {
  it('behaves as the browser handles do', async () => {
    const root = createMemoryFolder();
    const file = await root.getFileHandle('f', { create: true });
    await root.getDirectoryHandle('d', { create: true });
    expect(await root.getFileHandle('f')).toBe(file);
    await expect(root.getDirectoryHandle('f')).rejects.toMatchObject({ name: 'TypeMismatchError' });
    await expect(root.getFileHandle('d')).rejects.toMatchObject({ name: 'TypeMismatchError' });
    await expect(root.getDirectoryHandle('x')).rejects.toMatchObject({ name: 'NotFoundError' });
    await expect(root.getFileHandle('x')).rejects.toMatchObject({ name: 'NotFoundError' });
    await expect(root.removeEntry('x')).rejects.toMatchObject({ name: 'NotFoundError' });
    const writable = await file.createWritable();
    await writable.close();
    await expect(writable.close()).rejects.toMatchObject({ name: 'InvalidStateError' });
    const dropped = await file.createWritable();
    await dropped.write(text('never'));
    await dropped.abort();
    expect((await file.getFile()).size).toBe(0);
    const d = await root.getDirectoryHandle('d');
    await d.getFileHandle('inner', { create: true });
    await expect(root.removeEntry('d')).rejects.toMatchObject({ name: 'InvalidModificationError' });
    expect(createMemoryFolder().name).toBe('files');
  });
});
