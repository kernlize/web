/** The facts some ask kinds carry, owned by the kernel's ask contract so its modules depend on it, not the other way round (#75). */

/** One line of what the person is shown before a download service acts for an applet. */
export interface DownloadQuestionLine {
  readonly label: string;
  readonly value: string;
}

/**
 * What a download service puts to the person before it acts for an applet. Words only:
 * no address, path, credential or raw backend id belongs in a line.
 */
export interface DownloadQuestion {
  /** Which decision this is, so the host can word and rank it. */
  readonly kind: 'add' | 'session' | 'delete';
  readonly title: string;
  readonly lines: readonly DownloadQuestionLine[];
}

/** What the person is asked about before a file leaves for a server. */
export interface UploadDetails {
  readonly filename?: string;
  readonly mimeType: string;
  readonly size: number;
  readonly sha256: string;
  readonly servers: readonly string[];
}

/** What a picker an applet opened asks the person for: one file, several, a folder, or where to save. */
export type FilePickMode = 'file' | 'files' | 'directory' | 'save';

/**
 * What the person is shown when an applet asks them to pick a file, files, a folder or a place to
 * save (NAP-FS). Everything but `mode` is the applet's advisory hint, never authority: the shell
 * decides what is picked.
 */
export interface FilePickQuestion {
  readonly mode: FilePickMode;
  /** The name the applet suggests for a file it saves. */
  readonly suggestedName?: string;
  /** The applet's own words for what it wants. */
  readonly description?: string;
  /** File types the applet says it takes, as extensions such as `.md` or types such as `text/plain`. */
  readonly accept?: readonly string[];
}

/**
 * What the person picked, as the paths the applet will see: `/picked/notes.md` for something from
 * their device, which the host showed that window first, or a path in `/files` while shared files are on.
 */
export interface FilePickAnswer {
  readonly paths: readonly string[];
}
