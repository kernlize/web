# @kernlize/modules

## 0.8.4

### Patch Changes

- Updated dependencies [b532878]
  - @kernlize/kernel@0.13.0

## 0.8.3

### Patch Changes

- Updated dependencies [de25fae]
  - @kernlize/kernel@0.12.0

## 0.8.2

### Patch Changes

- Updated dependencies [e799623]
  - @kernlize/kernel@0.11.0

## 0.8.1

### Patch Changes

- 145ba02: Move to `@kehto/shell` 0.37.1, `@kehto/runtime` 0.32, `@kehto/services` 0.36.1 and `@kehto/firewall` 0.11.1. An applet whose framework registers a Trusted Types policy of its own, as Svelte 5 does at load, no longer throws under the frame lock and mounts; frame markup returned through such a policy is still refused. The `@napplet/core` and `@napplet/nap` windows are unchanged.
- Updated dependencies [145ba02]
  - @kernlize/kernel@0.10.1

## 0.8.0

### Minor Changes

- 6360ca6: The `fs` domain (NAP-FS): `fsModule` from `@kernlize/modules/fs` lets an applet ask the person to pick a file, files, a folder or a place to save, and read or write what they picked in place under `/picked`. That works in any browser, with nothing switched on. Shared files are an extra the person can switch on where the browser has an origin-private file system: one `/files` root that every applet with the domain sees, and that a picker can answer from too. kernl's preset loads the module, and its api is `kernl.fs` (D-090).

### Patch Changes

- Updated dependencies [6360ca6]
  - @kernlize/kernel@0.10.0

## 0.7.1

### Patch Changes

- bbd5491: Pass the selected intent contract and source window to the host opener. The web shell uses them to review grants for a verified handler before delivering a request when the handler was installed but never granted permission to receive it.
- Updated dependencies [bbd5491]
  - @kernlize/kernel@0.9.2

## 0.7.0

### Minor Changes

- 35aaaa8: Move to `@kehto/runtime` 0.31, `@kehto/services` 0.36, `@kehto/shell` 0.36, `@kehto/firewall` 0.11 and `@kehto/nip` 0.8.1, on `@napplet/core` and `@napplet/nap` 0.45. Core, kernel and modules now need `@napplet/core` 0.45; the other packages accept up to 0.45.

  Breaking: `FirewallDecision.byRule` and `FirewallRules.allows` are removed. A rule no longer writes an answer, so `firewall.decisions()` lists only answers the person gave. Changing a rule ends the work admitted under the old rules through kehto's `rulesChanged()`. An applet keeps running while it keeps its interfaces, and its next request is decided under the new rules.

  A relay or Outbox publish the person refuses is answered with `ok: false` and a reason, never left silent. INC peers are the endpoint ids the runtime assigns, not manifest `d` tags.

### Patch Changes

- Updated dependencies [c84bf12]
- Updated dependencies [35aaaa8]
  - @kernlize/guard@0.5.0
  - @kernlize/kernel@0.9.0
  - @kernlize/messaging@0.4.2

## 0.6.1

### Patch Changes

- ef992f7: Open a named applet address from NAP-LINK inside the shell. The kernel refuses any `nostr:` link that names no named applet before the firewall asks, then puts the address to the person as `link.open-applet`; the host resolves and reviews the verified target before mounting it. A link's relay hints are cut to secure public relays and named in the lookup prompt. `KernlHost.openAppletLink` is gone and `createKernlServices` takes the ask channel and the source applet. The installed artifact hash is retained so a new version is not mistaken for one already reviewed.
- Updated dependencies [ef992f7]
  - @kernlize/kernel@0.8.0

## 0.6.0

### Minor Changes

