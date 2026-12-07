import { FsServiceError } from '@kehto/services';
import type { FsDirectoryEntry, FsLimits, FsMetadata, FsPermission, FsReadOptions, FsReadResult, FsWriteOptions, FsWriteResult } from '@napplet/core';
import { encodeBase64 } from './base64.js';
import type { DirectoryHandleLike, FileHandleLike } from './handles.js';
import { filesPath } from './paths.js';
import { assertNoCaseTwin, childOf, directoryAt, entryAt, fileAt, fsReason, guarded, isEmpty, listOf, metadataOf } from './tree.js';
import type { TreeWatches } from './watches.js';

/**
 * What every holder of the `fs` domain may do in the files root (D-090). The person's grant of the
 * domain is the explicit policy NAP-FS asks for before overwrite, recursive removal and move in a
 * shared mutable root.
 *
 * @example
 * ```ts
 * FILES_PERMISSIONS.includes('delete'); // true
 * ```
 */
export const FILES_PERMISSIONS: readonly FsPermission[] = Object.freeze(['read', 'list', 'write', 'create', 'delete', 'watch']);

/**
 * The limits the files backend advertises and enforces: a mebibyte per read or write, sixteen
 * watches per window, and eight requests in flight, which is the strictest guard profile's ingress
 * burst: past it the guard drops an envelope unanswered, so an applet must know to wait.
 *
 * @example
 * ```ts
 * FILES_LIMITS.maxReadBytes; // 1048576
 * ```
 */
export const FILES_LIMITS: Readonly<Required<Pick<FsLimits, 'maxReadBytes' | 'maxWriteBytes' | 'maxWatchCount' | 'maxInFlightRequests'>>> = Object.freeze({ maxReadBytes: 1 << 20, maxWriteBytes: 1 << 20, maxWatchCount: 16, maxInFlightRequests: 8 });

const isOffset = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

/** The files tree, addressed by segments inside the files root. Every mutation runs alone, in order. */
export interface FilesStore {
  stat(segments: readonly string[]): Promise<FsMetadata>;
  list(segments: readonly string[]): Promise<FsDirectoryEntry[]>;
  read(segments: readonly string[], options?: FsReadOptions): Promise<FsReadResult>;
  write(segments: readonly string[], bytes: Uint8Array, options?: FsWriteOptions): Promise<FsWriteResult>;
  mkdir(segments: readonly string[], recursive: boolean): Promise<void>;
  remove(segments: readonly string[], recursive: boolean): Promise<void>;
  move(from: readonly string[], to: readonly string[]): Promise<void>;
  /** What is at a path: `file`, `directory`, or undefined when nothing is. */
  kindOf(segments: readonly string[]): Promise<'file' | 'directory' | undefined>;
}

/** Check a write's mode against NAP-FS before anything is touched: `patch` carries an offset, the others never do. */
function writeStart(options: FsWriteOptions): { readonly mode: 'replace' | 'append' | 'patch'; readonly offset: number } {
  const mode = options.mode ?? 'replace';
  // NAP-FS names no error for a malformed mode or offset; `unsupported` is the closest closed reason.
  if (mode !== 'replace' && mode !== 'append' && mode !== 'patch') throw new FsServiceError('unsupported');
  if (mode === 'patch' ? !isOffset(options.offset) : options.offset !== undefined) throw new FsServiceError('unsupported');
  // No revision is ever exposed, so a revision precondition cannot be honoured (NAP-FS write()).
  if (options.ifRevision !== undefined) throw new FsServiceError('unsupported');
  return { mode, offset: options.offset ?? 0 };
}

/** Write bytes to one handle in a single commit; an aborted write leaves the file as it was. */
async function commit(handle: FileHandleLike, bytes: Uint8Array, keep: boolean, at: number | undefined): Promise<void> {
  const writable = await guarded(() => handle.createWritable({ keepExistingData: keep }));
  try {
    if (at !== undefined) await writable.seek(at);
    await writable.write(bytes);
    await writable.close();
  } catch (error) {
    await writable.abort().catch(() => undefined);
    throw new FsServiceError(fsReason(error));
  }
}

/**
 * The files tree over a directory handle: the origin-private file system in a browser, an
 * in-memory tree in tests. Mutations are serialised, so the authorization kehto settled still holds
 * at commit, two appends never interleave, and a recursive removal sees a tree nothing else is
 * changing. Each committed change is reported to `watches`. The write limit is the applet side's to
 * enforce, so the shell can bring in a file of any size.
 *
 * @param root - Opens the directory the files live in.
 * @param watches - Told about every committed change.
 * @param pathOf - The path an applet sees for segments in this tree; a path in `/files` by default.
 * @returns The store.
 * @example
 * ```ts
 * const store = createFilesStore(() => openOriginFolder('kernl-files'), createTreeWatches(16));
 * await store.write(['notes.md'], new TextEncoder().encode('# Notes'));
 * ```
 */
