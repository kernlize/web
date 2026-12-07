/**
 * The files module on its own, without importing kernl’s other modules (D-090).
 *
 * @packageDocumentation
 */
export { fsModule, type FsModuleOptions } from '../modules/fs.js';
export { createFilesBackend, type FilesBackendOptions } from './backend.js';
export { FILES_SETTING_KEY, type KernlFiles } from './files.js';
export { canKeepFiles, openOriginFolder, type DirectoryHandleLike, type FileHandleLike, type FileLike, type HandleLike, type WritableLike } from './handles.js';
export { FILES_ROOT, PICKED_ROOT } from './paths.js';
export { createBufferedFile, createMemoryFolder } from './memory.js';
export { PICKED_PERMISSIONS, createPickedMounts, readOnlyFile, readOnlyFolder, type PickedFile, type PickedMounts } from './picked.js';
export { FILES_LIMITS, FILES_PERMISSIONS, createFilesStore, type FilesStore } from './store.js';
export { createTreeWatches, type TreeChange, type TreeWatches } from './watches.js';