- fd463ac: Notifications (D-081). The kernel keeps NAP-NOTIFY, attributes every notification to its window's verified applet, and hands it to one `NotificationSink`, falling back to `KernlHost.notify` when no module provides one. Kernel parts, modules (`KernlModule.notices`, `context.notify`) and hosts (`KernelOptions.notices`, `kernl.notify`) raise notices of declared kinds through the same path. A new ask kind, `notify.permission`, answers an applet's permission request.

  `notificationsModule` in `@kernlize/modules/notifications` (and in kernl's preset) fills the sink. It keeps the list in memory, shows pop-ups, badges and system notifications, groups the list, and keeps the person's choices per identity and per browser. It is quiet by default. Its parts, and host-added surfaces, are exported for hosts that compose their own. `@kernlize/ui-model` adds `createNotificationCenter` and `createNotificationSettings`.

  Breaking: `createKernlIntents` now requires `notify` for a request a handler could not take.

### Patch Changes

- Updated dependencies [fd463ac]
  - @kernlize/kernel@0.7.0

## 0.5.1

### Patch Changes

- 1227166: `profiles.card$(pubkey)` replays the current card to a watcher that subscribes while the previous watcher's lookup is still kept alive, instead of staying silent until the profile changes. Signing the same identity back in within the keep-alive window no longer leaves the shell without a session.
- Updated dependencies [f585c26]
  - @kernlize/kernel@0.6.0

## 0.5.0

### Minor Changes

- 2ced0dd: `kernl.catalog.versions(coordinate)` and `streamVersions` list every version of one applet its publisher published: its own manifest and each pinned version that names it. `versionCoordinate` gives the coordinate from a manifest.
- 5d29815: `kernl.intents.open(convention, { payload, behavior })` hands work to an applet on the shell's own behalf, routed like an applet's request; the handler hears `SHELL_SENDER` as the sender. `HandlerPrompt.source` is absent when the shell asked. `kernl.profiles.verifyNip05(address, pubkey)` and `createNip05Verifier` check a NIP-05 address against its domain.

### Patch Changes

- Updated dependencies [5d29815]
- Updated dependencies [7b6e772]
  - @kernlize/kernel@0.5.0

## 0.4.0

### Minor Changes

- bb8c960: Run NIP-5C scrolls: `@kernlize/modules/scrolls` hosts kind 1227 wasm programs (the `nostr.*` imports, parameter encoding, limits, a Worker or on-thread engine), and `scrollsModule` gives `kernl.scrolls` to browse, look up, run and choose them per slot. The catalog lists whatever the `store` slot's scroll displays through the new `kernl.catalog.listing()`; the built-in scroll makes the store's previous requests. Both presets load the scrolls module before the catalog, and take a `scrolls` option for its engine.

## 0.3.2

### Patch Changes

- Updated dependencies [8519df0]
  - @kernlize/kernel@0.4.0

## 0.3.1

### Patch Changes

- Updated dependencies [d02cd45]
  - @kernlize/kernel@0.3.0

## 0.3.0

### Minor Changes

- 6ad75bd: Applet stacks: the signed NIP-51 app curation sets (kind 30267) whose `a` tags name napplet manifests, read from the applet relays and the public relays. `kernl.stacks.stream(options?)` and `kernl.stacks.load(options?)` return one `AppletStack` per `(publisher, d)`, newest first, with the stack's `title` (then `name`, then the `d`), its description and its `members` — each a manifest coordinate with the catalogue id `resolve` takes and any relay hint the tag carried. A set that marks entry points with `['start', '<coordinate>']` tags marks those members `start`, which is how a shell installs a whole stack and opens only the applets it names; a marker naming no member is ignored. A set with no applet in it is not listed: republishing a set empty is how AppStore deletes one. `toAppletStack`, `newestStacks`, `streamStacks`, `loadStacks`, `stackRelays` and the `STACK_KIND`, `DEFAULT_STACK_ID`, `STACK_START_TAG`, `STACK_LIMIT`, `STACK_TIMEOUT_MS`, `STACK_SETTLE_MS` and `STACK_EMIT_MS` constants are exported too. The default shell loads `stacksModule()`; hosts composing their own modules can omit it (D-071).
- 6ad75bd: Only reuse an intent handler window that started with the `intent` domain and whose verified manifest declares the requested convention. Check the manifest again when the host opens the handler on demand, and keep kehto's recipient check for every delivery. The window entries in `KernlIntentDeps.handles` and `KernelContext.applets()` include their startup `domains`. `IntentDeliveryOptions.findWindow` receives the convention, and `send` receives the intended handler and convention for checking the opened window.
- 6ad75bd: Serve NAP-GAMEPAD: an applet the person granted `gamepad` reads controllers through the shell, which owns the only native reader (D-075). Every mounted frame keeps the Permissions-Policy denial, a subscriber receives a complete slot list, and live values reach only the window the window manager reports as focused; every other subscriber gets the neutral snapshot the proposal requires, so a press in one window cannot be replayed in another. Focus changes the window manager reports refresh every subscriber without waiting for a browser event or animation frame. The default preset includes `gamepadModule(settings)`. `KernlOptions.controllers` names the page that holds the reader and can withdraw the domain with `offer: false`. `gamepad.*` envelopes are classed `control`, so an applet's `unsubscribe` is not held while its window is hidden, and `gamepad` joins the domains that may stay in force for an applet that holds messages.
- 6ad75bd: Add the Stacked layout. It shows one window at a time and temporarily minimises the rest without closing them or changing manual minimise choices. In every layout, `focus: false` keeps the current window in front. The host receives the focus option when opening a new handler. A connected handler can receive a request while hidden, but a fresh hidden handler still needs to be shown before it can connect.

### Patch Changes

- Updated dependencies [6ad75bd]
- Updated dependencies [6ad75bd]
- Updated dependencies [6ad75bd]
- Updated dependencies [8e5de10]
- Updated dependencies [6ad75bd]
- Updated dependencies [6ad75bd]
  - @kernlize/kernel@0.2.0
  - @kernlize/guard@0.4.0

## 0.2.0

### Minor Changes

- 5fc68c0: Each module has its own entry: `@kernlize/modules/messaging`, `@kernlize/modules/uploads`, `@kernlize/modules/profiles` and the rest, one per module. A host that imports a module from its entry makes the bundler read only that module, not every module kernl ships. The root entry still exports everything. A module now takes values only from the modules it `requires`; recipient lookup moved into messaging and the default relay suggestions are shared.
