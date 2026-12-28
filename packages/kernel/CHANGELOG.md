# @kernlize/kernel

## 0.13.0

### Minor Changes

- b532878: Every write is put to the person before it is signed, not only a destructive one (D-092). `createSigningConsent` no longer resolves for a routine kind: it asks, and the answer is a `SignAnswer` — `'once'`, `{ leaseMs }` or `'deny'` — instead of a boolean. `{ leaseMs }` signs the write and lets that window's routine writes through for one of the lease lengths the ask offers (`facts.leaseChoicesMs`; `SIGNING_LEASE_CHOICES_MS`: 5 minutes, 10 minutes, 1 hour or 1 day, or `KernelOptions.leaseChoicesMs` / `createSigningConsent`'s `leaseChoicesMs`), a lease that is kept in memory, ends when the account changes or the window is revoked (`forget`, `forgetAll`), and never covers a destructive write. The ask's `facts.leaseChoicesMs` is present only when a timed answer is offered, a timed answer must name one of those lengths, and `ASK_REFUSALS['sign.replace']` is now `'deny'`. Breaking for hosts that draw `sign.replace`: minor on 0.x.

## 0.12.0

### Minor Changes

- de25fae: Upgrade to `@kehto/shell` 0.39.0. Hosts must put `KERNL_FRAME_POLICY_META` in the page head before creating any iframe and pass the attached `HTMLIFrameElement` to `mount`. `FrameLike` now names that element. Without the policy, the kernel removes the frame and refuses the mount with `denied:frame-policy`.

  The applet prelude locks native WebRTC before handoff. The bridge revokes an applet that holds a child frame. Remove `dns-prefetch`, `preconnect` and `prerender` links from applets before signing them, as planning now refuses them with `denied:resource-hint`.

## 0.11.0

### Minor Changes

- e799623: Scope Outbox cache observations to the active identity and the approved source relay. Live subscriptions can now cache public profiles, notes and follows on the existing public relay allowlist; one-shot queries can read but cannot populate the cache. The backing's existing two-argument methods remain type-compatible, but persistent backings must round-trip the observing `identity` (and key writes by identity and event ID) to retain replay. The stricter replay behavior is a breaking change and takes a minor bump while the package is on 0.x.

## 0.10.1

### Patch Changes

- 145ba02: Move to `@kehto/shell` 0.37.1, `@kehto/runtime` 0.32, `@kehto/services` 0.36.1 and `@kehto/firewall` 0.11.1. An applet whose framework registers a Trusted Types policy of its own, as Svelte 5 does at load, no longer throws under the frame lock and mounts; frame markup returned through such a policy is still refused. The `@napplet/core` and `@napplet/nap` windows are unchanged.

## 0.10.0

### Minor Changes

- 6360ca6: A new ask kind, `fs.pick`: an applet's file picker, answered with paths in `/picked` or `/files`, or `undefined` to cancel. `createAskQueues` makes a queue for it (D-090).

## 0.9.3

### Patch Changes

- 7e74c53: Plan an Outbox read without waiting on a relay list. `loadRelayLists` asks every author at once and gives the lookup `OUTBOX_RELAY_LOOKUP_MS` (5 s) before falling back to the shell's write relays, so a cold, unreachable or failed NIP-65 lookup no longer keeps a subscription from opening. A planned subscription starts no timer of its own, so an applet's read deadline was the only bound on that wait.

## 0.9.2

### Patch Changes

- bbd5491: Pass the selected intent contract and source window to the host opener. The web shell uses them to review grants for a verified handler before delivering a request when the handler was installed but never granted permission to receive it.

## 0.9.1

### Patch Changes

- b24d33a: Report Outbox query authorization details in applet traffic without changing the protocol reply.

## 0.9.0

### Minor Changes

- c84bf12: The guard is the person's setting (D-086). A fresh shell starts in `balanced`; the person can pick any profile the host offers, or `off`, and the choice is remembered under `kernl:guard:v1`. While off, nothing is counted, held or quarantined; the sandbox, frame locks, verified code, firewall and consent stay on.

  Hosts define the profiles: `GuardProfileDefinition`, `DEFAULT_GUARD_PROFILES`, `scaleGuardLimits` and `defineGuardProfiles` let a host override kernl's three or offer four or five of its own, and `KernelOptions.guard.initial` picks where a fresh shell starts. `guard: false` builds a shell with no guard, and `kernl.guard` is then `null`.

  Breaking: `GuardProfile` is a string; `KernelOptions.guard.profile` is `initial`; `GuardFacade.config` is `null` while off and the facade gains `profiles`, `initial` and `setting`; `Kernel.guard` is nullable; `GuardPipeline.setProfile` and `profile$` are replaced by `setConfig(config | null)`; `onQuarantine` receives the config whose limit was crossed; `describeMitigations` takes `null` for off and each description has a `scope`.

