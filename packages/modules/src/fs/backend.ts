import { FsServiceError, type FsBackend } from '@kehto/services';
import type { FsDirectoryEntry, FsInfo, FsMetadata, FsPermission, FsPickOptions, FsPickResult, FsPickedEntry } from '@napplet/core';
import type { FilePickAnswer, FilePickMode, FilePickQuestion } from '@kernlize/kernel';
import { decodeBase64 } from './base64.js';
import { FILES_ROOT, PICKED_ROOT, parsePath, type VirtualPath } from './paths.js';
import type { PickedMounts } from './picked.js';
import { FILES_LIMITS, FILES_PERMISSIONS, type FilesStore } from './store.js';
import type { TreeWatches } from './watches.js';

/** What the files backend needs from the shell. */
export interface FilesBackendOptions {
  /** The files kept in this browser, shared by every applet with the domain. */
  readonly store: FilesStore;
  readonly watches: TreeWatches;
  /** What the person picked from their device, per window. */
  readonly mounts: PickedMounts;
  /** Whether the shared files are there now: the browser can keep them and the person has them on. Read before every operation. */
  readonly shared: () => boolean;
  /** Whether a window runs an applet this shell verified. */
  readonly knows: (windowId: string) => boolean;
  /** Put a picker to the person; undefined when they cancelled. Without it every picker is cancelled. */
  readonly pick?: (windowId: string, question: FilePickQuestion) => Promise<FilePickAnswer | undefined>;
}

const FILES = FILES_ROOT.slice(1);
const PICKED = PICKED_ROOT.slice(1);
const PICKED_ENTRY: FsDirectoryEntry = Object.freeze({ name: PICKED, path: PICKED_ROOT, kind: 'directory' });
const FILES_ENTRY: FsDirectoryEntry = Object.freeze({ name: FILES, path: FILES_ROOT, kind: 'directory' });
const LISTED: readonly FsPermission[] = Object.freeze(['list']);
const MAX_HINT = 200;
const MAX_ACCEPT = 16;

/** Where a path lands: the store that holds it, its segments there, and what this window may do with it. */
interface Place {
  readonly store: FilesStore;
  readonly segments: readonly string[];
  readonly permissions: readonly FsPermission[];
}

/** An applet's picker hints as text the shell may show, trimmed and capped; never authority. */
function questionFor(mode: FilePickMode, options: FsPickOptions | undefined): FilePickQuestion {
  const text = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value.trim().slice(0, MAX_HINT) : undefined);
  const accept = (Array.isArray(options?.accept) ? options.accept : [])
    .map((rule) => text((rule as { extension?: unknown }).extension) ?? text((rule as { mime?: unknown }).mime))
    .filter((rule): rule is string => rule !== undefined)
    .slice(0, MAX_ACCEPT);
  const suggestedName = text(options?.suggestedName);
  const description = text(options?.description);
  return { mode, ...(suggestedName ? { suggestedName } : {}), ...(description ? { description } : {}), ...(accept.length ? { accept } : {}) };
}

const COUNTS: Readonly<Record<FilePickMode, (count: number) => boolean>> = {
  file: (count) => count === 1,
  files: (count) => count >= 1,
  directory: (count) => count === 1,
  save: (count) => count === 1,
};

/** How the backend finds where a path lands for a window. */
interface Placer {
  /** Refuse a window this shell did not mount. */
  admit(windowId: string): void;
  /**
   * The place a path names for a window, once the window is admitted and may do `need` there. The
   * visible root `/` holds only the two roots, which no applet may change; anything else outside
   * them, a pick the window does not have, and the shared files while they are off, are hidden.
   */
  place(windowId: string, path: VirtualPath, need?: FsPermission): Place;
}

function placerFor(options: FilesBackendOptions): Placer {
  const { store, mounts } = options;
  const admit = (windowId: string): void => {
    if (!options.knows(windowId)) throw new FsServiceError('policy-denied');
  };
  return {
    admit,
    place(windowId, path, need) {
      admit(windowId);
      const [root, ...segments] = path.segments;
      let found: Place | undefined;
      if (root === FILES && options.shared()) found = { store, segments, permissions: FILES_PERMISSIONS };
      if (root === PICKED) {
        const permissions = segments.length === 0 ? LISTED : mounts.permissions(windowId, segments[0]!);
        if (permissions) found = { store: mounts.store(windowId), segments, permissions };
      }
      if (!found) throw new FsServiceError(root === undefined ? 'policy-denied' : 'not-found');
      if (need && !found.permissions.includes(need)) throw new FsServiceError('permission-denied');
      return found;
    },
  };
}

