import { FsServiceError, type FsBackend } from '@kehto/services';
import type { FsInfo, FsMetadata, FsPickOptions, FsPickResult, FsPickedEntry } from '@napplet/core';
import type { FilePickAnswer, FilePickMode, FilePickQuestion } from '@kernlize/kernel';
import { decodeBase64 } from './base64.js';
import { FILES_ROOT, insideFiles, parsePath, type VirtualPath } from './paths.js';
import { FILES_LIMITS, FILES_PERMISSIONS, type FilesStore } from './store.js';
import type { TreeWatches } from './watches.js';

/** What the files backend needs from the shell. */
export interface FilesBackendOptions {
  readonly store: FilesStore;
  readonly watches: TreeWatches;
  /** Whether the person has the files switched on now; read before every operation. */
  readonly enabled: () => boolean;
  /** Whether a window runs an applet this shell verified. */
  readonly knows: (windowId: string) => boolean;
  /** Put a picker to the person; undefined when they cancelled. Without it every picker is cancelled. */
  readonly pick?: (windowId: string, question: FilePickQuestion) => Promise<FilePickAnswer | undefined>;
}

const ROOT_ENTRY = Object.freeze({ name: FILES_ROOT.slice(1), path: FILES_ROOT, kind: 'directory' as const });
const MAX_HINT = 200;
const MAX_ACCEPT = 16;

/** Refuse every operation while the files are off or the window is not one this shell mounted. */
function admit(options: FilesBackendOptions, windowId: string): void {
  if (!options.enabled() || !options.knows(windowId)) throw new FsServiceError('policy-denied');
}

/**
 * The segments inside the files root, for an operation that only makes sense there. The visible
 * root `/` holds only the files root, which no applet may change; anything else outside is hidden.
 */
function inside(path: VirtualPath): readonly string[] {
  const segments = insideFiles(path);
  if (segments) return segments;
  throw new FsServiceError(path.segments.length === 0 ? 'policy-denied' : 'not-found');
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

/** Check what the person picked against the picker's contract, and describe each entry. */
async function entriesFor(store: FilesStore, mode: FilePickMode, answer: FilePickAnswer): Promise<FsPickedEntry[]> {
  const unique = [...new Set(answer.paths)];
  if (!COUNTS[mode](unique.length)) throw new FsServiceError('cancelled');
  return Promise.all(unique.map(async (value) => {
    const segments = insideFiles(parsePath(value));
    if (!segments) throw new FsServiceError('cancelled');
    const kind = await store.kindOf(segments);
    const wanted = mode === 'directory' ? 'directory' : 'file';
    const fits = mode === 'save' ? segments.length > 0 && kind !== 'directory' && (await store.kindOf(segments.slice(0, -1))) === 'directory' : kind === wanted;
    if (!fits) throw new FsServiceError('cancelled');
    const name = segments.at(-1) ?? ROOT_ENTRY.name;
    const known: Partial<FsMetadata> = kind ? await store.stat(segments) : {};
    return { path: parsePath(value).path, kind: wanted, name, permissions: [...FILES_PERMISSIONS], ...(known.size === undefined ? {} : { size: known.size }), ...(known.modifiedAt === undefined ? {} : { modifiedAt: known.modifiedAt }) };
  }));
}

/**
 * kernl's NAP-FS backend for kehto's `createFsService` (D-090). Applets see one root, `/files`,
 * shared by every applet the person let use the domain. Paths are checked against the NAP-FS model
 * here, after kehto's syntax check; bytes are strict base64; every operation is refused while the
 * person has the files switched off, so switching them off takes effect at once. A picker asks the
 * person through the shell and returns paths in `/files`, never anything about the device.
 *
 * @param options - The store, its watches, the person's switch and the shell's picker.
 * @returns The backend.
 * @example
 * ```ts
 * const watches = createTreeWatches(FILES_LIMITS.maxWatchCount);
 * const store = createFilesStore(() => openOriginFolder('kernl-files'), watches);
 * const fs = createFsService({ backend: createFilesBackend({ store, watches, enabled: () => true, knows: () => true }) });
 * ```
 */
export function createFilesBackend(options: FilesBackendOptions): FsBackend {
  const { store, watches } = options;
  const picker = (mode: FilePickMode) => async (windowId: string, hints?: FsPickOptions): Promise<FsPickResult> => {
    admit(options, windowId);
    const answer = options.pick ? await options.pick(windowId, questionFor(mode, hints)) : undefined;
    if (!answer) throw new FsServiceError('cancelled');
    return { entries: await entriesFor(store, mode, answer) };
  };
  return {
    info(windowId): FsInfo {
      admit(options, windowId);
      return { roots: [{ path: FILES_ROOT, name: 'Files', permissions: [...FILES_PERMISSIONS], description: 'Shared by the applets you let use your files' }], limits: { ...FILES_LIMITS } };
    },
    pickFile: picker('file'),
    pickFiles: picker('files'),
    pickDirectory: picker('directory'),
    pickSaveFile: picker('save'),
    async stat(windowId, path) {
      admit(options, windowId);
      const parsed = parsePath(path);
      if (parsed.segments.length === 0) return { path: '/', kind: 'directory', permissions: ['list'] };
      return store.stat(inside(parsed));
    },
    async list(windowId, path) {
      admit(options, windowId);
      const parsed = parsePath(path);
      return parsed.segments.length === 0 ? [{ ...ROOT_ENTRY }] : store.list(inside(parsed));
    },
    async read(windowId, path, readOptions) {
      admit(options, windowId);
      return store.read(inside(parsePath(path)), readOptions);
    },
    async write(windowId, path, data, writeOptions) {
      admit(options, windowId);
      const segments = inside(parsePath(path));
      const bytes = decodeBase64(data);
      if (bytes.length > FILES_LIMITS.maxWriteBytes) throw new FsServiceError('too-large');
      return store.write(segments, bytes, writeOptions);
    },
    async mkdir(windowId, path, mkdirOptions) {
      admit(options, windowId);
      return store.mkdir(inside(parsePath(path)), mkdirOptions?.recursive === true);
    },
    async remove(windowId, path, recursive) {
      admit(options, windowId);
      return store.remove(inside(parsePath(path)), recursive === true);
    },
    async move(windowId, fromPath, toPath) {
      admit(options, windowId);
      return store.move(inside(parsePath(fromPath)), inside(parsePath(toPath)));
    },
    async watch(windowId, path, watchOptions, onChange) {
      admit(options, windowId);
      const parsed = parsePath(path);
      if (parsed.segments.length > 0 && !(await store.kindOf(inside(parsed)))) throw new FsServiceError('not-found');
      return watches.add(windowId, parsed.segments, watchOptions?.recursive === true, onChange);
    },
    onWindowDestroyed: (windowId) => watches.closeWindow(windowId),
    close: () => watches.closeAll(),
  };
}
