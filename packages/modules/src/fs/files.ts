import { BehaviorSubject, type Observable } from 'rxjs';
import type { FsDirectoryEntry } from '@napplet/core';
import type { StorageLike } from '@kernlize/kernel';
import { filesPath, insideFiles, parsePath } from './paths.js';
import type { FilesStore } from './store.js';

/**
 * Where the person's choice to let applets keep files is stored. Off until they turn it on.
 *
 * @example
 * ```ts
 * localStorage.getItem(FILES_SETTING_KEY); // 'on' once switched on
 * ```
 */
export const FILES_SETTING_KEY = 'kernl:fs:enabled:v1';

const TAKEN: ReadonlySet<unknown> = new Set(['conflict', 'not-a-file']);

/** The person's files, as the shell sees them: the switch, and what its own picker needs. */
export interface KernlFiles {
  /** Whether this browser can keep files for applets. */
  readonly supported: boolean;
  /** Whether applets are offered the files in this session: the browser can keep them, and they were on when the shell started. */
  readonly offered: boolean;
  /** Whether the person has the files switched on. */
  enabled(): boolean;
  readonly enabled$: Observable<boolean>;
  /** Switch the files on or off. Off refuses every applet at once; on is offered from the next start. */
  setEnabled(on: boolean): void;
  /** A folder's entries, by its path in `/files`, for the shell's own picker. */
  list(path: string): Promise<FsDirectoryEntry[]>;
  /** Make a folder in `/files` for the shell's own picker. */
  mkdir(path: string): Promise<void>;
  /**
   * Put a file from the device into a folder in `/files`, under its own name or, when that is
   * taken, the first free `name (2)`, `name (3)` …; resolves with its path.
   */
  importFile(folder: string, name: string, bytes: Uint8Array): Promise<string>;
}

/** The switch on its own, kept in the host's storage. */
export function createFilesSwitch(storage: StorageLike): Pick<KernlFiles, 'enabled' | 'enabled$' | 'setEnabled'> {
  const state = new BehaviorSubject(storage.getItem(FILES_SETTING_KEY) === 'on');
  return {
    enabled: () => state.value,
    enabled$: state.asObservable(),
    setEnabled(on) {
      if (on) storage.setItem(FILES_SETTING_KEY, 'on');
      else storage.removeItem(FILES_SETTING_KEY);
      state.next(on);
    },
  };
}

/** The segments inside `/files` of a path the shell names; `invalid:path` for anything else. */
function shellSegments(path: string): readonly string[] {
  let segments: readonly string[] | undefined;
  try {
    segments = insideFiles(parsePath(path));
  } catch {
    segments = undefined;
  }
  if (!segments) throw new Error('invalid:path');
  return segments;
}

/** `notes.md`, `notes (2).md`, `notes (3).md` …: the n-th candidate for a name that is taken. */
function candidate(name: string, attempt: number): string {
  if (attempt === 1) return name;
  const dot = name.lastIndexOf('.');
  const [stem, extension] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
  return `${stem} (${attempt})${extension}`;
}

/**
 * The shell's side of the files: browsing and importing for its picker, straight on the store.
 * These never pass through the `fs` service, so no applet reaches them.
 *
 * @param store - The files tree.
 * @returns List, make a folder, import.
 * @example
 * ```ts
 * const shell = shellFiles(store);
 * await shell.importFile('/files', 'photo.png', bytes); // '/files/photo.png'
 * ```
 */
export function shellFiles(store: FilesStore): Pick<KernlFiles, 'list' | 'mkdir' | 'importFile'> {
  return {
    list: async (path) => store.list(shellSegments(path)),
    mkdir: async (path) => store.mkdir(shellSegments(path), false),
    async importFile(folder, name, bytes) {
      const inside = shellSegments(folder);
      // One segment: a name, never a path into another folder.
      if (shellSegments(filesPath([name])).length !== 1) throw new Error('invalid:path');
      for (let attempt = 1; attempt <= 100; attempt += 1) {
        const segments = [...inside, candidate(name, attempt)];
        try {
          await store.write(segments, bytes, { ifAbsent: true });
          return filesPath(segments);
        } catch (error) {
          // Taken by a file (`conflict`) or by a folder (`not-a-file`): try the next name.
          if (!TAKEN.has((error as { code?: unknown }).code)) throw error;
        }
      }
      throw new Error('invalid:name-taken');
    },
  };
}
