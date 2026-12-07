import type { ShellNotice } from '@kernlize/kernel';
import { createBufferedFile, type FileHandleLike } from '@kernlize/modules/fs';

/** The most one file held for saving may grow to. */
export const MAX_SAVE_BYTES = 64 << 20;

/** How long after an applet's last write the person is told the file is ready. */
export const SAVE_SETTLE_MS = 400;

/** Files an applet writes in a browser with no save picker, held until the person saves them (D-090). */
export interface DeviceSaves {
  /** A file to show the applet as its place to save. */
  create(name: string, windowId: string): FileHandleLike;
}

interface SaveDeps {
  /** Tell the person a file is ready, with something to press. */
  raise(notice: Omit<ShellNotice, 'kind'>): void;
  /** Hand a file to the browser to save on the device. */
  download(name: string, bytes: Uint8Array): void;
}

/**
 * Where an applet saves in a browser that cannot write to a file the person chose. The applet
 * writes into a file the shell holds; once its writes settle the person gets a notice with a Save
 * button, and pressing it downloads the file as it stands then. Nothing downloads on its own, so a
 * file written in several pieces is saved once and whole.
 *
 * @param deps - How to tell the person, and how to download.
 * @returns The saves.
 */
export function createDeviceSaves(deps: SaveDeps): DeviceSaves {
  return {
    create(name, windowId) {
      let settle: ReturnType<typeof setTimeout> | undefined;
      const save = async (): Promise<void> => {
        const held = await file.getFile();
        deps.download(name, new Uint8Array(await held.slice().arrayBuffer()));
      };
      const file = createBufferedFile(name, MAX_SAVE_BYTES, () => {
        clearTimeout(settle);
        settle = setTimeout(() => deps.raise({ title: `${name} is ready`, windowId, actions: [{ id: 'save', label: 'Save' }], onAction: () => void save() }), SAVE_SETTLE_MS);
      });
      return file;
    },
  };
}
