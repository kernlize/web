import type { DirectoryHandleLike, FileHandleLike, FileLike, HandleLike, WritableLike } from './handles.js';

const domError = (name: string): Error => Object.assign(new Error(name), { name });

interface MemoryFile {
  bytes: Uint8Array;
  modified: number;
}

/** A file whose writes land on `close` and never before, as the browser's do. */
function memoryFile(name: string, state: MemoryFile, now: () => number): FileHandleLike {
  return {
    kind: 'file',
    name,
    async getFile(): Promise<FileLike> {
      const bytes = state.bytes;
      return { size: bytes.length, lastModified: state.modified, slice: (start, end) => ({ arrayBuffer: async () => bytes.slice(start, end).buffer }) };
    },
    async createWritable(options) {
      let draft = options?.keepExistingData ? state.bytes.slice() : new Uint8Array();
      let at = 0;
      let open = true;
      const writable: WritableLike = {
        async seek(position) {
          at = position;
        },
        async write(data) {
          const next = new Uint8Array(Math.max(draft.length, at + data.length));
          next.set(draft);
          next.set(data, at);
          draft = next;
          at += data.length;
        },
        async close() {
          if (!open) throw domError('InvalidStateError');
          open = false;
          state.bytes = draft;
          state.modified = now();
        },
        async abort() {
          open = false;
        },
      };
      return writable;
    },
  };
}

/**
 * A folder that lives only in memory, with the same shape as the browser's file system handles:
 * for a host without the origin-private file system, and for tests. It has no `move`, so the files
 * backend copies files across and refuses to move folders, as it does in a browser that cannot move
 * handles.
 *
 * @param name - The folder's name.
 * @param now - The clock file dates are taken from; `Date.now` by default.
 * @returns An empty folder.
 * @example
 * ```ts
 * fsModule({ directory: async () => createMemoryFolder() });
 * ```
 */
export function createMemoryFolder(name = 'files', now: () => number = Date.now): DirectoryHandleLike {
  const children = new Map<string, HandleLike>();
  const folder: DirectoryHandleLike = {
    kind: 'directory',
    name,
    async getDirectoryHandle(child, options) {
      const found = children.get(child);
      if (found?.kind === 'directory') return found;
      if (found) throw domError('TypeMismatchError');
      if (!options?.create) throw domError('NotFoundError');
      const made = createMemoryFolder(child, now);
      children.set(child, made);
      return made;
    },
    async getFileHandle(child, options) {
      const found = children.get(child);
      if (found?.kind === 'file') return found;
      if (found) throw domError('TypeMismatchError');
      if (!options?.create) throw domError('NotFoundError');
      const made = memoryFile(child, { bytes: new Uint8Array(), modified: now() }, now);
      children.set(child, made);
      return made;
    },
    async removeEntry(child, options) {
      const found = children.get(child);
      if (!found) throw domError('NotFoundError');
      if (found.kind === 'directory' && !options?.recursive) {
        for await (const _entry of found.entries()) throw domError('InvalidModificationError');
      }
      children.delete(child);
    },
    async *entries() {
      yield* [...children.entries()];
    },
  };
  return folder;
}