/** The four pickers: ask the person through the shell, then check the answer against the picker's contract and describe each entry. */
function pickersFor(options: FilesBackendOptions, { admit, place }: Placer): Pick<FsBackend, 'pickFile' | 'pickFiles' | 'pickDirectory' | 'pickSaveFile'> {
  const entriesFor = async (windowId: string, mode: FilePickMode, answer: FilePickAnswer): Promise<FsPickedEntry[]> => {
    const unique = [...new Set(answer.paths)];
    if (!COUNTS[mode](unique.length)) throw new FsServiceError('cancelled');
    return Promise.all(unique.map(async (value) => {
      const parsed = parsePath(value);
      // In `/picked` only a pick itself can be the answer, never the root or something inside a picked folder.
      if (parsed.segments[0] === PICKED && parsed.segments.length !== 2) throw new FsServiceError('cancelled');
      const at = place(windowId, parsed);
      const kind = await at.store.kindOf(at.segments);
      const wanted = mode === 'directory' ? 'directory' : 'file';
      const fits = mode === 'save' ? at.segments.length > 0 && kind !== 'directory' && (await at.store.kindOf(at.segments.slice(0, -1))) === 'directory' : kind === wanted;
      if (!fits) throw new FsServiceError('cancelled');
      const known: Partial<FsMetadata> = kind ? await at.store.stat(at.segments) : {};
      return { path: parsed.path, kind: wanted, name: parsed.segments.at(-1)!, permissions: [...at.permissions], ...(known.size === undefined ? {} : { size: known.size }), ...(known.modifiedAt === undefined ? {} : { modifiedAt: known.modifiedAt }) };
    }));
  };
  const picker = (mode: FilePickMode) => async (windowId: string, hints?: FsPickOptions): Promise<FsPickResult> => {
    admit(windowId);
    const answer = options.pick ? await options.pick(windowId, questionFor(mode, hints)) : undefined;
    if (!answer) throw new FsServiceError('cancelled');
    // Whatever is wrong with an answer, the applet learns only that nothing was picked.
    return { entries: await entriesFor(windowId, mode, answer).catch(() => Promise.reject(new FsServiceError('cancelled'))) };
  };
  return { pickFile: picker('file'), pickFiles: picker('files'), pickDirectory: picker('directory'), pickSaveFile: picker('save') };
}

/**
 * kernl's NAP-FS backend for kehto's `createFsService` (D-090). Every applet with the domain has
 * `/picked`: what the person picked for it from their device, for this session, read and written
 * in place. While the person has shared files on, it also has `/files`, kept in this browser and
 * shared with every other applet that holds the domain. Paths are checked against the NAP-FS model
 * here, after kehto's syntax check; bytes are strict base64. A picker asks the person through the
 * shell and returns paths in one of the two roots, never anything about the device.
 *
 * @param options - The shared store and its watches, the picks, whether shared files are on, and the shell's picker.
 * @returns The backend.
 * @example
 * ```ts
 * const watches = createTreeWatches(FILES_LIMITS.maxWatchCount);
 * const store = createFilesStore(() => openOriginFolder('kernl-files'), watches);
 * const fs = createFsService({ backend: createFilesBackend({ store, watches, mounts: createPickedMounts(), shared: () => false, knows: () => true }) });
 * ```
 */
export function createFilesBackend(options: FilesBackendOptions): FsBackend {
  const { watches, mounts } = options;
  const placer = placerFor(options);
  const { admit, place } = placer;

  const forget = (windowId: string): void => {
    watches.closeWindow(windowId);
    mounts.closeWindow(windowId);
  };

  return {
    info(windowId): FsInfo {
      admit(windowId);
      return {
        roots: [
          { path: PICKED_ROOT, name: 'Picked', permissions: ['read', 'list'], description: 'What you picked for this applet' },
          ...(options.shared() ? [{ path: FILES_ROOT, name: 'Files', permissions: [...FILES_PERMISSIONS], description: 'Shared by the applets you let use your files' }] : []),
        ],
        limits: { ...FILES_LIMITS },
      };
    },
    ...pickersFor(options, placer),
    async stat(windowId, path) {
      const parsed = parsePath(path);
      if (parsed.segments.length === 0) {
        admit(windowId);
        return { path: '/', kind: 'directory', permissions: [...LISTED] };
      }
      const at = place(windowId, parsed);
      return { ...(await at.store.stat(at.segments)), permissions: [...at.permissions] };
    },
    async list(windowId, path) {
      const parsed = parsePath(path);
      if (parsed.segments.length === 0) {
        admit(windowId);
        return [{ ...PICKED_ENTRY }, ...(options.shared() ? [{ ...FILES_ENTRY }] : [])];
      }
      const at = place(windowId, parsed, 'list');
      return at.store.list(at.segments);
    },
    async read(windowId, path, readOptions) {
      const at = place(windowId, parsePath(path), 'read');
      return at.store.read(at.segments, readOptions);
    },
    async write(windowId, path, data, writeOptions) {
      const at = place(windowId, parsePath(path), 'write');
      const bytes = decodeBase64(data);
      if (bytes.length > FILES_LIMITS.maxWriteBytes) throw new FsServiceError('too-large');
      return at.store.write(at.segments, bytes, writeOptions);
    },
    async mkdir(windowId, path, mkdirOptions) {
      const at = place(windowId, parsePath(path), 'create');
      return at.store.mkdir(at.segments, mkdirOptions?.recursive === true);
    },
    async remove(windowId, path, recursive) {
      const at = place(windowId, parsePath(path), 'delete');
      return at.store.remove(at.segments, recursive === true);
    },
    async move(windowId, fromPath, toPath) {
      const from = place(windowId, parsePath(fromPath), 'delete');
      const to = place(windowId, parsePath(toPath), 'create');
      // Nothing moves between what the person picked and the shared files.
      if (from.store !== to.store) throw new FsServiceError('unsupported');
      return from.store.move(from.segments, to.segments);
    },
    async watch(windowId, path, watchOptions, onChange) {
      const parsed = parsePath(path);
      if (parsed.segments.length === 0) admit(windowId);
      else {
        const at = place(windowId, parsed, 'watch');
        if (!(await at.store.kindOf(at.segments))) throw new FsServiceError('not-found');
      }
      return watches.add(windowId, parsed.segments, watchOptions?.recursive === true, onChange);
    },
    onPermissionRevoked: forget,
    onWindowDestroyed: forget,
    close() {
      watches.closeAll();
      mounts.closeAll();
    },
  };
}
