import type { Theme } from '@napplet/nap/theme/types';
import { cacheModule, directoryModule, filesModule, catalogModule, keysModule, intentsModule, bridgesModule, downloadsModule, multiplayerModule, messagingModule, legacyDm, privateDm, settingsModule, mailboxesModule, peopleModule, profilesModule, scrollsModule, socialModule, themeModule, notificationsModule, type NotificationsOptions, type EventCacheOpener, type ScrollsModuleOptions, type MultiplayerModuleOptions, type MessagingModuleOptions, type ShortcutSettings } from '@kernlize/modules';
import { ratchet } from '@kernlize/modules/messaging/ratchet';
import { groups } from '@kernlize/modules/messaging/groups';
import type { DownloadsOptions, SettingsPrompt } from '@kernlize/kernel';
import { gamepadModule, type ControllerSettings } from '@kernlize/modules/gamepad';
import { fsModule, type FsModuleOptions } from '@kernlize/modules/fs';
import { stacksModule } from '@kernlize/modules/stacks';
import type { BridgeRegistry, TorrentBackend } from '@kernlize/bridges';

/**
 * kernl's own module list, which `createKernl` loads when a host names none (D-061). A host that
 * wants kernl's opinions and one of its own spreads this list and adds to it.
 *
 * @param options - The scroll engine, how notifications are composed, the theme pushed to applets, the event cache's opener, the host's settings form, its reserved shortcuts, controller reader, where the person's files live, and its messaging providers or registry (all four of kernl's by default).
 * @returns The theme, profiles, people, social, messaging, directory, mailboxes, files, settings, scrolls, catalog, stacks, keys, gamepad, fs, intents, bridges, downloads, multiplayer, cache and notifications modules, in that order.
 * @example
 * ```ts
 * createKernl({ host, modules: [...kernlModules({ theme }), myModule] });
 * ```
 */
export function kernlModules(options: { readonly theme?: Theme; readonly eventCache?: EventCacheOpener; readonly presentSettings?: (prompt: SettingsPrompt) => void; readonly shortcuts?: ShortcutSettings; readonly controllers?: ControllerSettings; readonly filesystem?: FsModuleOptions; readonly intentRetry?: { readonly intervalMs: number; readonly attempts: number }; readonly bridges?: BridgeRegistry; readonly torrent?: TorrentBackend; readonly downloads?: DownloadsOptions; readonly messaging?: MessagingModuleOptions; readonly scrolls?: ScrollsModuleOptions; readonly notifications?: NotificationsOptions } & MultiplayerModuleOptions = {}): readonly [ReturnType<typeof themeModule>, ReturnType<typeof profilesModule>, ReturnType<typeof peopleModule>, ReturnType<typeof socialModule>, ReturnType<typeof messagingModule>, ReturnType<typeof directoryModule>, ReturnType<typeof mailboxesModule>, ReturnType<typeof filesModule>, ReturnType<typeof settingsModule>, ReturnType<typeof scrollsModule>, ReturnType<typeof catalogModule>, ReturnType<typeof stacksModule>, ReturnType<typeof keysModule>, ReturnType<typeof gamepadModule>, ReturnType<typeof fsModule>, ReturnType<typeof intentsModule>, ReturnType<typeof bridgesModule>, ReturnType<typeof downloadsModule>, ReturnType<typeof multiplayerModule>, ReturnType<typeof cacheModule>, ReturnType<typeof notificationsModule>] {
  return [themeModule(options.theme), profilesModule(), peopleModule(), socialModule(), messagingModule(options.messaging ?? { providers: [privateDm(), legacyDm(), ratchet(), groups()] }), directoryModule(), mailboxesModule(), filesModule(), settingsModule(options.presentSettings), scrollsModule(options.scrolls), catalogModule(), stacksModule(), keysModule(options.shortcuts), gamepadModule(options.controllers), fsModule(options.filesystem), intentsModule(options.intentRetry ? { retry: options.intentRetry } : {}), bridgesModule({ ...(options.bridges ? { registry: options.bridges } : {}), ...(options.torrent ? { torrent: options.torrent } : {}) }), downloadsModule(options.downloads), multiplayerModule({ ...(options.remoteTools ? { remoteTools: options.remoteTools } : {}), ...(options.directConnections ? { directConnections: options.directConnections } : {}) }), cacheModule(options.eventCache), notificationsModule(options.notifications)];
}
