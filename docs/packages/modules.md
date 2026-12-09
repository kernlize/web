# @kernlize/modules

kernl's modules over the kernel ([D-068](../decisions.md#d-068)). Each opinion is a module a host names: messaging and its providers, bridges, downloads, uploads, the applet catalog, scrolls, stacks, controller input, intents, multiplayer, people, profiles, mailboxes, the relay directory, the event cache, notifications, the theme, settings, social actions, keys and the window manager. A module imports the kernel and other modules, never `@kernlize/core` or kernl's preset; `pnpm check:deps` enforces that.

| Field | Value |
| --- | --- |
| npm | `@kernlize/modules` |
| JSR | `@kernl/modules` |
| Version | `0.8.2` |
| Entry | `./dist/index.js`, types `./dist/index.d.ts`; one entry per module (`./bridges`, `./cache`, `./catalog`, `./directory`, `./scrolls`, `./downloads`, `./fs`, `./gamepad`, `./intents`, `./keys`, `./mailboxes`, `./messaging`, `./messaging/groups`, `./messaging/ratchet`, `./multiplayer`, `./notifications`, `./people`, `./profiles`, `./settings`, `./social`, `./stacks`, `./theme`, `./uploads`, `./wm`) |
| Dependencies | `@kernlize/kernel` and the three leaf packages (`workspace:^`), `@kehto/*`, `applesauce-*`, `@internet-privacy/marmot-ts`, `nostr-double-ratchet`, `@sqlite.org/sqlite-wasm`, `blossom-client-sdk`, `rxjs` |
| Peer dependencies | `@napplet/core`, `@napplet/nap`, `@napplet/shim`, `nostr-tools` |
| Side effects | none |

## Install

This package is `@kernlize/modules` on npm and `@kernl/modules` on JSR, the same code at the same version.

```sh
npm install @kernlize/kernel @kernlize/modules
# or
deno add jsr:@kernl/kernel jsr:@kernl/modules
```

## Compose the modules a host wants

```ts
import { createKernel, type KernlHost } from '@kernlize/kernel';
import { messagingModule, privateDm, themeModule } from '@kernlize/modules';

declare const host: KernlHost;
const kernl = createKernel({ host, modules: [themeModule(), messagingModule({ providers: [privateDm()] })] });
kernl.messaging.list().map((entry) => entry.provider.id); // ['private']
```

Each module also has an entry of its own: `@kernlize/modules/theme`, `@kernlize/modules/messaging`, `@kernlize/modules/uploads` (the files module) and so on. A host that imports from the root ends up with the same bundle after tree shaking. Importing from a module's entry means the bundler reads only that module: for the theme module, 568 bytes of this package instead of 279 KB. `features/bundling.feature` checks this.

The ratchet and group providers are their own entries, `@kernlize/modules/messaging/ratchet` and `@kernlize/modules/messaging/groups`. Their libraries reach a bundle only when a host lists them; `features/bundling.feature` checks this. The window manager (`./wm`) and the event cache (`./cache`) also load on their own, without the network stack.

`@kernlize/core` re-exports this package and its entries.

## Stacks and controller input

- [`@kernlize/modules/stacks`](../concepts/store-and-intents.md#stacks) provides `stacksModule()` and read-only `loadStacks` and `streamStacks` helpers. The module uses the kernel’s shared store and reads through the cache module when present.
- `@kernlize/modules/fs` provides `fsModule(options?)`, the `fs` domain (NAP-FS). An applet asks the person to pick a file, files, a folder or a place to save; the host's `fs.pick` renderer opens the browser's picker, hands what was picked to `kernl.fs.mount(windowId, mode, handles)` and answers with the paths it returns, and the applet reads or writes those in place under `/picked` for the session. `readOnlyFile` and `readOnlyFolder` wrap what a file input gives, a handle from the browser's save picker is mounted as it is, and `createBufferedFile` holds a save where there is no such picker. None of that needs anything switched on. Shared files are an extra: one `/files` root in the browser's origin-private file system, there while the person has it on (`kernl.fs.setEnabled(true)`, kept under `FILES_SETTING_KEY`) and `canKeepFiles()` holds, which the picker may then answer from too. Also exported: `createFilesBackend`, `createFilesStore`, `createPickedMounts`, `createTreeWatches`, `createMemoryFolder` and `openOriginFolder`. Without an `fs.pick` renderer every picker is cancelled (D-090).
- `@kernlize/modules/gamepad` provides `gamepadModule(settings?)` and `createControllerService`. Only the granted, focused applet receives live controller readings; omit the module or set `offer: false` to disable it.

[API reference](../api/modules/_kernlize_modules.html){target="_self"}

## Notifications

`notificationsModule(options)` fills the kernel's notification sink ([Notifications](../concepts/notifications.md)). Its api, `kernl.notifications`, holds:

- the list (`items$`, `unread$`), the pop-ups (`popups$`) and window badges (`badges$`);
- the person's preferences, with `configure`, `setSource`, `setKind` and `reset`;
- the sources and kinds they can set (`sources$`);
- the browser's answer (`system$`, `requestSystemPermission`).

Every part it is made of is exported from `@kernlize/modules/notifications`:

- `resolveDelivery`, the policy;
- `createPreferenceStore`;
- `createHistory`;
- `groupNotifications` and `BUILTIN_GROUPERS`;
- `createRateLimiter`;
- `createPopupQueue`;
- `createWebNotifier`.

A host can therefore compose its own. [Compose notifications](../how-tos/compose-notifications.md) shows the options.

