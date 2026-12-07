/**
 * The part of the browser's file system handles the files backend uses, so tests and other hosts
 * can hand it any tree with the same shape. The origin-private file system's handles satisfy it,
 * and so does a handle from the browser's save picker.
 */

/** A file's bytes and dates, as `FileSystemFileHandle.getFile()` gives them. */
export interface FileLike {
  readonly size: number;
  readonly lastModified: number;
  slice(start?: number, end?: number): { arrayBuffer(): Promise<ArrayBuffer> };
}

/** A write that lands in full when closed, or not at all when aborted. */
export interface WritableLike {
  seek(position: number): Promise<void>;
  write(data: Uint8Array): Promise<void>;
  close(): Promise<void>;
  abort(reason?: unknown): Promise<void>;
}

/** A file in the tree. */
export interface FileHandleLike {
  readonly kind: 'file';
  readonly name: string;
  getFile(): Promise<FileLike>;
  createWritable(options?: { keepExistingData?: boolean }): Promise<WritableLike>;
  /** Present where the browser can move a handle; the backend copies a file where it cannot. */
  move?(destination: DirectoryHandleLike, name: string): Promise<void>;
}

/** A directory in the tree. */
export interface DirectoryHandleLike {
  readonly kind: 'directory';
  readonly name: string;
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<DirectoryHandleLike>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FileHandleLike>;
  removeEntry(name: string, options?: { recursive?: boolean }): Promise<void>;
  entries(): AsyncIterable<[string, FileHandleLike | DirectoryHandleLike]>;
  move?(destination: DirectoryHandleLike, name: string): Promise<void>;
}

/** Any entry in the tree. */
export type HandleLike = FileHandleLike | DirectoryHandleLike;

interface OpfsNavigator {
  readonly storage?: { getDirectory?: () => Promise<DirectoryHandleLike> };
}

/**
 * Whether this page can keep shared files for applets: it has the origin-private file system and
 * can write to it from the page (`createWritable`), which older Safari cannot. Pickers need neither.
 *
 * @param scope - The global to look in; `globalThis` by default.
 * @returns True where shared files can be kept.
 * @example
 * ```ts
 * const sharedFilesPossible = canKeepFiles();
 * ```
 */
export function canKeepFiles(scope: { navigator?: unknown; FileSystemFileHandle?: unknown } = globalThis): boolean {
  const storage = (scope.navigator as OpfsNavigator | undefined)?.storage;
  const handle = scope.FileSystemFileHandle as { prototype?: { createWritable?: unknown } } | undefined;
  return typeof storage?.getDirectory === 'function' && typeof handle?.prototype?.createWritable === 'function';
}

/**
 * Open a folder in the origin-private file system, creating it the first time.
 *
 * @param folder - The folder's name at the top of the origin's private files.
 * @param scope - The global to look in; `globalThis` by default.
 * @returns The folder.
 * @throws `Error('unavailable:opfs')` where the page has no origin-private file system.
 * @example
 * ```ts
 * const root = await openOriginFolder('kernl-files');
 * ```
 */
export async function openOriginFolder(folder: string, scope: { navigator?: unknown } = globalThis): Promise<DirectoryHandleLike> {
  const storage = (scope.navigator as OpfsNavigator | undefined)?.storage;
  if (typeof storage?.getDirectory !== 'function') throw new Error('unavailable:opfs');
  const top = await storage.getDirectory();
  return top.getDirectoryHandle(folder, { create: true });
}