- 35aaaa8: Move to `@kehto/runtime` 0.31, `@kehto/services` 0.36, `@kehto/shell` 0.36, `@kehto/firewall` 0.11 and `@kehto/nip` 0.8.1, on `@napplet/core` and `@napplet/nap` 0.45. Core, kernel and modules now need `@napplet/core` 0.45; the other packages accept up to 0.45.

  Breaking: `FirewallDecision.byRule` and `FirewallRules.allows` are removed. A rule no longer writes an answer, so `firewall.decisions()` lists only answers the person gave. Changing a rule ends the work admitted under the old rules through kehto's `rulesChanged()`. An applet keeps running while it keeps its interfaces, and its next request is decided under the new rules.

  A relay or Outbox publish the person refuses is answered with `ok: false` and a reason, never left silent. INC peers are the endpoint ids the runtime assigns, not manifest `d` tags.

### Patch Changes

- Updated dependencies [c84bf12]
- Updated dependencies [35aaaa8]
  - @kernlize/guard@0.5.0
  - @kernlize/messaging@0.4.2

## 0.8.0

### Minor Changes

- ef992f7: Open a named applet address from NAP-LINK inside the shell. The kernel refuses any `nostr:` link that names no named applet before the firewall asks, then puts the address to the person as `link.open-applet`; the host resolves and reviews the verified target before mounting it. A link's relay hints are cut to secure public relays and named in the lookup prompt. `KernlHost.openAppletLink` is gone and `createKernlServices` takes the ask channel and the source applet. The installed artifact hash is retained so a new version is not mistaken for one already reviewed.

## 0.7.0

### Minor Changes

