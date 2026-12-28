# @kernlize/preset

## 0.7.3

### Patch Changes

- Updated dependencies [b532878]
  - @kernlize/kernel@0.13.0
  - @kernlize/modules@0.8.4

## 0.7.2

### Patch Changes

- Updated dependencies [de25fae]
  - @kernlize/kernel@0.12.0
  - @kernlize/modules@0.8.3

## 0.7.1

### Patch Changes

- Updated dependencies [e799623]
  - @kernlize/kernel@0.11.0
  - @kernlize/modules@0.8.2

## 0.7.0

### Minor Changes

- 6360ca6: The `fs` domain (NAP-FS): `fsModule` from `@kernlize/modules/fs` lets an applet ask the person to pick a file, files, a folder or a place to save, and read or write what they picked in place under `/picked`. That works in any browser, with nothing switched on. Shared files are an extra the person can switch on where the browser has an origin-private file system: one `/files` root that every applet with the domain sees, and that a picker can answer from too. kernl's preset loads the module, and its api is `kernl.fs` (D-090).

### Patch Changes

- Updated dependencies [6360ca6]
- Updated dependencies [6360ca6]
  - @kernlize/kernel@0.10.0
  - @kernlize/modules@0.8.0

## 0.6.0

### Minor Changes

- c84bf12: The guard is the person's setting (D-086). A fresh shell starts in `balanced`; the person can pick any profile the host offers, or `off`, and the choice is remembered under `kernl:guard:v1`. While off, nothing is counted, held or quarantined; the sandbox, frame locks, verified code, firewall and consent stay on.

  Hosts define the profiles: `GuardProfileDefinition`, `DEFAULT_GUARD_PROFILES`, `scaleGuardLimits` and `defineGuardProfiles` let a host override kernl's three or offer four or five of its own, and `KernelOptions.guard.initial` picks where a fresh shell starts. `guard: false` builds a shell with no guard, and `kernl.guard` is then `null`.

  Breaking: `GuardProfile` is a string; `KernelOptions.guard.profile` is `initial`; `GuardFacade.config` is `null` while off and the facade gains `profiles`, `initial` and `setting`; `Kernel.guard` is nullable; `GuardPipeline.setProfile` and `profile$` are replaced by `setConfig(config | null)`; `onQuarantine` receives the config whose limit was crossed; `describeMitigations` takes `null` for off and each description has a `scope`.

### Patch Changes

- 35aaaa8: Move to `@kehto/runtime` 0.31, `@kehto/services` 0.36, `@kehto/shell` 0.36, `@kehto/firewall` 0.11 and `@kehto/nip` 0.8.1, on `@napplet/core` and `@napplet/nap` 0.45. Core, kernel and modules now need `@napplet/core` 0.45; the other packages accept up to 0.45.

  Breaking: `FirewallDecision.byRule` and `FirewallRules.allows` are removed. A rule no longer writes an answer, so `firewall.decisions()` lists only answers the person gave. Changing a rule ends the work admitted under the old rules through kehto's `rulesChanged()`. An applet keeps running while it keeps its interfaces, and its next request is decided under the new rules.

  A relay or Outbox publish the person refuses is answered with `ok: false` and a reason, never left silent. INC peers are the endpoint ids the runtime assigns, not manifest `d` tags.

- Updated dependencies [c84bf12]
- Updated dependencies [35aaaa8]
  - @kernlize/kernel@0.9.0
  - @kernlize/modules@0.7.0
  - @kernlize/messaging@0.4.2

## 0.5.1

### Patch Changes

- Updated dependencies [ef992f7]
  - @kernlize/kernel@0.8.0
  - @kernlize/modules@0.6.1

## 0.5.0

### Minor Changes

