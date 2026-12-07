import type { FsPermission } from '@napplet/core';
import type { FilePickMode } from '@kernlize/kernel';
import type { DirectoryHandleLike, FileHandleLike, FileLike, HandleLike } from './handles.js';
import { domError } from './memory.js';
import { candidate, pickedPath, safeSegment } from './paths.js';
import { createFilesStore, type FilesStore } from './store.js';

/**
 * What an applet may do with something the person picked for it, by the picker that was open
 * (D-090): a file to open is read, a folder is read and listed, a place to save is read and written.
 *
 * @example
 * ```ts
 * PICKED_PERMISSIONS.save; // ['read', 'write', 'create']
 * ```
 */
export const PICKED_PERMISSIONS: Readonly<Record<FilePickMode, readonly FsPermission[]>> = Object.freeze({
  file: Object.freeze(['read'] as const),
  files: Object.freeze(['read'] as const),
  directory: Object.freeze(['read', 'list'] as const),
  save: Object.freeze(['read', 'write', 'create'] as const),
});

/** The first of `name`, `name (2)`, `name (3)` … that no entry has, whatever its case. */
function freeName(children: ReadonlyMap<string, unknown>, name: string): string {
  const taken = new Set([...children.keys()].map((key) => key.toLowerCase()));
  let attempt = 1;
  while (taken.has(candidate(name, attempt).toLowerCase())) attempt += 1;
  return candidate(name, attempt);
}

/** A folder holding exactly the entries its owner put there: nothing can be made or removed through it. */
function fixedFolder(name: string, children: ReadonlyMap<string, HandleLike>): DirectoryHandleLike {
  const find = (child: string, kind: HandleLike['kind'], create: boolean | undefined): HandleLike => {
    const found = children.get(child);
    if (found?.kind === kind) return found;
    throw domError(found ? 'TypeMismatchError' : create ? 'NotAllowedError' : 'NotFoundError');
  };
  return {
    kind: 'directory',
    name,
    getDirectoryHandle: async (child, options) => find(child, 'directory', options?.create) as DirectoryHandleLike,
    getFileHandle: async (child, options) => find(child, 'file', options?.create) as FileHandleLike,
    async removeEntry() {
      throw domError('NotAllowedError');
    },
    async *entries() {
      yield* children.entries();
    },
  };
}

/**
 * A file the person picked from their device, as a handle the files store can read and never
 * write: the browser's file input hands over bytes, not somewhere to write them back.
 *
 * @param name - The name the applet sees.
 * @param file - The picked file.
 * @returns A read-only handle.
 * @example
 * ```ts
 * const handle = readOnlyFile(file.name, file);
 * ```
 */
export function readOnlyFile(name: string, file: FileLike): FileHandleLike {
  return {
    kind: 'file',
    name,
    getFile: async () => file,
    async createWritable() {
      throw domError('NotAllowedError');
    },
  };
}

/** One file in a folder the person picked, by its path below that folder. */
export interface PickedFile {
  readonly path: readonly string[];
  readonly file: FileLike;
}

/**
 * A folder the person picked from their device, as a read-only tree: the browser lists every file
 * in it with its path, and this puts them back into folders. Names are made safe to send back as
 * path segments, and two that would collide get `name (2)`.
 *
 * @param name - The folder's name.
 * @param files - Every file in it, each with its path below the folder.
 * @returns A read-only folder.
 * @example
 * ```ts
 * const folder = readOnlyFolder('photos', [...input.files].map((file) => ({ path: file.webkitRelativePath.split('/').slice(1), file })));
 * ```
 */
export function readOnlyFolder(name: string, files: Iterable<PickedFile>): DirectoryHandleLike {
  const children = new Map<string, HandleLike>();
  const folders = new Map<string, PickedFile[]>();
  for (const { path, file } of files) {
    const [head, ...rest] = path;
    if (head === undefined) continue;
    const segment = safeSegment(head);
    if (rest.length > 0) {
      const inner = folders.get(segment) ?? [];
      inner.push({ path: rest, file });
      folders.set(segment, inner);
    }
    if (rest.length === 0) {
      const free = freeName(children, segment);
      children.set(free, readOnlyFile(free, file));
    }
  }
  for (const [segment, inner] of folders) {
    const free = freeName(children, segment);
    children.set(free, readOnlyFolder(free, inner));
  }
  return fixedFolder(name, children);
}

interface Mounted {
  readonly children: Map<string, HandleLike>;
  readonly permissions: Map<string, readonly FsPermission[]>;
  readonly store: FilesStore;
}

/** What the person picked from their device, per window: each pick is one entry in that window's `/picked`. */
export interface PickedMounts {
  /**
   * Show a window what the person picked for it. Each handle becomes an entry in that window's
   * `/picked` under its own name, or the first free `name (2)` …, with the permissions its picker
   * grants; resolves with their paths. `invalid:handle` for a folder where a file was asked for, or
   * the reverse.
   */
  mount(windowId: string, mode: FilePickMode, handles: readonly HandleLike[]): string[];
  /** The store over one window's picks, addressed by segments inside `/picked`. */
  store(windowId: string): FilesStore;
  /** What a window may do with one of its picks, by the pick's name; undefined when it has no such pick. */
  permissions(windowId: string, name: string): readonly FsPermission[] | undefined;
  /** Forget everything picked for a window. */
  closeWindow(windowId: string): void;
  /** Forget every pick. */
  closeAll(): void;
}

/**
 * The picks of every window (D-090). A pick lasts for its window's session and is seen by that
 * window alone; nothing is copied, so reads and writes go straight to what the person picked.
 *
 * @returns The mounts.
 * @example
 * ```ts
 * const mounts = createPickedMounts();
 * mounts.mount('w1', 'file', [readOnlyFile('notes.md', file)]); // ['/picked/notes.md']
 * ```
 */
export function createPickedMounts(): PickedMounts {
  const windows = new Map<string, Mounted>();
  const mounted = (windowId: string): Mounted => {
    let found = windows.get(windowId);
    if (!found) {
      const children = new Map<string, HandleLike>();
      // A pick changes only when its own window writes it, so there is nobody else to tell.
      found = { children, permissions: new Map(), store: createFilesStore(async () => fixedFolder('picked', children), { emit: () => undefined }, pickedPath) };
      windows.set(windowId, found);
    }
    return found;
  };
  return {
    mount(windowId, mode, handles) {
      const wanted = mode === 'directory' ? 'directory' : 'file';
      if (handles.some((handle) => handle.kind !== wanted)) throw new Error('invalid:handle');
      const { children, permissions } = mounted(windowId);
      return handles.map((handle) => {
        const name = freeName(children, safeSegment(handle.name));
        children.set(name, handle);
        permissions.set(name, PICKED_PERMISSIONS[mode]);
        return pickedPath([name]);
      });
    },
    store: (windowId) => mounted(windowId).store,
    permissions: (windowId, name) => windows.get(windowId)?.permissions.get(name),
    closeWindow: (windowId) => void windows.delete(windowId),
    closeAll: () => windows.clear(),
  };
}