- fd463ac: Notifications (D-081). The kernel keeps NAP-NOTIFY, attributes every notification to its window's verified applet, and hands it to one `NotificationSink`, falling back to `KernlHost.notify` when no module provides one. Kernel parts, modules (`KernlModule.notices`, `context.notify`) and hosts (`KernelOptions.notices`, `kernl.notify`) raise notices of declared kinds through the same path. A new ask kind, `notify.permission`, answers an applet's permission request.

  `notificationsModule` in `@kernlize/modules/notifications` (and in kernl's preset) fills the sink. It keeps the list in memory, shows pop-ups, badges and system notifications, groups the list, and keeps the person's choices per identity and per browser. It is quiet by default. Its parts, and host-added surfaces, are exported for hosts that compose their own. `@kernlize/ui-model` adds `createNotificationCenter` and `createNotificationSettings`.

  Breaking: `createKernlIntents` now requires `notify` for a request a handler could not take.

## 0.6.0

### Minor Changes

- f585c26: Wallet and passkey identities (D-080). `OneKeyIdentity` and `OkxIdentity` sign through the wallet's injected provider, `SnapIdentity` through a MetaMask Snap (`wallet_invokeSnap`), and `PasskeyIdentity` (`createPasskeyIdentity`, `usePasskeyIdentity`) through a key derived from a passkey's PRF secret. None persists a key; a passkey identity restores locked, and `needsUnlock(account)` says when a password or passkey identity must be unlocked before it signs. `createKernlAccounts` registers all four types. `detectSignIn` reads a page for a signing extension, MetaMask, OneKey, OKX and passkeys without prompting, and `planSignIn` from `@kernlize/ui-model` orders the sign-in options by what it found.

## 0.5.0

### Minor Changes

- 5d29815: `kernl.intents.open(convention, { payload, behavior })` hands work to an applet on the shell's own behalf, routed like an applet's request; the handler hears `SHELL_SENDER` as the sender. `HandlerPrompt.source` is absent when the shell asked. `kernl.profiles.verifyNip05(address, pubkey)` and `createNip05Verifier` check a NIP-05 address against its domain.

### Patch Changes

- 7b6e772: A pinned version or root applet, which has no `d` tag, is guarded under its hash: before, its first message made the rate limiter throw for an empty subject.

## 0.4.0

### Minor Changes

- 8519df0: Allow hosts to back public Outbox observations with asynchronous storage. The web shell uses IndexedDB and keeps observations without a time limit, evicting the least recently observed events when the shared 100 MiB budget would be exceeded.

## 0.3.0

### Minor Changes

- d02cd45: **Breaking.** `KernlHost` loses the prompt callbacks that typed asks replaced (D-067): `presentConsent`, `presentApproval`, `chooseHandler`, `chooseReply` and `presentSettings`. A host draws every question through `KernlHost.asks`, one renderer per kind, and a kind with no renderer is refused. `AskHost` is now `Pick<KernlHost, 'asks'>`, and `createAskChannel` no longer falls back to a callback.

  A host that still passes a callback, directly or through `createKernl` from `@kernlize/preset` or `@kernlize/core`, gets no type error in JavaScript: the callback is ignored and its kinds are refused. Move each one to its renderers. A renderer returns the answer, sync or async, instead of calling `resolve`:

  - `presentConsent` becomes `sign.replace`, `upload.file`, `download.add` and `connection.direct`, each `(ask) => boolean`. The old `prompt.summary` is `ask.defaultText`.
  - `presentApproval` becomes `firewall.approve`, `(ask) => FirewallChoice | undefined`. The old `prompt.summary` is `ask.facts`, and `ask.signal` aborts when the question is withdrawn.
  - `chooseHandler`, `chooseReply` and `presentSettings` become `intent.choose-handler`, `messaging.choose-reply` and `settings.present`. Each receives its old prompt as `ask.facts` and returns what the callback resolved.

  `HandlerPrompt`, `ReplyPrompt` and `SettingsPrompt` are the facts of their kinds. `ConsentPrompt` and `FirewallPrompt`, the old callback arguments, stay exported for now.

## 0.2.0

### Minor Changes

- 6ad75bd: Only reuse an intent handler window that started with the `intent` domain and whose verified manifest declares the requested convention. Check the manifest again when the host opens the handler on demand, and keep kehto's recipient check for every delivery. The window entries in `KernlIntentDeps.handles` and `KernelContext.applets()` include their startup `domains`. `IntentDeliveryOptions.findWindow` receives the convention, and `send` receives the intended handler and convention for checking the opened window.
- 6ad75bd: Serve NAP-GAMEPAD: an applet the person granted `gamepad` reads controllers through the shell, which owns the only native reader (D-075). Every mounted frame keeps the Permissions-Policy denial, a subscriber receives a complete slot list, and live values reach only the window the window manager reports as focused; every other subscriber gets the neutral snapshot the proposal requires, so a press in one window cannot be replayed in another. Focus changes the window manager reports refresh every subscriber without waiting for a browser event or animation frame. The default preset includes `gamepadModule(settings)`. `KernlOptions.controllers` names the page that holds the reader and can withdraw the domain with `offer: false`. `gamepad.*` envelopes are classed `control`, so an applet's `unsubscribe` is not held while its window is hidden, and `gamepad` joins the domains that may stay in force for an applet that holds messages.
- 6ad75bd: `kernl.withGrantReview(summary, open)` keeps temporary applet grants in force during a reviewed replacement. The callback can reuse a mounted plan only when its startup domains still match, or plan and mount a fresh instance. Custom shell implementations must supply the new method.
- 6ad75bd: Add the Stacked layout. It shows one window at a time and temporarily minimises the rest without closing them or changing manual minimise choices. In every layout, `focus: false` keeps the current window in front. The host receives the focus option when opening a new handler. A connected handler can receive a request while hidden, but a fresh hidden handler still needs to be shown before it can connect.

### Patch Changes

- 6ad75bd: Only resolve applet manifests that match the requested event ID or address coordinate.
- 8e5de10: Share cached public Outbox observations across applets and identities, leave deletion handling to applets, and apply query filter limits to the combined cached and live events.
- Updated dependencies [6ad75bd]
  - @kernlize/guard@0.4.0

## 0.1.2

### Patch Changes

- d0e2306: An applet's `outbox.publish` reaches the person's write relays again. Under the firewall kehto plans the publish for the signer's key before signing, and the outbox router was given none, so the plan was empty and every publish came back `publish denied`. The relay pool also answered each relay by its normalized address (`wss://host/`), which kehto looked up by the address it planned (`wss://host`), so a publish the relays took still read as failed. The router now gets the signer's key, and publish results are keyed by the addresses kehto asked for.

## 0.1.1

### Patch Changes

- 7bf6b0b: Replay cached public tree events on approved Outbox subscriptions before opening the live relay read. One-shot Outbox queries merge cached events into the normal relay response. The cache module enables this without changes to applets or the Outbox API.
