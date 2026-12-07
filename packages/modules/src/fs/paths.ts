import { FsServiceError } from '@kehto/services';

/**
 * The root of the files kept in this browser, shared by every applet the person lets use the
 * `fs` domain. It is there only while the person has shared files switched on (D-090).
 *
 * @example
 * ```ts
 * FILES_ROOT; // '/files'
 * ```
 */
export const FILES_ROOT = '/files';

/**
 * The root of what the person picked from their device for one applet: there in every session,
 * holding only that applet's own picks (D-090).
 *
 * @example
 * ```ts
 * PICKED_ROOT; // '/picked'
 * ```
 */
export const PICKED_ROOT = '/picked';

// C0 and C1 controls and the bidirectional formatting characters NAP-FS names as invalid; `%`, `?` and `#`
// too, because kehto refuses them in every applet path, so a name holding one could be listed but never opened.
const FORBIDDEN = /[\u0000-\u001f\u007f-\u009f؜‎‏‪-‮⁦-⁩%?#]/u;
const UNSAFE = new RegExp(`${FORBIDDEN.source}|[/\\\\]`, 'gu');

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
 * The virtual path of segments inside the picked root.
 *
 * @param segments - Segments below the root.
 * @returns The path an applet sees.
 * @example
 * ```ts
 * pickedPath(['photo.png']); // '/picked/photo.png'
 * ```
 */
export function pickedPath(segments: readonly string[]): string {
  return segments.length === 0 ? PICKED_ROOT : `${PICKED_ROOT}/${segments.join('/')}`;
}

/**
 * A name from the device made into one path segment an applet can send back: NFC-normalised, with
 * every character the path model forbids, and both separators, replaced by `_`.
 *
 * @param name - The name the device gave.
 * @returns A segment `parsePath` accepts.
 * @example
 * ```ts
 * safeSegment('50% off?.txt'); // '50_ off_.txt'
 * ```
 */
export function safeSegment(name: string): string {
  const safe = name.normalize('NFC').replace(UNSAFE, '_');
  return safe === '' || safe === '.' || safe === '..' ? '_' : safe;
}

/**
 * `notes.md`, `notes (2).md`, `notes (3).md` …: the n-th candidate for a name that is taken.
 *
 * @param name - The name wanted.
 * @param attempt - Which try this is, from 1.
 * @returns The name to try.
 * @example
 * ```ts
 * candidate('notes.md', 2); // 'notes (2).md'
 * ```
 */
export function candidate(name: string, attempt: number): string {
  if (attempt === 1) return name;
  const dot = name.lastIndexOf('.');
  const [stem, extension] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
  return `${stem} (${attempt})${extension}`;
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
