import { FsServiceError, type FsBackendChange, type FsBackendWatch } from '@kehto/services';
import { covers, FILES_ROOT, filesPath } from './paths.js';

const FILES = FILES_ROOT.slice(1);

/** One change the backend made, by segments inside the files root. */
export interface TreeChange {
  readonly kind: FsBackendChange['kind'];
  readonly segments: readonly string[];
  readonly from?: readonly string[];
}

interface Watcher {
  readonly windowId: string;
  /** The watched path's segments from the visible root, `files` first. */
  readonly segments: readonly string[];
  readonly recursive: boolean;
  readonly onChange: (change: FsBackendChange) => void;
}

/** The watches every window holds, told about each change the backend commits. */
export interface TreeWatches {
  add(windowId: string, segments: readonly string[], recursive: boolean, onChange: (change: FsBackendChange) => void): FsBackendWatch;
  emit(change: TreeChange): void;
  closeWindow(windowId: string): void;
  closeAll(): void;
}

/**
 * Watches over the files tree. Every change kernl makes goes through the backend, so the backend
 * reports its own commits instead of asking the browser to observe the store. A watcher hears a
 * change at its path, a direct child, or any descendant when recursive; a move is heard where it
 * left as well as where it landed. Everything in the files root is visible to every holder of the
 * domain, so there is nothing hidden to filter out.
 *
 * @param maxPerWindow - How many watches one window may hold.
 * @returns The watch registry.
 * @example
 * ```ts
 * const watches = createTreeWatches(16);
 * watches.add('w1', ['files'], false, (change) => console.log(change.path));
 * watches.emit({ kind: 'created', segments: ['notes.md'] }); // logs '/files/notes.md'
 * ```
 */
export function createTreeWatches(maxPerWindow: number): TreeWatches {
  const watchers = new Set<Watcher>();
  const count = (windowId: string): number => [...watchers].filter((watcher) => watcher.windowId === windowId).length;
  return {
    add(windowId, segments, recursive, onChange) {
      if (count(windowId) >= maxPerWindow) throw new FsServiceError('quota-exceeded');
      const watcher: Watcher = { windowId, segments, recursive, onChange };
      watchers.add(watcher);
      return { close: () => void watchers.delete(watcher) };
    },
    emit(change) {
      const path = filesPath(change.segments);
      const fromPath = change.from ? filesPath(change.from) : undefined;
      for (const watcher of watchers) {
        const hears = covers(watcher.segments, [FILES, ...change.segments], watcher.recursive) || (change.from !== undefined && covers(watcher.segments, [FILES, ...change.from], watcher.recursive));
        if (hears) watcher.onChange({ path, kind: change.kind, ...(fromPath ? { fromPath } : {}) });
      }
    },
    closeWindow(windowId) {
      for (const watcher of watchers) if (watcher.windowId === windowId) watchers.delete(watcher);
    },
    closeAll: () => watchers.clear(),
  };
}