- fd463ac: Notifications (D-081). The kernel keeps NAP-NOTIFY, attributes every notification to its window's verified applet, and hands it to one `NotificationSink`, falling back to `KernlHost.notify` when no module provides one. Kernel parts, modules (`KernlModule.notices`, `context.notify`) and hosts (`KernelOptions.notices`, `kernl.notify`) raise notices of declared kinds through the same path. A new ask kind, `notify.permission`, answers an applet's permission request.

  `notificationsModule` in `@kernlize/modules/notifications` (and in kernl's preset) fills the sink. It keeps the list in memory, shows pop-ups, badges and system notifications, groups the list, and keeps the person's choices per identity and per browser. It is quiet by default. Its parts, and host-added surfaces, are exported for hosts that compose their own. `@kernlize/ui-model` adds `createNotificationCenter` and `createNotificationSettings`.

  Breaking: `createKernlIntents` now requires `notify` for a request a handler could not take.

### Patch Changes

- Updated dependencies [fd463ac]
  - @kernlize/kernel@0.7.0
  - @kernlize/modules@0.6.0

## 0.4.2

### Patch Changes

- Updated dependencies [1227166]
- Updated dependencies [f585c26]
  - @kernlize/modules@0.5.1
  - @kernlize/kernel@0.6.0

## 0.4.1

### Patch Changes

- Updated dependencies [2ced0dd]
- Updated dependencies [5d29815]
- Updated dependencies [7b6e772]
  - @kernlize/modules@0.5.0
  - @kernlize/kernel@0.5.0

## 0.4.0

### Minor Changes

- bb8c960: Run NIP-5C scrolls: `@kernlize/modules/scrolls` hosts kind 1227 wasm programs (the `nostr.*` imports, parameter encoding, limits, a Worker or on-thread engine), and `scrollsModule` gives `kernl.scrolls` to browse, look up, run and choose them per slot. The catalog lists whatever the `store` slot's scroll displays through the new `kernl.catalog.listing()`; the built-in scroll makes the store's previous requests. Both presets load the scrolls module before the catalog, and take a `scrolls` option for its engine.

### Patch Changes

- Updated dependencies [bb8c960]
  - @kernlize/modules@0.4.0

## 0.3.2

### Patch Changes

- Updated dependencies [8519df0]
  - @kernlize/kernel@0.4.0
  - @kernlize/modules@0.3.2

## 0.3.1

### Patch Changes

- Updated dependencies [d02cd45]
  - @kernlize/kernel@0.3.0
  - @kernlize/modules@0.3.1

## 0.3.0

### Minor Changes

- 6ad75bd: Applet stacks: the signed NIP-51 app curation sets (kind 30267) whose `a` tags name napplet manifests, read from the applet relays and the public relays. `kernl.stacks.stream(options?)` and `kernl.stacks.load(options?)` return one `AppletStack` per `(publisher, d)`, newest first, with the stack's `title` (then `name`, then the `d`), its description and its `members` — each a manifest coordinate with the catalogue id `resolve` takes and any relay hint the tag carried. A set that marks entry points with `['start', '<coordinate>']` tags marks those members `start`, which is how a shell installs a whole stack and opens only the applets it names; a marker naming no member is ignored. A set with no applet in it is not listed: republishing a set empty is how AppStore deletes one. `toAppletStack`, `newestStacks`, `streamStacks`, `loadStacks`, `stackRelays` and the `STACK_KIND`, `DEFAULT_STACK_ID`, `STACK_START_TAG`, `STACK_LIMIT`, `STACK_TIMEOUT_MS`, `STACK_SETTLE_MS` and `STACK_EMIT_MS` constants are exported too. The default shell loads `stacksModule()`; hosts composing their own modules can omit it (D-071).
- 6ad75bd: Serve NAP-GAMEPAD: an applet the person granted `gamepad` reads controllers through the shell, which owns the only native reader (D-075). Every mounted frame keeps the Permissions-Policy denial, a subscriber receives a complete slot list, and live values reach only the window the window manager reports as focused; every other subscriber gets the neutral snapshot the proposal requires, so a press in one window cannot be replayed in another. Focus changes the window manager reports refresh every subscriber without waiting for a browser event or animation frame. The default preset includes `gamepadModule(settings)`. `KernlOptions.controllers` names the page that holds the reader and can withdraw the domain with `offer: false`. `gamepad.*` envelopes are classed `control`, so an applet's `unsubscribe` is not held while its window is hidden, and `gamepad` joins the domains that may stay in force for an applet that holds messages.
- `previewPreset` loads `stacksModule()`, and `shippedSamples` seeds the signed stacks a `samples.json` carries in its new optional `stacks` field, so the preview's Stacks tab lists the samples' stacks from the page's relays.
- 6ad75bd: Add the Stacked layout. It shows one window at a time and temporarily minimises the rest without closing them or changing manual minimise choices. In every layout, `focus: false` keeps the current window in front. The host receives the focus option when opening a new handler. A connected handler can receive a request while hidden, but a fresh hidden handler still needs to be shown before it can connect.

### Patch Changes

- Updated dependencies [6ad75bd]
- Updated dependencies [6ad75bd]
- Updated dependencies [6ad75bd]
- Updated dependencies [6ad75bd]
- Updated dependencies [8e5de10]
- Updated dependencies [6ad75bd]
- Updated dependencies [6ad75bd]
  - @kernlize/modules@0.3.0
  - @kernlize/kernel@0.2.0

## 0.2.1

### Patch Changes

- Updated dependencies [5fc68c0]
  - @kernlize/modules@0.2.0

## 0.2.0

### Minor Changes

- `createMemoryRelays` gives applesauce's real `RelayPool` relays that live in the page: a WebSocket that never leaves memory, answering as NIP-01 relays do from one store every URL shares. It is the first part of `previewPreset` (#75).
- 60c4e73: `previewPreset(options)` runs the real kernel and kernl's own modules offline, over parts that live in the page (D-068). Relays are in memory, and the samples' signed manifests are served by hash for the kernel to verify. Ada and Grace have already written, download programs answer their checks, and web pages and tool searches are refused. `shippedSamples` reads the samples' `samples.json`, and `PREVIEW_CORRESPONDENTS` and `PREVIEW_REPLIES` name the scripted people and what they answer.