export function createFilesStore(root: () => Promise<DirectoryHandleLike>, watches: Pick<TreeWatches, 'emit'>, pathOf: (segments: readonly string[]) => string = filesPath): FilesStore {
  const limits = FILES_LIMITS;
  let opened: Promise<DirectoryHandleLike> | undefined;
  const top = (): Promise<DirectoryHandleLike> => (opened ??= guarded(root).catch((error: unknown) => {
    opened = undefined;
    throw error;
  }));
  let tail: Promise<unknown> = Promise.resolve();
  const alone = <T>(step: (directory: DirectoryHandleLike) => Promise<T>): Promise<T> => {
    const run = tail.then(() => top().then(step));
    tail = run.catch(() => undefined);
    return run;
  };
  const parentAndName = async (directory: DirectoryHandleLike, segments: readonly string[]) => ({ parent: await directoryAt(directory, segments.slice(0, -1)), name: segments.at(-1)! });

  return {
    async stat(segments) {
      const entry = await entryAt(await top(), segments);
      if (!entry) throw new FsServiceError('not-found');
      return metadataOf(entry, pathOf(segments), [...FILES_PERMISSIONS]);
    },
    async list(segments) {
      return listOf(await directoryAt(await top(), segments), (name) => pathOf([...segments, name]));
    },
    async read(segments, options = {}) {
      const offset = options.offset ?? 0;
      const length = options.length ?? limits.maxReadBytes;
      if (!isOffset(offset) || !isOffset(length)) throw new FsServiceError('unsupported');
      if (length > limits.maxReadBytes) throw new FsServiceError('too-large');
      const handle = await fileAt(await top(), segments);
      const file = await guarded(() => handle.getFile());
      const end = Math.min(file.size, offset + length);
      const bytes = offset >= end ? new Uint8Array() : new Uint8Array(await guarded(() => file.slice(offset, end).arrayBuffer()));
      return { data: encodeBase64(bytes), offset, bytesRead: bytes.length, eof: Math.max(offset, end) >= file.size, size: file.size };
    },
    async write(segments, bytes, options = {}) {
      const { mode, offset } = writeStart(options);
      if (segments.length === 0) throw new FsServiceError('not-a-file');
      return alone(async (directory) => {
        const { parent, name } = await parentAndName(directory, segments);
        const existing = await childOf(parent, name);
        if (existing?.kind === 'directory') throw new FsServiceError('not-a-file');
        if (existing && options.ifAbsent === true) throw new FsServiceError('conflict');
        const size = existing ? (await guarded(() => existing.getFile())).size : 0;
        const start = mode === 'append' ? size : mode === 'patch' ? offset : 0;
        // A patch may extend a file but never leave a gap of bytes nobody wrote.
        if (start > size) throw new FsServiceError('conflict');
        if (!existing) await assertNoCaseTwin(parent, name);
        const handle = existing ?? (await guarded(() => parent.getFileHandle(name, { create: true })));
        try {
          await commit(handle, bytes, mode !== 'replace', mode === 'replace' ? undefined : start);
        } catch (error) {
          if (!existing) await parent.removeEntry(name).catch(() => undefined);
          throw error;
        }
        watches.emit({ kind: existing ? 'modified' : 'created', segments });
        return { bytesWritten: bytes.length, size: mode === 'replace' ? bytes.length : Math.max(size, start + bytes.length) };
      });
    },
    mkdir(segments, recursive) {
      if (segments.length === 0) return Promise.reject(new FsServiceError('already-exists'));
      return alone(async (directory) => {
        let current = recursive ? directory : await directoryAt(directory, segments.slice(0, -1));
        for (const [index, name] of (recursive ? segments : segments.slice(-1)).entries()) {
          const existing = await childOf(current, name);
          if (existing?.kind === 'file') throw new FsServiceError(recursive ? 'not-a-directory' : 'already-exists');
          if (existing && !recursive) throw new FsServiceError('already-exists');
          if (existing?.kind === 'directory') {
            current = existing;
            continue;
          }
          await assertNoCaseTwin(current, name);
          current = await guarded(() => current.getDirectoryHandle(name, { create: true }));
          watches.emit({ kind: 'created', segments: recursive ? segments.slice(0, index + 1) : segments });
        }
      });
    },
    remove(segments, recursive) {
      // The files root is the person's, not an applet's to remove.
      if (segments.length === 0) return Promise.reject(new FsServiceError('policy-denied'));
      return alone(async (directory) => {
        const { parent, name } = await parentAndName(directory, segments);
        const entry = await childOf(parent, name);
        if (!entry) throw new FsServiceError('not-found');
        if (entry.kind === 'directory' && !recursive && !(await isEmpty(entry))) throw new FsServiceError('conflict');
        await guarded(() => parent.removeEntry(name, { recursive: entry.kind === 'directory' }));
        watches.emit({ kind: 'deleted', segments });
      });
    },
    move(from, to) {
      if (from.length === 0 || to.length === 0) return Promise.reject(new FsServiceError('policy-denied'));
      if (to.length > from.length && from.every((segment, index) => to[index] === segment)) return Promise.reject(new FsServiceError('conflict'));
      return alone(async (directory) => {
        const source = await parentAndName(directory, from);
        const entry = await childOf(source.parent, source.name);
        if (!entry) throw new FsServiceError('not-found');
        const target = await parentAndName(directory, to);
        if (await childOf(target.parent, target.name)) throw new FsServiceError('already-exists');
        await assertNoCaseTwin(target.parent, target.name);
        if (entry.move) await guarded(() => entry.move!(target.parent, target.name));
        else if (entry.kind === 'file') await copyFile(entry, target.parent, target.name, () => source.parent.removeEntry(source.name));
        else throw new FsServiceError('unsupported');
        watches.emit({ kind: 'moved', segments: to, from });
      });
    },
    async kindOf(segments) {
      return (await entryAt(await top(), segments))?.kind;
    },
  };
}

/** Move a file where the browser cannot move handles: copy it whole, then remove the original. */
async function copyFile(file: FileHandleLike, parent: DirectoryHandleLike, name: string, removeOriginal: () => Promise<void>): Promise<void> {
  const bytes = new Uint8Array(await guarded(async () => (await file.getFile()).slice().arrayBuffer()));
  const copy = await guarded(() => parent.getFileHandle(name, { create: true }));
  try {
    await commit(copy, bytes, false, undefined);
  } catch (error) {
    await parent.removeEntry(name).catch(() => undefined);
    throw error;
  }
  await guarded(removeOriginal);
}
