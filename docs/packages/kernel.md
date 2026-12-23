# @kernlize/kernel

kernl's floor: what every kernl shell runs, whatever modules it names. It holds the applesauce trio (one `EventStore`, one `RelayPool`, one `AccountManager`), the relay tiers, the guard pipeline (its limits are the person's setting, and a host may build without them, [D-086](../decisions.md#d-086)), the firewall, grants, signing consent, secrets and the media player ([D-063](../decisions.md#d-063)). It also holds applet resolve, plan and mount, the module host and the ask channel ([D-067](../decisions.md#d-067)). Every opinion is a module a host names ([D-068](../decisions.md#d-068)). The kernel imports none of them, and `pnpm check:deps` enforces that.

| Field | Value |
| --- | --- |
| npm | `@kernlize/kernel` |
| JSR | `@kernl/kernel` |
| Version | `0.13.0` |
| Entry | `./dist/index.js`, types `./dist/index.d.ts`; also `./crypto`, `./seal` and `./asks` |
| Dependencies | `@kernlize/guard`, `@kernlize/messaging`, `@kernlize/bridges` (`workspace:^`), `@kehto/*`, `@noble/*`, `applesauce-*`, `rxjs` |
| Peer dependencies | `@napplet/core`, `@napplet/nap` |
| Side effects | none |

## Install

This package is `@kernlize/kernel` on npm and `@kernl/kernel` on JSR, the same code at the same version.

```sh
npm install @kernlize/kernel
# or
deno add jsr:@kernl/kernel
```

## Compose a shell from the kernel

Put `KERNL_FRAME_POLICY_META` in the host page's head before any scripts or frames. It sets `frame-src 'none'` for the whole page. Pass an attached, empty `HTMLIFrameElement` to `mount`. The kernel removes the frame and throws `denied:frame-policy` if it cannot verify that policy on the host document. See [the host page](../tutorials/build-a-shell.md#_2-write-the-page).

`createKernel` composes the kernel with the modules a host lists and nothing else. Each module's api appears beside the kernel's members, typed by the list.

```ts
import { createKernel, type KernlHost, type KernlModule } from '@kernlize/kernel';

declare const host: KernlHost;
const clock: KernlModule<'clock', { now(): number }> = { id: 'clock', setup: () => ({ api: { now: () => Date.now() } }) };
const kernl = createKernel({ host, modules: [clock] });
kernl.clock.now();
```

kernl's own module list is `kernlPreset`, and `createKernl` from `@kernlize/core` composes it when a host names no modules.

## Outbox reads

When planning an author-routed read, the kernel looks up all named authors’ relay lists in parallel. `OUTBOX_RELAY_LOOKUP_MS` (5,000 ms) caps the wait for each list. If a list has not arrived or its lookup fails, the plan uses the shell’s write relays for that author instead. A late list can still inform a later plan. Publish planning uses the same lookup budget ([D-088](../decisions.md#d-088)). A host composing the services directly may override the budget in `KernlServiceDeps.outboxRelayLookupMs`.

With the cache module and an event cache opener, the kernel replays [identity-scoped public observations](../concepts/persistence.md#outbox-replay) after an Outbox read is approved. `outbox.subscribe` delivers cached events before opening the approved relays. `outbox.query` merges cached matches with the relay results but does not write observations: the installed router does not attribute each query event to a specific relay. The kernel waits up to 250 ms for persistent cache reads. No applet changes or additional grants are needed. `KernlServiceDeps.identityChanges$` lets a host composing the services directly close live subscriptions on an identity change even if the relay is silent; `createKernel` wires it automatically. Without an opener the Outbox service uses the relay router directly.

| Host hook or type | Contract |
| --- | --- |
| `KernlHost.outboxCache` | Optional asynchronous `OutboxCacheBacking`. Keep observations isolated to the current tab's namespace if they survive reloads, and never merge relay hints across identities. |
| `OutboxCacheBacking` | `visit(visitor)` delivers records newest by creation time, then ascending by event ID, stopping when the visitor returns `false`. `observe(event, relay, identity)` upserts a live observation by identity and event ID. The third argument is optional for compatibility, but records without an identity are not replayed. `close()` releases the backing without clearing it. |
| `OutboxCacheRecord` | A signed `event`, its observed `relays`, and the `identity` that observed it. Replay checks all three against the signed-in identity, request filters and its approved plan. |
| `KernlHost.outboxCacheStorage` | Legacy tab-scoped `StorageLike` fallback when no asynchronous backing is supplied. Keeps the previous small size and count limits, with no age expiry. Without either hook, the cache lives only in page memory. |

## Notifications

The kernel keeps NAP-NOTIFY and hands each notification, attributed to its window's verified applet, to one `NotificationSink` ([D-081](../decisions.md#d-081)). A module provides it as `ModuleInstance.notifications`. Without one, `createHostSink` draws everything through `KernlHost.notify`.

| Export | Contract |
| --- | --- |
| `NotificationSink` | `present` (or throw `NotificationRefused`), `withdraw`, `badge`, `registerKind`, `requestPermission`, `release`. |
| `KernlModule.notices`, `KernelOptions.notices` | The kinds a module (`<id>.*`) or the host (`shell.*`) may raise. |
| `KernelContext.notify`, `Kernel.notify` | Raise a declared notice; `invalid:notice-undeclared:<kind>` otherwise. Returns a `NotificationHandle`. |
| `KERNEL_NOTICE_KINDS` | The kernel's own: `kernel.firewall-storage`. |
| `createNotificationRouter`, `appletSourceOf` | The router the kernel composes, and how it names a window's applet. |
| `notify.permission` | The ask an applet's permission request becomes; `'allow'`, `'later'` or `'never'`. |
| `fs.pick` | An applet's file picker (NAP-FS): `facts.mode` is `file`, `files`, `directory` or `save`, with the applet's hints as text. The renderer shows the window what the person picked from their device with `kernl.fs.mount` and answers with the `{ paths }` it returns, in `/picked`; while shared files are on it may answer with paths in `/files` instead. `undefined` cancels (D-090). |

## Reviewed grants and intent focus

`withGrantReview(summary, open)` keeps temporary grants in force while a verified applet is being replaced. The callback can reuse a mounted plan with matching startup domains, or plan and mount a replacement before returning. The module host’s `focusChanges$` reports window focus after the guard records it.

When intents are enabled, `KernlHost.openApplet` receives the handler address and foreground preference (`focus: false` keeps the current window in front), plus the selected `intent` contract (`handler`, `convention`) and the originating `sourceWindowId` when known. A host can use these to check the verified release and review missing grants before it opens the handler. Return the new window id or `undefined` if it did not open. Choosing a handler is not permission to grant it new domains.

## Wallet and passkey identities

Besides applesauce's own account types, `createKernlAccounts` registers four identity types that keep no key ([D-080](../decisions.md#d-080)).

| Type | Signs through | Remembered as |
| --- | --- | --- |
| `OneKeyIdentity` (`onekey`) | `window.$onekey.nostr` | type and public key |
| `OkxIdentity` (`okx`) | `window.okxwallet.nostr` | type and public key |
| `SnapIdentity` (`metamask-snap`) | a MetaMask Snap, by `wallet_invokeSnap` | the Snap id |
| `PasskeyIdentity` (`passkey`) | a key derived from the passkey's PRF secret | the credential id; restored locked |

```ts
import { SnapIdentity, createPasskeyIdentity, detectSignIn, needsUnlock } from '@kernlize/kernel';

const found = await detectSignIn({ snapId: 'npm:@example/identity-snap' });
const identity = found.passkey === 'ready' ? await createPasskeyIdentity('alice') : await SnapIdentity.connect('npm:@example/identity-snap');
needsUnlock(identity); // false: it was just unlocked
```

A Snap answers `getPublicKey`, `signEvent`, `nip04.encrypt`, `nip04.decrypt`, `nip44.encrypt` and `nip44.decrypt` with the browser-extension shapes. `detectSignIn` reads a page without prompting and reports `extension`, `metamask`, `onekey`, `okx` (each `ready`, `missing`, `outdated` or `unsupported`) and `passkey`.

## Light entries

These entries load without the network stack.

- `@kernlize/kernel/crypto`: the Web Crypto fallback, for pages outside a secure context ([D-024](../decisions.md#d-024)).
- `@kernlize/kernel/seal`: the message seal ([D-046](../decisions.md#d-046)).
- `@kernlize/kernel/asks`: the ask kinds, including `SignAnswer`, and the ask channel, for a UI's ask queues.

`@kernlize/core/crypto`, `@kernlize/core/seal` and `@kernlize/core/asks` re-export them.

[API reference](../api/modules/_kernlize_kernel.html){target="_self"}
