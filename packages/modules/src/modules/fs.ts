import { createFsService } from '@kehto/services';
import type { FilePickMode, KernlModule } from '@kernlize/kernel';
import { createFilesBackend } from '../fs/backend.js';
import { createFilesSwitch, shellFiles, type KernlFiles } from '../fs/files.js';
import { canKeepFiles, openOriginFolder, type DirectoryHandleLike } from '../fs/handles.js';
import { createFilesStore, FILES_LIMITS } from '../fs/store.js';
import { createTreeWatches } from '../fs/watches.js';

/** What the host sets for the person's files. */
export interface FsModuleOptions {
  /** Opens the folder the files live in; `kernl-files` in the origin-private file system by default. */
  readonly directory?: () => Promise<DirectoryHandleLike>;
  /** Whether this page can keep files; detected by default, and assumed when `directory` is given. */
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
 * The `fs` domain over files kept in this browser (D-090): one shared `/files` root in the
 * origin-private file system, offered only once the person switched it on and only where the
 * browser can write there. Switching off refuses every applet at once; switching on is offered
 * from the next start, because the domains are fixed before the shell admits an applet (D-056).
 * The person's switch and the shell's picker helpers are `kernl.fs`.
 *
 * @param options - Where the files live and whether the page can keep them.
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
      const offered = supported && toggle.enabled();
      const service = offered ? createFsService({ backend: createFilesBackend({
        store,
        watches,
        enabled: toggle.enabled,
        knows: (windowId) => context.appletOf(windowId) !== undefined,
        async pick(windowId, question) {
          const applet = context.appletOf(windowId);
          if (!applet || !context.canAsk('fs.pick')) return undefined;
          return context.ask({ kind: 'fs.pick', windowId, applet: applet.identity, facts: question, defaultText: { title: PICK_TITLES[question.mode] } });
        },
      }) }) : undefined;
      // Switching off ends every watch now; kehto's service forgets its ids as their windows close.
      const off = toggle.enabled$.subscribe((on) => on || watches.closeAll());
      return {
        services: service ? { fs: service } : {},
        api: { supported, offered, ...toggle, ...shellFiles(store) },
        dispose() {
          off.unsubscribe();
          service?.dispose();
        },
      };
    },
  };
}
