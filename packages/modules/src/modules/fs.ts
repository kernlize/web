import { createFsService } from '@kehto/services';
import type { FilePickMode, KernlModule } from '@kernlize/kernel';
import { createFilesBackend } from '../fs/backend.js';
import { createFilesSwitch, shellFiles, type KernlFiles } from '../fs/files.js';
import { canKeepFiles, openOriginFolder, type DirectoryHandleLike } from '../fs/handles.js';
import { createPickedMounts } from '../fs/picked.js';
import { createFilesStore, FILES_LIMITS } from '../fs/store.js';
import { createTreeWatches } from '../fs/watches.js';

/** What the host sets for the shared files. */
export interface FsModuleOptions {
  /** Opens the folder the shared files live in; `kernl-files` in the origin-private file system by default. */
  readonly directory?: () => Promise<DirectoryHandleLike>;
  /** Whether this page can keep shared files; detected by default, and assumed when `directory` is given. */
  readonly supported?: boolean;
}

/** kernl's own heading for each picker. */
const PICK_TITLES: Readonly<Record<FilePickMode, string>> = Object.freeze({
  file: 'Choose a file',
  files: 'Choose files',
  directory: 'Choose a folder',
  save: 'Save a file',
});

/**
 * The `fs` domain (D-090). An applet the person grants it asks them to pick a file, files, a folder
 * or a place to save, and reads or writes what they picked in place, under `/picked`, for that
 * session. That needs nothing but a browser. Shared files are an extra the person can switch on
 * where the browser has an origin-private file system: one `/files` root kept in this browser,
 * which every applet with the domain sees, and which the picker then offers beside the device.
 * Switching it on or off takes effect at once. The switch and the shell's picker helpers are
 * `kernl.fs`.
 *
 * @param options - Where the shared files live and whether the page can keep them.
 * @returns The module; its api is `KernlFiles`.
 * @example
 * ```ts
 * const kernl = createKernl({ host, modules: [...kernlModules(), fsModule()] });
 * kernl.fs.setEnabled(true);
 * ```
 */
export function fsModule(options: FsModuleOptions = {}): KernlModule<'fs', KernlFiles> {
  return {
    id: 'fs',
    asks: ['fs.pick'],
    setup(context) {
      const toggle = createFilesSwitch(context.storage);
      const supported = options.supported ?? (options.directory ? true : canKeepFiles());
      const watches = createTreeWatches(FILES_LIMITS.maxWatchCount);
      const store = createFilesStore(options.directory ?? (() => openOriginFolder('kernl-files')), watches);
      const mounts = createPickedMounts();
      const service = createFsService({ backend: createFilesBackend({
        store,
        watches,
        mounts,
        shared: () => supported && toggle.enabled(),
        knows: (windowId) => context.appletOf(windowId) !== undefined,
        async pick(windowId, question) {
          const applet = context.appletOf(windowId);
          if (!applet || !context.canAsk('fs.pick')) return undefined;
          return context.ask({ kind: 'fs.pick', windowId, applet: applet.identity, facts: question, defaultText: { title: PICK_TITLES[question.mode] } });
        },
      }) });
      // Switching shared files off ends every watch now; kehto's service forgets its ids as their windows close.
      const off = toggle.enabled$.subscribe((on) => on || watches.closeAll());
      return {
        services: { fs: service },
        api: { supported, ...toggle, ...shellFiles(store), mount: mounts.mount },
        dispose() {
          off.unsubscribe();
          service.dispose();
        },
      };
    },
  };
}
