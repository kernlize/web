import { createBufferedFile, type FileHandleLike } from '@kernlize/modules/fs';

/** The most one file held for saving may grow to. */
export const MAX_SAVE_BYTES = 64 << 20;

/** How long after an applet's last write its file is offered to the person. */
export const SAVE_SETTLE_MS = 400;

/** A file an applet has written and the person can now save. */
export interface ReadySave {
  readonly id: number;
  readonly name: string;
  readonly size: number;
}

/** Files an applet writes in a browser with no save picker, held until the person saves them (D-090). */
export interface DeviceSaves {
  /** A file to show the applet as its place to save. */
  create(name: string): FileHandleLike;
  /** Download a ready file as it stands now, and take it off the list. */
  save(id: number): Promise<void>;
  /** Take a ready file off the list without saving it; it comes back if the applet writes it again. */
  dismiss(id: number): void;
  /** Forget every file: the session that wrote them is over. */
  clear(): void;
}

interface SaveDeps {
  /** Told the files the person can save, each time that changes. */
  onchange(ready: readonly ReadySave[]): void;
  /** Hand a file to the browser to save on the device. */
  download(name: string, bytes: Uint8Array): void;
}

/**
 * Where an applet saves in a browser that cannot write to a file the person chose. The applet
 * writes into a file the shell holds; once its writes settle the file is listed for the person
 * with a Save button, and pressing it downloads the file as it stands then. Nothing downloads on
 * its own, so a file written in several pieces is saved once and whole.
 *
 * @param deps - Where the list of ready files goes, and how to download one.
 * @returns The saves.
 */
export function createDeviceSaves(deps: SaveDeps): DeviceSaves {
  /** The files on the list, by id: only these are held for the person here. */
  const files = new Map<number, FileHandleLike>();
  let ready: readonly ReadySave[] = [];
  let count = 0;
  /** Which session a file was made in; a file from one that ended is never offered. */
  let session = 0;
  const show = (next: readonly ReadySave[]): void => {
    ready = next;
    deps.onchange(ready);
  };
  const dismiss = (id: number): void => {
    files.delete(id);
    show(ready.filter((entry) => entry.id !== id));
  };
  return {
    create(name) {
      const id = ++count;
      const made = session;
      let settle: ReturnType<typeof setTimeout> | undefined;
      const offer = async (): Promise<void> => {
        const { size } = await file.getFile();
        if (made !== session) return;
        files.set(id, file);
        show([...ready.filter((entry) => entry.id !== id), { id, name, size }]);
      };
      const file = createBufferedFile(name, MAX_SAVE_BYTES, () => {
        clearTimeout(settle);
        settle = setTimeout(() => void offer(), SAVE_SETTLE_MS);
      });
      return file;
    },
    async save(id) {
      const file = files.get(id);
      if (!file) return;
      const held = await file.getFile();
      deps.download(file.name, new Uint8Array(await held.slice().arrayBuffer()));
      dismiss(id);
    },
    dismiss,
    clear() {
      session += 1;
      files.clear();
      show([]);
    },
  };
}
