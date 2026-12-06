import { FsServiceError } from '@kehto/services';
import type { FsDirectoryEntry, FsError, FsMetadata } from '@napplet/core';
import type { DirectoryHandleLike, FileHandleLike, HandleLike } from './handles.js';
import { filesPath } from './paths.js';

const DOM_ERRORS: Readonly<Record<string, FsError>> = Object.freeze({
  NotFoundError: 'not-found',
  TypeMismatchError: 'not-a-file',
  InvalidModificationError: 'conflict',
  NoModificationAllowedError: 'conflict',
  QuotaExceededError: 'quota-exceeded',
  NotAllowedError: 'policy-denied',
  AbortError: 'cancelled',
});

/**
 * The NAP-FS reason for anything a handle threw: kehto's own error as it is, a browser error by
 * its name, and `io-error` for the rest, so nothing the store says about itself reaches an applet.
 *
 * @param error - What was thrown.
 * @returns A closed NAP-FS error.
 * @example
 * ```ts
 * fsReason(new DOMException('gone', 'NotFoundError')); // 'not-found'
 * ```
 */
export function fsReason(error: unknown): FsError {
  if (error instanceof FsServiceError) return error.code;
  const name = (error as { name?: unknown } | null)?.name;
  return (typeof name === 'string' && DOM_ERRORS[name]) || 'io-error';
}

/** Run a step against the store, rethrowing whatever it throws as a NAP-FS error. */
export async function guarded<T>(step: () => Promise<T>): Promise<T> {
  try {
    return await step();
  } catch (error) {
    throw new FsServiceError(fsReason(error));
  }
}

/** The directory at `segments` below `root`; `not-found` or `not-a-directory` when it is not one. */
export async function directoryAt(root: DirectoryHandleLike, segments: readonly string[]): Promise<DirectoryHandleLike> {
  let current = root;
  for (const [index, segment] of segments.entries()) {
    const next = await childOf(current, segment);
    if (!next) throw new FsServiceError('not-found');
    if (next.kind !== 'directory') throw new FsServiceError(index === segments.length - 1 ? 'not-a-directory' : 'not-found');
    current = next;
  }
  return current;
}

/** The entry named `name` in `directory`, or undefined. Looked up by listing, so a file and a folder are told apart without a thrown type error. */
export async function childOf(directory: DirectoryHandleLike, name: string): Promise<HandleLike | undefined> {
  return guarded(async () => {
    for await (const [entry, handle] of directory.entries()) if (entry === name) return handle;
    return undefined;
  });
}

/** The entry at `segments` below `root`, or undefined when it or a parent is missing. */
export async function entryAt(root: DirectoryHandleLike, segments: readonly string[]): Promise<HandleLike | undefined> {
  if (segments.length === 0) return root;
  let parent: DirectoryHandleLike;
  try {
    parent = await directoryAt(root, segments.slice(0, -1));
  } catch {
    return undefined;
  }
  return childOf(parent, segments.at(-1)!);
}

/** The file at `segments`; `not-found` or `not-a-file`. */
export async function fileAt(root: DirectoryHandleLike, segments: readonly string[]): Promise<FileHandleLike> {
  const entry = await entryAt(root, segments);
  if (!entry) throw new FsServiceError('not-found');
  if (entry.kind !== 'file') throw new FsServiceError('not-a-file');
  return entry;
}

/**
 * Refuse a new name that differs from an existing sibling only by case. Names are compared exactly
 * everywhere else, so a backing store that folds case can never make two paths one entry (NAP-FS
 * path model: creation and move fail with `conflict` on a collision).
 */
export async function assertNoCaseTwin(directory: DirectoryHandleLike, name: string): Promise<void> {
  const folded = name.toLowerCase();
  await guarded(async () => {
    for await (const [entry] of directory.entries()) if (entry !== name && entry.toLowerCase() === folded) throw new FsServiceError('conflict');
  });
}

/** Whether a directory holds nothing. */
export async function isEmpty(directory: DirectoryHandleLike): Promise<boolean> {
  return guarded(async () => {
    for await (const _entry of directory.entries()) return false;
    return true;
  });
}

/**
 * What an applet may know about an entry: path, kind, and for a file its size and when it changed.
 * No revision is exposed, so `ifRevision` is refused as unsupported.
 */
export async function metadataOf(handle: HandleLike, segments: readonly string[], permissions: FsMetadata['permissions']): Promise<FsMetadata> {
  const path = filesPath(segments);
  if (handle.kind === 'directory') return { path, kind: 'directory', ...(permissions ? { permissions } : {}) };
  const file = await guarded(() => handle.getFile());
  return { path, kind: 'file', size: file.size, modifiedAt: file.lastModified, ...(permissions ? { permissions } : {}) };
}

/** The direct children of a directory, files with their size and date. */
export async function listOf(directory: DirectoryHandleLike, segments: readonly string[]): Promise<FsDirectoryEntry[]> {
  const handles = await guarded(async () => {
    const found: HandleLike[] = [];
    for await (const [, handle] of directory.entries()) found.push(handle);
    return found;
  });
  return Promise.all(handles.map(async (handle) => {
    const { path, kind, size, modifiedAt } = await metadataOf(handle, [...segments, handle.name], undefined);
    return { name: handle.name, path, kind, ...(size === undefined ? {} : { size }), ...(modifiedAt === undefined ? {} : { modifiedAt }) };
  }));
}
