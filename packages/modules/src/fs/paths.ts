import { FsServiceError } from '@kehto/services';

/**
 * The one root applets see: the person's files, shared by every applet the person lets use the
 * `fs` domain (D-090).
 *
 * @example
 * ```ts
 * FILES_ROOT; // '/files'
 * ```
 */
export const FILES_ROOT = '/files';

// C0 and C1 controls and the bidirectional formatting characters NAP-FS names as invalid; `%`, `?` and `#`
// too, because kehto refuses them in every applet path, so a name holding one could be listed but never opened.
const FORBIDDEN = /[\u0000-\u001f\u007f-\u009f؜‎‏‪-‮⁦-⁩%?#]/u;

/** A path checked against the NAP-FS path model, as segments below the visible root. */
export interface VirtualPath {
  /** The path as the applet sees it, NFC-normalised. */
  readonly path: string;
  /** Its segments, `[]` for `/`. */
  readonly segments: readonly string[];
}

/**
 * Parse an applet's path under kernl's one policy: NFC normalisation, exact case, no control or
 * bidirectional formatting characters, no `%`, `?` or `#`, no empty, `.` or `..` segments, `/` as the only separator.
 * kehto already refused the shapes that never reach a backend; this is the rest of the model.
 *
 * @param value - The path the applet sent.
 * @returns The normalised path and its segments.
 * @throws `FsServiceError('invalid-path')` for anything the path model forbids.
 * @example
 * ```ts
 * parsePath('/files/notes.md').segments; // ['files', 'notes.md']
 * ```
 */
export function parsePath(value: unknown): VirtualPath {
  if (typeof value !== 'string' || !value.startsWith('/') || value.includes('\\') || FORBIDDEN.test(value)) throw new FsServiceError('invalid-path');
  const path = value.normalize('NFC');
  if (path === '/') return { path, segments: [] };
  const segments = path.slice(1).split('/');
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) throw new FsServiceError('invalid-path');
  return { path, segments };
}

/**
 * The segments below the files root, or undefined for a path outside it. Compared by segment, so
 * `/files-private` is not inside `/files`.
 *
 * @param path - A parsed path.
 * @returns The segments inside the root, `[]` for the root itself.
 * @example
 * ```ts
 * insideFiles(parsePath('/files/a/b')); // ['a', 'b']
 * insideFiles(parsePath('/filesx')); // undefined
 * ```
 */
export function insideFiles(path: VirtualPath): readonly string[] | undefined {
  return path.segments[0] === FILES_ROOT.slice(1) ? path.segments.slice(1) : undefined;
}

/**
 * The virtual path of segments inside the files root.
 *
 * @param segments - Segments below the root.
 * @returns The path an applet sees.
 * @example
 * ```ts
 * filesPath(['a', 'b.txt']); // '/files/a/b.txt'
 * ```
 */
export function filesPath(segments: readonly string[]): string {
  return segments.length === 0 ? FILES_ROOT : `${FILES_ROOT}/${segments.join('/')}`;
}

/**
 * Whether a watch on `watched` covers a change at `changed`: the entry itself, a direct child, or
 * any descendant when the watch is recursive.
 *
 * @param watched - The watched path's segments.
 * @param changed - The changed path's segments.
 * @param recursive - Whether the watch covers every descendant.
 * @returns True when the change is the watcher's to hear.
 * @example
 * ```ts
 * covers(['files'], ['files', 'a.txt'], false); // true
 * covers(['files'], ['files', 'a', 'b.txt'], false); // false
 * ```
 */
export function covers(watched: readonly string[], changed: readonly string[], recursive: boolean): boolean {
  if (changed.length < watched.length || watched.some((segment, index) => changed[index] !== segment)) return false;
  return recursive || changed.length - watched.length <= 1;
}
