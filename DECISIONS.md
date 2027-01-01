# DECISIONS.md

Architecture decisions for kernl, newest last. Each entry records what was decided, why, and what it would take to reverse it. A decision stays here after it is reversed; it gets a `Superseded by` line instead of being deleted.

Format: `D-NNN · title` → Context, Decision, Consequences, Reversal cost.

---

## D-001 · kernl composes kehto; it does not fork it

**Context.** kehto publishes `@kehto/{acl,firewall,runtime,shell,services,nip,wm}` as the unopinionated NIP-5D toolkit. kernl is the opinionated shell. Two of kehto's seams are narrower than kernl wants: `ShellAdapter` does not forward `getFocusContext`, `onFirewallEvent` or `firewallPersistence` to the runtime, and `createRuntime` hardcodes the ACL default policy to `'permissive'`. The transport internals (`createNip5dTransport`, `createShellReadyState`) are not exported, so kernl cannot assemble its own bridge from kehto parts.

**Decision.** kernl depends on the published `@kehto/*` packages at pinned minor ranges and uses `createShellBridge` unchanged. Behaviour kehto does not expose is built in front of the bridge, not inside a fork:

- Focus-aware rate limiting runs in `@kernlize/guard` using the pure `@kehto/firewall` `evaluate()` engine with focus supplied by kernl's window manager. The runtime's built-in firewall is additionally tightened through `bridge.runtime.firewallState`.
- A restrictive grant posture is produced with `capabilities.resolveEnvironment`, which narrows the advertised domains per applet identity until the user grants them, plus explicit `aclState.grant` calls. The runtime's permissive default is never reached for a domain the user has not granted.

**Consequences.** Four upstream gaps are filed against kehto/web rather than patched locally (kehto/web #397, #398, #399, #400): (1) forward the firewall hooks through `ShellAdapter`; (2) let the host choose the ACL default policy; (3) offer a hook that can hold or drop port traffic, since `onNappletMessage` runs before dispatch but its answer is ignored; (4) let the runtime firewall apply an unfocused multiplier, which needs (1)'s `getFocusContext` and a setter for `unfocusedMultiplier`; until then the runtime treats every window as focused. When any of them lands, the corresponding kernl layer shrinks (see D-012).

**Reversal cost.** Low. Both local layers sit behind interfaces in `@kernlize/guard` and `@kernlize/core` and can be deleted when upstream provides the hook.

**Superseded in part by D-020.** All four gaps are closed in `@kehto/shell` 0.32.0, `@kehto/runtime` 0.28.0 and `@kehto/firewall` 0.7.0. The restrictive posture now comes from `aclDefaultPolicy`, and the runtime firewall receives focus, the profile's multiplier and burst guard, and an event sink. The focus-aware firewall in `@kernlize/guard` stays, for the reasons D-020 gives.

## D-002 · applesauce v7 is the only event layer

**Context.** kehto's reference runtime (Paja) uses `nostr-tools` `SimplePool`. kernl's first opinion is that applesauce is the event layer.

**Decision.** `applesauce-core` (`EventStore`), `applesauce-relay` (`RelayPool`), `applesauce-signers`, `applesauce-accounts` (`AccountManager`) and `applesauce-loaders` are the only libraries kernl source imports for events, relays, signing and accounts. `nostr-tools` is a peer dependency of `@kernlize/core`, because kehto and applesauce require it; kernl source does not import it. kehto's `RelayPoolLike`, `RelayPoolServiceOptions` and `DmRelayPool` contracts are satisfied by thin adapters over one shared `RelayPool` in `@kernlize/core/applesauce`.

**Consequences.** One pool, one store, one account manager per shell. A guard test fails the build if `nostr-tools` is imported from kernl source.

**Reversal cost.** High by design. The adapters are small, but the opinion is the point.

## D-003 · Every kehto mitigation ships on, in its strict profile

**Context.** Opinion three in `SOUL.md`.

**Decision.** `@kernlize/guard` exposes three profiles, `strict`, `balanced` and `relaxed`. The hosted shell boots in `strict`. The target is that the user loosens the profile per applet; in this draft the user changes one shell-wide profile from the guard panel (see Status below), never a developer flag in the hosted shell. An embedding host may choose the starting profile (`KernlOptions.guard.profile`), which changes limits only; the sandbox, the CSP, the frame lock and consent are fixed. The mitigations and their defaults are listed in `docs/concepts/guard.md` and surfaced in the UI as a readable list with reasons.

**Consequences.** Some applets will hit limits in `strict`. The guard emits an event for every rejection and deferral so the user can see what happened and decide.

**Status in the first draft.** The profile is shell-wide and not persisted: `GuardFacade.setProfile` rebuilds the single pipeline, and windows already open keep the runtime rates installed at mount. Per-applet, remembered loosening is the target this decision describes and is tracked in `docs/roadmap.md`. The default remains `strict` on every boot, so the gap errs toward the user. kehto's experimental mitigation `experimental.nestedContextLock`, released in `@kehto/shell` 0.30.0, is enabled for every applet, and kernl adds its insertion lock on top (D-014).

**Reversal cost.** A one-line profile change for a user; a `SOUL.md` amendment for the project.

**Superseded in part by D-020.** A profile change now reinstalls the runtime rates of every open window and sets the runtime's unfocused multiplier and startup burst guard, so open windows no longer keep the rates they were mounted with.

**Superseded in part by D-086.** A fresh shell starts in `balanced`, the person's choice is remembered, `off` is offered, and a host may define its own profiles or drop the guard.

## D-004 · Four packages, one app, one docs site

**Context.** The repository needs a shape that lets docs, tests and publishing stay per-package without forcing the shell UI into a framework-free constraint.

**Decision.**

| Workspace | Name | Role | Framework |
|---|---|---|---|
| `packages/guard` | `@kernlize/guard` | Ingress flood control, visibility gate, focus-aware firewall, CSP profile, nested-frame lock, mitigation descriptions. Pure. | none |
| `packages/messaging` | `@kernlize/messaging` | Messaging provider contract, registry, composite NAP-DM adapter, provider descriptions. Pure. | none |
| `packages/bridges` | `@kernlize/bridges` | Locator parsing, bridge contract, registry, resource resolver with SSRF policy. Pure. | none |
| `packages/core` | `@kernlize/core` | Composition root: applesauce adapters, applet resolution and mount plan, consent summaries, layouts, persistence. Browser-agnostic. | none |
| `apps/web` | `@kernlize/web` | Landing site at `/` and the shell at `/app/`. | Astro 7, Svelte 5 islands |
| `docs` | `@kernlize/docs` | Documentation at `/docs/`. | VitePress |

Published packages have zero framework dependencies, matching kehto's rule. The app is free to use Svelte.

**Consequences.** TypeDoc runs over the four packages. Each has a `docs/packages/<name>.md` page with a version row, enforced by `scripts/audit-docs.mjs`.

**Reversal cost.** Medium. Merging packages is cheap; splitting the app later is not.

## D-005 · Behaviour is specified in Gherkin and executed by vitest

**Context.** The requirement is BDD with full coverage. kehto and napplet both use plain vitest.

**Decision.** Every package has a `features/` directory of `.feature` files run by [quickpickle](https://github.com/dnotes/quickpickle) inside vitest, with step definitions in `features/steps/`. Coverage thresholds are 100% for statements, branches, functions and lines over `packages/*/src`. Plain `*.test.ts` files are allowed only for property-style checks that do not read as behaviour; they do not substitute for a feature.

**Consequences.** A behaviour without a scenario is not merged. Coverage is enforced in CI through `vitest run --coverage`.

**Reversal cost.** Low mechanically, high culturally.

## D-006 · The public site never names a protocol

**Context.** Requirement five: the website is gorgeous and does not say the protocol's name.

**Decision.** `apps/web` output is scanned by `scripts/check-public-vocabulary.mjs` for a denylist (`nostr`, `nip-`, `napplet`, `relay`, `pubkey`, `npub`, `nsec`) and the build fails on a hit. The denylist applies to the landing pages and the shell UI copy. It does not apply to `docs/`, which is written for developers and must name things precisely.

**Consequences.** UI copy says "applet", "account", "network", "provider", "guard". Developer-facing terms live in the docs. In the shell, a relay is since called a relay ([D-051](#d-051)); the website still never says it.

**Reversal cost.** Low.

## D-007 · The site is agent-readable by construction

**Context.** Requirement: an agent-readiness score of 84 or higher, `llms.txt`, WebMCP where sensible.

**Decision.** The Astro build emits `/llms.txt`, `/llms-full.txt`, a Markdown twin for every page with `<link rel="alternate" type="text/markdown">`, `/robots.txt` that allows the common AI crawlers and references the sitemap, JSON-LD (`WebApplication`, `SoftwareSourceCode`), Open Graph and canonical metadata, and semantic forms with WebMCP declarative attributes plus a guarded `navigator.modelContext.registerTool` registration. The docs build emits `/docs/llms.txt` and `/docs/llms-full.txt`. `scripts/audit-agent-readiness.mjs` checks the built artifact for every item.

**Consequences.** Agent discovery is part of the build contract, not a later task.

**Reversal cost.** Low.

## D-008 · Repository and deployment

**Context.** The GitHub organisation is `kernlize`; the repository is `kernlize/web`. No custom domain is decided.

**Decision.** URLs in package metadata point at `https://github.com/kernlize/web`. The Pages artifact is built with a configurable `SITE_BASE` (default `/`) and `SITE_URL`; the Pages workflow reads both from repository variables and falls back to `/web/` and `https://kernlize.github.io/web/`. When a domain is chosen, only the variables change. See D-013 for why production should be a domain root.

**Consequences.** Absolute URLs in `llms.txt`, sitemap, canonical tags and JSON-LD are derived from `SITE_URL` at build time.

**Reversal cost.** Low.

## D-009 · Messaging providers describe themselves; the shell does not rank them

**Context.** Opinion five.

**Decision.** `MessagingProvider.properties` is a fixed, truthful set of fields (forward secrecy, post-compromise security, metadata protection, same-client requirement, group support, specification reference). The shell renders these fields verbatim in the provider picker. There is no "recommended" flag. The first draft ships three providers: `private` (gift-wrapped private messages), `legacy` (the original direct-message format, marked as metadata-exposing), and `ratchet` (double-ratchet sessions, marked experimental and available only when its runtime is supplied).

**Consequences.** Adding a provider is a package change plus a docs page. Removing the ranking is not possible because there is none.

**Extended by D-027.** The providers are now kept in an order, and it is the user's: the shell ships a starting order and recommends none.

**Reversal cost.** Low.

## D-010 · Bridges are named by what they do

**Context.** Opinion four.

**Decision.** `@kernlize/bridges` defines a `Bridge` with a user-facing `label` (`downloads`, `mail`) and a list of locator schemes (`magnet:`, `nzb:`, `slsk:`, `mailto:`). The first draft ships a complete HTTP bridge with SSRF policy and four parsers with backend interfaces (`TorrentBackend`, `NzbBackend`, `SoulseekBackend`, `MailBackend`). Without a backend, a bridge reports `unavailable` and the shell shows that honestly. Backends are out of scope for this draft and are tracked in `docs/roadmap.md`.

**Consequences.** The bridge contract is exercised end to end by the HTTP bridge, so later backends plug into a tested path.

**Reversal cost.** Low.

## D-011 · Preview mode is a product feature, not a test double

**Context.** The shell needs to be usable without an account, a network or a published applet: for people evaluating it, for the Playwright suite, and for the landing page's "open" form when nothing real is reachable.

**Decision.** `apps/web/src/shell/preview-kernl.ts` implements the same `Kernl` contract as `@kernlize/core` using the real `@kernlize/guard`, `@kernlize/messaging` (memory backend with a scripted correspondent) and `@kernlize/bridges` packages, a real applesauce `AccountManager`, and two sample applets whose `srcdoc` carries the guard's CSP and exercises consent, notifications, flooding and link opening. `?preview=1` selects it; the live path falls back to it only when `createKernl` is unavailable, and says so in a notice.

**Consequences.** Preview behaviour is held to the same vocabulary and accessibility rules as the live shell, and to the same rules where it stands in for it: it asks before a write only for the kinds `@kernlize/core`'s `isDestructiveKind` accepts and describes them with `describeChange`, its guard holds nothing back and stops an applet only by quarantine (D-012), it starts `strict` on every load, and its sample applets remove WebRTC the way kehto's prelude does. Sample applets are the first place a new mitigation is demonstrated.

**Reversal cost.** Low; the preview is one module behind the contract.

**Superseded in part by D-070.** The preview is the real kernel over `previewPreset`, not `preview-kernl.ts`, and the live shell no longer falls back to it. It stays a product feature.

## D-012 · Guard enforcement is layered: the runtime firewall refuses, kernl's guard refuses through it, quarantine stops the triggering message

**Context.** kehto's bridge owns the `MessagePort` an applet speaks over, and exposes applet traffic to the host only through `ShellAdapter.onNappletMessage`. kehto's `dispatchEnvelope` calls that hook synchronously for each envelope, before it resolves the window's session and dispatches the envelope to the runtime, and ignores the hook's answer. The runtime then evaluates its own firewall, in the same synchronous call, before handing the envelope to a service. kernl cannot sit between the port and the runtime (D-001).

**Decision.** Enforcement is split by what each layer can do:

- **Refused before dispatch by kehto's runtime firewall: rates and the startup burst.** When an applet is mounted, kernl installs the guard profile's per-class rates and global rate in the runtime firewall (`applyRuntimeFirewallRules`, translating op classes through `RUNTIME_OP_CLASSES`), with exceed action `block`. It sets no policy, because kehto's `allow` policy makes `evaluate()` skip every rate, matcher and burst check. The runtime supplies `initElapsedMs`, so kehto's own startup burst guard also applies at kehto's default: more than 20 operations in a window's first 3 s are blocked. A refused envelope is answered with an error starting `firewall:`.
- **Refused before dispatch through the runtime firewall: everything kernl's own guard will not let through.** kehto's matchers cannot see the size of a download or query request, because the runtime measures only `envelope.event`, and the runtime knows nothing of focus or visibility. kernl's ingress guard, focus firewall and hidden-window check judge every envelope inside `onNappletMessage` with the shell's focus and visibility, and `GuardPipeline.observe` returns a disposition. For every `defer` or `reject` (an envelope over its size cap, `size:<class>`; a burst above kernl's per-second rate, `flood:burst` or `flood:queue-full`; a request over the smaller unfocused budget, the focus firewall's `rate:<class>`; or any non-control envelope from a window that is not visible, `hidden:<class>`), `createKernl` calls `refuseCurrentDispatch`, which sets the applet's runtime policy to `deny` for that one synchronous dispatch and restores the previous policy in a microtask, before the next port message can arrive. The applet receives a `firewall:` error and can retry; nothing it asked for is handled, and the user sees the guard event. Nothing is held: a burst envelope is not queued, and a hidden window's request is refused rather than deferred, so the applet retries once visible. Control envelopes (`classifyEnvelope` class `control`: `shell.*`, `inc.*`, `theme.*`, closes and the like) are never refused, so a window always stays controllable.
- **Quarantined: floods and hidden downloads past the allowance.** A `quarantine` disposition revokes the applet's binding inside that same callback, so kehto finds no session for the window, the message that crossed the limit is not dispatched, and the applet is closed.

The window-level `hello` is the one message kernl can hold or drop before kehto sees it.

**Consequences.** A hidden applet's requests fail instead of waiting: the gate cannot hold a port envelope, so the applet must retry once visible, and a hidden download past the allowance still quarantines. A hook that let the shell defer instead of refuse is kehto/web#399. The runtime firewall applies no unfocused multiplier, because kehto does not forward focus to it (D-001, gaps 1 and 4); the profile's multiplier is applied by kernl's focus firewall, whose rejections are refused through `refuseCurrentDispatch`. The runtime's refusals reach the applet but not the host, because `ShellAdapter` does not forward `onFirewallEvent`; the guard panel shows kernl's own count of the same rates. Rates are installed at mount, so a window keeps the rates it was mounted with when the profile changes. Earlier drafts of this entry said the rates were refused while kernl also set the `allow` policy that bypassed them, and until 2026-11-04 focus tightening, bursts and hidden activity were reported but still handled; `docs/alpha-status.md` records both. The upstream requests that would give kernl a true pre-dispatch hook are recorded with D-001's gaps.

**Reversal cost.** Low; the pipeline sits behind `createGuardPipeline` and shrinks when kehto exposes a hook that can hold or drop an envelope. `refuseCurrentDispatch` goes when kehto offers that hook and its runtime can measure the envelopes and focus it cannot see today.

**Superseded in part by D-056.** The runtime firewall this entry describes is kehto's rate limiter now, and kehto's firewall is an approval authority that kernl configures.

**Superseded in part by D-020.** kehto now offers that hook. Port traffic is decided by `ShellAdapter.filterNappletMessage`: what kernl's guard will not let through is dropped rather than refused, a hidden window's requests are held and released when it is visible, and `refuseCurrentDispatch` is deleted. The runtime firewall now applies the unfocused multiplier and reports its refusals to the guard log. The size, burst, focus and quarantine layers described above remain kernl's.

## D-013 · The site is served at a domain root

**Context.** D-007 sets an agent-readiness score of 84 or higher. Measured with amiagentready on 2026-11-03, the scanner works on the **origin**: it scores the domain's homepage whatever path it is given, and reads `robots.txt` and `llms.txt` from the domain root. The scoring is reproducible from its response: each scored check contributes its weight, pass at full, warn at half, fail at zero.

**Measurement.** The Pages artifact served at the root of a temporary public origin, through `scripts/serve-pages.mjs`, scored **92** (12 pass, 2 warn, 0 fail; WebMCP detected). The two warns are "online booking" (kernl has none) and "schema coverage" (asks for local-business types such as opening hours and ratings, which do not apply). The same origin hosts `/docs/`, so the one score covers the website and the docs.

**Decision.** Production serves the Pages artifact at the root of its own domain, and the host answers `Accept: text/markdown` with the page's Markdown twin (`Vary: Accept`), as `scripts/serve-pages.mjs` does. The Pages workflow reads `SITE_URL` and `SITE_BASE` from repository variables, so a custom domain needs no code change.

**Consequences.** Served from the project subpath `kernlize.github.io/web/` (D-008's default), the score drops to about 82 because the origin has no `robots.txt` or `llms.txt`. A static host without content negotiation scores 90 at a root. Both regressions are visible in `docs/how-tos/deploy.md`.

**Production, 2026-11-03.** The artifact is published to the public `kernlize/kernlize.github.io` repository (built output only; this repository stays private) and served at https://kernlize.github.io/. Live amiagentready score: **90**, no failing checks; the site and `/docs/` share the score because the tool grades the origin. The browser suite, including the public-vocabulary walk-through, passes against the live URL (`PLAYWRIGHT_BASE_URL=https://kernlize.github.io`).

**Publishing is manual, by the maintainer's choice (2026-11-03).** `pnpm site:publish` builds, runs the vocabulary and agent-readiness gates, and pushes `.pages/` to the site repository. CI builds and audits on every push; it would publish only if a scoped `SITE_PUBLISH_TOKEN` were added, and none is.

**Superseded in part by D-019 (2026-11-04).** Production moved to https://kernl.run/ on bunny.net, and publishing is automatic on every push to `main`. The domain-root reasoning above still holds.

**Reversal cost.** Low; only deployment configuration.

## D-014 · Applets cannot open nested frames: kehto's nested-context lock, plus kernl's insertion lock

**Context.** An independent review showed that applet code could create a child `<iframe srcdoc>` whose fresh realm still had a working `RTCPeerConnection`, which gathered a server-reflexive candidate from a public STUN server. kehto's prelude removes the peer-connection globals from the applet's own realm only, and CSP cannot help: `about:srcdoc` and `about:blank` children involve no fetch, so `frame-src 'none'` and `child-src 'none'` never apply, and no shipped directive governs WebRTC. The probe in `tests/e2e/applet-network-sealed.spec.ts`, run against a srcdoc built by `@kehto/shell` 0.29.0 alone, reproduces it in Chromium: every scripted route it tries (`createElement`, `createElementNS`, `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `createContextualFragment`, `DOMParser` with `importNode` and `adoptNode`, `createDocument`, `createHTMLDocument`, `document.write`) produced a child realm that reported `host` and `srflx` candidates.

**Decision.** Opinion 3 in `SOUL.md` (the user outranks the applet developer) is met by enabling kehto's own mitigation. `planMount` passes `experimental: { nestedContextLock: true }` to `prepareNappletSrcdoc` from `@kehto/shell` 0.30.0 for every applet (D-003):

- kehto renders `require-trusted-types-for 'script'; trusted-types default` into the applet's CSP meta, and its prelude installs a Trusted Types `default` policy that refuses frame markup at every HTML string sink and pins `Document.prototype.createElement`, `createElementNS` and `DOMImplementation.prototype.createDocument` non-configurable to refuse frame tag names. Both throw `TypeError('kehto: napplets may not create nested browsing contexts')`.
- `planMount` runs kehto's `assertNappletHasNoFrame` on the verified bytes before they become a srcdoc, and maps its refusal of static `iframe`, `frame`, `frameset`, `object`, `embed`, `portal` or `fencedframe` markup to `denied:nested-frame`.

kehto's lock guards creation only, and a second independent review (2026-11-03) found four creation routes past it, each producing a child frame with a working peer connection that reached a public STUN server: a customized built-in element constructed with `new` (constructors skip `createElement`), XSLT `transformToFragment`, and an XHTML-parsed element with a namespace prefix moved in with `importNode` or `adoptNode` (kehto's string-sink pattern does not match prefixed tags). Creation routes are open-ended, so kernl adds a lock on **insertion** on top of kehto's: a frame gets a realm only when connected, and connecting goes through a small set of methods. `@kernlize/guard`'s `appletInsertionLock` pins `appendChild`, `insertBefore`, `replaceChild`, `append`, `prepend`, `replaceChildren`, `before`, `after`, `replaceWith`, `insertAdjacentElement`, `moveBefore`, `Range.insertNode` and `Range.surroundContents` on their owning prototypes to refuse, with `TypeError('denied:nested-frame')`, any node that is, or contains (descendants, template content, shadow roots), an HTML-namespace frame element. Node identity is read through native getters captured before applet code runs, so an element cannot disguise itself. It also refuses custom elements that extend frame elements and removes `XSLTProcessor`. `renderInsertionLockScript` emits it as `<script data-kernl-insertion-lock>`, and `planMount` inserts that immediately after kehto's prelude, before any applet script; when kehto's CSP meta and prelude are not where it expects them, the mount is refused with `unavailable:frame-lock` rather than run without the lock. The four routes are to be reported to kehto.

With both locks, the probe sees every creation route throw, the four bypass routes fail at creation or insertion, and thirteen insertion routes refuse an unconnected frame; it finds no child realm and no candidate in any realm, while the host page's control reaches the STUN server. The probe stays as the regression test.

**Consequences.** An applet that creates child frames, ships one in its markup, or registers its own Trusted Types policy (Angular, for one) is refused or breaks. That is the trade opinion 3 makes: an applet has no legitimate need for a nested browsing context inside a shell that already gives it a window. A string written to an HTML sink that merely mentions a frame tag, in text or an attribute, is refused too. Every DOM insertion in an applet walks the inserted subtree once.

**Reversal.** Drop `appletInsertionLock`, `renderInsertionLockScript` and the insertion in `planMount` once kehto guards insertion as well as creation. Turn `nestedContextLock` off only by reversing opinion 3 in `SOUL.md`.

**Update to D-014, 2026-11-04.** Until this date `@kernlize/guard` carried an attributed port of kehto's lock from kehto main (4d8a5693), which no release then carried: its own Trusted Types policy and factory pins (`renderFrameLockScript`), the byte scan (`appletMarkupHasFrame`, `assertAppletHasNoFrame`), and `TRUSTED_TYPES_DIRECTIVES` spliced by `planMount` into the CSP meta kehto 0.29.0 rendered. `@kehto/shell` 0.30.0 ships the flag, so the port is replaced by kehto's released lock as above, and those exports and `AppletCsp.trustedTypes` are removed. Only the insertion lock remains kernl's.

**Update to D-014, 2026-12-08.** The consequence above was wider than Angular: Svelte 5 calls `trustedTypes.createPolicy('svelte-trusted-html', …)` unguarded when its module loads, so under `trusted-types default` every applet built with it threw before it mounted and its window stayed blank. `@kehto/shell` 0.37.1 (kehto/web#559) keeps the directive and pins a stand-in `createPolicy` in the prelude: for any name but `default` it returns a frozen policy that runs the applet's callback and hands back a plain string, so the sink still passes through kehto's `default` policy and frame markup is still refused. kernl moves to that release and changes nothing of its own. An applet that registers its own `default` policy still fails, and the sealed-network probe now registers a policy by Svelte's name, requires it to succeed, and requires frame markup returned through it to be refused.

## D-015 · Messaging backends are built on the account signer

**Context.** The first draft shipped every messaging provider unavailable. kehto's sealed-message adapter wants the owner's raw secret key, and kernl keeps keys only inside applesauce signer instances (`SOUL.md` opinion 1, `AGENTS.md` security posture). Browser extensions and remote signers never hand a key over at all, so an adapter that needs one would exclude most accounts and would make kernl the place a key leaks from.

**Decision.** `@kernlize/core` builds its own backends from applesauce helpers and the active account's signer:

- `createPrivateMessagesBackend({ store, pool, tiers, signer, selfPubkey, now? })` sends NIP-17 messages: the kind 14 rumour is sealed in a kind 13 event that the account signer signs, encrypting with its `nip44`, and the seal is wrapped in a kind 1059 event signed by an ephemeral key. The ephemeral key is generated inside an applesauce `PrivateKeySigner`, used for that one wrap, and dropped with the signer; it is never persisted and never leaves the class.
- `createLegacyMessagesBackend(...)` sends NIP-04 kind 4 messages through `signer.nip04`, normalised the same way, and stays marked metadata-exposing (D-009).
- Delivery goes to the recipient's kind 10050 inbox relays. A recipient who publishes none is reached through the sender's `outbox` and `super` tiers, because a message that is never sent protects nobody and those are the relays the user already chose. A copy is wrapped to the sender. The subscription reads kind 1059 addressed to the user from the user's own inbox relays, or the same tiers when there are none. A conversation id is the sorted participant set.
- `createKernl` wires both unless `KernlOptions.messagingBackends` overrides them. Availability follows the active account: `private` needs a signer with `nip44`, `legacy` one with `nip04`. The reasons are `sign-in-required` with no active account and `signer-cannot-encrypt` when the signer lacks the method; `ratchet` keeps `no-runtime` (until D-016). `needs-local-key-signer` is gone.
- The shell's own Messages panel decrypts the user's messages without a consent prompt. The request comes from the shell, on the user's behalf, to show the user their own messages; a prompt there would ask the user whether they may read their mail. An applet reaches messages only through the NAP `dm` domain, which is a grant the user gives and can revoke, and through the guard's `dm:send` rate.

**Consequences.** Messaging works with every account type that can encrypt, including ones whose key kernl never sees. A remote signer or extension may ask its own question per decryption; kernl does not suppress it. A read-only account sees both providers unavailable with `signer-cannot-encrypt`. The inbox fallback means a recipient without inbox relays may never see a message sent to relays they do not read; the sender sees it delivered to those relays, not read. kehto's sealed-message adapter is not used; when it can take a signer instead of a key, the backend can be swapped behind `MessagingBackend` without a contract change (D-001).

**Reversal cost.** Low; both backends sit behind `MessagingBackend` and `KernlOptions.messagingBackends`.

**Superseded in part by D-027.** The shell no longer has a Messages panel. Messages are shown by an applet over the `dm` domain; the one kernl ships starts with that grant.

## D-016 · Ratchet sessions run the library's runtime on the account signer, with its secrets sealed to the account

**Context.** D-009 lists `ratchet` and D-015 left it `no-runtime`. The published `nostr-double-ratchet` package (0.0.183) ships `NdrRuntime`, which models an account (owner) and its devices. It needs four things from the host: `nostrSubscribe`, `nostrPublish`, an optional `nostrSign` for the owner's events, and a `StorageAdapter`. `ownerIdentityKey` (the raw account key) is optional: it is used only to sign a local device-list snapshot early and as a compatibility input the library no longer encrypts with. The owner signs one thing, the kind 37368 device list; everything else (invites, kind 1059 invite responses, kind 1060 session messages) is signed and encrypted by a device key the library's `DelegateManager` generates, and by per-session ratchet keys. The library writes that device key and every session's state into the `StorageAdapter` in the clear. kehto's `createNdrDmAdapter` wraps an `NdrRuntimeLike`, but files every session event as a message (typing notices included), never initialises or registers the runtime, and has no notion of the active account.

**Decision.** `@kernlize/core` runs the runtime without the account key and adapts it itself:

- `createRatchetMessagesBackend` builds one `NdrRuntime` per signed-in account, with transport over kernl's pool on the user's `outbox` and `super` tiers, and signs the owner's events with the account signer from their template (the library leaves `pubkey` empty, which an applesauce account rejects). It calls `initForOwner`, `ensureCurrentDeviceRegistered` and `republishInvite`, files only kind 14 rumours into the shared conversation store, and closes the runtime when the account changes. It is the default `ratchet` backend and is available while the signer has `nip44`.
- `createSealedRatchetStorage` is the library's `StorageAdapter`. Every value is encrypted to the account with the signer's `nip44` (chunked under the 64 KiB limit) and stored under an opaque slot number; the key-to-slot map, whose key names include correspondents' public keys, is sealed the same way. The library's device and session keys therefore exist in clear only inside the library's memory, never in kernl's storage and never in kernl code. This is the reading of `SOUL.md` opinion 1 this decision takes: kernl keeps and persists no raw key bytes; a library that must hold its own session keys may, and what it persists is ciphertext only the account can open.
- kehto's `createNdrDmAdapter` is not used, because it would file typing notices as messages and cannot follow the account; its `NdrRuntimeLike` shape is what kernl's backend drives.

**Consequences.** Ratchet sessions work with any account that can `nip44`, including extensions and remote signers, which may ask once per stored value per page load and on each write. Sessions are one to one; groups are not offered. Both sides must share a relay, because inbox relays are not consulted. The conversation list is in memory and empties on reload, while sessions and keys persist. The first use waits up to the library's device-list discovery timeouts (10 s and 2 s). Clearing site data ends this device's sessions. Applets reach ratchet through the `dm` domain with `ratchet:`-namespaced ids, like every provider.

**Reversal cost.** Low; the backend sits behind `MessagingBackend` and `KernlOptions.messagingBackends.ratchet`. Swapping to kehto's adapter needs it to filter rumour kinds and follow the account.

## D-017 · Magnet links download inside the shell; NZB, Soulseek and mail stay hand-off

**Context.** D-010 shipped the downloads, sharing and mail bridges as hand-offs: kernl rebuilds the address and the device's own app does the transfer. That works, but it sends the user out of kernl for the most common case, a file shared by peers. A page has exactly the network primitives the browser gives it: `fetch`, WebSocket and WebRTC. WebTorrent speaks BitTorrent over WebRTC data channels and finds peers through `wss://` trackers, so a magnet link can download inside the page. The other three protocols cannot: NZB downloads speak NNTP to a news server over raw TCP, Soulseek is its own protocol over raw TCP to a central server and to peers, and mail needs SMTP and IMAP over TCP. A browser page cannot open a raw TCP socket, so no amount of client code inside the shell can reach any of them.

**Decision.** `@kernlize/bridges` adds `createWebTorrentBackend({ client, trackers?, now?, progressIntervalMs? })`. `client` is a structural `WebTorrentLike` (`add(magnet)`, `remove(torrent, { destroyStore })`) or a loader that returns one, so the package stays free of dependencies and the library loads only on the first download. The backend validates the hash (`invalid:info-hash`), keeps only the link's `wss://` trackers and appends `DEFAULT_WEBRTC_TRACKERS` (UDP and plain-TCP trackers are unreachable from a page), deduplicates by hash, and reports a client that fails to load or add as `unavailable:<why>`. Besides `add` it exposes `jobs()`, `subscribe(listener)`, `pause(id)`, `resume(id)`, `remove(id)` and `files(id)`, which hands finished files over as blobs; an unknown id is `denied:unknown-download` and an unfinished one `unavailable:not-finished`. Progress-only notifications are throttled to one per 500 ms. It carries no `handoff` trait, so `describeBridge` reports the transfer as kernl's own while keeping the torrent exposure: peers see the user's address, the transfer is not encrypted, and the activity is public.

`createDefaultBridges` takes an optional `torrent` backend that wins over the hand-off for the torrent bridge only; `KernlOptions.torrent` passes one through `createKernl`. The shell host page (`/app/`) installs `webtorrent` 3.0.21 at an exact version and imports its browser build lazily on the first download. The shell's torrent backend follows the user's choice in Settings, "Download in kernl" (the default where the browser has `RTCPeerConnection`) or "Open in an app on your device", remembered under `kernl:downloads:mode:v1`; `BackendTraits.handoff` is read on every availability check so the bridge's description follows the choice. A Downloads panel lists jobs with progress, pause, resume, remove and Save, which hands each file to the browser through a blob URL. The preview uses a client that reaches nobody and fills each download in over a few seconds.

NZB, Soulseek and mail stay hand-off. Running them inside kernl needs something that can open TCP sockets on the user's behalf: a companion service the user runs or chooses, which the shell would reach over WebSocket. That is on the roadmap, not in this draft.

**Consequences.** The WebRTC connections are the shell page's, never an applet's: applet frames keep the guard's CSP and kehto's prelude that removes WebRTC, and the host page's policy (`frame-src 'none'`, no `connect-src` limit) already permits WebRTC and `wss://`. A WebTorrent client in a browser reaches only WebRTC peers, which are fewer than a desktop client's, so a link whose swarm has no browser peers may never start; the job stays "Looking for peers" and the user can switch to the device app. Downloads live in memory for the page's lifetime; closing the tab drops them.

**Reversal cost.** Low. The backend sits behind `TorrentBackend`; removing `KernlOptions.torrent` restores the D-010 hand-off.

## D-018 · Every private-messaging protocol is a provider; group sessions run the Marmot library with its state sealed to the account

**Context.** SOUL opinion 5 asks kernl to carry any reasonable private-messaging protocol behind the one Direct Messenger contract, unranked. The NIPs index (November 2026) lists NIP-04 and NIP-17 (with NIP-44 and NIP-59) for direct messages, NIP-29 relay-based groups, NIP-28, NIP-C7, NIP-A4 and NIP-A0 for public chat, and NIP-EE, now marked unrecommended and superseded by the Marmot protocol (MLS, RFC 9420, over kinds 30443, 444 and 445). The nostr-double-ratchet draft lives outside the index (D-016). The maintained TypeScript Marmot implementation is `@internet-privacy/marmot-ts` (0.9.0, alpha, wire-compatible with the reference implementation, built on applesauce 7 and a vendored `ts-mls`). kehto's `createCordnDmAdapter` was considered and not used: it adapts a Cordn/ContextVM coordinator client, which kernl would have to supply, not an MLS runtime.

**Decision.**

- Every private, end-to-end encrypted protocol in that inventory is a provider: `legacy` (NIP-04), `private` (NIP-17), `ratchet` (D-016) and `group` (Marmot). The concept page keeps the inventory and each protocol's status.
- `group` runs `MarmotClient` per signed-in account. The account signer is the library's `EventSigner`: it signs identity proofs, key packages and invitation seals and opens invitations with `nip44`. The library generates and holds its MLS keys and group secrets. Every store it keeps goes through `createSealedGroupStore`, one value per store encrypted to the account with `nip44`, so `SOUL.md` opinion 1's key rule holds as in D-016. The network is an adapter over the shell's one pool.
- Using the provider publishes a key package for the account, so others can invite it. That is an addition to the public record, not a replacement, so it is not a consent prompt (SOUL opinion 2); the docs say it happens.
- A send to people reuses the group with exactly those members, else founds one. Messages are kept in memory: the library deletes per-message secrets once a message is read, so history cannot be read again, and keeping it sealed is roadmap work.
- NIP-29 is not a provider: its groups are readable by the relay that hosts them, so it is not private messaging in the sense opinion 5 means, and a group addressed by relay and id does not fit the `dm` recipient model. The public chat NIPs are out of scope.

**Consequences.** Group sessions work with any account that can `nip44`, including extensions and remote signers, which are asked once per sealed store per page load and on every write. An account is one member of a group, as the library enforces, so only one of a person's devices joins. Applets reach `group` like every provider, through the `dm` composite as `group:<group id>`. The vocabulary check also refuses "marmot" and "mls" on the public site.

**Reversal cost.** Low; the backend sits behind `MessagingBackend` and `KernlOptions.messagingBackends.group`. A host can replace it, or drop the provider by registering its own registry.

## D-019 · The site is served at kernl.run by a bunny.net static site, deployed on every push to main

**Context.** D-013 served the artifact at the root of `kernlize.github.io` from a public repository holding only built output, published by hand. The project now has its own domain, `kernl.run`. bunny.net static sites keep each deploy as an immutable directory in a storage zone and point a pull zone's edge rule at the live one, so publishing and rollback are a retarget and a cache purge. The same account already serves other sites from the maintainer's projects, deployed from GitHub Actions.

**Decision.** The bunny.net site `kernl` serves `.pages/` at https://kernl.run/. `.github/workflows/pages.yml` (Publish site) builds and audits on every push to `main` and deploys with `BunnyWay/actions/deploy-site`, pinned to the `deploy-site@0.1.2` commit, which records each deploy in the repository's Environments. Deploys are never cancelled in flight. The workflow needs one secret, `BUNNYNET_API_KEY`, and reads the variables `BUNNY_SITE`, `SITE_URL` and `SITE_BASE`; `scripts/setup-bunny-secrets.sh` sets all four from the bunny CLI login without prompting, so it is safe to re-run. `pnpm site:publish` deploys the same artifact from a checkout. The source defaults (`SITE_URL` and the absolute links in copy) name `https://kernl.run/`.

**Consequences.** Without the secret the workflow builds, audits and stops with a notice, as before. Rolling back is `bunny sites deployments publish --previous --force`. The account API key in the secret can manage every bunny.net resource on the account, not only this site; bunny.net offers no narrower key for site deploys. The pull zone does not yet answer `Accept: text/markdown` (D-013's 92 needs a middleware Edge Script implementing `scripts/serve-pages.mjs`'s rule), so the expected score at kernl.run is 90 until then. `kernlize.github.io` is no longer updated and can be retired.

**Reversal cost.** Low; only deployment configuration and the default origin.

## D-020 · kehto's host seams replace kernl's workarounds; kernl's guard still decides first

**Context.** D-001 recorded four kehto gaps (kehto/web #397, #398, #399, #400) and D-012 built kernl's enforcement around them. kehto/web PR #409 closed all four. `@kehto/shell` 0.32.0 forwards `getFocusContext`, `onFirewallEvent` and `firewallPersistence` through `ShellAdapter`, takes `aclDefaultPolicy`, and adds `filterNappletMessage`, which answers `dispatch`, `drop` or `defer` for each port envelope, with `ShellBridge.releaseDeferred(windowId)` and a new revocation reason, `deferred-overflow`, for a window holding more than `MAX_DEFERRED_MESSAGES` (1024). `@kehto/runtime` 0.28.0 lets a policy the host sets replace the stored one on load. `@kehto/firewall` 0.7.0 adds `setUnfocusedMultiplier` and `setBurstGuard`, also on `FirewallStateContainer`. A second change is pending: [kehto/web#336](https://github.com/kehto/web/pull/336) makes the firewall a shared approval authority and moves rate limiting into a separate runtime budget. On a host that configures `permissions` it ignores `setUnfocusedMultiplier`, `setBurstGuard`, `onFirewallEvent` and `firewallPersistence`, reads only `focused` from `getFocusContext`, and keeps `aclDefaultPolicy`, `filterNappletMessage` and `releaseDeferred` unchanged.

**Decision.** kernl depends on the released packages: `@kehto/shell` ^0.32.0, `@kehto/runtime` ^0.28.0, `@kehto/firewall` ^0.7.0, `@kehto/acl` ^0.20.3 and `@kehto/services` ^0.30.1, which requires `@napplet/core` 0.38 and `@napplet/nap` 0.37. It builds first on the seams that survive #336:

- **Port traffic is decided before the runtime sees it.** `createShellAdapter` passes `filterNappletMessage`, which runs `GuardPipeline.observe` and returns kehto's decision. `refuseCurrentDispatch` and kernl's use of `onNappletMessage` are deleted. What kernl's guard will not let through is dropped: an oversized download or query, a burst above the per-second rate, a request over the focus firewall's budget, and the envelope that triggers a quarantine. A dropped request gets no reply, which is kehto's documented spec gap (NAP defines no answer for a request a host drops); before, the applet got a `firewall:` error.
- **Hidden windows are held.** A non-control envelope from a window that is not visible is deferred, reported as a `defer` guard event `hidden:<class>`, and counted against `deferQueue`; past it, it is dropped with `defer:queue-full`. When the window becomes visible the pipeline calls `onRelease`, and kernl calls `bridge.releaseDeferred(windowId)`; kehto dispatches the held envelopes in order through the ACL and the runtime firewall. A hidden download past `hiddenResourceAllowance` still quarantines, and kehto discards what the window held. `deferQueue` (200 in `strict`, 600 in `relaxed`) is below `MAX_DEFERRED_MESSAGES`, so kernl drops before kehto would revoke; `deferred-overflow` is still handled the way every revocation is, by removing the frame. kehto queues every later envelope behind held ones, so once a hidden window holds anything its control requests wait too.
- **The ACL is restrictive.** The adapter sets `aclDefaultPolicy: 'restrictive'`. `KernlGrants.ensure` grants the baseline and what the user allowed, and revokes only what the applet's stored entry holds beyond that (a domain the user took back, or an entry kept from the permissive posture), instead of writing every capability. The environment resolver still narrows what is advertised. Nothing is granted until the user grants it.
- **The runtime firewall knows focus and the profile.** `getFocusContext` returns `{ focused }` from the pipeline's visibility; it does not send `msSinceFocusGain`, which #336 ignores. On boot and on every profile change, `applyRuntimeFirewallProfile` sets the profile's `unfocusedMultiplier` and `burstGuard` (`{ windowMs: 1000, maxOps: ingressBurst, action: 'block' }`) and kernl reinstalls the rates of every open window. The runtime's startup burst is now the profile's, 8 operations in a window's first second in `strict`, instead of kehto's default of 20 in 3 s.
- **Runtime refusals reach the guard log without the message.** `createRuntimeFirewallHooks` turns each `onFirewallEvent` into a `GuardEvent` (`rate:<class>`, `flood:startup`, or `runtime:<ruleId>`) and drops the applet message the runtime attaches, so nothing the applet sent reaches the log. It keeps the runtime firewall's configuration under `kernl:firewall:v1` in the host's storage. These report only what the runtime itself refuses: the startup burst, and held envelopes over budget at release. Everything kernl decides is reported by kernl's own layers, so the log does not depend on these hooks.
- **The seams #336 retires live in one module.** Every call into the runtime firewall's configuration (`setRateLimit`, `setGlobalRate`, `setUnfocusedMultiplier`, `setBurstGuard`, `persist`) and both hooks are in `packages/core/src/guard/runtime-rules.ts`.

**What kernl still puts in front of kehto, and why.** The ingress guard, the visibility gate and the focus firewall stay. kehto's runtime measures only an envelope's `event`, so size caps on downloads and queries are kernl's. It knows nothing of visibility, so holding hidden windows and the hidden download allowance are kernl's. Flood quarantine is kernl's. The window-level `hello` still passes the pipeline before `bridge.handleMessage`. The focus firewall now overlaps the runtime, which applies the same rates and multiplier, and it stays for three reasons: it has a separate budget for deletions, which the runtime counts as `relay:write`; its matchers can use `msSinceFocusGain`, which #336's budgets ignore; and once #336 lands a configured host gets no runtime event for a stored deny and only `onRateLimit` for budgets, so kernl's own decisions must stay a complete source of guard events.

**When kehto/web#336 lands.** In `runtime-rules.ts`, `applyRuntimeFirewallRules` and `applyRuntimeFirewallProfile` become one call to `runtime.permissions.setRateLimit`, built from the current `rateLimit`; `onFirewallEvent` becomes `onRateLimit`; `firewallPersistence` and `kernl:firewall:v1` go. `getFocusContext`, `aclDefaultPolicy`, `filterNappletMessage` and `releaseDeferred` stay as they are. kernl will also have to decide how admission approvals meet the restrictive ACL, which #336 treats as a ceiling.

**Consequences.** An applet whose request kernl drops waits for a reply that does not come, and has to time out. Because the focus firewall counts the same rates before the runtime does, a request over a class budget is normally dropped by kernl rather than refused by the runtime with a `firewall:` error; the runtime's own refusals are met mostly in a window's first second and for held requests released over budget. A hidden applet no longer has to retry. Held requests meet the runtime firewall at release, at the window's focus at that moment. A real applet that sends more than 8 operations, control included, in its first second under `strict` has the excess refused by the runtime with `firewall:` errors. `@kernlize/core` drops `refuseCurrentDispatch` and changes `GuardPipeline.observe` and `ShellAdapterDeps`, which is a minor release on 0.x.

**Reversal cost.** Low. The decisions sit behind `GuardPipeline.observe` and `createShellAdapter`; the runtime firewall calls sit in one module.

**Superseded in part by D-037.** #336 shipped. kernl now constructs the runtime firewall from `@kehto/rate-limit/legacy` and passes it as `legacyFirewall`; `firewallPersistence` is gone, and the move to `permissions` is still to come.

**Superseded in part by D-056.** kernl configures `permissions`. The legacy gate, `legacyFirewall`, `onFirewallEvent`, `runtime-rules.ts` and `kernl:firewall:v1` are gone; the runtime charges through `permissions.rateLimiter`, and the focus firewall is the focus rate limiter. What kernl puts in front of kehto is unchanged.

## D-021 · Registry scopes are explicit; package versions have one authority

**Context.** npm belongs to `@kernlize`, while JSR belongs to `@kernl`. A shared name cannot address both registries directly.

**Decision.** Workspace manifests, source imports and Changesets use `@kernlize/*`. npm ships the existing ESM build and declarations. JSR publishes a generated TypeScript workspace named `@kernl/*`, with relative source imports resolved and internal imports mapped to the corresponding JSR packages. Its versions come from package.json; external dependency versions come from the installed lockfile. The same source APIs, including npm-valued `PACKAGE_NAME` constants, ship to both registries.

**Consequences.** There is no second set of versions to synchronize. CI checks actual packed npm consumers and runs a JSR publish dry-run. Registry owners must configure publication rights separately; the release guide records those settings. Only release.yml publishes, after validation; retries skip existing versions.

**Reversal cost.** Low before publication: revert the scope migration and release tooling. After publication, existing consumers depend on these names; maintain them or publish a migration release.

## D-022 · Window management is one replaceable interface; layouts are a registry; both live in the core behind a light entry

**Context.** How a shell manages its windows is the opinion most likely to be disagreed with: a tiling desktop, tabs, workspaces and a single-applet kiosk are all reasonable, and none is safer than another. kernl's shell had that opinion spread through a Svelte store that hardcoded two modes, `floating` and `tiled`, and carried its own copy of the dwindle arrangement, while `@kernlize/core` exported four `LayoutStrategy` values the shell never called. A developer could change the arrangement only by editing the store, and could not replace the rest (cascade, clamping, focus, stacking, minimising, the narrow-screen mode) at all. One thing in that store is not a matter of taste: what it tells the guard about each window's visibility and focus, which decides whether an applet's requests are held and how large its budget is.

**Decision.**

- `@kernlize/core` gains a `LayoutRegistry` (`createLayoutRegistry`, `createDefaultLayouts`) and a `WindowManager` interface with kernl's own implementation, `createWindowManager`. The manager holds no DOM: a shell feeds it events and draws from the state it publishes on `state$`. The shell's two hardcoded modes become the registry's four layouts, and the shell's copy of dwindle is deleted in favour of `createDwindleLayout`.
- The tiling strategies take a `margin` separate from `gap`, so the shell keeps 8 px between windows and none at the desktop edge, and they round rectangle edges rather than sizes, so neighbours never overlap or leave a hole.
- A strategy is told the front-most window is the focused one. Real focus drops to nothing whenever the person opens one of the shell's panels, and an arrangement that follows focus would reshuffle each time.
- The pieces are also exported from `@kernlize/core/wm`, a second entry that imports only `rxjs`. The shell loads the core on demand, so the preview (D-011) starts without it, and it needs its window manager before that; importing it from the main entry would pull the network stack into the first screen.
- The shell app decides its window management in one file, `apps/web/src/shell/windows.ts`: `createShellLayouts` and `createShellWindowManager`. `WindowStore` shrinks to which applet is in which window, and knows the manager only through the interface. The chosen layout is stored by id under `kernl:layout:v1`; `tiled`, which earlier builds stored, reads as `dwindle`.
- The interface carries one fixed obligation, written on the interface and in the how-to: what the manager tells the guard about a window must be true. Everything else is the implementation's choice.

**Consequences.** A layout of a developer's own is one `register` call, and a different window manager is one function's return value; the how-to builds a tabbed one in about a hundred lines and it runs in the shell with no other change. An embedding host can use the same manager outside the shell. kernl's own manager keeps the visibility semantics the store had: a window is visible when the page is and the window is neither minimised nor stopped. It does not detect a window wholly covered by another, so on a narrow desktop the windows behind the front one are still reported visible; that is recorded in the alpha status rather than changed here, because tightening it changes what the guard holds and deserves its own decision. `@kernlize/core`'s type declarations are emitted once per entry, so the window-management types exist in both; they are structurally identical.

**Reversal cost.** Low for the shell: `windows.ts` is the only file that names an implementation. Medium for the package: `@kernlize/core/wm` is a published entry point, and removing it is a breaking change.

## D-023 · The landing is one screen and two paths; the long-form pages live under /about/; motion is one WebGL stage driven by a timeline library

**Context.** The site's home page had grown to six sections: what an applet gets, the five opinions, the alpha's state, the price and the questions, on top of the hero. All of it is true and none of it tells a developer what to do next. Two readers arrive ready to act and had no route: one has an application and wants to run applets inside it, the other is starting a shell. The site was also a set of separate page loads, with a fade-in on scroll as its only motion.

**Decision.**

- `/` is three sections. A hero that fits the first screen at any size, with one sentence, the preview and a link down the page. Two adoption paths side by side, three steps each, a sample and the tutorial that carries on: "Embed kernl in a page" for an existing application, "Run the shell" for a new shell. Then the open-by-address form. The paths say plainly that both start from a copy of the source during the alpha.
- Everything the home page used to hold stays, unchanged, at `/about/`, and the five pages beneath it move to `/about/<page>/`. The prefix is the constant `ABOUT` in `apps/web/src/lib/site.ts`. The old addresses are Astro redirects, so links to them keep working; a redirect stub gets a one-line Markdown twin and is left out of `llms.txt`.
- The site's pages use Astro's `ClientRouter`, so a move between them replaces the page's contents without reloading the document. `/app/` does not take part: it has no router, so it is always a fresh load and its frame policy is in the HTML the server sent, as the security posture requires.
- Motion is one persistent `<canvas>` drawn with three.js and timed with GSAP. Behind the home page's hero it draws the guard as a rail and requests as marks that meet it: refused, held or passed. Between pages the same canvas comes to the front and a panel crosses the screen, covering the old page while the new one loads and uncovering it; the new page's content then rises into place, and later sections do the same as they scroll in (`ScrollTrigger`). The stage reads its colours from the theme tokens.
- Motion is an addition, never a condition. With reduced motion there is no canvas, no curtain and nothing starts hidden. Without WebGL the hero keeps a still rail drawn in CSS and navigation is plain. Without scripts every page is whole. If the motion script fails to arrive, a timer in the page head stops hiding anything after four seconds.

**Consequences.** `apps/web` gains two runtime dependencies, `three` and `gsap`; three.js loads in its own chunk after the page is interactive, and neither is loaded on `/app/`. GSAP ships under its own no-charge licence rather than MIT, which is acceptable for the site and would not be for a published package. Scripts on the site's pages run once per visit rather than once per page, so listeners that outlive a page sit on the document (the theme toggle, the open form), and the root element's theme attribute is put back after every swap. The header offers two links on the landing and the six long-form pages under `/about/`.

**Reversal cost.** Low. Removing `<ClientRouter />` and `<Stage />` from `Site.astro` returns the site to plain page loads with nothing else to change; moving the pages back is a rename and the redirect list.

## D-024 · Outside a secure context the shell fills in Web Crypto from audited pure-JS primitives

**Context.** kernl is meant to be reachable from overlay networks: an onion service, or a FIPS mesh address, served over plain HTTP because the network already authenticates and encrypts the path. A browser treats such a page as an insecure context and withholds `crypto.subtle` and `crypto.randomUUID`, keeping only `crypto.getRandomValues`. The shell's dependencies call both: the applet runtime and its applet-side prelude for request ids, applesauce for remote-signer transports, the MLS group stack for HPKE (X25519, HKDF, AES-GCM) and Ed25519 signatures, the download client for SHA-1 and SHA-256. Over such an address the shell stopped at the sign-in screen with `crypto.randomUUID is not a function`.

**Decision.**

- `@kernlize/core/crypto` exports `installCryptoFallback`. It adds `crypto.randomUUID`, built on `getRandomValues`, and a `crypto.subtle` from `createFallbackSubtle`, built on `@noble/hashes`, `@noble/ciphers` and `@noble/curves`. It never replaces an implementation the platform has, so over HTTPS it does nothing.
- The fallback covers only what the shell's dependencies call: SHA-1/256/384/512 digests; HMAC and Ed25519 sign and verify; AES-GCM (128-bit tag) and AES-CBC; X25519 and HKDF `deriveBits`; Ed25519 and X25519 keys in `raw`, `pkcs8` and `jwk`. Anything else rejects with `NotSupportedError`, as a browser does for an algorithm it lacks. Its output matches the platform's byte for byte, which the features check against Node's Web Crypto.
- `crypto-fallback.ts` is the first module `Shell.svelte` imports, so the fallback is in place before any other module evaluates. It is its own entry for the same reason `wm` is (D-022): the shell loads the core on demand.
- An applet frame is an opaque origin and inherits its parent's insecure context, so the mount plan puts a `randomUUID` fallback script after the insertion lock (D-014) and before any applet script. Applets get only `randomUUID`; an applet that needs `crypto.subtle` must bring its own.

**Consequences.** `@kernlize/core` gains three direct dependencies, all already in the tree through the MLS stack. Key material made by the fallback lives in JavaScript memory rather than behind the browser's non-extractable key boundary; `extractable: false` is honoured by `exportKey` but is not a hardware or process boundary. The fallback is not constant-time beyond what the noble libraries guarantee. Both are acceptable for an address the person chose to reach over an authenticated overlay, and neither applies over HTTPS, where the platform's implementation is used.

**Reversal cost.** Low. Deleting the import in `Shell.svelte` and the script in the mount plan returns the shell to the platform's Web Crypto alone.

## D-025 · An address opens if any relay the shell knows can answer; the live shell is tested in a browser against a network the test owns

**Context.** An applet that opened in every other shell failed in kernl's with "Could not open the applet." The sentence is the launcher's fallback for a failure that carries none of kernl's reason prefixes, so the shell could not say what went wrong, and neither could the person reporting it. Other applets opened in the same browser minutes later, and the address opened in clean Chromium and Firefox profiles against the published build with the reporter's own relay settings, so the cause was a moment in one session and was not recovered. Looking for it found a class of failure, not one bug. `fetchManifestEvent` handed the lookup to the relay library with its defaults and passed its errors through: every relay failing surfaced as `All relays failed`; a relay that accepts a connection and hangs up is left pending by applesauce-relay 7 whatever `reconnect` and `firstResponseTimeout` say, so a lookup that met only such relays ended thirty seconds later as `Timeout has occurred`; a relay hint that is not a URL threw `Invalid URL`; and the library's default of stopping three seconds after the first relay reports the end of its stored events let a quick relay with nothing to say cut off a slower catalogue, which reads as "no such applet". The lookup also asked only the relays the address named and the `apps` tier, so one catalogue relay having a bad minute was enough to fail an applet that general relays also held. Past the lookup, the launcher offered a switch for every domain an applet named, including ones the shell does not serve, and switching one on made **Run** fail with `invalid:domain`; and an applet granted `identity` under a read-only account was told nobody was signed in. None of this was visible to the tests: every resolve scenario scripted the pool, and every browser test ran the preview, which never touches the core, a relay or a blob server.

**Decision.**

- A lookup is decided by the relays that answer, in at most two rounds. The first asks the address's hints, filtered to `ws:`/`wss:` URLs, plus the `apps` tier. When it does not produce the manifest, the second asks the `super` tier. A manifest is an ordinary event that authors also publish to general relays; asking them only after the first round keeps a normal lookup on the relays the address chose.
- Each round carries kernl's own completion rule with three clocks, `MANIFEST_TIMING`: `settleMs` (3 s) after the first manifest, for a newer release elsewhere; `patienceMs` (8 s) after the first relay that answers with nothing, for a slower relay that has it; `timeoutMs` (10 s) for a round in which nothing answers.
- A round whose relays all refused the connection is asked once more after `retryDelayMs` (1 s). Public relays answer a websocket upgrade with 502 or 503 for a moment and accept the next one; on the day of the report three of the shell's default general relays were doing so from the reporter's network, which left a lookup resting on one relay, and applesauce-relay 7 fails a relay on its first refused connection whatever `reconnect` says. A round that ran out its clock is not asked again.
- Every way a lookup can fail has a reason. A relay answered and none had the manifest: `unavailable:manifest`. No relay answered in either round: `unavailable:network`. The launcher has a sentence for each, and when it does fall back to the generic sentence it writes the underlying error to the console as a warning, because that case is a defect to report, not a state to explain. The raw reason still never reaches the page (D-006).
- `decodePointer` finds an encoded address inside a link or a sentence, since that is how addresses are shared.
- A domain the shell does not offer is listed in the launcher, disabled and marked, and never passed to `grants.allowDomain`. `allowDomain` still refuses it with `invalid:domain` for any other caller.
- The `identity` service gets a `getPublicKey`-only view of a read-only account. `getSigner` stays null for it everywhere else, so writes are refused as before.
- Tests dial. `packages/core/features/live-lookup.feature` runs the real relay pool and the default blob fetcher against relays and a blob server on loopback ports, including relays that are down, silent, slow, stale or hang up. `tests/e2e/shell-live.spec.ts` runs the live shell in Chromium and in Firefox, since the engines fail sockets and fetches differently, against relays answered through `routeWebSocket` and blob servers through `route`; relay hosts it does not name hang up, so the suite never reaches the public network. `tests/e2e/shell-live-network.spec.ts` opens published applets over the public network and runs only with `KERNL_PUBLIC_NETWORK=1`: it is the check after a deploy, not a gate that fails a commit because somebody's relay was down.

**Consequences.** An address fails only when no relay in its hints, the `apps` tier or the `super` tier produces the manifest, and it always ends in a sentence that names what happened. The slowest outcome is two rounds of ten seconds, reached only when every relay accepts connections and says nothing; refused connections cost one extra second and a second attempt per round. A relay that answers with nothing costs at most eight seconds of waiting for the others in its round, where it used to cost three and a wrong answer. A lookup the address's relays cannot serve is now also seen by the general relays. Applets that list an unserved domain as optional open; ones that require it open with a warning that they may not work here. `ws` is a development dependency of `@kernlize/core`, for the loopback relays.

**Reversal cost.** Low. The clocks are one constant and one optional argument; removing the completion rule restores the library default, and the fallback is one entry in a list of rounds.

**Superseded in part by D-037.** applesauce-relay 7.1 redials a refused connection itself. kernl asks it for one redial after `retryDelayMs` instead of repeating the round.

## D-026 · The shell has a store, and applets hand work to each other through intents

**Context.** The launcher offered two hard-coded sample applets and a field for pasting an address, so finding an applet meant being handed its address. Applets advertise what they are for in their signed manifests: `t` tags for topics, `R`/`O` for the domains they need and can use, and `z`/`i` for the roles and requests they take (NAP-INTENT). kehto ships NAP-INTENT as `createIntentService`, `createCatalogIntentResolver` and `manifestToIntentCatalogEntry`, and a shell offers the `intent` domain by answering `ShellAdapter.intent.isAvailable()`. A user's preferred handlers can be published as kind 31129 ("Napplet Handler Preferences"), which an applet such as an intent-preferences manager can also write. kehto's ACL (0.20.3, also on `main`) maps `intent.deliver` to no recipient capability, so the runtime's recipient-checked `sendToEligibleNapplet` refuses every delivery; kehto's own reference host, Paja, posts the delivery on the target's bound port with `originRegistry.postToNapplet`.

**Decision.**

- **The launcher is a store.** `kernl.catalog.load()` (`loadCatalog`) reads root and named manifests from the `apps` and `super` tiers within an 8 s budget, keeps those whose signature verifies (`toCatalogEntry`), and lists the newest per catalogue id. `searchCatalog` matches every search word against title, topics, roles, description and publisher, forgiving a typo only within one word; `popularTopics` gives the store's topic bubbles. By default the store lists only applets whose required domains this shell offers, and says how many it hides. An entry's bytes are verified only when it is opened. Pasting an address into the search always works, and `?open=` still opens one.
- **There are no samples.** The preview's store lists the preview's own applets, shaped as store entries; a third, Profiles, takes `napplet:profile/open`, so the preview shows the whole intent flow offline.
- **Planning installs.** `kernl.plan` installs the verified applet (`kernl:installed:v1`), and `kernl.install` installs one without opening it, refusing a summary the shell did not verify (`invalid:unresolved`). The installed set is the catalogue NAP-INTENT resolves against, so a handler's contracts always come from a verified manifest. `AppletSummary.address` carries the manifest's shareable address so the shell can open a handler again.
- **kernl offers `intent`, routed by kehto's resolver.** `createIntentRouter` wraps `createCatalogIntentResolver` with the user's local default per archetype, their published preferences (one compatible preferred handler is used without asking; several are offered first in the chooser), the host's chooser, and recommendations matched only to installed handlers. When nothing installed can take a request, the user is asked once, with the store narrowed to applets that accept the convention; a handler installed that way is used for that request through a one-time explicit authorisation, so an applet never addresses a handler the user did not pick. Without a chooser an undecided request is refused as `invoke rejected`.
- **Delivery goes over the target's port, behind the receiving grant.** `createIntentDelivery` reuses a running handler (focused unless asked not to) or asks the host to open it, then retries until the target's live session holds `intent:read` and posts `intent.deliver` with `originRegistry.postToNapplet`, as Paja does. The sender is the verified catalogue id of the asking window, from kernl's own handles. A failure after acceptance is told to the user in plain words.
- **Receiving is a grant.** An applet that takes requests is offered the "opening other applets" switch, on at its first run, and an applet that requires it to ask others gets it on too.
- **Handler preferences are the user's.** kind 31129 events are read for the signed-in account from its `outbox` and `super` relays, verified and kept per archetype; public entries are read, private ones are carried over untouched. A local default always wins. Publishing a choice is off until the user turns on "Keep these choices with your account", because the archetype is public. An applet that writes kind 31129 meets the destructive consent prompt, which names the archetype and the applets added and removed.

**Consequences.** A store lists other people's titles and descriptions as they wrote them. Its icons load from the manifest's first server, a display accelerator and never identity. Delivery depends on `originRegistry.postToNapplet` until kehto maps `intent.deliver` to `intent:read`; the gap is to be raised upstream. The preferences' private entries are not decrypted, and kehto's `getDefaultHandler` takes only the archetype, so a convention-specific choice can only rank the chooser.

**Reversal cost.** Low. The store and router are additive; the delivery send is one function in `kernl-intents.ts`.

**Superseded in part by D-037.** `@kehto/acl` 0.20.6 maps `intent.deliver` to `intent:read`, so delivery goes through the runtime's `sendToEligibleNapplet` instead of the bound port.

**Superseded in part by D-070.** The preview's store lists the samples `@kernlize/applet-samples` signs at build time, read from relays that live in the page.

## D-027 · Messages are an applet; the user orders the providers, and the shell asks before a reply leaves another way

**Context.** The shell drew conversations itself, in a panel that read the messaging composite directly, while SOUL opinion 5 says every provider is exposed through the same Direct Messenger interface that applets use. The panel also asked the user to pick a provider for every new conversation and kept a single "default" beside an unordered list. NAP-DM (`napplet/naps` PR #74) puts the choice of transport in the runtime and says a runtime with several implementations MUST NOT weaken privacy silently, without policy or consent. Two things followed from keeping conversations per provider: someone who writes through one provider while the user's first choice is another gets an answer they may never see, and nothing told the user. An applet that speaks NAP-DM cannot be opened in the live shell without a published, signed manifest, and the shell's own messages must not depend on a catalogue relay answering.

**Decision.**

- **The shell draws no conversation.** `MessagesPanel` is gone. The Messages button opens an applet: the user's default for the `dm` role when one is installed, otherwise the one kernl ships.
- **kernl ships a Messages applet as a built-in.** `applets/messages` is scaffolded and built with the napplet toolchain into one file. A host lists such applets in `KernlOptions.builtins`; `kernl:<id>` decodes to a built-in pointer, and `resolve` loads the bytes through the host and refuses them unless they hash to the SHA-256 the host pinned (`invalid:artifact-hash`). No manifest is fetched and no signature is checked, because the host that pins the hash is the page the user already trusts with everything else: a published manifest could add nothing a compromised shell could not forge. The hash is written by the applet's own build beside the artifact. Everything after `resolve` is the ordinary path: the same sealed `srcdoc` frame, CSP, locks, guard, grants and intents.
- **A built-in starts with the grants its host names, once.** The first time the user meets the Messages applet, `dm`, `identity` and `notify` are switched on, where the old panel needed no grant at all. The record is then the user's: a withdrawn grant is never switched back on.
- **Providers are kept in the user's order, and the first one that is on is the default.** `MessagingRegistry.setOrder` replaces the per-conversation picker; `setDefault` survives as "move to the top". A message to someone new goes to the first enabled provider and falls to the next when that provider answers `unavailable:recipient-not-ready`. The order is the user's stated policy, which is what NAP-DM asks for before a weaker transport is used; the shell still ranks nothing (D-009).
- **A reply is checked against the correspondent's last provider.** Before a one-to-one message leaves, the composite finds the enabled provider that person last wrote through. When it differs from the planned one, the reply rule decides: `ask` (the default) puts the question to the host through `KernlHost.chooseReply`, `theirs` follows them, `mine` keeps the order. The answer can be kept for that person or made the rule, and Settings can forget kept answers. Dismissing the question sends nothing (`denied:cancelled`). The shell owns this because only the shell knows which provider a conversation belongs to; an applet sees opaque ids.
- **The applet shows one thread per person and lets the shell route.** It merges `direct` conversations with the same participants and answers the person, not a conversation id. The composite's ids stay provider-namespaced, so an applet that prefers one thread per provider still works, and the check applies to its sends too.
- **A wanted provider waits for an account.** A saved provider that is unavailable when it registers used to be dropped from the saved list; it now waits and starts when it can run. Someone who never chose gets `private` and `legacy` switched on. `ratchet` and `group` publish something about the account when they start (D-016, D-018), so they stay off until the user switches them on.
- **The preview runs the same bytes.** It has no runtime, so it binds the applet's port itself and routes each envelope to kehto's own `dm`, `identity`, `theme` and `notify` services over its in-memory state, offering the applet only those domains. Its guard looks at every envelope first (D-011).

**Consequences.** Messages work without the network and are as replaceable as any applet. The applet cannot say which provider carried a message; the question and Settings are where that is visible, and a shell-side indication on the conversation is roadmap work. The user is asked a question the old panel never asked, at most once per person if they keep the answer. Messages are read only after the user opens them: the count on the Messages button starts with the first open, so a signer is not asked to open mail nobody looked for. The strict guard drops what an applet sends past eight requests a second, so the applet paces every call itself. A request another applet hands over as `napplet:dm/open` opens Messages but not the conversation yet, because the applet's SDK version has no delivery hook. Applets are told the shell's colours when they open and are not told when the theme is switched. The built-in path is a second way bytes become an applet; it is confined to `resolveBuiltin` and to ids the host listed.

**Reversal cost.** Medium for the panel (it would be rewritten); low for each rule. The order and the reply rule sit behind `createMessagingRegistry` and `CompositeOptions.chooseReply`; a host that passes no `chooseReply` gets the order alone. Built-ins are one option and one pointer kind.

## D-028 · A publish succeeds when any server accepts it; the person sees how many did

**Context.** Everything the shell publishes goes to several relays at once, and applesauce-relay 7 answers `RelayPool.publish` with one `PublishResponse` per relay. Each caller read those answers its own way: some threw away the list, some treated any refusal as a failure. A relay that refuses an event is ordinary on a public network (it wants a login, a payment, a different kind, less traffic), so a publish where two of three relays accept is the network working, and reporting it as an error teaches the person to distrust a save that worked. Reporting it as a plain success hides that one copy is missing.

**Decision.**

- `summarizePublish(responses)` folds the answers into a `PublishOutcome`: `accepted` URLs, `refused` URLs each with the relay's own reason (or `refused` when it gave none), and `ok`, true when at least one relay accepted. A relay that answers twice counts once, and an acceptance wins, because the event is on that relay either way.
- `describeOutcome(outcome)` is the sentence for the person: "Saved to 2 of 3 servers", "Saved to all 3 servers", "No server accepted it", "There was no server to save it to". It never repeats a relay's reason, which is written for developers and often names the protocol (D-006).
- A publish that throws before any relay answers counts every relay as refusing, with the error's message as the reason, so a caller still gets an outcome instead of an exception.
- New code that publishes for the person returns a `PublishOutcome`; `AccountMailboxes.save` is the first.

**Consequences.** A save that reached one relay of five is a success, and the person is told it reached one. The refusals stay available, with reasons, for a Settings view or a log. Existing publishers (preferences, messaging, the outbox service) keep their current handling until they are moved over.

**Reversal cost.** Low. Two pure functions; `ok` can be redefined as a quorum in one place.

## D-029 · The account's inbox and outbox are its published list; a directory of monitored servers suggests and completes, never decides

**Context.** The `outbox` tier starts empty because kernl does not guess where the user publishes (`DEFAULT_RELAY_TIERS`), and the account's own NIP-65 list (kind 10002), which every other client reads, was only ever read for other people. An account with no list had no path to one. NIP-66 monitors publish what they measure about thousands of relays (kind 30166), which is what a person needs to choose servers, but NIP-66's risk section is explicit: clients must not require these events, a monitor may be wrong or malicious, and no single monitor should be trusted. Reading the seed data of a public monitor client showed about ten monitors, about 1.4 % of reports without a network tag, requirement tags on almost every report, and type (`T`) and kind (`k`) tags on almost none.

**Decision.**

- **The published list is the truth.** `createAccountMailboxes` streams kind 10002 for the active account from the lookup servers and keeps the subscription open, so a newer list from another client replaces it; the event store keeps the newest. The state is `loading` until a list arrives or every lookup server has finished (EOSE, CLOSED or a failure) without one; `missing` comes only then, or after a 15 s cap for a server that never answers. Nothing shorter cuts a lookup off.
- **Saving follows NIP-65.** The new list is built from the person's choices: one `r` tag per server, unmarked when it is both inbox and outbox, `read` or `write` otherwise, and every other tag and the content of the previous list kept. `created_at` is always later than the previous list's. It is published to the new outboxes, the old outboxes, the new inboxes and the lookup servers, since NIP-65 asks for the list to spread to indexers. A list no server accepted is not added to the store, so the shell never shows a list no server holds. A session that cannot sign is refused with `denied:read-only`; an entry that is not a `ws:`/`wss:` URL with `invalid:relay-url`.
- **The directory only ranks.** `createRelayDirectory` streams kind 30166 from three monitor relays (`DEFAULT_MONITOR_RELAYS`: relay.nostr.watch, relaypag.es and monitorlizard.nostr1.com, which nostr.watch's client reads; history.nostr.watch was dropped because its certificate does not match its name, so every browser refuses it) for the last two days and the `clearnet` network, which is all a browser can dial; a report naming another network is dropped, one naming none is kept if a relay sends it. Each monitor's newest report per relay counts; a listing has the number of distinct monitors, the newest sighting, mean round-trip times, the union of NIPs and types, and the requirement flags of the newest report. `search` completes what the person types; `suggest` leaves out relays that require a login or payment (and, for inbox and outbox, restricted writes), prefers indexers for lookup (NIP-65 support, an `Indexer` type, or accepted kinds 0 or 10002), and ranks by monitors, then the hour last seen, then connection time.
- **Zero reports is a supported state.** With too few listings, `suggest` tops up from a fallback: `relay.damus.io`, `nos.lol` and `relay.primal.net` for inbox and outbox, matching the `super` tier, and `purplepag.es`, `user.kindpag.es` and `indexer.coracle.social` for lookup. A fallback relay the directory knows to require payment is skipped. A missing list's suggestions come from the directory when one is given, else from the fallback, three of each, the middle of NIP-65's 2–4.
- A directory flag never stops a connection or removes a server the person chose. Counting distinct monitors rewards agreement but not trust: anyone can sign reports under many keys, so the count orders suggestions and nothing more.

**Consequences.** A new account gets a working inbox and outbox in one save, and an existing one sees and edits the list every other client uses. The directory costs one long-lived subscription and up to a few tens of thousands of small events while it runs; it is started by the host, not by default. A single hostile monitor can mark a relay as paid and drop it from suggestions, which the person can still type. A web-of-trust filter over monitors is not attempted. Read relays of the account's old inboxes are not sent the new list.

**Reversal cost.** Low. `createKernl` composes both (`kernl.mailboxes`, `kernl.directory`) and lets a found list's outboxes become the `outbox` tier; the ranking and the fallback lists are constants and one comparator.

## D-030 · Events are cached through one adapter contract; the web default is sqlite over OPFS, then IndexedDB, then memory; a corrupt database is wiped or rotated, never trusted

**Context.** The shell's `EventStore` lives in memory, so every visit starts by asking relays again for profiles, relay lists, follows and messages it saw a minute ago. applesauce leaves the cache to the application: `persistEventsToCache` writes new events in batches, `markFromCache` and `isFromCache` keep cached events from being written back, the loaders take a `cacheRequest`, and `IEventDatabase` / `IAsyncEventDatabase` describe a database, with applesauce-sqlite providing better-sqlite3, libsql and turso ones. In the browser the fastest durable store is sqlite-wasm over the origin-private file system. Its plain OPFS VFS needs cross-origin isolation, which the shell's applet frames and hosting do not have; the SAH pool VFS needs none but runs only in a dedicated worker and holds exclusive handles, so a second tab cannot open the same database. A database file can be damaged (a crash mid-write, a storage bug, a browser that evicted part of the origin), and a damaged sqlite file either refuses to open (`SQLITE_NOTADB`), fails at some later read (`SQLITE_CORRUPT`), or opens and lists problems in `PRAGMA quick_check`. Elsewhere kernl will want the same cache over postgres, MySQL, LMDB or nostrdb.

**Decision.**

- `@kernlize/core/cache` defines `EventCache` (`add`, `query`, `removeByFilters`, `clear`, `close`) and `EventCacheAdapter` (`name`, `open`). An adapter that cannot work in its context rejects `open` with `unavailable:<reason>`. `openEventCache(adapters)` opens the first that succeeds, reports the others through `onFallback`, and falls back to memory; it never rejects. The browser's order is `defaultWebCacheAdapters()`: `sqlite-opfs`, `indexeddb`, `memory`.
- One rules layer, `createEventCache(name, records)`, sits over every backend, so they cannot disagree: the newest replaceable (0, 3, 10000–19999) and addressable (30000–39999, per `d`) version wins, with the lower id on a tie; a kind 5 deletion removes its author's targets, by id and by address up to its own time, and keeps them out when they arrive again; ephemeral events are not stored; writes run one after another. A backend only stores rows and answers one filter at a time. Filters support `ids`, `authors`, `kinds`, `since`, `until`, `limit` and single-letter tags; `search` answers nothing.
- `fromEventDatabase(name, database, close?)` turns any applesauce event database into a cache, so a server or native host brings applesauce-sqlite's better-sqlite3 or libsql database, or a future postgres one, without kernl knowing about it. The memory backend is applesauce's own `EventMemory` through it.
- The IndexedDB backend is kernl's own, with no library: one object store keyed by id, indexes on kind, author and time, and a multi-entry index of `name:value` tags.
- The sqlite backend runs sqlite-wasm on the SAH pool VFS in a dedicated worker, loaded only there, with applesauce-sqlite's schema so the file stays readable by applesauce's own sqlite databases. The SQL sits behind a small driver (`exec`, `query`, `close`, plus `wipe` on the files), so it is tested in node against real sqlite-wasm in memory.
- A damaged database is never read. On open the cache runs `PRAGMA quick_check`; damage then, or `SQLITE_CORRUPT` / `SQLITE_NOTADB` met later, closes the file, removes it through the pool and opens it fresh. When the removal fails, or the fresh file is damaged too, the cache moves to the next filename (`/kernl-events-1.sqlite3`, …) and remembers it at `kernl:event-cache:v1`. When that is damaged as well it gives up: on open it rejects `unavailable:corrupt` so the next adapter is used; in use, every call is refused with `unavailable:corrupt`. Concurrent calls that meet damage share one recovery, and each is retried once. `onRecover` reports `wiped`, `rotated` or `disabled`.
- A Web Lock guards the database. A second tab does not wait for it: `open` rejects `unavailable:locked` and that tab uses IndexedDB.
- `attachEventCache(store, cache)` writes through `persistEventsToCache` and gives loaders a `cacheRequest` that marks what it returns as from the cache and resolves nothing when the cache fails. A cache is an accelerator, never identity: events read from it go through the store like any other.

**Consequences.** `@kernlize/core` gains `@sqlite.org/sqlite-wasm` (pinned, since its versions are pre-release-shaped) and `applesauce-sqlite`, whose helpers import only `applesauce-core`. The worker is its own build entry, emitted beside the chunk that starts it by URL, and the build fails if it is not. Recovery discards the damaged cache's contents, which relays can serve again; nothing in the cache is the only copy of anything. Two tabs cache in two places. IndexedDB queries narrow by one index and filter the rest in memory, so a broad filter over a large IndexedDB cache reads more than sqlite would. The cache module wires it into `createKernl`; the separate Outbox cache is described in D-069.

**Reversal cost.** Low. The cache is additive behind one contract; dropping an adapter from `defaultWebCacheAdapters` changes the order, and not attaching a cache returns the shell to memory only.

## D-031 · People are shown by the name they published; the store and profiles stream; servers are named by the role they play

**Context.** The shell showed people as abbreviated keys everywhere, because nothing in it loaded profiles (kind 0) for the UI, and the one loader that did asked only the two discovery relays. The store waited a fixed eight seconds, then threw away what had arrived if any relay group failed. Settings called the account's write relays "Your connections" and every list "Server address", which read as the people you follow and gave no way to tell a message server from a file server. A relay-list consent showed `(write)` markers.

**Decision.**

- **Always look for kind 0.** `createProfiles` asks the lookup relays (`discovery`, then `super`) for the profile and the relay list at once; when the list names write relays the profile was not found on, it asks there (NIP-65). A card never gives up on a timer, and a late profile replaces the short key. The session label follows the account's published name. Every person in the shell is drawn through one component that does this, and the `dm` domain names conversation participants the same way before an applet sees them, so applets get names without asking.
- **Stream, and bound only at the extremes.** The store emits its list as each relay answers, says "no applets match, more may still arrive" after `CATALOG_SETTLE_MS` (3 s) with nothing, and stops listening at `CATALOG_TIMEOUT_MS` (30 s). Cached manifests are listed first. A manifest its publisher deleted (kind 5) is left out. Every published applet is listed by default, as the public stores list them; one that needs a capability this shell does not offer says which, and "Only applets that work here" hides those when the person asks. (Reversed by [D-059](#d-059): those are hidden until asked for.)
- **Name servers by role.** Settings has "Inbox and outbox", the account's published list (D-029), with "Inbox: where people send things to you" and "Outbox: where your posts are kept, and where others look for them", and says that pictures and applet files live on separate file servers. The shell's own lists are "People lookup", "Applet catalogue" and "General". The consent for a relay list says "Change your inbox and outbox" and lists what each side gains and loses. The word for the protocol's server still never appears (D-006). [D-051](#d-051) reverses this bullet: the lists are named as relays and each relay is shown by its own host.

**Consequences.** Names appear wherever a key did, from cache at once and from the network as it answers. The store fills from the first relay. The `outbox` tier is no longer edited by hand; it follows the published list.

**Reversal cost.** Low. Each is one module behind an interface the preview also implements.

## D-032 · A link is right only if the production host serves it; the artifact carries clean URLs itself, and a gate checks every link

**Context.** D-019 moved the site from GitHub Pages to a bunny.net static site. GitHub Pages answers `/docs/decisions` with `decisions.html`; bunny.net serves a file, or a directory's `index.html` with or without the trailing slash, and nothing else; the `bunny sites` CLI offers no setting for it. VitePress builds with `cleanUrls`, so every docs page was written as `<page>.html` and linked as `/docs/<page>`. From the move on, every docs page except the section indexes answered 404 when opened directly, which included two of the six links in the landing footer and every sidebar link on a fresh load. Nothing noticed: `scripts/serve-pages.mjs` fell back to `<path>.html`, so the preview and every browser test that ran against it were more forgiving than production, VitePress's own dead-link check knows nothing about the host, and no test followed a link on the deployed site.

**Decision.**

- **One statement of the host's rules.** `scripts/pages-host.mjs` exports `servedFile(root, pathname)`: the file bunny.net serves for a path, or null for a 404. The preview server answers through it and no longer guesses an extension or redirects a directory to its trailing slash, so the preview cannot serve what production would not.
- **The artifact carries its own clean URLs.** `build-pages.mjs` writes each VitePress page a second time as `<page>/index.html`, with its Markdown twin as `<page>/index.md`, and fails if two pages would claim one address. `/docs/<page>` and `/docs/<page>.html` both answer, on any static host. `cleanUrls` stays on, so the addresses already written in copy, in `llms.txt` and in this log are the ones that work. TypeDoc output is left alone; its links carry `.html`.
- **A gate reads every link.** `pnpm check:links` (`scripts/check-links.mjs`) reads every HTML page, Markdown twin, `llms.txt` and sitemap in `.pages/`, resolves each internal link through `servedFile`, and checks that a `#fragment` names an `id` on the target page. It runs in CI on every pull request, in `pnpm check`, and in the publish workflow before the deploy.
- **The deployed site is asked too.** After a deploy, the publish workflow runs `pnpm check:links --live`, which requests every internal path from kernl.run and fails on anything but 200. `servedFile` is a model of the host; this is the check that the model still matches it.
- **An outbound link fails only when its target is gone.** CI passes `--external`. A 404, a 410 or a domain that no longer resolves fails the run. A rate limit, a bot wall, a server error or a timeout is printed as unverified and does not, because none of them says the link is wrong and a gate that fails for a third party's bad afternoon gets switched off.

**Consequences.** Each docs page exists twice in the artifact (37 pages today), with the same canonical address. The copy at `/docs/<page>/`, with the trailing slash, loads, but relative links inside it resolve one level too deep; nothing links to that form, and the gate scans the original so it does not report the copy. A pull request can be blocked by an outbound page that was removed since the last run; the fix is to update or drop the link. The live check runs after the deploy, so it reports a bad deploy rather than preventing one; the response is the rollback in D-019. If bunny.net later offers extension fallback or an Edge Script provides it, the copies become unnecessary but stay harmless.

**Reversal cost.** Low. Removing the copies is one call in `build-pages.mjs`; the gate and `servedFile` are independent of how clean URLs are provided, and a host with different rules changes only `pages-host.mjs`.

## D-033 · Applets upload through the shell to the account's own file servers, with Blossom's own client, and the person is asked before each file leaves

**Context.** Sixteen published applets require `upload` (NAP-UPLOAD), and the shell did not offer it. kehto ships the upload service and a reference HTTP uploader that sends a file to one server. Blossom, the file-server protocol most clients use, has a client SDK by its author that uploads to one server, mirrors to the others, checks first whether a server already holds the file, and handles the protocol's rejection and payment answers. BUD-03 gives every account a published list of its file servers (kind 10063).

**Decision.**

- **The wire is kehto's, the transfer is Blossom's.** `createUploadService` answers applets. Behind it, `createBlossomUploader` uses `blossom-client-sdk`'s `multiServerUpload`: the file goes to the first server and is mirrored to the rest. An upload is a success when any server stores it, and the result lists every copy (D-028). When none does it fails with `unavailable:not-accepted:0/<n>`.
- **The account decides where files go.** `kernl.files` follows the account's kind 10063 list and waits for the lookup to finish before falling back to `DEFAULT_FILE_SERVERS` (blossom.primal.net, nostr.download, blossom.band, which answered an upload preflight when chosen). An applet may not name a server. Settings shows the list and publishes changes to the account's outboxes and the lookup servers.
- **Every file is asked about.** Before anything is signed or sent, the person sees "Upload a file", marked `public`, with the file's name and type, its size, the servers it goes to, and "Anyone who has its address". The prompt appears once per file. One authorization (kind 24242) is then signed and covers every server. A read-only session is refused with `denied:read-only`, and an applet the shell cannot name is refused without asking.
- `ConsentSummary.severity` gains `public` for writes that put something where anyone can fetch it.

**Consequences.** Applets that need uploads now run, and their files land where the account's other clients look for them. A file the person allowed is public for good: Blossom has no private uploads, so the prompt says so.

**Reversal cost.** Low. The uploader is one module behind kehto's `Uploader` interface, so a host can pass its own.

## D-034 · Merging the Version Packages PR is the release; the registries say what is missing

**Context.** D-021 made `release.yml` the only publisher, started by a `v*` tag or by hand. Nothing had been published: the Version Packages PR merged twice and the tag never followed, because the step after the merge was a person remembering to run a workflow. Changesets' own action can publish from the versioning workflow, but it decides by the absence of pending changesets, which is true of most pushes to `main`, and it would put the publish credentials and the full validation into the workflow that opens pull requests. npm's trusted publishing cannot carry a package's first version, which no package had yet, and `setup-node` writes an authentication line into `.npmrc` whether or not the secret behind it exists, after which npm does not try OIDC.

**Decision.**

- **A release is whatever `main` carries that a registry does not have.** `release.yml` runs on every push to `main`. Its first job, `scripts/check-unpublished.mjs`, asks npm and JSR for each public package's versions; the rest of the workflow runs when a registry lacks one. Merging the Version Packages PR is what makes a version missing, so merging it is the release. A `v*` tag or a manual run publishes without asking. A registry that cannot be asked fails the job; an outage never reads as "nothing to publish".
- **The npm job chooses its credential.** It writes `.npmrc` itself: with the `NPM_TOKEN` secret, a token line, for a package's first version; without it, no token, and npm exchanges the job's OIDC token with the trusted publisher. The log says which it used.
- **A last job asks again.** After both publishers report success, the final check gives the registries time to list the new versions. It retries missing versions once a minute up to ten times, then fails the run if any are still missing. A registry error fails the check immediately. Both publishers skip versions that exist, so the next push to `main` finishes whatever a failed run left.

**Consequences.** Releasing needs no action beyond merging. Every push to `main` costs two registry lookups, and a push that follows a merge of the version PR costs the full validation again (CI ran it on the PR, but against the branch, not the merge). The first publish of each npm package needs the token secret set once and deleted once the trusted publishers exist; the how-to records the order. `check-unpublished` is also the local answer to "what would a release publish now".

**Reversal cost.** Low. The `push` trigger and the `pending` job are the change; the tag and manual paths remain.

## D-035 · Applets take social actions through the shell; changing who the person follows is shown to them first

**Context.** Twelve published applets require `common` (NAP-COMMON): read a profile or the person's follows, follow and unfollow, react, report. kehto ships the service. The host supplies the hooks.

**Decision.**

- **Reads are public data.** `getProfile` accepts a key or a shared profile address and answers from the profile service, which follows the author's own servers (D-031). `follows` reads the account's current follow list.
- **Writes are the person's.** Each write is signed by the account's signer through the shell's signing gate and published to the tier for its kind; it succeeds when any relay accepts it (D-028).
  - `follow` and `unfollow` replace the follow list (kind 3). The current list is loaded first, and every other entry, tag and the content are kept. Because the change replaces part of the public record, the person sees "Change who you follow" with who is added and removed before anything is signed.
  - `react` (kind 7) names the event and, when the shell has seen it, its author and kind, plus a custom emoji when given.
  - `report` (kind 1984, NIP-56) names its target and reason.
  - Reactions and reports are posts and are not asked about, like any other post.
- A read-only or signed-out session cannot write (`denied:read-only`). A key that is not one is `invalid:pubkey`.

**Consequences.** Social applets run in the shell without holding a key or a relay connection, and a follow-list change can never be made behind the person's back.

**Reversal cost.** Low. `createCommonActions` is one module of hooks; a host can pass its own.

## D-036 · Applet settings are drawn by the shell from the applet's schema, kept per applet, and offered only where a form exists

**Context.** Published applets require `config` (NAP-CONFIG): an applet registers a JSON Schema for its settings and reads the values; the shell is the only writer. kehto ships the service and validates both the schema and every value. NAP-CONFIG says a conformant host supplies the settings UI before it advertises the domain.

**Decision.**

- **The shell draws the form.** `KernlHost.presentSettings` is optional; `createKernl` registers `config` only when the host has it, so a host without a form never offers a domain it cannot honour. The web shell draws strings as text boxes (a list when the schema has `enum`), numbers within `minimum` and `maximum`, booleans as checkboxes, groups by `x-napplet-section`, orders by `x-napplet-order`, and leaves kinds it cannot draw (objects, lists) untouched.
- **Secrets are masked and never shown again.** An `x-napplet-secret` field is a password box that starts empty; left empty, the saved value is kept.
- **kehto has the last word.** The form gives plain words for what it can check (needed, a number, a whole number, in range), then `context.commit` validates, saves and sends the values to the applet; a refusal is shown, and nothing is saved.
- **Values belong to the applet, not the version.** `createAppletConfig` keys them by catalogue id in `kernl:applet-config:v1`, so an update keeps them. They stay on the device; they are not published.

**Consequences.** Applets that require `config` run. The preview runs the same kehto service and core store behind the Notes sample, so the form is exercised end to end without a network.

**Reversal cost.** Low. `createAppletConfig` is one module of hooks and the form is one component; a host can pass its own.

## D-037 · Upstream 2026-11: the legacy rate gate as a stopgap, and kehto's new service contracts met where they stand

**Context.** kehto/web#336 shipped in `@kehto/runtime` 0.29–0.30, `@kehto/shell` 0.33–0.35, `@kehto/services` 0.31–0.34 and `@kehto/firewall` 0.8–0.10, with `@napplet/core` 0.41 and `@napplet/nap` 0.40. The runtime no longer builds a firewall or exposes `firewallState`, and `firewallPersistence` is gone. The temporal engine moved to the optional `@kehto/rate-limit`; its old per-applet, per-class API is the explicit `@kehto/rate-limit/legacy` subpath, which a host without `permissions` passes as `legacyFirewall`. kehto marks that runtime gate as retained only through its next minor release. Every service gained a scoped approval path through `RuntimeAdapter.permissions`; without it, each warns once (`FW-*-LEGACY-001`) and runs its host-only path, which was checked in the services and runtime source, not assumed. Three services changed what they need from the host. `@kehto/acl` 0.20.6 maps `intent.deliver` to `intent:read`. applesauce-relay 7.1 redials a refused connection itself.

**Decision.**

- **The runtime firewall is kernl's to construct.** `createRuntimeFirewallHooks` calls the legacy `createFirewallState` over `kernl:firewall:v1` (the stored format is unchanged) and returns it as `legacyFirewall` with `onFirewallEvent`. kernl keeps that reference and configures it, as D-020 describes; it does not read it back from the runtime. `permissions` is not configured yet: that is the separate move below.
- **`@kernlize/guard` composes `@kehto/rate-limit/legacy`.** The engine it ran under `@kehto/firewall` moved there unchanged, so the guard's one kehto dependency is now `@kehto/rate-limit`, and `check:deps` allows that instead.
- **Signers are stable objects.** The identity and relay services compare the signer at reply time with the one a request started under, and drop the reply when it changed. `createAuthHooks` keeps one signer per account and window, and the identity view of a read-only account is kept for as long as that account is signed in. A different account is still a different object, so a reply that outlives an account switch is still dropped.
- **Relay publishes are planned by kind and sent only where planned.** The relay service plans destinations before it runs and publishes only through `publishToRelays`, but its publish plan cannot see the event. `createAppletRelayService` wraps it and plans a publish onto the tier for the event's kind (D-028's routing), keeping an applet's relay hint as kehto plans it; `publishToRelays` publishes to exactly those relays.
- **Intents go through the runtime's recipient gate.** `createIntentDelivery` sends with `sendToEligibleNapplet`, which delivers to a live, unblocked target holding `intent:read`. kernl no longer posts to the bound port (D-026's workaround). kehto's receiver drops a delivery with an empty sender; kernl's sender is always the asking window's verified catalogue id.
- **applesauce-relay redials, once.** 7.1 makes a refused connection retryable everywhere, with applesauce's default of three redials pausing one, two and three seconds; 7.0 failed it at once. A publish waits for every relay it was sent to, so one dead relay in a tier held a publish for about six seconds (a loopback scenario measured it past five). The shell's pool is built with `SHELL_RELAY_OPTIONS`: one redial after a second for publishes and requests. A manifest lookup passes `reconnect: { count: 1, delay: retryDelayMs }` on top, and kernl's own repeat of a refused round is gone (D-025). Subscriptions keep applesauce's default, so a live subscription comes back after a drop.
- **The resource service takes no `resolveIdentity`.** It was removed upstream; kernl still resolves the requester itself from the source window kehto passes to `fetch`.

**Next: `permissions`.** Moving to `permissions.rateLimiter` and `onRateLimit` replaces the legacy gate before kehto drops it. It brings the scoped approval authority with it, so it needs a permission principal per applet, an admission step, and a decision on how kehto's approvals meet kernl's consent and restrictive ACL (a ceiling under `permissions`). It is one change, recorded on its own.

**Consequences.** Each runtime logs `FW-RUNTIME-LEGACY-GATE-001` once, and each service its `FW-*-LEGACY-001` warning, until `permissions` is configured. A publish whose plan is empty is refused rather than sent nowhere. A refused relay is now dialled twice in total per round, by applesauce, rather than in two rounds by kernl.

**Reversal cost.** Low. The firewall calls stay in `runtime-rules.ts`; the relay planner and stable signers are one function each.

**Superseded in part by D-056.** The stopgap is over: kernl configures `permissions`, and the `FW-*-LEGACY-001` warnings no longer appear.

## D-038 · Narrowing a running applet's grant stops its window

**Context.** A window keeps the environment it was started with: `shell.init` is sent once, and kehto never sends it again. Taking a domain back changed the ACL at once, so kehto refused the next request that needed it, but the applet went on believing it held the domain. Blocking an applet left its window running under the ACL's denials until the user closed it. kehto's reference host stops a napplet whose grant is revoked and starts it again through admission.

**Decision.**

- When a grant record changes, every open window of that identity whose grant no longer covers a domain it was started with is stopped. So is every window of a blocked identity. `grantNarrowingReason` decides; `mount` subscribes to `grants.changes$` per window and unsubscribes when the window ends.
- A stop is a revocation, as a quarantine is: the frame is removed, kehto's binding is revoked with `bridge.revokeNapplet`, and the host hears `grant-narrowed` or `blocked`, which the shell words as "You took back something it was using. Open it again to run it with what it may use now." and "You blocked it."
- Granting more never stops a window. The applet sees the new domain the next time it opens.
- The window is not reopened for the user. Opening it again is their choice, and it means a new frame, a new handshake and a fresh guard state, as for every revocation.
- The preview applies the same rule to its own windows.

**Consequences.** Turning a switch off in the grants panel for a running applet closes it, with a notice that says why. A window can no longer run on an environment broader than its grant.

**Reversal cost.** Low. One subscription in `mount` and one function.

## D-039 · No relay accepting a connection is told apart from relays that stay silent

**Context.** A lookup in which no relay answered was always `unavailable:network`, worded "None of the servers that list applets could be reached." That covers two different situations. In one, no relay opened a connection at all. kehto's reference host, Paja, found that this is usually the person's side: they are offline, a network or content blocker stops secure sockets, or the browser has run out of WebSocket connections because many tabs hold them. In the other, relays took the connection and said nothing in time, which is the relays' side. The person needs to do different things in each case.

**Decision.**

- `fetchManifestEvent` watches each asked relay's `connected$` while a round runs, as Paja watches each relay's connection outcome. It throws `unavailable:unreachable` when no relay of any round opened a connection, after applesauce's one redial (D-037), and `unavailable:network` when some relay opened one but none answered. `unavailable:manifest` is unchanged, except that an empty answer from relays that never connected is not an answer: Firefox ends an offline request that way, which used to read as "no applet at that address".
- Why not the error alone: in a browser, relays the shell dialled before the lookup sit in applesauce's redial backoff and time out instead of failing, so a timeout says nothing about whether anything connected. Tested in Chromium and Firefox against routed relays that are down and relays that hold the connection silently.
- The launcher says "The shell could not connect to any server. You may be offline, your network may block them, or the browser may have too many connections open: closing other tabs can help." for the first, and "The servers that list applets did not answer in time. Try again in a moment." for the second. Neither names the protocol (D-006).

**Consequences.** A host that matched `unavailable:network` for every network failure must also match `unavailable:unreachable`. The `unavailable:` prefix still covers both.

**Reversal cost.** Low. One flag in the lookup and one sentence in the launcher.


## D-040 · JSR releases take kehto and napplet releases on the day they ship

**Context.** Deno refuses an npm version younger than 24 hours by default, to slow down a compromised third-party release. kernl's JSR workspace pins kehto and napplet from npm, and kernl's maintainer also maintains both. After an upstream release, `check:jsr` and the release's `validate` job failed for a day on code that was fine, and the Version Packages PR could not ship.

**Decision.** `scripts/prepare-jsr.mjs` writes `"minimumDependencyAge": { "exclude": ["npm:@kehto/*", "npm:@napplet/*"] }` into the generated `.jsr/deno.json`. Every other dependency keeps Deno's default age. The age is not set to `0`.

**Consequences.** An upstream chase can ship the same day. A compromised kehto or napplet release would reach kernl's JSR check without the delay; that risk sits with the same maintainer who publishes them. Adding another first-party scope means adding it to the list.

**Reversal cost.** Low. One line in the prepare script.

## D-041 · Remote tools are called under a key of the applet's window, never the account's

**Context.** Applets ask for `cvm`: calling tools on remote servers, with requests and answers sealed between the client and the server. kehto ships the service and a transport that takes a relay pool and a client key. Paja, kehto's reference host, offers it with a temporary key for each window. The shell did not offer it, so the grant was listed as "not available in this shell".

**Decision.**

- **A key per window.** `createWindowIdentities` makes an applesauce `PrivateKeySigner` for a window the first time it calls a tool. kehto's transport takes the key bytes, which are read from that signer; kernl stores them nowhere and overwrites them with zeros when the window closes, its grant changes, or the service is unregistered. The account signs nothing, so the server cannot tie a call to the person, and two applets cannot be tied to each other. Upstream gap: the transport takes raw key bytes rather than a signer.
- **A transport per window.** kehto's service forwards a server's pushed messages to every window with a session on that server. With one shared transport, one applet would receive what a server sent another. `createRemoteToolsService` gives every window its own service and transport.
- **The grant is the gate.** `cvm` maps to `cvm:call`, which the ACL checks on every message; an applet without the grant reaches no server. A call is not asked about one at a time: it does not sign as the person, change their public record, or publish anything anyone else can read.
- **Relays.** A server or search the applet names with relays is reached there, as the `relay` domain honours an applet's hint; otherwise `KernlOptions.remoteTools.relays`, else the `super` tier. A request succeeds when any relay accepts it (D-028).
- **Families** come from the host (`remoteTools.registry`) and, since D-043, from the person, pinned to verified schemas.
- **No payment.** kehto's transport does not pay, so nothing an applet asks can spend.

**Consequences.** Applets that call remote tools run. A relay the applet names learns the person's network address, as it already does under the `relay` grant. Refusing named relays would not stop that, since the `relay` grant allows it, and would leave servers on their own relays unreachable; the person's safety is kept by the grant, which they give, see and take back, so the developer's ability to reach such a server does not cost it. A tool server sees a new caller for every window, so it cannot keep a session across reloads unless the applet gives it something to recognise.

**Reversal cost.** Low. One service module and one key holder, both behind kehto's interfaces.

## D-042 · Direct connections: rooms of one applet, a key per window, and the person asked about every session

**Context.** Applets ask for `webrtc`: sessions with other people running the same applet, where the shell introduces the two sides through relays and their devices then talk directly. kehto ships the service, which owns the session wire and opens a session only through the runtime's approval step, kehto's permission authority, which kernl does not configure. Paja offers two signaling profiles. One signs with the account and lets a person be reached by their account key. The other, `soy-rtc/1`, uses a temporary key per window and a room address derived from the verified applet, and is what room applets meet each other through across hosts. Paja's controller is part of Paja, not a kehto package.

**Decision.**

- **One profile, `soy-rtc/1`, never the account.** `createDirectSignaling` speaks it wire for wire with Paja: kind-25050 signals signed by the window's own key (`createWindowIdentities`, shared with remote tools as Paja shares it), offers and answers encrypted to the one peer they are for, presence repeated every two seconds, and a room address that mixes the applet's publisher, kind and name, so different applets never meet. Signing as the account would tell every relay who meets whom and would reach the account's signer for every signal; kernl does neither. An applet reaches a person through a room, or a `direct` scope to a key it learnt in one.
- **The grant, then the person, every session.** `createDirectConnectionsService` gives kehto's service an approval step of kernl's own: the window's applet must hold the `webrtc` grant ("direct connections") and not be blocked, and then the person is asked, once per session. The prompt says who it reaches, that they learn the person's network address, that what passes between them is out of the shell's sight, which servers introduce them and which help, and that they know the person by a new name, not the account. `ConsentSummary.severity` gains `direct`. A no, a grant taken back while the person is being asked, or a closed window opens nothing and publishes nothing. Upstream gap: kehto's ACL has no capability for `webrtc`, so the step checks the grant itself; the move to kehto's permission authority supersedes this step.
- **Offered only where it can work.** The domain is offered when the page has `RTCPeerConnection` (or the host passes `directConnections.createPeer`). An applet's frame has none of its own (security posture rule 16); the connection is the shell's.
- **Relays and helpers are the host's, unless the person chooses (D-043).** `directConnections.relays`, else the `super` tier. `directConnections.iceServers` is empty by default, so only people who can reach each other's devices connect; a host that runs or trusts STUN or TURN servers names them, and the prompt lists them. An applet names neither.
- **Bounds, as Paja's:** four sessions a window, eight peers a session, reliable ordered JSON of at most 16 KiB a message. A session hears at most 32 signals a second, a peer at most 240 messages or 512 KiB a second, and a peer that never connects is let go after 45 seconds.
- **Differences from Paja.** No account-signed profile. A pinned version's rooms are its own: kernl keys rooms by the catalogue id, and a snapshot's does not name the applet it pins. The session result carries no `ordered` or `maxPayloadBytes`, which `@napplet/core` 0.41 did not define; 0.45 defines both as optional, and carrying them is a separate change.

**Consequences.** Room applets run. They meet the same rooms in Paja only when both shells introduce people through the same servers: kernl defaults to its general servers and Paja to what its operator configured, so by default they do not. The person decides each session knowing what the other side learns. Without ICE servers, people on different networks usually do not connect; that is the host's choice to change. What applets send each other is beyond the guard, which the prompt says; the grant and the per-session question are what bound it.

**Reversal cost.** Medium. The signaling module is self-contained behind kehto's hooks; the approval step is one function that the permission authority would replace.

## D-043 · The person chooses who introduces them, what helps their connections, and which tools they trust

**Context.** D-041 and D-042 left the relays, the connection helpers and the tool families to the host. On kernl.run that meant no families at all, so applets that ask for tools by family found none, and no helpers, so people on different networks rarely connected. Paja lets whoever runs it paste these settings and discover families from announcements. In kernl the person at the keyboard is the one who loosens a mitigation (SOUL #3), so these are theirs.

**Decision.**

- **Settings, on this device.** `createMultiplayerSettings(host.storage)`, kept at `kernl:multiplayer:v1` and exposed as `kernl.multiplayer`, holds the person's servers, connection helpers and trusted tool families. Each one comes before the host's: servers before `remoteTools.relays` / `directConnections.relays` before the `super` tier; helpers before `directConnections.iceServers`; and a family the person trusts takes the place of the host's with the same label and provider (`mergeFamilies`). Every value is validated on the way in and on the way out of storage; what fails is read as unset rather than trusted.
- **One list of servers** both introduces people and finds tool servers, as Paja's settings use one list.
- **Families are found, not typed.** `kernl.multiplayer.discover(input)` takes what someone shared: a reference to a server's or a tool list's announcement, a tool's fingerprint (its schema hash), or a website that publishes its provider at `/.well-known/napplet.json`, read without credentials and at most 1 MB. These are Paja's three routes. Only signed announcements are read, the newest inventory of each provider is the one used, every tool's hash is computed again with kehto's `computeCvmToolSchemaHash`, and an announcement whose stated hash differs is refused. Where the provider takes requests comes from its relay list. The person names the family and saves it; kehto checks the pins against the server's live inventory on every call.
- **Settings say what each choice exposes:** a server never carries what people send each other; a helper learns the person's network address, and one that carries the connection sees that they are talking. The direct-connection prompt names the helpers in use.
- **Words.** Settings call them "servers that introduce you", "connection helpers" and "tools you trust", and a schema hash a "fingerprint"; the protocol is not named (D-006).

**Consequences.** The person can make room applets work across networks and trust the tools they want, and the host can still ship defaults. Settings stay on the device; another device starts from the host's choices.

**Reversal cost.** Low. One settings store, one search, and one Settings section; the services read them through getters.

## D-044 · Trying the shell is the live shell with a throwaway identity

**Context.** "Try it" on the landing opened the offline preview (D-011), whose store lists three sample applets. The live shell's store lists every published applet, but only after signing in or creating a key behind a password. People trying kernl therefore never saw the store, which is most of what there is to see.

**Decision.**

- **The landing opens the live shell.** Its sign-in card offers "Just look around", which signs in with `createThrowawayIdentity()`: a fresh key held by its signer in memory.
- **Never written down.** `ThrowawayIdentity` refuses to serialise, so the account manager's persistence skips it; it is gone on reload, the shell forgets it on sign-out, and the rule that the only stored form of a local key is password-encrypted stands.
- **A real identity otherwise.** It signs, so the store, applets, grants and consent behave exactly as they will for a kept identity. What an applet publishes with it is public and belongs to nobody.
- **The offline preview stays** at `?preview=1`, as the fallback when the core cannot start and as what the browser tests drive.

**Consequences.** Trying kernl reaches the network, which the card says. Nothing done with a throwaway identity can be recovered.

**Reversal cost.** Low. One account type and one button.

## D-045 · A person is found from any form of their identity

**Context.** Read-only sign-in took only 64 hex characters, the Messages applet took hex or an `npub`, and messaging refused anything but hex. An `nprofile`, which is what most clients hand out when a person is shared, was refused everywhere, and the servers it names were never used.

**Decision.**

- **One reader.** `parsePerson` reads hex, `npub` and `nprofile`, with or without the `nostr:` scheme, in any case. Nothing else is a person: an `nsec`, a note or an applet address is refused even though a key can be derived from it.
- **The hint is used.** `createPeople(...).locate(input)` asks the servers an `nprofile` names for the person's profile, server list and message inboxes (kinds 0, 10002, 10050) and puts what they hold in the shell's event store, where every later lookup reads first. Once per person and set of servers. A hinted server that fails or is silent changes nothing; the wait has an outer bound only.
- **Everywhere a person is named.** `kernl.people` is used by read-only sign-in; `locateRecipients` reads every recipient an applet names on a send; the social actions read their targets the same way. The shipped Messages applet reads all three forms and hands the shell the form that names servers.

**Consequences.** A shared identity works wherever it is pasted. A server named in an `nprofile` learns that this device asked about that person, as any server asked for a profile does.

**Reversal cost.** Low. One module and three call sites.

## D-046 · An applet that reads messages is sealed

*Amended by [D-060](#d-060): the person may allow a required domain beside messages.*

**Context.** The grants panel listed every domain the shell offers for every applet, so the Messages applet, which asks only for messages, could be given the network, uploads or direct connections with one switch, and a third-party messaging applet could ask for them outright. An applet that can read private messages and also reach anything outside the shell can copy those messages out. The baseline itself included talking to other applets, which is a way out through an applet that does hold the network. No deferred NAP is involved: there is no security-class or direct-network domain in kernl, and none is added here.

**Decision.**

- **Messages exclude everything that can send.** While an applet holds `dm`, the only other domains in force are `shell`, `identity`, `theme`, `storage`, `config`, `notify`, `keys` and `intent` (`MESSAGE_COMPANION_DOMAINS`). It is an allowlist, so a domain kehto adds later is withheld until someone decides otherwise.
- **Receive, never hand on.** Of `intent`, a sealed applet keeps `intent:read`, so another applet can open a conversation in it, and loses `intent:write`.
- **Enforced where grants are, not in the interface.** `createGrants` writes `capabilitiesInForce` into kehto's ACL and the environment resolver offers `domainsInForce`; kehto refuses and drops the rest. The record keeps what the person chose and reports the difference as `withheld`. Order does not matter, and taking messages back restores the others.
- **A running window is stopped** when messages are granted to an applet that was started with a withheld domain, as when any grant it was using is taken back.
- **Not the person's to loosen.** SOUL lets the person loosen a mitigation; this one they cannot, because the messages are also their correspondents'. The launcher and the grants panel show a withheld row as off and say "off while it can read your messages".

**Consequences.** A messaging applet that also wants the network, such as one that fetches link previews or profiles itself, runs without them; the shell names people for it (D-031). The shipped Messages applet loses `inc`, which it never used. Sealing does not stop an applet from showing a message to the person in a way they then copy out, or from putting it in a notification.

**Reversal cost.** Low. One module consulted by the grants layer.

## D-047 · There are no accounts, only identities

**Context.** D-006 chose "account" as the public word for who is signed in. It is the wrong word: an account is something a service keeps for you and can take away. What a person signs in with is a key they hold, which no service issued.

**Decision.** Public copy says "identity", never "account": the site, the shell, the consent summaries the core writes, the guard's mitigation descriptions and the shipped Messages applet. Both vocabulary gates (`scripts/check-public-vocabulary.mjs` and `apps/web/src/shell/vocabulary.ts`) and the applet's guidance test now reject the word. Code keeps the names its libraries use (`AccountManager`, `kernl.accounts`), and developer docs keep "account" where they describe those APIs.

**Consequences.** A library error that says "account" is shown as the generic refusal, like one that names the protocol.

**Reversal cost.** Low. Copy and three patterns.

## D-048 · The store is a window

**Context.** The store opened as a modal sheet over the desktop. With a few hundred applets it was taller than the screen; the sheet's height was a percentage of a grid track with no definite size, so it grew past the desktop and was cut off, and the scrollbar the person saw moved nothing. A sheet also cannot sit beside the applet the person is choosing a companion for, and it ignores the layout the person picked.

**Decision.**

- **The store is a window like any other.** `WindowStore` keeps shell-drawn windows next to applet windows and hands both to the one `WindowManager`, which places, focuses, stacks, tiles and minimises them without knowing what is inside. The chrome is one component, `WindowFrame`, used for both. The store's body scrolls inside its window.
- **Nothing about applets changes.** A shell-drawn window has no frame and no handle, so the guard's visibility gate has nothing to hear about. Opening an applet from the store still closes the store, and Escape still closes it.
- **The remaining sheets** (grants, guard, settings, downloads) stay sheets for now; their sizing is fixed the same way, with one track the size of the desktop so a tall sheet scrolls inside itself.

**Consequences.** The store can be tiled next to applets, moved, resized and minimised to the bar. Browser tests find it as the "Applets window" region, not a dialog.

**Reversal cost.** Low. One store method and one snippet.

## D-049 · Settings are a window with sections

**Context.** Settings was one long modal sheet: inbox and outbox, file servers, meeting people, the lookup servers, messaging providers, downloads, bridges, appearance and About, in the order they had been written. Nothing was grouped, so finding a setting meant scrolling past all the others. Being modal, the sheet also hid the applet a setting was being changed for, and it was the last large surface that ignored the layout the person chose ([D-048](#d-048) had moved the store).

**Decision.**

- **Settings is the second shell-drawn window.** `Desktop.openSettings(section?)` calls `WindowStore.openPanel('settings', 'Settings')`, so the one `WindowManager` places, focuses, tiles, moves, minimises and closes it like the store and every applet window, and the bar lists it. Asking for it again brings it forward.
- **Five sections, one showing at a time**, named for where a person looks: General (appearance, About), Servers (inbox and outbox, file servers, the lookup servers), Messages (providers and their order, replies), Connections (meeting people and remote tools), Downloads (where links go, bridges). They are tabs with the usual semantics and keys: a list down the side of the window, and one row across the top when the window is narrow. "Narrow" is the window's own width, by a container query, because a window is resized and tiled independently of the page. The list and its key handling live in `settings/sections.ts`.
- **The section is remembered** under `kernl:settings:section:v1`, and another part of the shell can open Settings at a section by its id (the Downloads sheet does).
- **A section is drawn when first chosen and kept until the window closes**, so a list half edited in Servers survives a look at Messages, and the monitored-server lookup starts only when Servers is opened.
- **Escape closes the shell-drawn window the person is working in**, or else the one in front; a minimised one is left alone (`panelToClose` in `windows.ts`). The store follows the same rule.
- **The guard, grants and Downloads stay sheets.** They are short, and each is about something else on the desktop that it is right to pause over.

**Consequences.** No setting does anything different; each is in a section. Browser tests find Settings as the "Settings window" region and name the section they need, and the vocabulary walk visits every section, because a section that is not showing is not rendered text. The count of unread messages is taken again when Settings loses focus, not when a sheet closes.

**Reversal cost.** Low. The sections are components that do not know they are in a window; a sheet could hold the same tabs.

## D-050 · Applets work through the programs the person already runs

**Context.** Three NAP drafts let an applet ask the shell for transfers it could never make itself: NAP-TORRENT (napplet/naps#72), NAP-NZB (#136) and NAP-SOULSEEK (#135). Each says the runtime may be its own engine or may adapt a program the user configured, and names Transmission-style daemons, NZBGet, SABnzbd and slskd. D-017 put a browser-peer engine in the page for magnet links and left everything else to a hand-off, because a page cannot open the sockets those networks need. The programs people already run for this do open them, and each has an HTTP API a page can call. kehto's runtime dispatches a domain it does not build in to a service that lists its message types (`messageCapabilities`), but `@kehto/shell` 0.35 advertises a fixed list of domains, and the port an applet talks through is private to kehto's injected prelude, which builds a domain it does not know as an empty object.

**Decision.**

- **Five adapters, one contract each.** `@kernlize/bridges` gains `createTransmissionClient`, `createUtorrentClient` (`TorrentClient`), `createNzbgetClient`, `createSabnzbdClient` (`NzbClient`) and `createSlskdClient` (`SoulseekClient`). Each speaks only its program's own API, takes `fetch` as an option, and rejects with one of a fixed set of reasons. The package still has no dependencies. Nothing above an adapter sees a backend's method names, ids or paths.
- **Three services, one per draft.** `createTorrentService`, `createNzbService` and `createSoulseekService` in `@kernlize/core` speak each NAP's wire format and call an adapter. They are remote controls: kernl cannot read what the program wrote to its disk, so every operation that would hand an applet file bytes, or save or open a file, answers with the draft's own "unsupported" (or, for NAP-SOULSEEK's `read`, `denied`), and each domain's discovery call says so before an applet tries.
- **Handles are the shell's.** An applet never sees a backend's id, address or category name. Torrent jobs and NZB jobs belong to the applet that started them, by its catalogue id (publisher, kind and name, the same across versions), so another publisher's applet with the same name is another applet, and are found again after a reload; Soulseek handles belong to one window and end with it, as that draft requires. An applet sees and controls only what it started: what the person, or another applet, put in the same program is concealed.
- **The person is asked.** Before every torrent or NZB an applet adds, before a window's first search or download through the sharing daemon, and again before anything is deleted. The prompt says what peers or servers will see. A session-scoped torrent is paused, not removed, when its window closes; kernl never removes from the person's program something it was not asked to.
- **Settings are the person's, on this device.** `createDownloadClients` keeps each program's address and name at `kernl:download-programs:v1` and exposes them as `kernl.downloads`. Passwords and keys go to the secrets provider (D-052); they are never put in an address, a prompt, an error, the settings record or anything an applet receives.
- **An address is checked against how kernl itself was loaded.** A page loaded over `https` may call a plain `http` address only on the same device, so `checkClientEndpoint` refuses anything else as `invalid:mixed-content` before it is saved, rather than letting it fail later with no explanation. An address typed without a scheme has it worked out by asking the program, `https` first, and only at addresses the page may call; a program that answers but refuses the sign-in ends the search, so credentials are not offered to a second address. An unencrypted address on another machine is allowed with a warning that the password travels in the clear. What comes back out of storage is checked again.
- **The domains are offered only where an applet can call them.** kernl adds the three domains to the environment it sets at mount, which is what kehto's runtime reads to admit a domain, and passes kehto's prelude a binding table per domain (kehto/web#413). `supportsDomainBindings` asks the installed prelude whether it renders one; until a released `@kehto/shell` does, the domains are not offered, the services are not registered, and the store marks an applet that requires one as it marks any other it cannot run. `KernlOptions.downloads.offer` is for a host whose own prelude binds them. No second channel into the applet is built to get around the private port: that would be a copy of the one primitive kehto exists to own (D-001).
- **Sealed applets get none of the three.** They are not on the list of domains that may be held together with messages (D-046): a search term, a file name or an NZB is a way out.

**Consequences.** A browser applies its own rule on top of the scheme check: the program has to accept requests from the page's origin. SABnzbd, NZBGet and slskd send the headers that allow it; Transmission and uTorrent do not, so from a page they need a small reverse proxy that adds them, which the how-to shows. A host outside a browser has neither limit. The in-page engine and the hand-offs of D-017 are unchanged: they serve links the person opens, while these domains serve applets.

**Reversal cost.** Low for any one program: an adapter is one file behind a contract. Medium for a domain: the service and its stored handles.

## D-051 · In the shell a relay is called a relay, and shown by its own address

**Context.** [D-006](#d-006) kept the word "relay" out of everything a person reads, and [D-031](#d-031) named relays by the role they play. The shell therefore said "servers that introduce you", "People lookup" and "Applet catalogue", shortened `relay.damus.io` to `damus.io`, and replaced a host that contained a denied word with a nickname such as "Applet catalogue server 1". On 2026-11-20 the owner ruled that "servers that introduce you" is not technically accurate, "They are relays", and that a nickname in place of an address is "unintuitive, confusing and not user friendly". The same review found the Settings window carrying more help text than a settings window should.

**Decision.**

- **The shell says relay.** `relays?` leaves `DENIED_WORDS` in `apps/web/src/shell/vocabulary.ts`. Settings has "Inbox relays" and "Outbox relays" under "Inbox and outbox", "Lookup relays", "Applet relays" and "General relays" under "Relays the shell asks", and "Relays for meeting people". Status, error and consent text follows: "Saved to all 3 relays", "The shell could not connect to any relay.", "Inbox relays added", "Relays asked". File servers stay "file servers" and connection helpers stay "helpers", because they are not relays. The Servers tab keeps its name: it holds relays and file servers.
- **Every relay and file server is shown by its own host**, port included, with no label dropped and no nickname (`hostOf` in `servers.ts`; `relayName` in the core's consent summaries). `serverLabel` and the label-dropping `serverName` are gone.
- **The vocabulary check reads the shell's words, not the addresses it shows.** A host can contain a denied word (`relay.nostr.band`, `relay.napplet.soy`), so the browser check blanks addresses first with `withoutAddresses`. It is narrow: lower-case dot-joined labels ending in a top-level label, never a token whose last label is itself a denied word. The scenarios in `shell-words.feature` hold both sides.
- **The website is unchanged.** `scripts/check-public-vocabulary.mjs` still denies `relay` on the landing and `/about/` pages. The shell page's static HTML names no relay, since its copy is rendered by script, so the scan needed no exemption.
- **Settings copy is cut to what a settings window carries**: at most one short line under a heading, field labels of one to four words, conditions as placeholders. A privacy fact a person needs before acting stays, as one line beside its control.

This amends D-006 and D-031 for the shell only.

**Consequences.** A person who knows the network finds the word they expect, and one who does not sees an address they can search for. An address someone else chose can put a protocol word on screen; that is the address, not the shell's copy. `@kernlize/core` consent summaries and `describeOutcome` change wording, a patch release.

**Reversal cost.** Low. One pattern, one function and the labels.

## D-052 · Secrets are kept by a provider the host can replace

**Context.** The download programs of D-050 are the first services kernl signs in to with a password or a key. A page's own storage keeps such a thing as plain text that any script on the origin can read. Where kernl runs decides what better keeper exists: a browser extension, a service on the device, the platform's keychain in a native shell. None of them is kernl's to pick for every host, and identity keys already have their own rule: they live only in signers (SOUL opinion 1).

**Decision.**

- **One small contract.** `SecretsProvider` is `get(name)`, `set(name, value)`, `delete(name)` and a `description` of how it keeps things (`plain`, `protected` or `session`, with a short label). Names are the shell's own, such as `download:transmission:password`. A provider may reject with `unavailable:secrets` or `denied:secrets`; a caller reads both as "not available now", never as "there is none".
- **The host chooses.** `KernlOptions.secrets` takes any provider. The default, `createStorageSecrets(host.storage)`, keeps secrets in the host's storage as typed and says so (`keeps: 'plain'`); `createMemorySecrets()` keeps them for the session only. `kernl.secrets` is the description, so a settings screen can say truthfully where sign-ins are kept.
- **Settings never hold a secret.** A download program's record holds its address, its name and whether a password or key is kept. The secrets are read from the provider once, held in memory for the clients that sign in with them, and handed to nothing else: not to settings, not to the settings form, not to an applet. A secret left empty in the form means "the kept one", and only for the address it was kept for.
- **A provider that says no is not an empty provider.** If it will not keep a secret, nothing is saved. If it will not hand a kept one over, that program is `locked`: it serves no applet until the person signs in to it again, and the settings say so.
- **Identity keys are out of scope.** They stay inside applesauce signers.

**Consequences.** On kernl.run the default still keeps sign-ins readable to the origin, which the settings line states. A host with a keychain, an extension or a local service closes that by passing one object. Other secrets the shell holds as plain settings today, the connection helpers' credentials (D-043), should move behind the same provider.

**Reversal cost.** Low. One interface and one caller.

## D-053 · Connections are many, and kernl routes

**Context.** D-050 kept one connection per program, so a person with two Transmission daemons, or a Transmission and a uTorrent, could use only one of them at a time. NAP-NZB lets an applet choose among several downloaders. NAP-TORRENT and NAP-SOULSEEK have no way for an applet to name a backend, and should not: which machine a download runs on is the person's business.

**Decision.**

- **A connection is a record of its own.** It has a random id, a program, a label the person can change, an address and a sign-in. Any number may exist, several of one program among them. Secrets are kept under the connection's id (D-052) and go with it when it is removed.
- **kernl routes torrent and Soulseek work.** Each domain has a default connection, the first of its kind until the person picks another; removing the default makes the next one the default. A new torrent goes to the connection that already holds that torrent for kernl, else to the default. A search or browse goes to the default. A torrent job, and a Soulseek query with its files and transfers, remembers the connection it went to and is served by that connection from then on. The add prompt names the connection by its label.
- **NZB connections are each a downloader.** The applet chooses among them as NAP-NZB says, by the person's label and an opaque id.
- **An address change starts a new routing key.** NZB handles and Soulseek queries and transfers are keyed by it, so a handle issued at the old address can never reach a different server's job that happens to have the same id; it answers "not found" instead. A torrent job follows its connection across an address change and asks the new address for the same info hash: an info hash names the content, so it cannot meet a different torrent.
- **A connection that is gone leaves nothing stuck.** A job on a removed or locked connection reports the torrent as unavailable, and removing that job succeeds without touching any program.
- **Uploads will ask.** When NAP-UPLOAD reaches these programs, seeding through a torrent connection is the person's choice, asked in the prompt sequence when more than one connection could take it. Only the torrent domain has a way to seed; NAP-NZB and NAP-SOULSEEK define none.

**Consequences.** Two connections to the same daemon are two connections: kernl does not detect that they are one program. Routing is not load balancing; a default that cannot be reached is not replaced by another for new work.

**Reversal cost.** Low. Routing is one interface the services read.

## D-054 · Applets' keyboard shortcuts work, for every applet

**Context.** An applet that registers keyboard shortcuts worked in other shells and not in kernl, for four reasons that each hid the next.

1. `keys` was offered only behind a grant, and the store offers a switch only for a domain the manifest names. An applet that names none was never told the domain exists.
2. Nothing was registered behind the domain. Without a `keys` service kehto's runtime answers `keys.registerAction` with no `binding` and never sends `keys.bindings` or `keys.action`, and the frame only runs an action for a key it was told it holds.
3. An applet registers its whole keymap as it starts, a dozen envelopes at once, which is when the runtime's startup burst guard allows eight and answers none of the rest. kernl's own per-second rate dropped the same burst.
4. The frame forwards every key it has no binding for, repeats included. A key held for ten seconds is three hundred envelopes, which is the quarantine threshold: the applet would have been stopped for the person's own typing.

**Decision.**

- **Keyboard shortcuts are baseline.** `keys` joins `BASELINE_DOMAINS`. What an applet gets is narrow enough to need no grant: its actions run only in its own focused window, it learns nothing typed elsewhere, and the only things it can make the shell do are open the store and close an overlay, while it is the focused window and no dialog is open.
- **kehto's `createKeysService` is registered, behind kernl's own listener.** `createShortcutsService` wraps it and `createKernlServices` puts it at `keys`. An action's `defaultKey` is bound as asked, the answer names the binding, and the window is sent its complete `keys.bindings` after every change. There is no rebinding UI yet; the key the applet suggests is the key it gets, or none. kehto listens on a private target that kernl feeds from the page's `document`, passing on only a key the shell did not use itself: not one a handler already took, not one being composed, and not one aimed at a field, a button or a link. A key that ran an action has its default prevented.
- **An action runs in the focused window only.** kehto sends `keys.action` to every window that bound the key. kernl drops it for a window `pipeline.getVisibility` does not report as focused, the same focus the guard uses, so two windows of one applet do not both act.
- **The shell's chords are reserved.** `KernlOptions.shortcuts.reserved` goes to kehto as `reservedChords`; the web shell names `Alt+/`. kehto also refuses the keys a browser keeps (`Escape`, `Tab`, `Ctrl+W` and the like). A refused request is answered without a `binding` and without an error.
- **A forwarded key goes to the host, once, from the focused window.** `executeHotkeyFromForward` calls `KernlHost.onShortcut`. Before the guard counts anything, `createForwardedKeys` drops a forward from a window that is not focused, and the same key forwarded again within 600 ms, which is a held key repeating: the shell's shortcuts act on the press. Nothing is reported for them, because they are the person's typing and not something the applet tried. The web shell runs the two shortcuts it runs for its own key presses, Escape for the topmost overlay and `Alt+/` for the store, matched by character or by physical key because some layouts type another character with Alt held; while a dialog is open it ignores forwarded keys, since a dialog holds the keyboard and the person cannot have typed in an applet.
- **A keymap waits out the startup window.** `createKeymapHold` answers `defer` for a `keys.registerAction` or `keys.unregisterAction` that arrives in a window's first second (the profile's `burstGuard.windowMs`), keeps later ones behind the first so none overtakes another, and asks kehto to release them when the second is over, where they meet the ordinary rates. While a keymap is held, a visibility change does not release early: kehto hands on everything it holds for a window at once, and an early release would put the keymap back inside the startup window.
- **`keys.*` is `control` to the guard.** After the first second an applet may register a keymap again, when a game starts or a screen changes. As `generic` traffic the ninth envelope in a second was dropped; as `control` it is dispatched, counted towards quarantine and limited by the runtime's rate like the rest.

**Consequences.** Every applet can bind keys, including one the person granted nothing; a blocked applet still gets `shell` alone. An applet's registrations made as it starts are answered up to a second later. A registration is not held or counted by kernl's ingress guard, so a flood of them is stopped by kehto's limit on held envelopes (the window is revoked past 1024) and by the runtime's rate afterwards. Pressing the same key twice within 600 ms forwards it once. The offline preview does not serve `keys` and leaves it out of what it advertises. `media` remains offered with nothing behind it.

**Reversal cost.** Moderate. Removing `keys` from the baseline is one line but leaves applets that name no domain without shortcuts again; the service, the two filters and the host member come out independently.

## D-055 · An applet's Blossom resources are found on its own servers and verified

**Context.** Applets load assets through the `resource` domain as `blossom:` references. kernl had no bridge for the scheme, so every such request failed, and kehto's resource service reports any error that is not a `ResourceServiceError` as `network-error`, so the applet could not tell a missing scheme from a dead network. Published applets name the blob as `blossom:sha256:<hash>`, which is not BUD-10's `blossom:<hash>.<ext>`, and give no server: the blob sits on the servers their manifest names, and nowhere else. kehto's resource service does not pass the request's advisory `servers` to the host's resolver.

**Decision.**

- **A Blossom bridge, in `@kernlize/bridges`.** `createBlossomBridge` reads both forms. It asks the reference's `xs` hints, then the servers named for the requester, in order and each once, through a web bridge under the same SSRF policy, and returns the first blob whose SHA-256 matches. Other bytes, a 404, an unreachable or private server are passed over. The content type comes from the extension; the server's header is not trusted.
- **The applet's own servers are the fallback.** `createKernl` passes the running applet's manifest `server` tags as `serversFor`, matched by the verified identity the resource service names. No general servers are tried: a hash is not revealed to a server neither the applet nor its publisher named, and a blob that is not where its publisher put it is the publisher's to fix.
- **Bridge reasons become resource errors.** `resourceErrorFor` maps the registry's prefixed reasons to NAP-RESOURCE codes before kehto sees them.

**Consequences.** Applets whose assets sit beside their artifact load them. A reference to a blob on a server nobody named is `not-found`. The loose `blossom:sha256:` form is accepted though BUD-10 does not define it; it is recorded next to the parser. Payloads larger than about 2 MB still fail inside kehto's prelude, whose canonical-base64 pattern exhausts the stack (kehto/web#473), until kernl takes a kehto release with that fix. A host that passes its own `bridges` gets no Blossom bridge unless it registers one.

**Reversal cost.** Low. One bridge, one registry option and one error mapping.

## D-056 · kehto's firewall decides every request, under rules that ask only about links

**Context.** kehto's firewall became an approval authority (`@kehto/firewall` 0.9 to 0.10): scoped grants per applet and artifact, with a lifetime of once, a session, or kept. A host that sets `permissions` has every applet admitted before its code runs, and every request a service carries out put to the firewall, which prompts when nothing covers it. The temporal engine it used to be is `@kehto/rate-limit`, which a host installs itself. D-037 left kernl on the legacy rate gate, which kehto retains for one more minor release. A host that sets `permissions` with no rules asks the person about every domain at start and every destination afterwards.

**Decision.**

- **kernl configures `permissions`.** `createFirewallPermissions` is the host side: time, cancellation, the question, stored answers under `kernl:firewall-decisions:v1`, and the rules as `defaultDecision`. Every applet's session carries a verified principal, its catalogue id and artifact hash, from the manifest kernl verified.
- **The rules ask only about links.** `defaultFirewallRules` allows everything and asks about `link.open`. The grants layer already decided which domains an applet holds, and the ACL stays restrictive, which under `permissions` is a ceiling no answer exceeds; asking again for each domain would bury the one question no grant describes. A link leaves the shell, so it asks every time: the question offers only "open" and "don't open", and nothing is kept. NAP-LINK leaves prompting to shell policy.
- **The person can change the rules.** `kernl.firewall.setRule` sets allow, ask or deny for everything, a domain or one request, for every applet or one, kept under `kernl:firewall-rules:v1`. Rules follow an applet across versions; answers stay tied to the exact code. A damaged rules document falls back to the shipped rules, and damaged answers refuse every start until cleared.
- **Admission happens in `plan`.** `kernl.plan` opens the session, asks the firewall for every domain the grants leave the applet, and narrows the plan's environment to what was admitted, so no code runs with a domain the firewall refused. Required domains refuse the start when refused (`denied:firewall`); others are left out. `mount` checks the admission still stands (`denied:admission-expired`). At most 16 plans may wait unmounted.
- **Taking an answer back stops the window.** kehto ends the work an answer covered; kernl removes the frame, with reason `firewall`, as it does for a narrowed grant (D-038). Tightening a rule ends the work the old rule let start (D-085).
- **Rate limiting is `@kehto/rate-limit`, twice.** `@kernlize/guard`'s focus firewall is `createFocusRateLimiter` over `evaluateRateLimit`, one budget per operation class. `createRuntimeRateLimiter` hands the same budgets to the runtime as `permissions.rateLimiter`, and `onRateLimit` feeds the guard log. Questions have kehto's suggested budget, twelve a minute (`flood:prompts`). The legacy subpath, `legacyFirewall`, `onFirewallEvent` and `kernl:firewall:v1` are gone.
- **The services meet kehto's planning contracts.** Messages and social actions plan onto the shell's relay tiers as bare origins, since the applet never chooses them. The uploader plans the first file server. The planned outbox publish keeps the any-relay policy (D-028). A download's first origin is put to the firewall. The host's link opener is told a link was already approved, so the person is not asked twice.

**What changed for kernl's own layers.** Nothing in front of kehto moved: the ingress guard, the visibility gate and the rate limiter still judge every envelope in `filterNappletMessage`. The limiter no longer carries policies or content matchers; size caps were already the ingress guard's. The runtime has no startup burst: kernl's ingress guard counts every second, and the runtime's first second would start at plan time.

**Consequences.** A window kehto was handed without `kernl.plan` gets no answer at all, where it used to be served as the shell's own. A refused rate at the runtime reads `rate limit exceeded`, not `firewall:`; the Messages applet retries on either. A `dm` request over the runtime's budget reads `forbidden`, as a refusal does, because kehto's service does not tell the two apart; kernl's own limiter, in front, normally drops it first, which the applet retries. A firewall question times out after ten minutes, not kehto's one. A download is charged once at the runtime, though kehto names two operations for it. Gaps recorded next to the code: the bridge registry follows redirects under its own policy, so only a download's first origin reaches the firewall; the relay plan for messages names every tier, not the recipient's inboxes; mirrors of an upload are not in its plan. `@kernlize/guard` drops `createFocusFirewall`, `applyNappletRules` and `GuardConfig.firewall`; `@kernlize/core` drops the `runtime-rules` exports and adds `Kernl.firewall` and `KernlHost.presentApproval`. Both are minor releases on 0.x.

**Reversal cost.** Medium. The firewall sits behind `createFirewallPermissions`, `createAppletAdmissions` and `createFirewall`; removing `permissions` from the adapter would need the legacy gate back, which kehto is dropping.

## D-057 · A grant shows its contract beside its plain words

**Context.** Grants are named in plain words ("web fetches", "posting to your network") so a person can decide without knowing the protocol (D-006). Someone who does know it, such as an applet's author or a person checking what an applet really asks for, could not tell which NAP contract a row stood for: "network" is `relay`, "web fetches" is `resource`.

**Decision.**

- **Every grant row shows its contract.** In the store's review and the grants panel, the NAP domain is written in capitals after the plain words (`RESOURCE`, `OUTBOX`), in the monospace face, smaller and lower in contrast, so the words stay first. `contractName(domain)` makes it.
- **It is an identifier, not prose.** The plain-words rule is kept for everything a person reads as text. A contract tag carries `data-contract`, and the browser vocabulary check leaves out a tag only when its text is a bare capitalised identifier, the way an address is not read as prose, so a sentence cannot pass the check by being put in one.
- **It is part of the row's name.** A screen reader reads it after the words, as a sighted person sees it.

**Consequences.** `RELAY` appears in the grants UI although the word is otherwise kept out of the shell's copy on `main`. Any other place that lists grants by their words, such as the firewall's rows, should add the same tag.

**Reversal cost.** Low. One function, two template lines and one style.

## D-058 · The shell reports every message an applet sends and receives

**Context.** When an applet misbehaved, nothing showed what it had asked for or what it got back. The guard log lists only the guard's decisions, for every applet together. kehto's shell adapter has an observe-only hook for envelopes arriving on a port (`onNappletMessage`) and none for what it sends; its own devtools, Paja, hear replies by replacing `originRegistry.postToNapplet`.

**Decision.**

- **The core reports, the host keeps.** `kernl.traffic$` emits each message between this shell's applets and itself, both ways, on the window and on the port. The core keeps nothing.
- **Replies are heard the way Paja hears them.** `createAppletTraffic` wraps `originRegistry.postToNapplet`, the one function every reply goes through. The wrapper is shared by every shell on the page and put back when the last one stops listening. It goes when kehto has a hook for outgoing messages.
- **Window-level messages are reported before kehto sees them.** The one that gets an applet stopped (`window-message`) is then in the stream.
- **A failure is what the envelope says.** `appletMessageFailure`: a non-empty `error` string, or for a `*.error` type its `message`, `reason` or type. kehto's runtime answers a failed request with a `*.result` carrying `error`. The shell marks guard events as warnings, except a hidden window's held requests, which are normal.
- **Payloads stay in memory, and small.** The shell's log keeps 200 rows per window while the window is open, shows a payload only when its row is opened, and never writes one to storage. It keeps a trimmed copy: a fetched file arrives as one base64 string of all its bytes, so strings past 512 characters keep their start and length, bytes keep their count, lists and objects keep 50 entries, nesting stops at six levels, and one payload keeps at most 2000 values. A message's `type` and `error` are clipped too. The log is fed before the guard's size caps, so it must not grow with what an applet sends.

**Consequences.** Every reply kehto sends now passes through one more function on the page. A second kernl on the same page shares the wrapper; window ids are counted per kernl, so two kernls on one page would hear each other's messages for matching ids. A host runs one kernl per page. Only replies kehto delivered are reported, and a wrapper someone installs over kernl's is left in place when kernl stops. The offline preview reports its own port the same way with `describeAppletMessage`.

**Reversal cost.** Low. One module, one adapter hook and one wrapper.

## D-059 · The store hides applets this shell cannot fully run until asked

**Context.** D-031 listed every published applet by default and offered "Only applets that work here" to hide the ones needing a capability the shell does not offer. In practice that put applets a person could not use first in the way: of 164 listed on 2026-11-21, 21 were such applets.

**Decision.**

- **Hidden by default.** The store lists only applets whose required domains this shell offers. A switch beside the count, "Show incompatible (N)", lists the others, each still saying what it needs.
- **No explanation line.** The switch is a label and a count; it appears only when something is hidden.

**Consequences.** An applet that requires an unoffered domain is not found by browsing until the person asks. A pasted address still opens it, with the launcher's warning that it may not work here.

**Reversal cost.** Low. One default and one label.

## D-060 · Grants are grouped by what the applet asked for, and the person may allow an unsafe combination

**Context.** The launcher listed an applet's domains as one run of switches, all off on a first run, whether the applet required them or merely mentioned them. A required domain could be switched off, which left an applet that could not work, and an applet that required `dm` together with `upload` or `relay` hit D-046's seal: the second was withheld, with a paragraph of warning and no way to say "I understand". Every choice was written to the stored grants, with no way to run an applet once without leaving its grants behind.

**Decision.**

- **Required is on and fixed; optional is off and free.** A required domain this shell can offer is on and cannot be switched off; an optional one starts where the person left it (off on a first run). An applet that takes requests from others needs `intent`, so that row is required. What the shell vouches for a built-in applet stays granted. A required domain the shell cannot offer, and an optional one messages withhold, are shown off and fixed.
- **Groups, not headings.** Rows sit in one list under small captions: **Unsafe with messages** first when it has rows, then **Required**, **Optional** and, in a running window's grants panel, **Not requested**. A caption labels what follows; it does not break the list. Rows carry no caption of their own except where something needs saying ("always on", "not available in this shell", D-046's note).
- **An unsafe combination is the person's to allow.** The seal (D-046) stands. A domain an applet *requires* that the seal would withhold, because it also holds messages, is shown in the unsafe group, off. Allowing one keeps it in force beside messages for that applet: `Grants.allowDomain(identity, domain, { unsafe: true })`, stored as `unsafe` in the record, per identity and exact code. Only the person's own action sets it, never a manifest. It frees that one domain: `intent:write` stays withheld, other withheld domains stay withheld, taking the domain back takes the exception with it, and `{ unsafe: false }` drops the exception and keeps the grant. This changes D-046's "the person cannot switch a withheld domain on" for required domains only; optional ones stay withheld.
- **Remember grants.** A checkbox on the launcher's review, on by default, kept in the shell's storage at `kernl:remember-grants:v1` as the person leaves it. Off, the choices are made with `{ remember: false }`: an in-memory record ahead of the stored one, never written, not even through kehto's ACL persistence, which the grants layer skips for such a change. `Grants.forgetTemporary` drops it. kernl calls it when the last window of the applet ends, counting a window that is planned and not yet mounted (`AppletAdmissions.isWaiting`), so an applet starting again (**Reload**) keeps its grants across the gap between the old window closing and the new one mounting. After a restart `ensure` narrows the ACL to the stored record before anything runs.
- **The model is pure.** `grantGroups`, `startingChoices` and `grantsToApply` in `apps/web/src/shell/domains.ts` decide every row and every call; the components only draw them.

**Consequences.** A required domain can no longer be taken back from a running window; blocking the applet is the way to stop it. An applet whose person once switched a required domain off gets it on again at the next Run. A running window's grants panel keeps the unsafe group so an override can be withdrawn, which stops the window. An applet planned and never mounted keeps a grant for now alive until its admission is given up (at most 16 plans wait). The seal itself, the allowlist and `intent:write` are unchanged.

**Reversal cost.** Medium. The grouping is one module; the override is one list in the record and one parameter on three functions in `message-isolation.ts`.


## D-061 · kernl is a kernel a host cannot weaken, and its other opinions are modules

**Context.** kernl's opinions left too little room for another application to build on it. `createKernl` builds every subsystem on every call, and `KernlOptions` lets a host substitute a few parts but omit none. Taste ("magnet links download in the shell") and safety ("the ACL is restrictive") are wired in the same place, so a host cannot tell which it may change. kehto is composable: a host keeps its own UX and gets protocol handling. kernl should be too, without dropping its opinions or letting a host weaken what protects the person.

**Decision.** kernl is a fixed kernel plus opinion modules. Everything kernl does sits at one of three levels.

- **Floor.** In the kernel, never optional, and no host option or module weakens it:
  - applets load through `srcdoc` with `sandbox="allow-scripts"` and the guard's CSP, never in a nested frame (D-014);
  - the mount order: register, set environment, observe frame, assign `srcdoc`, and the frame removed on every revocation;
  - artifact-hash identity: grants stay with the exact code, and changed bytes start with none;
  - the restrictive ACL: an applet holds only what the grants layer wrote (D-020);
  - keys only inside applesauce signers;
  - consent before a write that replaces or erases the person's record, for an applet's publish and for any module that publishes (`gateOutboxPublish`);
  - the guard pipeline in front of kehto's bridge;
  - kehto's firewall admitting every applet in `plan`, before its code runs (D-056), and a window the shell did not plan never served;
  - the seal on applets that read messages, an allowlist a module cannot extend (D-046, D-060);
  - secrets kept out of logs, guard events, traffic and consent summaries;
  - one `EventStore`, one `RelayPool`, one `AccountManager`.
- **Default.** A module in kernl's preset, which a host loads, omits or replaces. An applet is offered only the domains a loaded module answers.
- **Tunable.** An option of a module or of the kernel, within limits its owner sets. A tunable never moves a floor guarantee.

Each of `packages/core/src` is assigned a level. NAP domains are the registry keys each part answers today.

| Part | Level | Domains | Tunable within it |
|---|---|---|---|
| `applesauce/`, `persistence/`, `crypto/` | floor | `identity` | |
| `applets/` mount, plan, resolve, pointer, traffic | floor | `shell`, `storage`, `inc` (answered by kehto's runtime) | |
| `consent/` | floor | | |
| `grants/` | floor | | |
| `guard/` | floor | | the starting profile, limits only (SOUL §3) |
| `firewall/` | floor | | the shipped rules (D-056) |
| `secrets/` | floor | | the secrets provider (D-052) |
| the relay, outbox, notify and link services in `kernl-services.ts` | floor | `relay`, `outbox`, `notify`, `link` | |
| `relays/tiers.ts`, `relays/publish-outcome.ts` | floor | | the relay tiers |
| `applets/builtin.ts` | floor | | the host's list of built-in applets, whose grants the host vouches for (D-060) |
| `social/` | default | `common` | |
| theme (in `kernl-services.ts`) | default | `theme` | the colours |
| `relays/directory.ts`, `relays/mailboxes.ts` | default | | |
| `cache/` | default | | |
| `profiles/`, `people/` | default | | |
| `files/` | default | `upload` | the file servers |
| `applets/applet-config.ts` | default | `config` | |
| `catalog/` (the store) | default | | |
| `keys/` | default | `keys` | the shortcuts |
| `intents/`, `kernl-intents.ts` | default | `intent` | the retry policy |
| `bridges/` and `resource` | default | `resource` | |
| `media/` | default | `media` | the person's media settings (D-063) |
| `downloads/`, `kernl-downloads.ts` | default | `torrent`, `nzb`, `soulseek` | the download programs (D-050, D-053) |
| `multiplayer/` | default | `cvm`, `webrtc` | the ICE servers and relays |
| `messaging/` | default | `dm` | the providers |
| `wm/` | default | | |
| `kernl.ts`, `kernl-adapter.ts`, `kernl-firewall.ts`, `kernl-lifecycle.ts`, `kernl-network.ts`, `kernl-services.ts` | composition | | |

The composition files become the kernel's composition and the preset; they hold no opinion of their own.

**Four questions, settled by the owner on 2026-11-23 as recommended.**

1. **The guard's profile** is a tunable starting profile only, as SOUL §3 says. The guard itself is floor; no module removes it or moves a message past it.
2. **A module may add a NAP domain only if it is on the napplet track** (`napplet/naps`, read with `nap_list`). A module never invents protocol surface; a domain off the track is a spec gap raised upstream.
3. **The store is a module, not floor**, so a kiosk host can pin applets by hash and ship no store. The store's compatibility filter reads the offered domains (D-059), so omitting a module changes what the store lists; that is intended.
4. **The baseline** (`BASELINE_DOMAINS`: `shell`, `inc`, `theme`, `storage`, `keys`) stays a kernel list, and an applet is given a baseline domain only when the shell offers it. `theme` and `keys` are then answered by modules a host may omit, and omitting one takes it out of the baseline rather than leaving a granted domain nobody answers.

**Consequences.** Every floor guarantee has a feature, `packages/core/features/floor-*.feature`, written "whatever modules are loaded". They pass against today's `createKernl` and are the regression suite for every later phase: each must pass against every module set the tests compose. Modules are fixed when the shell is composed, because a module's domains must be known when `plan` admits an applet (D-056). An applet calling a domain whose module is absent learns so from its environment at mount, as it does today for `config` and the download domains (D-020). The seal's allowlist stays in the kernel, so a domain a module adds is withheld from an applet that reads messages unless it is added there. Nothing published changes with this entry; the module host, typed asks, the UI model, the package split and the preset follow in kernlize/web#70 to #76.

**Reversal cost.** Low now: one entry, two SOUL passages and eleven features. It rises with each phase that moves code behind the module host.

**Superseded in part by D-086.** The guard pipeline and the guard's profile left the floor: the person sets the limits, off included, and a host may offer its own profiles or build without a guard. When a shell has a guard, no module removes it or moves a message past it. Question 1 is answered that way.

## D-062 · Modules are composed once, through a context that holds no signer

**Context.** D-061 made every opinion outside the kernel a module. #70 asks for the contract, a module host in `createKernl`, and the first two modules, theme and social, with nothing a current caller uses changing. kehto offers `theme` natively, whether or not a service answers it. The social actions signed with the account's signer directly, after the consent gate. Profiles and people, which the social actions need, are not modules yet.

**Decision.**

- **The contract is `KernlModule`.** An id, optional `requires`, and `setup(context)` returning `services`, `extensions`, `api` and `dispose`. It generalises the download programs' composition (`services` merged into the registry, `extensions` handed to planning and to the offered domains); a module's `extensions` meet the same `supportsDomainBindings` gate.
- **Checked before anything is built.** A repeated id, an id the kernel uses (`profiles`, `people`), an unmet requirement and one listed after the module that needs it refuse the shell before a pool or store exists: `invalid:module-duplicate:<id>`, `invalid:module-reserved:<id>`, `invalid:module-missing:<id>`, `invalid:module-order:<id>`. Modules are set up in list order, so a requirement comes first.
- **A module cannot answer a kernel domain.** `KERNEL_DOMAINS` lists what the kernel answers whatever is loaded: kehto's own `shell`, `storage` and `inc`, which never appear in the service registry, the floor services, and the domains kernl answers itself until they become modules. A module answering one is refused while it is set up (`invalid:module-domain:<domain>`). A refusal at setup closes the modules already set up and what the shell had opened, its own pool included. An api id that clashes with a member of the shell is refused once the shell exists (`invalid:module-reserved:<id>`), and the shell is destroyed first.
- **The context holds no signer.** #70 lists the account manager among what a module is handed. It is not: `accounts.active.signer` is a raw signer. A module gets `identity` (the active pubkey, its changes, whether it can sign) and `sign(windowId, template)`, which refuses `denied:read-only` before asking anyone and otherwise passes the shell's consent gate. `createCommonActions` takes either form, so its existing callers are unchanged.
- **Profiles and people are kernel parts for now.** `use('profiles')` and `use('people')` return the shell's own, typed as `Kernl['profiles']` and `Kernl['people']`, and a module may `require` them. When they become modules they keep the ids, so a module that uses them does not change. The replaceable loader stays in the kernel, behind `loadReplaceable`, because the consent gate's before lookup needs it whatever modules are loaded.
- **A native domain no module answers is withheld.** `MODULE_NATIVE_DOMAINS` lists the domains kehto offers natively that kernl answers through a module: `theme`. One the module set leaves unanswered goes to kehto as `capabilities.disabledDomains` and to the grants layer as `unanswered`, which leaves it out of the baseline (D-061, question 4).
- **Dispose is synchronous and forgiving.** `destroy()` stays synchronous. Modules close last loaded first; one that throws or rejects does not keep the others open.
- **The type follows the list.** `createKernl({ host })` returns exactly `Kernl`; with `modules: M` it returns `Kernl & ModuleApis<M>`. A module whose id is only known as `string` adds nothing to the type. Core's `type-check` now also checks `src/**/*.test.ts`, where the type assertions live.
- **The host's theme goes to the module.** `KernlOptions.theme` is read only when `modules` is left out; a host that names its modules passes the theme to `themeModule`.

**Consequences.** `KernlOptions.modules` and the module exports are new; nothing is removed. A shell without the theme module answers no `theme.get`, and an applet that requires `theme` plans with it missing, which the store reads as incompatible (D-059). `KernlServiceDeps.theme` accepts `null`, meaning the theme is a module's. Every floor feature from D-061 now runs twice, with kernl's modules and with none.

**Reversal cost.** Low. The host is two files under `modules/`; removing it means registering theme and common in `createKernlServices` again.

## D-063 · The shell plays media for applets under six settings the person chooses

**Context.** An applet's frame cannot fetch or play media (`media-src 'none'`). NAP-MEDIA lets it ask the shell to play a source, or tell the shell about media it plays itself, and leaves the shell to decide audio policy. kehto's `createMediaService` keeps the sessions, plays a source through `createBrowserMediaPlayback` and mirrors one session to the browser's media controls, but it never stops one session for another, and every command it sends is stamped `reason: "user"`.

**Decision.**

- **The policy is kernl's.** `createKernlMedia` wraps kehto's service. It hands kehto a playback backend over the `resource` service, so a source is fetched by the same bridges, address policy and firewall as any fetch, as the applet and under its grants: an applet that names a source needs `resource` as well as `media`, and keeps each playback it opened, found again by its element. A pause or resume the shell decides goes to that playback, or to the applet for its own media, with `focus-lost` or `focus-gained`; it is never reported as the person's.
- **Six settings, kept at `kernl:media:v1`.** Playing at once: one (default) or several. When another starts: pause the earlier (default) or end it with `preempted`. Videos: in a window of their own (default) or in the player. Hidden windows: keep playing (default) or pause until shown. Starting on its own: allowed (default) or wait for play. When its applet closes: keep playing (default), pause, or stop. Each applies to what is playing when it changes.
- **The newest started session is current.** A session becomes current when it starts playing, by itself or because the person pressed Play; under one at a time, that is when the others give up the output. When it ends, the one started before it is current again, without playing.
- **Takeover pauses by default.** A paused earlier session can be taken back from the player; ending it is the person's choice. NAP-MEDIA reserves `preempted` for an output given away for good, so a paused session is reported as a temporary loss of focus.
- **An applet's own media obeys or ends.** It is asked to pause when another takes over or its window is hidden. If it did not say it can pause, it is ended with `policy`, as NAP-MEDIA requires.
- **One player, at the bottom of the desktop.** One at a time shows the current session in full and lists the rest under "N more". Several at once gives every session its own row. A video in its own window is a shell-drawn window, placed by the layout; closing it ends the session.
- **Full screen is the shell's.** A video in its window or docked in the player has **Full screen**, which fills the screen with the shell's own box around it, controls included. NAP-MEDIA gives an applet no way to ask, and the frame is never what fills the screen.
- **Media is a default part, answered by the kernel for now.** Under D-061 it is a default, not floor. Until it moves behind the module host it is in `KERNEL_DOMAINS` with the other domains kernl answers itself, so no module can answer `media` in its place (D-062).
- **An applet cannot start around the settings.** Its own `play` on a session the shell plays is dropped under **Wait for play** unless its window is the focused one, and under **Pause until shown** while its window is hidden. Other commands always pass.
- **A hidden window's sessions stay reachable.** The guard holds a hidden window's messages until it is shown (D-020). `media.state`, `media.capabilities`, `media.command`, `media.session.update` and `media.session.destroy` are classed `control`, so a minimised applet's player is still seen and stopped; `media.session.create` is not, because it makes the shell fetch.
- **What the shell plays can outlive its applet.** When its applet closes keeps it playing (default), keeps it paused, or stops it. NAP-MEDIA allows shell-promoted persistent playback if the session is detached before the endpoint goes and the person can stop it. kehto retires a closed window's sessions and destroys their playback, so kernl hands kehto a wrapper whose `destroy` spares a playback it adopted a moment before; the kept session gets the id `<window>/<session>`, which no applet can name, is listed as `detached`, and still takes part in one at a time. Media an applet plays in its own frame cannot outlive it.

**Consequences.** A source must be one the `resource` service can fetch. The source is fetched whole before it plays, through the HTTP bridge's 10 MB cap and kehto's 20 second read, so a longer video is refused; playing while fetching needs a streaming backend upstream. Live streams and Nostr references are not supported. Escape does not close a video's window. An applet whose window is hidden cannot start a new session until it is shown. kehto's backend reports a later `paused` or progress state without the reason, so an applet should act on the transition that carries it. The browser's media keys follow kehto's choice of session, the one that last started playing, which can differ from the player's current session after one ends.

**Reversal cost.** Low. The policy is three modules in core (`kernl-media`, `steering`, `kept`), the settings one record, and the player three components.

## D-064 · A theme change is published by the theme module, and the shell follows the page

**Context.** NAP-THEME has two directions: an applet asks `theme.get` when it opens, and the shell pushes `theme.changed` whenever the palette changes. kernl answered the first and never sent the second. `createKernlServices` built kehto's theme service and kept only its handler, so the bundle's `publishTheme` was dropped; the hosted shell read the page's tokens once at `onMount` and passed that one palette into `createKernl`, so switching the header's colour scheme repainted the page and left every open applet on the colours it was opened with. `docs/roadmap.md` and `docs/alpha-status.md` both recorded the gap.

**Decision.**

- **The publish belongs to the theme module.** `themeModule` keeps kehto's service bundle and exposes `kernl.theme.publish(theme)`. The domain is a module (D-062), so the one thing that may answer `theme` is also the one thing that may announce a change to it; the kernel gains no new member.
- **One publish does both.** The module calls the service's own `publishTheme`, so the theme a later `theme.get` is answered with and the one that was pushed are the same value, and the broadcast is kehto's: an applet hears it only if its frozen environment offers `theme` and it holds `theme:read`, which the baseline gives every applet.
- **The hosted shell follows the page.** `apps/web` names `kernlModules({ theme, eventCache })` itself instead of leaving the default list: the default list loads the same module, but only a shell that names its modules has `kernl.theme` in its type (D-062), and a shell that names them hands the event cache to them too, because `createKernl` then reads neither option. `followShellTheme` reads `--bg-raised`, `--ink` and `--accent` again when the `data-theme` attribute changes or the system's colour-scheme preference flips, and publishes only when the three colours say something different from the palette applets were last given, starting with the one the shell was started with, so a switch made while the shell was still starting is told as soon as it is up. An applet is told when it opens, by the theme it is answered with; the watcher covers the ones already open.
- **The preview publishes over its ports.** The preview has no kehto runtime for the service to broadcast through, so `createPreviewPorts` hands the same service an `onBroadcast` that posts the envelope to each bound applet whose ports include `theme`. Both modes therefore offer the shell the same `theme.publish`, and the UI cannot tell which one it has.
- **The domain's baseline is unchanged.** `theme` stays in `BASELINE_DOMAINS` and in `MESSAGE_COMPANION_DOMAINS`: colours cannot carry a message anywhere, so an applet that reads messages still follows the person's palette.

**Consequences.** A shell that leaves the module out has no `kernl.theme`, and no applet is told anything; a host that names its own modules passes the theme to `themeModule` (D-062). An applet is told nothing until its `shell.ready` handshake has registered its environment, so a change made while it is still starting is only heard by its next `theme.get`. The watcher skips a palette that repeats, and a page that loses its tokens publishes nothing until they return.

**Reversal cost.** Low. Deleting the api from `themeModule` and the watcher from `Shell.svelte` returns the shell to one palette per mount, and the preview's `theme` member is a one-line deletion.

## D-065 · A module may hold the active signer; consent is the applets' guarantee

**Context.** D-062 handed modules no signer: they signed through `sign(windowId, template)`, which passes the consent gate. Moving the mailboxes into a module (#71) showed the gap. Saving the person's relay list from settings is a write the host starts, not an applet. It has no window, so the gate, which names an applet in every question, refuses it, and today kernl.run signs it with the account's signer without a prompt, because the person's own click is the request. A module's api, such as `kernl.mailboxes.save()`, can be called by any host code, so the kernel cannot tell that click from code. The owner decided which rule holds.

**Decision.**

- **A module may hold the active signer.** `KernelContext.signer()` is the active identity's signer, or none for a read-only or signed-out session. Since #102 it is the active account, which is itself a signer and queues requests, as a remote signer needs. A module is code the host chose to load, trusted as the host is. The key stays inside the applesauce signer; key custody (D-061) is unchanged.
- **Consent is the guarantee for applets.** A write an applet asked for goes through `sign(windowId, template)` and the consent gate, whatever module serves it, as it did. A module that signs an applet's write with `signer()` instead breaks that guarantee; that is a rule for module authors, as staying on the napplet track is (D-061).
- **`find(id)`.** The context also gives `find(id)`, another module's api or nothing, so a module can use one that a host may leave out. The mailboxes use it for the directory's suggestions.

This changes D-062's "the context holds no signer" and the composability plan's "modules must not get a raw signer".

**Consequences.** The mailboxes save and, next, the file servers' save sign as kernl.run signs them today: on the person's click, without a prompt. A host that loads a module it does not trust gives that module the person's signature. The floor features are unchanged: they cover applets' writes.

**Reversal cost.** Low while few modules use `signer()`: each would route its writes through a host-started consent question instead.


## D-066 · The kernel has its own entry, and a provider with a heavy library is its own import

**Context.** #72 asks that a shell composed with `messagingModule({ providers: [privateDm()] })` alone not bundle the ratchet or group libraries. Neither `nostr-double-ratchet` nor `@internet-privacy/marmot-ts` declares itself free of side effects, so a bundler keeps any file that imports one once a host reaches that file. `createKernl` falls back to `kernlModules()`, which lists all four providers, and the trap-8 rule keeps that fallback: `createKernl({ host })` returns the shell it always did. Tree-shaking cannot help while the default list is reachable from the root entry.

**Decision.**

- **`createKernel(options)` composes the kernel and the modules named, and nothing else.** `createKernl` wraps it with kernl's own list when the host names none.
- **`@kernlize/core/kernel` is everything but `createKernl`, `kernlModules` and the ratchet and group providers.** A host that names its own modules imports from there.
- **A provider with a heavy library is its own entry.** `ratchet()` is `@kernlize/core/messaging/ratchet` and `groups()` is `@kernlize/core/messaging/groups`. The root entry still exports everything, for hosts on kernl's own list.
- **It is checked on the built packages.** `features/bundling.feature` bundles a host from `dist` and looks for each library among the bundle's inputs.

**Consequences.** A host on the root `createKernl` still bundles both libraries, as kernl.run does. Splitting the core into packages (#75) can make the kernel the package and the default list another; this entry is the step that needs no package split.

**Reversal cost.** Low: the entries are additive, and the root exports are unchanged apart from `createKernel` and the new providers.

## D-067 · Typed asks: the kernel decides what is asked, the host draws it

*The prompt callbacks were removed in #106, after the minor that shipped `asks`.*

**Context.** #73. `KernlHost` was a flat bag of callbacks whose prompts were kernl's own shapes. `presentConsent` alone carried five different questions: a write that replaces the person's record, kehto's consent request, an upload, a download program's action, and a direct session. A host could not tell them apart except by reading the wording. A host that wanted its own UX had to reimplement kernl's prompts or accept their shape.

**Decision.** The owner settled the four open questions as recommended.

- **One kind per question.** The kinds are `sign.replace`, `upload.file`, `download.add`, `connection.direct`, `firewall.approve`, `intent.choose-handler`, `messaging.choose-reply` and `settings.present`. kehto's consent request with an event is a `sign.replace`.
- **Every ask carries facts and `defaultText`.** The facts are structured, and `defaultText` is kernl's own wording. A host registers one renderer per kind in `KernlHost.asks` and may reword.
- **A kind nobody draws gets its refusal, never an allow.** A renderer that throws or rejects gets the same refusal. Two kinds keep what a host without them always got:
  - `messaging.choose-reply`: the provider order picks.
  - `settings.present`: the `config` domain is not offered (D-036).
  The firewall and the handler chooser keep kehto's own refusal when nothing draws them.
- **An answer is bound to its ask.** The kernel holds the answer callback, so a renderer cannot answer for another window. An answer that arrives once the asking window has closed, or runs another applet, is discarded as the refusal.
- **Only the firewall's question is timed out** (D-056).
- **No ask carries the shell's own secrets**, the passwords and keys of services it signs in to for the person (D-052). `settings.present` is the one kind that carries values an applet marked secret: they are the applet's own, and its form must show them to edit them, masked as the host table says.
- **A module asks through `KernelContext.ask`, and only the kinds it declares in `KernlModule.asks`.** The prompt callbacks leave `KernelContext.host`, and `canAsk(kind)` says whether the host draws a kind.
- **The prompt callbacks stay for one minor.** An adapter registers them as renderers, and a renderer in `asks` wins over the callback it replaces. #73 closes when kernl.run draws through `asks`; a follow-up issue removes the callbacks after the next minor.

**Consequences.** A host can compose kernl with its own UX and never miss a question, because a question it does not draw is refused. `presentConsent` became optional. Functions that took a host with `presentConsent` or `presentApproval` (`createSigningConsent`, `createConsentHandler`, `askUploadConsent`, `createFirewallPermissions`) take either a host or an ask channel. Custom kinds that a module adds are not part of this entry; a module raises only the kernel's kinds.

**Reversal cost.** Moderate once the callbacks are removed, because hosts will have moved to `asks`. Before that, low.

## D-068 · The kernel, its modules and kernl's preset are packages of their own

**Context.** D-004 shipped four packages, with `@kernlize/core` composing everything. Phases 1 to 6 of #68 turned every opinion into a module and added `@kernlize/ui-model`. Even so, a host that wants only the kernel still installs and bundles kernl's whole module list, and the preview is a second implementation of the shell, so it can drift from the real one. #75 asks for the split.

**Decision.**

- **The layout:**
  - `@kernlize/kernel` is the floor: the applesauce trio, the guard pipeline, the firewall, grants, signing consent, secrets, the media player (D-063), applet resolve, plan and mount, the module host, and the ask channel.
  - `@kernlize/modules` has one subpath per module.
  - `@kernlize/preset` holds `kernlPreset` and `previewPreset`.
  - `@kernlize/core` re-exports kernel and preset for one minor, then goes.
  - `@kernlize/guard`, `@kernlize/messaging`, `@kernlize/bridges` and `@kernlize/ui-model` are unchanged.
- **The layering, enforced by `check-dependency-rules.mjs`:** the kernel imports no module; a module imports the kernel and only the modules it `requires`; nothing published imports the preset.
- **The order, as the owner chose:**
  1. Cut the kernel side's edges to module code.
  2. Carve out the packages, with kernl.run running on `kernlPreset`.
  3. Add the layering rules.
  4. Make `previewPreset` replace the hand-written preview.
- **The new packages stay private** until each has been created on JSR, linked to the repository, and published to npm once. A last PR makes them public.

This supersedes D-004's package list.

**Consequences.** A host installs the floor and only the opinions it wants. kernl.run's preview and live shell share one implementation. Every module change names the package it touches.

**Reversal cost.** High once published. Before the flip to public, moderate: the packages are internal.

## D-069 · Approved Outbox reads can replay shared public tree observations

**Superseded by D-091.**

**Context.** The shell event cache (D-030) accelerates replaceable lookups and the catalogue. An Outbox read has a different authority: kehto plans the relays for an applet and runs the read only after approval (D-056). The event alone does not tell the shell which relay supplied it. kehto’s planned Outbox query attaches the plan’s relay URLs, not the relay that actually supplied each event. Replaying the shell’s event cache or persisting those query hints would erase that distinction.

**Decision.** When the cache module has an opener, the Outbox service keeps a separate, bounded cache of verified tree events observed on a small allowlist of public relays. Public observations are shared across applets and shell identities. Each read still requires its own approval, matching filters and an observed source relay in its plan. Replay never invents relay hints. Drafts and events from other relays do not enter this cache. Applets read deletion events from relays and decide how to apply them; the cache neither stores deletions nor hides their targets.

A subscription replays before opening its approved relays and suppresses duplicate deliveries unless a live event adds a relay hint. A one-shot query still waits for the relay result and preserves its status, but merges in matching cached events. Per-filter limits select the newest matching events from the merged set before the overall query limit is applied. One-shot query results do not populate the cache. Closing or revoking a subscription also retires pending replay. There is no new applet capability or wire format.

**Web backing.** Saving a single synchronous `sessionStorage` blob left much of the in-memory cache behind on reload. The web shell now stores records incrementally in IndexedDB, with one event body and its observed relays per tab. Only the namespace ID lives in `sessionStorage`; a Web Lock prevents an open tab and its duplicate from using the same namespace. The store shares a 100 MiB budget across namespaces, measured in UTF-8 serialized record bytes. Eviction and accounting run in the write transaction: evict the least recently observed events when a write would exceed the budget, not when they reach a certain age. Replay does not change eviction order.

**Consequences.** Applets can keep using `outbox.subscribe` and `outbox.query` unchanged. A subscription can render before its relays respond; a view that waits for a one-shot query before subscribing still waits. Persistent replay gets up to 250 ms, and storage failure falls back to bounded page memory. A reload can reuse the new cache in the same tab; independent tabs share the budget but cannot replay each other's observations. The old web event blob is not imported. This is not an offline archive: the browser can clear the data and the relays are still asked on every read.

**Reversal cost.** Low. Remove the optional Outbox cache wiring; the kehto router and the D-030 cache still work independently.

## D-070 · The preview runs `previewPreset`, and the hand-written fake is gone

**Context.** D-011 made the preview a product feature, built as `preview-kernl.ts`: a second implementation of the `Kernl` contract, with its own samples, messaging, mailboxes, intents and firewall. Every kernel or module change had to be made twice, and the preview drifted from the live shell: it had no runtime to refuse a request before dispatch, and it reported `ratchet` and `group` unavailable. D-068's fourth step replaces it with `previewPreset` (#136).

**Decision.**

- **`?preview=1` runs `createKernl` over `previewPreset`.** The real kernel and kernl's own modules run over applesauce's pool, dialling relays that live in the page. The samples are the ones `@kernlize/applet-samples` signs at build time, served by hash for the kernel to verify. Ada and Grace have already written through `private` and `legacy`, and answer each send after 900 ms. `ratchet` and `group` run their real backends over the page's relays. Download programs' checks are answered; web pages, blobs and tool searches are refused as `unavailable:preview`. Magnet links go to an in-page client that reaches nobody (`offline-torrent.ts`).
- **What would leave the page is left out.** The preview offers no `upload`, since every file server is on the network, and no `webrtc`, since a peer connection reaches STUN and TURN servers. It also offers no keyboard shortcuts, which the preview has always hidden (D-054).
- **No fallback.** When the core cannot be loaded or composed, `boot` rejects and the page says "The shell could not start." with the reason; it no longer opens the preview in the live shell's place.
- **The fake is deleted.** `apps/web/src/shell/preview-*.ts` goes, with its feature specs in `apps/web/features/`, the `preview:` address form and the `unavailable:preview-offline` reason. `preview-preset.feature` and `boot-preview.test.ts` cover the preview now.

The preview keeps its storage under the `preview:` prefix, apart from the live shell's.

**Consequences.** A kernel or module change reaches the preview with no second edit: consent, the guard and the firewall are the live shell's own code. What stands in for the network is still scripted: the correspondents, the download programs' checks and the in-page download client. The preview loads the kernel, the preset and the samples on demand, as the live shell loads its own. A live shell that cannot start shows an error instead of a working preview. The preview's store and the walkthroughs that use it follow `applets/samples`.

**Reversal cost.** Moderate. The fake and its specs are in history, but would have to catch up with every module change made since.

## D-071 · Stacks are read as published lists, and opening one opens every applet it names

**Context.** AppStore ships NIP-51 app curation sets: kind `30267`, one per `(pubkey, d)`, whose `a` tags name napplet manifests (`35129:<pubkey>:<d>` or `15129:<pubkey>:`). Its UI is the only way to read them today, and a stack is only useful if a shell can open it. The sets carry no artifact, no permission and no identity of their own — they are a list of references, like a bookmark list.

**Decision.**

- **Read-only and reference-only.** The optional `stacksModule()` provides `kernl.stacks`, which lists the sets whose `a` tags name napplet manifests. Nothing in a stack grants anything: every applet in one is resolved, verified and planned exactly as if it had been pasted into the launcher, and the firewall still asks per applet. The shell does not write a stack (D-056's consent gate would be the seam if it ever does).
- **The applet relays, then the public relays.** Stacks are read from `stackRelays(tiers)` — the `apps` tier then `super`, as the catalogue does — because that is where the people who publish applets write. Following the reader's contact list instead would show nothing on a fresh identity.
- **One stack per `(publisher, d)`, newest wins.** Sets are addressable, so relays hold every version. A set republished with no applet in it is how AppStore deletes a stack — napplet shells refuse NIP-09 deletions — so an empty set is not listed. The `d` is otherwise plain data: `napplets`, the identifier the Recommend button writes, has no special meaning here.
- **A name is `title`, then `name`, then the `d`.** AppStore reads both tags; live sets use either, and an untitled one should still be nameable in a list. Both are trimmed, so a blank tag falls through.
- **Relay hints travel, identity does not.** An `a` tag's third element becomes the pointer's relay hints when the applet is resolved, and nothing more; identity comes from the verified manifest.
- **Opening a stack opens every applet in it.** One that is gone or unreachable is skipped and counted, so the others still open; the person is told how many were missed. An applet already running is brought forward rather than opened twice, so a stack naming it twice, or a second press of **Open all**, does not stack windows. Planning stays sequential: each applet's admission and any first-run question is answered before the next is planned. The permission question is asked once for the whole stack (D-072).

**Consequences.** A stack from a stranger is listed like any other — the shell does not model follows yet — and its applets still have to pass verification, so a stack cannot smuggle in an applet someone else signed. The `apps` and `super` tiers are now read for a second kind. The stack's signature is checked before its title and list are shown under a publisher's name. That signature does not vouch for any member's bytes.

**Reversal cost.** Low. `packages/modules/src/stacks` is two modules behind one `Kernl.stacks` member; dropping the launcher tab leaves them unused but harmless.


## D-072 · A stack's permissions are asked for once, as one table of domains

**Context.** The shell's per-applet review writes an applet's grants when the person presses **Run**: what it requires is switched on, what it may use is left off, and the firewall admits the applet afterwards. A stack opens several applets at once, so opening one applet-by-applet would mean a review screen per applet, each asking about the same domains in turn — and skipping the reviews, as D-071 first did, left every applet in a stack with no grants at all, because nothing had written them.

**Decision.**

- **One screen, one row per permission.** Opening a stack resolves and verifies its applets first, plans none of them, and then shows a single table: each row is a domain, and each row names every applet in the stack that asked for it, marking the ones that cannot start without it (`Notes (needed)`). Rows are grouped exactly as the per-applet list groups them — the unsafe combination first, then required, optional, and anything else the row list offers — by collecting each verified applet’s own `grantGroups` rows. An unsafe override is always a separate question from an ordinary grant.
- **A switch is for the whole stack, and each applet keeps its own answer.** Turning a row on writes that domain only for the applets that asked for it, through each applet's own `grantsToApply`; a domain one applet needs is never written for another that never asked. Turning it off takes it back from the applets that hold it.
- **What already stands stays.** A row with different answers starts mixed. Confirming it unchanged preserves each applet’s grants and seal overrides; explicitly switching it changes only the unlocked applets in that question (D-060). The messages seal is applied per applet, as before, so the unsafe group is the stack's applets' own.
- **Then plan, sequentially, and open.** Grants are written before the first `plan`, because planning is where the firewall admits an applet to the domains it holds. Each applet is planned in turn, so its admission and any first-run question is settled before the next applet is planned.
- **Same words everywhere.** The review is the launcher's `StackReview`, sharing `GrantList` with the per-applet screen, so a domain reads the same whether one applet or five are asking.

**Consequences.** A stack cannot open applets with no permissions any more, which was a real defect: the first version wrote no grants, so every applet from a stack started with only the baseline domains. The combined table is also the only place a person can switch an optional domain on for several applets in one press — a deliberate widening of what the per-applet screen offers, one press at a time.

**Reversal cost.** Low. `apps/web/src/shell/stack-grants.ts` is one module over `@kernlize/ui-model`; falling back to per-applet reviews means calling `AppletReview` in a loop in `Launcher.svelte`.


## D-073 · Installing a stack installs every applet in it, and opens only the ones it marks

**Context.** A stack such as Rocket Stack holds seven applets that work together: one entry point and six that answer when it asks. Opening all seven at once was the only thing the launcher could do, which is both wrong for the person's screen and useless — most of those applets exist to answer an intent, not to be looked at.

**Decision.**

- **Install and open are separate acts, and the stack does both differently.** Every applet a stack names is resolved, verified and **installed** — recorded in the installed set with its routing contracts, so another applet can hand it work — and only the ones the person ticked are **planned**, which is what opens a window.
- **The publisher marks the entry points.** A `start` tag per coordinate (`['start', '35129:<pubkey>:<d>']`, `STACK_START_TAG`) names the applets a stack opens by default. AppStore, Hive and other NIP-51 readers ignore unknown tags, so the stack still reads as a plain list for them, and the `a` tags remain the only statement of what it holds: a `start` naming no member is ignored, never promoted. Markers are matched on `kind:pubkey:identifier`, so a member carrying a relay hint still matches.
- **The launcher ticks the entry points and opens nothing else.** A stack with no `start` tag ticks every member, because its publisher said nothing; a stack with tags ticks only the marked ones, and the person can tick more in the list.
- **The button says what it opens and what it installs.** Opening a stack always installs all of it, so a bare `Open 1` hides six installs. The card reads `Open 1 · install 6` — and `Open all 7` when everything is ticked, `Install all 7` when nothing is — with the same statement as its accessible name (`Open 1 of the 7 in Rocket Stack, installing the other 6`). A separate **Install all 7** button resolves and installs the whole stack and opens nothing, and every applet in the expanded list carries its own **Open** and **Install**, so a single support applet can be taken without the rest. An install-only action keeps its button text during lookup; only a stack lookup with applets selected to open says `Opening…`. The words live in `apps/web/src/shell/stack-words.ts` so the button and its label cannot drift apart.
- **A person's ticks win over the publisher's.** The list is where the choice is made, per stack, and it lasts as long as the launcher is open; nothing is stored, because the answer is about this opening, not a setting.
- **Grants are asked for what is opened, not for what is installed** (D-072 amended). The combined table covers the ticked applets only. An applet installed and never opened carries no grants until it runs.
- **Each applet in the list can be opened or installed on its own.** Opening goes through the ordinary single-applet review, so its grants are its own question; installing records the verified applet and opens nothing.

**Consequences.** Opening a stack of seven now opens one window and installs six, and the six are reachable from **Yours** and by intent. Nothing runs in the background: NAP-INTENT addresses a window, so an installed applet is dormant until something asks it for work (and then it opens visibly, D-074). The `start` tag is kernl-read only — no other client will honour it, which is the cost of not overloading `a` order.

**Reversal cost.** Low. Ignoring `start` tags puts the launcher back to ticking everything; the install/open split is two calls in one place.

## D-074 · An applet woken by a request opens visibly, with its existing grants

**Context.** Installing a stack records its support applets without running them. Another applet may later request a handler that has never been opened.

**Decision.** Resolve and verify the handler, plan it with its existing grants and open a normal window. Neither installation nor another applet's request authorizes new grants. An updated artifact has its own identity and does not inherit the old artifact's grants.

**Consequences.** A handler without the receiving grant cannot take a request. The shell reports that failure; the person can open the handler through the review to grant what it needs, then retry.

**Reversal cost.** A different policy must still ask the person before writing grants for the verified handler.

**Superseded by D-087.**

## D-075 · Controllers reach an applet through the shell, live only in the window being used

**Context.** NAP-GAMEPAD ([napplet/naps PR #130](https://github.com/napplet/naps/pull/130)) defines `window.napplet.gamepad`: `getGamepads()`, `available`, `focused` and `onChange()`, backed by pushed `gamepad.state` snapshots. A controller is a device at the person's desk, not an applet's, and the native API is a shared one: read directly, every frame on the page sees the same presses, so two applets running side by side both react. The proposal's isolation guarantee only holds if the runtime denies the native API, which kernl has always done (security posture rule 4, `denyNappletControllerAccess`). kehto 0.35 ships both halves: `@kehto/services` exports `createGamepadService` and `browserGamepadOptions`, `@kehto/runtime` dispatches the `gamepad` domain, and the prelude builds `napplet.gamepad` from the environment it is handed. `@napplet/core` 0.41 publishes the wire types.

**Decision.**

- **The domain is served, the frame stays denied.** The default `gamepadModule` registers `createGamepadService` under `gamepad` (`createControllerService`), so the frame never gains the native API and the applet never needs it. The rule 4 policy is untouched; it is the precondition, not a competing choice.
- **One focus source, shared with the rest of the shell.** The input owner is the window the guard pipeline reports as focused, which is where `getFocusContext` and the `keys` domain already read it (D-054), not whichever iframe the browser holds as `activeElement`. `browserGamepadOptions` supplies the reader, the frame pump and the focus, visibility and connection events; kernl replaces only `getFocusedWindow`.
- **A grant admits the domain; the firewall authorizes the subscription.** The domain is advertised to an applet only when the person granted it, because `createEnvironmentResolver` narrows kehto's availability by the grants in force, and the prelude only builds what the environment names. It is not a baseline domain: a controller is a device, and a device is asked about. kehto's ACL has no capability for it, so `DOMAIN_CAPABILITIES.gamepad` is empty, like `webrtc` (D-042); `gamepad.subscribe` is a requirement kehto's approval coordinator sees, so the firewall's rules can ask about it or refuse it like any other request (D-056).
- **Live values follow focus, and focus loss is immediate.** kehto's service pushes a complete slot list to every subscriber, marks `focused` only for the input owner, and neutralises every other subscriber's snapshot (zero axes, `timestamp` 0, no press), which is what the proposal requires and what stops one window's press from being replayed in another. A manager-reported focus change refreshes the service through `KernelContext.focusChanges$`, without waiting for a browser event or animation frame. A refresh also follows a page focus, visibility or connection event, so a window regaining focus gets the current sample, not a replay of presses it missed, and polling stops when nobody is subscribed.
- **The domain is keyboard-shaped for the guard.** `gamepad.*` is classed `control` (`classifyEnvelope`), like `keys.*`: the envelopes are the person's own input, they carry nothing off the device, and an `unsubscribe` from a hidden window must reach the shell rather than wait to be released.
- **`gamepad` is a companion domain.** Controller input cannot carry what an applet read to anywhere, so it stays in force for an applet that holds messages (`MESSAGE_COMPANION_DOMAINS`, D-046), as `keys` already does.
- **The host can take it away.** Leaving out the module or passing `offer: false` to `gamepadModule` composes no service, and no service means `buildShellCapabilities` never lists the domain. Where the page has no `navigator.getGamepads`, the same is true without anyone asking.

**Consequences.** Haptics, raw HID and remapping remain out of scope, as the proposal has them. The prelude subscribes as soon as it builds the API, so an applet that reads controllers holds a subscription for its lifetime; the shell stops the reader when the window ends. A pad that the browser reports under a non-standard mapping is passed through as the browser gives it, so a game should check `mapping` before assuming a layout. kehto's service still supports the older host-only delivery and warns `[FW-GAMEPAD-LEGACY-001]` when the runtime offers no approval step; kernl always configures `permissions`, so the warning is unreachable here. Firefox and Safari were not verified for the proposal, and this decision inherits that.

**Reversal cost.** Low. The domain is one module (`gamepad/controllers.ts`), one line in the service registry, one entry in `DOMAIN_CAPABILITIES` and one in `MESSAGE_COMPANION_DOMAINS`. Removing the registration withdraws the domain; rule 4 keeps the frames denied either way.

## D-076 · Stacked shows one window without closing the rest

**Context.** Main and stack keeps several windows visible. Stacked is for working in one applet at a time without losing the others' state, including when an applet asks the shell to open something in an existing handler.

**Decision.** Register `stacked` after `master-stack`. The layout fills the desktop with the front window; `singleWindow` tells the manager to report the rest as minimised to the shell and hidden to the guard. That visibility is derived, not written over the person's minimise choices. The dock and accepted intents both use the existing focus path, so bringing a handler forward hides the caller without unmounting either frame. An intent brings its handler forward by default or with `focus: true`. With `focus: false`, a reused handler stays where it is and a new handler opens behind the existing windows without taking focus. A connected handler can receive the request without becoming visible. A fresh hidden handler cannot finish its handshake until shown; delivery can expire while it waits. The chooser, guard and recipient checks are unchanged. A stopped applet's window can still be brought forward for its shell controls, but its applet never gets focus.

**Reversal cost.** Remove the registry entry; a remembered `stacked` id falls back to the default layout.

## D-077 · The store lists whatever its scroll displays

**Context.** The store's query was fixed in code: applet manifests and their withdrawals from the applet relays. A person who wants a different store, such as only applets from people they follow or only one topic, had no way to ask for it short of a new shell. NIP-5C scrolls (nostr-protocol/nips PR #2281) are small wasm programs, published as kind 1227, that build requests from typed parameters through host imports, read what comes back through handles, and `display` the events they keep. Given the same parameters and the same answers they make the same requests: the host gives them no clock, randomness or network of their own.

**Decision.** The store runs on a scroll, the way the spec runs one, and does not reduce scrolls to a filter box.
- **The scroll asks; kernl answers.** `kernl.scrolls.run` answers each request cache first over the shell's pool, through the guard and the relay tiers, and ends it at EOSE. The store keeps only the displayed events that are applet manifests or withdrawals, checks their signatures, and lists the newest of each as before. A scroll can only point at events it was given; it cannot add or change one. Capturing only the filters a scroll builds was rejected: it breaks every scroll with more than one step, such as reading a follow list first, and those are why a program beats a filter.
- **The built-in reproduces the old query.** `scrolls/store` makes the two requests the store made (`{kinds:[35129,15129],limit:500}`, and the withdrawals by `#k`) and adds no relays, so they go to the same apps and super tiers. A test pins that, against the bytes the shell ships.
- **Relays follow the spec's heuristics, and add to kernl's.** A request that names relays goes there, at most eight. Otherwise it goes to the relays kernl would use for it, plus the write relays of its `authors` and the read relays of its `#p` keys (NIP-65), for at most 20 keys.
- **Scrolls run sealed off.** In the browser each run is a fresh module Worker with no relay of its own; a call that works past 5 s, a run past 30 s (each request ends at 15 s, so one slow relay cannot use up the run), memory past 16 MB, 64 open requests or 100 000 handles stop it, and the store says which. The on-thread engine, for tests and servers, cannot interrupt a call and says so (`canInterrupt: false`).
- **Where the spec is unclear, kernl reads its normative sentences.** Numbers and length prefixes are little-endian, as the numbers convention says, although the worked string example reads big-endian and one published scroll reads a big-endian handle with no presence byte. A module exporting `_initialize` (TinyGo's reactor mode) has it called before `run`. The spec has no list parameter type, so the store's `publishers` is one comma-separated string, and no completion signal, so a run is done when it holds no open request.

**Consequences.** Without the scrolls module the catalog still lists with its own query, so a host that leaves scrolls out keeps a store. A scroll's output kinds cannot be declared, so a scroll that displays notes lists nothing and says so rather than being refused up front. Applets cannot run or supply scrolls: no NAP covers it. The gaps found are listed in `docs/concepts/scrolls.md`.

**Reversal cost.** Low. The catalog module's scroll path is one function (`streamScrollListing`); dropping `scrollsModule` from the preset returns the store to its query.

## D-078 · A swapped scroll is a pointer to one event, and never falls back

**Context.** Swapping the store's scroll at runtime needs a choice that survives reloads, cannot change under the person, and fails visibly.

**Decision.** Each use of a scroll is a slot (`store` is the first), persisted per device under `kernl:scrolls:slots:v1` as either the built-in or one published scroll's event id, pubkey, name and relays. Kind 1227 is a regular event, so the bytes behind an id never change: a publisher's new version is a new id the person chooses again. A scroll fits a slot when every required parameter is one the slot fills by name; for the store that is `me`, `limit` and `publishers`. The swap is confirmed after a dry run that answers every request empty and shows the first requests the scroll makes. When the chosen scroll cannot be found, is not a scroll, or stops, the store says so and offers the built-in; it does not quietly list with another scroll. Where scrolls are looked for is the scrolls module's own list (`kernl:scrolls:lookup:v1`), with a switch, on by default, that adds a scroll publisher's outbox when one is looked up by address; it is not a kernel relay tier, so the kernel's tiers are unchanged. The handler chooser lists from the same `store` slot as the store, so the applets offered for a request are the applets the person chose to see; switching back to the built-in widens both.

**Reversal cost.** Low. A slot is one stored value; resetting it is `kernl.scrolls.slots.reset('store')`.

## D-079 · The shell asks for a profile the way an applet does

**Context.** An author's name in the store should show who they are. The shell could draw its own profile card, but the person may already have chosen an applet that opens profiles, and NAP-INTENT has no request the runtime sends on its own behalf.

**Decision.** An author's name in the store's listings opens their page in the store: a short profile and their applets, with **View profile**. That button, and the name in a review or in **Info**, send `napplet:profile/open` with `{ pubkey }` through the same router an applet's `intent.invoke` reaches (`kernl.intents.open`), so the person's default takes it, or they choose one, or pick one from the store. The handler hears `SHELL_SENDER`, `nip5d:35129:<zero key>:shell`, as the sender: shaped as a built-in catalogue id so it cannot be an applet's. The chooser names no asking applet ("Open a profile with which applet?"). The shell's own requests go one at a time, since the router keeps one open request per sender. The shell draws no full profile of its own; the store's short one is for finding their applets.

**Reversal cost.** Low. Profile requests go through one function in `Desktop.svelte`.

## D-080 · Wallets and passkeys are identities, and the sign-in list orders itself

**Context.** Many people arrive with a crypto wallet or with nothing at all, not with a signing extension. A wallet's own Ethereum signatures cannot sign events here: the wallets expose ECDSA over their own message framing, and events need BIP-340 Schnorr over the event id, so the wallet must hold a key for this protocol itself. Some do: OneKey and OKX inject a provider with the browser-extension shape under their own names, and a MetaMask Snap can derive a key from the wallet's seed (`snap_getBip32Entropy` at `m/44'/1237'/0'/0/0`, the NIP-06 path) and sign inside MetaMask. A passkey whose authenticator supports the WebAuthn PRF extension returns the same secret for the same salt every time, which can seed a key without a wallet or a password. A fixed sign-in list cannot put any of these first for the people they suit.

**Decision.**

- **Wallet identities hold no key.** `OneKeyIdentity` and `OkxIdentity` sign through `window.$onekey.nostr` and `window.okxwallet.nostr`, looked up on every call; they offer only the encryption the wallet offers, so OneKey (no `nip44`) is shown as unable to encrypt by the messaging providers that need it (D-015). `SnapIdentity` calls `wallet_invokeSnap` with `getPublicKey`, `signEvent`, `nip04.encrypt`/`nip04.decrypt` and `nip44.encrypt`/`nip44.decrypt`, the browser-extension shapes; that is the whole contract a Snap must meet. MetaMask is found by EIP-6963 announcement (`io.metamask` or `io.metamask.flask`), never through `window.ethereum`, which other wallets claim. Every key and event a wallet returns is checked; an event is rebuilt from its fields before its signature is verified, so a cached "verified" mark on the wallet's object cannot pass a forgery.
- **A passkey identity is derived, never stored.** The passkey is asked for its PRF secret with the fixed salt `sha256("kernl passkey identity v1")`; HKDF-SHA256 stretches it to 48 bytes, which are reduced onto the curve without bias. What is remembered is the credential id and the public key. A remembered passkey identity restores locked, unlocks only from the person's click, and refuses a passkey whose key is not its own. A passkey belongs to the site's domain, so the identity is the same on kernl.run and on nothing else, and a shell served from a bare IP address cannot offer passkeys at all, because WebAuthn refuses an IP address as the site.
- **A locked identity is not left active.** On boot, an active identity that still needs its password or passkey is set inactive and waits among the remembered identities, where signing in unlocks it. It used to open the desktop with an identity that could not sign.
- **The list orders itself.** `detectSignIn` reads the page once, without a prompt, within 300 ms; the list is drawn after it settles, so rows never move under the pointer. A signing extension (one that is not OneKey's or OKX's provider under the generic name) means the person has an identity: the extension leads, then the remote signer, then any wallet. A wallet without an extension puts the wallets first, then a passkey and looking around. Nothing at all puts a passkey first, then looking around. The extension always stays in the list, disabled with a link when absent; a wallet or a passkey that cannot be used waits behind "Other sign-in options", linked to its download page when missing or outdated and to an explanation when it cannot sign this way. Every option is the same row, with emphasis for the likely choice instead of separate groups.
- **MetaMask waits for a Snap.** No published Snap holds identities this way. A build names one with `PUBLIC_KERNL_IDENTITY_SNAP`; without one, MetaMask is listed as not ready and is never a live button. A Snap that derives keys needs MetaMask's allowlist before the release build installs it; until then only Flask can.

**Consequences.** Wallet users sign in with the wallet they have, and newcomers with a passkey and no password. The remembered form of every new type names the wallet or the passkey only. A passkey that is deleted, or that does not sync to a new device, takes its identity with it; there is no recovery. OKX's provider is only offered when it has `signEvent`. No real OneKey, OKX or MetaMask extension runs in the test suite; their providers are stood in for, and the passkey path runs against Chromium's virtual authenticator with PRF.

**Reversal cost.** Medium. The identity types are registered in `createKernlAccounts` and remembered by type; removing one strands identities people saved with it. The ordering is one function, `planSignIn`.

## D-081 · Notifications: a kernel sink, a module that fills it, and one path for every notice

**Context.** NAP-NOTIFY is a floor domain (D-061), answered by kehto's `createNotifyService` with one hook wired: `present` became a toast through `KernlHost.notify`. kernl's own notices went the same way, from five places, as a title and a tone. The person could not see what they had missed, mute an applet, choose what pops up or reaches the system, or be asked when an applet requests permission. A host could not change any of it without replacing the floor.

**Decision.** The owner approved the mockups and this architecture on 2026-11-30.

- **The kernel keeps `notify` and hands presentation to a sink.** The kernel still parses the wire, attributes each notification to its window's verified applet (title, a key that follows the applet across versions, the exact hash, and whether it is sealed), bounds the text and withdraws a window's notifications when it closes, as NAP-NOTIFY requires. Everything after that goes to a `NotificationSink`, which one module may provide (`ModuleInstance.notifications`; a second is refused, `invalid:module-duplicate-sink:<id>`). With none, a legacy sink draws through `KernlHost.notify`, so a host without the module is unchanged. `notify` stays in `KERNEL_DOMAINS`.
- **One path for kernl's own notices.** A kernel part, a module (`context.notify`) and the host (`kernl.notify`) raise a notice of a **declared kind**: `kernel.*` by the kernel, `<module id>.*` in `KernlModule.notices`, `shell.*` in `KernelOptions.notices`. An undeclared kind, or one outside its owner's prefix, is refused (`invalid:notice-undeclared:<kind>`, `invalid:notice-kind:<kind>`). Notices raised before the modules are composed are held, twenty at most. `KernelContext.host.notify` remains for one minor.
- **A kind is the applet's channel, or a declared notice type.** It is what the person toggles beside each applet. An applet that names no channel uses `default`.
- **`notificationsModule` fills the sink.** The person's policy is a pipeline of stages that only narrow: the applet's row and its kind's ticks may refuse (`permission denied`), and nothing after them may. Do not disturb, the focused window, the browser's permission and whether the page is visible narrow what is shown. A host may add stages, which are clipped to their input. An applet's channel cannot make itself loud: its kinds default to the list and a pop-up, never to outside kernl until the person allows that applet. Urgent breaks through do not disturb only for kernl's own kinds and allowed applets. Developer kinds start off.
- **Permission is asked through a new kind, `notify.permission`** (D-067). The `notify` grant already allows quiet delivery. **Allow** adds outside kernl and is bound to the exact code, as a grant is; **Never** mutes the applet across versions; **Not now** or no answer keeps the quiet delivery and answers `granted: false`. The ask runs inside kehto's approval coordinator, so it is withdrawn at the firewall's deadline: the second timed-out ask kind after `firewall.approve`.
- **The applet hears `dismissed` only when an item leaves the list.** kehto forgets an id once `notify.dismissed` is sent, so a pop-up that times out and an action that is taken leave the item clickable and say nothing.
- **Nothing a notification says is written to storage.** The list is in memory; only preferences are kept, per identity, and the browser's own choices (layout, the banner, outside kernl) per browser. Damaged preferences hold every applet to the list until the person changes a setting. Outside kernl, a sealed applet's text is hidden unless the person shows it.
- **The browser is asked only from a click**, through a `SystemNotifier` the host injects (`createWebNotifier(globalThis.Notification)` in kernl.run), and only while the page is hidden is anything sent to it.

**Consequences.** `KernlModule`, `ModuleInstance`, `KernelContext`, `KernelOptions` and `Kernel` each gain a member; nothing is removed. The toasts become the module's pop-ups. kernl.run gains a bell, a list that opens as a dropdown or a drawer, a Settings section and a view of it inside the list.

**Reversal cost.** Moderate. Removing the module returns kernl.run to toasts through the legacy sink; removing the sink means wiring kehto's hooks to the host again.

## D-082 · A repeated message folds into the row it repeats, with a count

**Context.** An applet that streams state, as a gamepad does, sends the same message hundreds of times; an applet that opens an outbox can receive a burst of events of the same type. D-058's log keeps 200 rows per window, so a stream of one message filled it and pushed out the failure the person had opened the panel to find. The counts kept going past the rows, which left a header saying "200 messages · 1 error" over a list with no error in it, and **Problems only** saying "No problems."

**Decision.**

- **The host defines a repeat.** `createTrafficLog(keep, fold?, lookback = 1)` tries the newest candidates within the configured lookback. It moves the first match to the front with the newest time and payload, keeping the id, count and time of the first occurrence. A merged row replaces a row instead of evicting another one.
- **A burst can interleave requests, replies and guard events.** The shell checks up to 12 recent rows in the same window and matches unmarked messages with the same direction, type and channel, at most two seconds after the last occurrence. This folds a burst into a request group and a reply group without matching activity from much earlier. The payload is not a match key: it changes in a stream of state. Groups are ordered by their latest occurrence, not by the order of every message inside them.
- **Problems stay separate.** Never fold a marked message or a guard event. Two failures with the same error code can carry different envelopes; both must remain inspectable. Opening a row snapshots its payload and its time until it is closed; the count keeps rising, and reopening shows the latest payload.
- **The header counts all messages, not just retained rows.** Guard entries don't contribute to the message total; their warnings still count. With **Problems only** on, if all marked rows have aged out, the panel says "No problems among the messages kept" rather than contradicting the total.

**Consequences.** A repeated stream or interleaved burst takes fewer of the 200 retained rows. Problem rows can still age out, and the header and Inspect button counts still cover the window's lifetime. The log shows representative payloads for unmarked repeats, not a complete request/reply trace.

**Reversal cost.** Drop the fold and lookback arguments at the shell's call site to go back to one row per message.

## D-083 · A link names relays, and the shell says which ones before it dials

**Context.** NAP-LINK lets a shell choose the destination of a link, including inside itself, and a named applet's `naddr` carries relay hints written by the applet that sent it. Honouring those hints lets an applet holding only `link` steer which servers the shell contacts, before the person has seen anything; ignoring them makes an address that works when pasted into the launcher fail when clicked, because the applet's own relay is not in the `apps` tier.

**Decision.** A link's hints are used and filtered: `wss:` only, no loopback, private, local or internal host, one spelling per relay (`appletLinkTarget`). The lookup prompt names the hosts it will ask, beside the address, so the person sees where their shell is about to connect before allowing it. A `nostr:` link that names no named applet — a profile, a note, another kind, an address with a query or fragment, text around the address — is answered `unsupported-scheme` before the firewall asks, rather than questioned about an applet the shell would then refuse. The manifest's own `server` hosts are not disclosed at that point: they come from the signed manifest the person is about to review, and the review names its publisher and artifact.

**Consequences.** The hints an applet sends cannot reach a plain-text socket, the person's own machine or their local network, and the question a link raises says what it will dial. The hints are asked in the same round as the shell's `apps` tier, and the `super` tier follows when neither holds the manifest, so a hint the shell cannot reach cannot stop a lookup its own relays would answer. The firewall rule for `link.open` still decides whether the question is put at all: a person who allowed links from an applet lets the lookup happen without it, and still sees the review before the target runs.

**Reversal cost.** Low. The filter is one function, `appletLinkTarget`; the refusal is one wrapper around kehto's link service. Dropping either changes no wire format.

## D-084 · Everything on screen is reachable, and every e2e test checks it

**Context.** The shell root is `position: fixed; overflow: hidden`, so whatever a surface pushes past the window is gone: a hidden box scrolls for scripts but not for a wheel, a trackpad or a keyboard. The sign-in screen grew with remembered identities and "Other sign-in options" and cut its own last rows off in an ordinary laptop window; the bar between 720px and about 1050px wide pushed the identity menu, and with it Settings and Sign out, past the right edge. Earlier fixes (the consent dialog's answers, the phone layout) each checked one surface, sideways only, so the next surface broke the same way. Playwright's own `click` and `toBeInViewport` scroll hidden boxes for the test, so they pass where a person is stuck.

**Decision.** A person who cannot reach a control cannot use the shell, which breaks the first line of `SOUL.md`. So reachability is a gate, not a review note:

- `clippedBoxes` in `tests/e2e/fixtures.ts` lists every box under the shell whose computed overflow is `hidden` or `clip` and whose content is taller or wider than it. Text cut with an ellipsis or a line clamp says it was cut and is excused; nothing else is.
- Every e2e test runs it on the screen it ends on, as an automatic fixture. A spec that opens a new surface is checked without asking.
- `reachable-live.spec.ts` walks the sign-in screen at its longest (a remembered identity, every option, each form open), the desktop, the applets window and every Settings section, at a short laptop, a tall narrow window, the width just above the phone layout, a phone and a small short screen. It reaches the far end of a long surface with the wheel, as a person does. A new surface joins the walk in the PR that adds it.
- A surface is exactly as tall as the box it lives in and scrolls itself (`height`, not `min-height`, under the shell root). The bar folds workspace and service controls into its menu whenever the full row does not fit, not only below a fixed width. The launcher and open-window tabs stay together outside the menu and on the wordmark's row at every width; the strip shrinks and scrolls independently, so adding windows cannot push the controls off-screen or take a second row.
- A bar that does not fit spends words before controls. The wordmark and the launcher's label give way first, so a crowded desktop keeps the launcher (named, drawn as its plus), the guard, the layout control and every service with the open-window tabs whole. Folding into Menu is the last step, taken only when the controls themselves no longer fit. The bar leaves each state only at a width that holds the wider one it returns to, so a window dragged across the two cannot make it flip.
- Group tabs by the stack a window was opened from, not by applet title or installed membership. The stack name sits above the current member; the whole tab opens a list of open members to switch to. Closing the final member removes the group. This changes only the bar, not window placement or applet lifetime.

**Consequences.** A clip fails the first test that ends on it, with the box and what sticks out of it named in the failure. A box that clips on purpose has to be a text clip or a box with no size; any other exception is a change to `clippedBoxes` with its reason, in review. A laptop too narrow for every service and a long name loses the wordmark and the launcher's words before it loses a control, and folds them into Menu only when even that is not enough, which costs one click to reach them and never loses one.

**Reversal cost.** Low in code (one fixture, one spec), high in what it lets back in.

## D-085 · kehto 0.31: rules give no answers, peers are endpoint ids, and a refused write is answered

**Context.** `@kehto/runtime` 0.31 and `@kehto/services` 0.36 (kehto/web#513, #514, #481, #484, #467) change what kernl composes. Every services release on that line needs `@napplet/core` 0.42 or later, so kernl moves to the line kehto builds on, `@napplet/core` and `@napplet/nap` 0.45. A default-rule `allow` no longer writes a session grant: kehto reads the rules on every request, and `RuntimePermissions.rulesChanged()` ends the work admitted under old rules. NAP-INC peers are endpoint identifiers the runtime assigns to each live window (napplet/naps at `377bf939`), and a `d` tag target is `target not found`. Denials are answered on each NAP's own result wire. The firewall's caps (`maxRequirements`, `maxGrants`, `maxGrantsPerPrincipal`) become host policy, and a full grant table is `capacity`, not a denial. A closed WebRTC session is unknown, so nothing more is delivered for it (napplet/naps#59 at `fb4dd6f0`). A planned Outbox read settles at EOSE rather than its deadline.

**Decision.**

- **The firewall lists only the person's answers.** `FirewallDecision.byRule` is gone, with `FirewallRules.allows` and the retraction of rule-given grants that used it. `setRule` and `restoreDefaults` call `rulesChanged()`. A window whose start no longer holds is stopped with reason `firewall`, as before (D-056). A window that keeps its interfaces keeps running, and its next request is decided under the new rules: restoring `link.open` to `ask` makes the next link ask, it does not stop the applet.
- **Caps stay at kehto's defaults** (128 requirements a request, 2048 grants, 512 an applet). `createFirewallPermissions` sets none of them; Outbox plans size themselves to the first. Admission already maps every outcome other than `denied` and `cancelled`, `capacity` included, to `unavailable:firewall`.
- **A refused write is answered.** `firewall.feature` asks for a `relay.publish` and an `outbox.publish` through the real runtime, refuses or dismisses the question, and requires `ok: false` with a reason, and nothing published. kernl adds no wrapper of its own for this.
- **INC is by endpoint id.** kernl never addressed a peer by `d` tag. `inc-endpoints.feature` mounts two windows of one applet and checks that the `sender` one learns is what reaches the other, and that the `d` tag does not.
- **Two frame locks, one refusal.** `@kehto/shell` 0.36's nested-context lock now refuses a frame at the insertion routes kernl's own lock guards, so an applet sees kehto's error first. kernl's insertion lock stays: it covers routes and browsers kehto may not, and the sealed-network probe accepts either refusal while still requiring no child realm.
- **Service advertisement.** The kernel merges module services into the registry before `createShellBridge`, so every one is advertised without `registerService`.

**Consequences.** A host that read `byRule` to hide rule answers reads every decision as the person's. Any rule change, even one that loosens, closes every open applet's live operations and pending questions, which kehto re-decides under the new rules: a subscription an applet holds is closed and must be opened again. kernl's published packages accept `@napplet/core` up to 0.45; core, kernel and modules need 0.45.

**Reversal cost.** Low: the firewall change is two calls, and the rest is kehto's.

## D-086 · The person sets the guard, off included; a host chooses the profiles or drops the guard

**Context.** D-003 booted every shell in `strict`, forgot the person's choice on every reload, and made the guard floor (D-061), so no host could build without it. Strict turned out too strict for most applets, a shell that forgets what the person chose overrules them on every visit, and a shell with little at stake (a kiosk, a game on a shared screen, a sign) could not use kernl without carrying limits nobody there wants. The only principal who matters is the person at the keyboard, and the guard's limits are a setting of theirs, not a guarantee the host owes them.

**Decision.**

- **The limits are the person's setting.** The guard panel offers every profile the host lists, then `off`. The choice is kept in the host's storage under `kernl:guard:v1` as `{"profile":"<id>"}` and is what the next boot starts in. A stored setting the host no longer offers, or one that cannot be read, is ignored. `off` sets the limits aside: the ingress guard, visibility gate, focus rate limiter and the runtime's budgets all pass, nothing is held or quarantined, and turning it off hands on what was held. A forwarded key's repeat and an early keymap are still handled, because they are the person's typing, not the guard's (D-054).
- **A fresh shell starts in `balanced`.** Strict's numbers stay as they were; it is one choice away.
- **Profiles are definitions a host may change.** `GuardProfileDefinition` is an id, a one-line summary and `GuardLimits`. `DEFAULT_GUARD_PROFILES` holds kernl's three, `scaleGuardLimits` builds one from another, and `defineGuardProfiles` refuses an empty list, a repeated id or a profile named `off`. `KernelOptions.guard` takes `{ profiles, initial }`: four or five profiles are as good as three, and `initial` is where a fresh shell starts (a profile id or `off`; `balanced` for kernl's three, else the host's first). A start not on offer refuses the shell, `invalid:guard-initial:<id>`, before anything is opened.
- **A host may drop the guard.** `guard: false` builds the shell with no limits and `kernl.guard` is `null`; the web shell then shows no guard button or panel. The pipeline still runs, for the shortcut traffic and the focus it reports to the keys module and the media service.
- **Off also stops counting questions.** The runtime charges a question the firewall would put to the person (`permission.prompt`) against the same limiter, so while off an applet's repeated questions are not cut short as `flood:prompts`. Each still waits for the person, one at a time, and the person can close the applet.
- **Off cannot be hidden.** Every shell that has a guard offers `off`. A host that wants no off switch has the same choice the person has: no guard at all, or limits it can defend.
- **What stays floor.** The sandbox and its zero-network CSP, both frame locks (D-014), artifact-hash identity, the restrictive ACL, the firewall's admission, consent before a destructive write, the seal, key custody and secrets out of logs. None of them is a guard limit, none changes with the setting, and the guard panel lists them as always on. `MitigationDescription.scope` says which is which.

**Consequences.** `GuardProfile` is a string. `GuardFacade` gains `profiles`, `initial` and `setting`, its `config` is `null` while off, and `Kernel.guard` is nullable. `GuardPipeline.setProfile` is `setConfig(config | null)`, and its `profile$` moved to the facade. `describeMitigations` takes `null` for off. `KernelOptions.guard.profile` is now `initial`. Scenarios that count strict's limits say the person chose strict. The guard features run with a guard; `guard-setting.feature` covers the choice, its memory, host profiles and a shell without a guard.

**Reversal cost.** Low in code: the setting is one module (`packages/kernel/src/guard/setting.ts`) and the pipeline's bypass is a null check per layer. Making the guard floor again would mean amending `SOUL.md`.

## D-087 · A handler missing its receiving grant is reviewed before it opens

**Context.** Installing a stack records its support applets without running them. Another applet may later request a handler that has never been opened. Under D-074, the handler opened with only existing grants, so the shell could not deliver the request if the person had not already granted the handler permission to receive it.

**Decision.** When an accepted intent needs a new window, resolve and verify the handler and check that it still takes the requested convention. If it lacks the receiving grant, pause delivery and ask the person to review grants for that exact release. Only approval can write grants. On approval, mount under those grants and deliver the original request; on cancellation or source closure, drop the pending review. A handler that already has the receiving grant opens without this review. An updated artifact has its own identity and does not inherit the old artifact's grants.

**Consequences.** A remembered handler choice does not grant permissions. The person can open a stack's entry point and use a support applet on demand without opening it separately and retrying the request.

**Reversal cost.** Remove the pending grant review from the host opener and ask the person to open and grant the handler separately before retrying. Any replacement policy must still ask the person before writing grants for the verified handler.


## D-088 · An Outbox read stops waiting for a relay list

**Context.** kehto opens a planned subscription only after `planRead` resolves and the plan is approved, so the shell's `loadRelayLists` stands in front of every author-routed read: a filter or option naming an author sends the read through that author's NIP-65 write relays. kernl answers the lookup from `identity.getRelays`, which on an `EventStore` miss runs applesauce's address loader, and that loader gives each stage ten seconds. The owner of a tree problem whose kind 10002 is on one relay outside the lookup set, with another lookup relay answering 503, spent the whole budget and then fell back to the shell's own relays — where the event was all along. Nothing in the chain bounds that wait: kehto's planned subscribe starts no timer (only the unplanned `startSubscription` does), so a caller's own deadline was the only clock, and a view that allows eight seconds for a record never saw one.

**Decision.** `loadRelayLists` asks every author at once and waits at most `OUTBOX_RELAY_LOOKUP_MS` (5 s) for each answer. A list that has not arrived or whose lookup failed is treated as no list, which is the same fallback the shell already applied to someone who has published none: read from, and publish to, the relays this shell writes to. A lookup that answers late still lands in the event store, so the next read plans correctly. The cap bounds *when* the shell stops waiting, never *where* it is willing to read; it is not a policy about which relays are acceptable.

**Consequences.** An author-routed read opens within the budget even when discovery is slow, at the cost of reading from the shell's relays instead of the author's for that one read. The same cap applies to publish planning, which routes the signed-in person's own events: with a warm store their list is present and nothing changes, and with a cold one their notes go to the shell's write tier, which is where an author with no published list already publishes. The ten-second stage timeout stays as it is for profiles, follow lists and every other replaceable lookup; shortening it there would give up on lookups that have no caller deadline. Upstream gap: kehto's planned path could attach fallback and hint relays immediately and add discovered ones when they resolve, as its unplanned path does; that belongs in an issue rather than a local workaround.

**Reversal cost.** Low. Raise the budget, or await `identity.getRelays` directly again; the router and the fallback behaviour are unchanged.

## D-089 · How people sign in is a signer module: kernl's own, or sigport

**Context.** kernl's sign-in (D-080) was one Svelte component that imported kernl's identity types, detection and planner directly. [sigport](https://sigport.dev) is that sign-in taken out of kernl for any app: the same adapters, planner, error codes and account `type` strings, behind a headless core. An implementer of a kernl shell should be able to sign in through either one, with no difference a person can see or feel. D-062 keeps signers and the account manager away from `KernlModule`, so this seam cannot be a kernel module.

**Decision.**

- **A signer module is a shell part.** `SignerModule` (`apps/web/src/shell/signers/contract.ts`) holds the identity types it restores (`accounts(storage, mode)`, handed to `createKernl` as `accounts`, the kernel's existing seam), how a restored identity is unlocked (`unlockOf`: `password`, `prompt` or nothing), and a session behind every row of the sign-in screen: the plan, one-click connects, passkeys, the remote signer's code and pairing, read-only, a new local identity, and unlocking. `kernlSigner` is the old behaviour, moved without change; `sigportSigner` runs sigport's adapters and planner.
- **The screen is the shell's, unless the signer brings its own.** `SignIn.svelte` draws the same markup over whichever session it is given, so with `kernl` and `sigport` visual parity holds by construction. A signer may instead offer `screen(target, context, adopt)`: the shell mounts it inside its sign-in section and adopts each identity it hands back. `sigport-panel` uses this to draw sigport's own `<sigport-signin>`, skinned to kernl's screen (`sigport-skin.ts`) with sigport's options, kernl's words and `::part()` rules built on kernl's own custom properties, so both themes follow. Its session is the `sigport` signer's adapters, with two changes. The remote signer's pairing code names the screen's relays and checks none first, as kernl's does. The preview's code reaches no relay. Its account manager is the kernel's.
- **The choice.** `?signer=` on the page, else `PUBLIC_KERNL_SIGNER` in the build, else `kernl`. A name the shell does not know is ignored. Each signer is its own chunk, so a shell carries only the one it uses.
- **Identities carry over.** sigport's account manager keeps them under kernl's keys (`kernl:accounts:v1`) with sigport's classes for the same `type` strings, and its passkey adapter is given kernl's derivation. Identities made through either signer are restored, unlocked and signed with by the other.
- **Where kernl reaches into sigport.** sigport's read-only adapter finds people with the shell's `people.locate`, which takes every case and an `nprofile`'s relays. OKX Wallet, which sigport dropped (sigport/sigport#15), is a sigport adapter over kernl's own `OkxIdentity`, so the row and its saved identities stay kernl's. Reason codes are put into the shell's words by the screen, as before; any code it does not know reads "That did not work."
- **Proof.** `shell-signer.feature` checks that both signers list the same ways in, across eight browsers, and that identities and passkey keys carry over in both directions. `sign-in-options-live.spec.ts` runs every live sign-in test through both. `signer-parity-live.spec.ts` checks that every sign-in screen, light and dark and on a phone, is the same picture through `kernl` and through each sigport signer: text antialiasing varies from load to load, so each signer is loaded until a sigport picture matches a kernl one with no pixel apart. Through `sigport-panel`, the remote and refused screens already match. The other screens wait on sigport/sigport#31 and are marked as expected to differ, so a sigport release that closes a gap fails the test until its mark comes out. `reachable-live.spec.ts` walks the panel too, inside its shadow root. Identities kept by either signer, wallets and Snaps included, are restored by the other in the same saved form.

**Consequences.** `boot` takes the signer and returns it in `Booted`. `Shell` restores a session with `signer.unlockOf` in place of the kernel's `needsUnlock`. `@sigport/core` comes from npm. applesauce-signers 7.3 and applesauce-relay 7.2 are now the single copies in the lockfile, which sigport needs.

**Reversal cost.** Low. Deleting `signers/sigport.ts`, `sigport-panel.ts`, `sigport-skin.ts` and their loader entries leaves kernl's signer behind the same seam.

## D-090 · Applets ask the person for files; shared files in this browser are an extra

**Context.** NAP-FS ([napplet/naps PR #88](https://github.com/napplet/naps/pull/88) @ `bd1b9e9`) defines `window.napplet.fs`: virtual paths, range reads and writes, folders, moves, advisory watches and user-mediated pickers over a runtime-owned filesystem. kehto 0.36 ships the wire half: `createFsService` owns correlation, per-window watch ids, kehto's path syntax check and the approval step, and asks a host `FsBackend` for policy, persistence and pickers. Every browser can let a person pick a file and save one. Some also offer an origin-private file system (OPFS) that a page can write without asking the operating system, which is enough for applets to share files between themselves; it is not the person's disk.

**Decision.**

- **The domain is there wherever the module is.** `fsModule` always registers the `fs` service; domain presence is NAP-FS's availability signal, and the person's grant of the domain is what lets an applet use it. Nothing has to be switched on and no browser feature beyond a file input is needed.
- **A picker is the browser's own.** `pickFile`, `pickFiles`, `pickDirectory` and `pickSaveFile` become a `fs.pick` ask (D-067), and the host's renderer opens the browser's picker. On kernl.run the applet's click still counts as the person's own gesture in the shell page, so the picker opens from that one click; the shell's dialog sits behind it with the applet, its capped hints and a Cancel, and is the way in where the browser wants a second click. The applet's description, accepted types and suggested name are text, never authority.
- **What the person picked is read and written in place, under `/picked`.** The renderer hands what was picked to `kernl.fs.mount(windowId, mode, handles)`, which shows it to that window alone as `/picked/<name>` (a second pick of a name is `name (2)`; a device name is made safe to send back as a path segment) and returns the paths the ask is answered with. Nothing is copied. Permissions follow the picker: a file to open is `read`, a folder is `read` and `list`, a place to save is `read`, `write` and `create`. A file input hands over bytes with nowhere to write them back, so an applet that wants to change a file asks for a place to save. A pick lasts for its window's session and is forgotten when the window closes or its grant goes; NAP-FS makes no pick durable.
- **Saving goes through the browser.** Where the browser has a save picker (`showSaveFilePicker`), its handle is mounted and the applet's writes land in the file the person chose. Elsewhere the person names the file in the shell's dialog, the applet writes into a file the shell holds (64 MiB at most), and once the writes settle the shell lists the file with a **Save** button, which downloads it as it stands then. Nothing downloads on its own, so a file written in several pieces is saved once and whole.
- **Shared files are an extra, off until the person switches them on.** Where `canKeepFiles()` holds (OPFS and a page-side `createWritable`) Settings → Files offers one switch, kept under `kernl:fs:enabled:v1`. On, every applet with the domain also sees `/files`, one tree kept in this browser, so a file manager, an editor and a viewer work on the same files; `/files` advertises read, list, write, create, delete and watch, and the person's grant of the domain is the explicit runtime policy NAP-FS requires before overwrite, recursive removal and move in a shared mutable root. The switch takes effect at once in both directions: the backend reads it before every operation, so off hides `/files` (`not-found`) and ends every watch, while `/picked` and the pickers carry on.
- **With shared files on, the picker asks which place.** The shell's dialog offers **This device** and **Shared files**. The first opens the browser's picker as above; the second browses `/files`, where the person can also add files from the device (copied in under a free name), and the answer is paths in `/files`.
- **An answer is checked before the applet sees it.** Each path must be a pick of that window or, while shared files are on, an entry in `/files`, and must fit the picker's contract (one file, at least one file, one folder, one place to save). Anything else, or no renderer, is `cancelled`.
- **One path policy.** Paths are NFC-normalised, compared by exact case and by segment, and refused with `invalid-path` for control or bidirectional formatting characters, empty, `.` or `..` segments and backslashes. A new name that differs from a sibling only by case is a `conflict`, so a store that folds case can never make two paths one entry. The visible root `/` holds the two roots and cannot be changed; anything else outside them, and a pick the window does not have, is `not-found`. Nothing moves between `/picked` and `/files`.
- **Writes commit whole, one at a time.** Every mutation in a tree is serialised, so what kehto authorized still holds at commit, appends never interleave and a recursive removal sees a stable tree. A write goes through `createWritable`, which lands on `close` or not at all; a failed new file is removed. Bytes are canonical padded base64 or `invalid-data`. No revision is exposed, so `ifRevision` is `unsupported`; NAP-FS names no error for a malformed mode or offset, and kernl answers `unsupported` there too.
- **Moves where the browser can.** In `/files` a handle's `move` is used where it exists; elsewhere a file is copied whole and the original removed, and a folder move is `unsupported`.
- **Watches cover the shared files.** Every change kernl makes in `/files` goes through the backend, which tells each watcher about its path, its direct children, or every descendant when recursive, and a move both where it left and where it landed. Changes made in another tab are not reported; watch events are advisory in NAP-FS. A pick grants no `watch`.
- **Limits.** A mebibyte per read or write, sixteen watches per window, and eight requests in flight, advertised in `info()`. Eight is the strict guard profile's ingress burst: `fs.*` is classed `generic`, and an envelope past the burst is dropped unanswered, so an applet that honours `maxInFlightRequests` always gets its result.

**Consequences.** An applet can open and save files in every browser kernl runs in, and nothing about the device reaches it: not a path, not whether the browser has a save picker. The root does tell an applet where a pick came from (`/picked` or `/files`), which NAP-FS would rather a runtime did not reveal; the alternative is copying every pick into one tree, and the proposal's own examples use a `/picked` root. A picked folder comes from a file input, so it is read-only, an empty one cannot be picked, and a phone that hands over loose files instead is told it cannot pick a folder. Shared files live in this browser's storage for this origin: clearing site data erases them, another browser or device does not see them, and the browser may evict them under storage pressure unless the origin is persisted. Firefox and Safari 26 have the page-side writer; older Safari is told it cannot keep shared files, and its pickers still work. The preview composes no files module. The firewall's default allows every `fs` operation once the domain is granted, so a rule is how a person would narrow one applet. The shared root is also a channel between applets with different grants: what one applet that reads messages writes there, another that can reach the network can read. Writes are serialised within one tab, not across tabs.

**Reversal cost.** Low. The domain is one module (`packages/modules/src/fs/`), one ask kind, one dialog and one Settings section; leaving the module out withdraws the domain, and shared files stay in OPFS until the origin's data is cleared.

## D-091 · Outbox replay requires the same identity and an approved source relay

**Context.** D-069 limited the events and relays eligible for Outbox replay but shared their observations across identities. A matching signature does not establish that a relay would serve the event to another identity. kehto 0.36 reports actual relay URLs on streaming results; its planned query hints still list the whole plan.

**Decision.** Only signed profiles, notes, follows and the original public tree kinds, received on a live Outbox subscription from one of D-069’s public relays, may populate the cache. The REQ must be bound directly to a known relay instance, and that same instance must show no relay authentication attempt at delivery. Neither group membership nor the connection currently mapped to the URL identifies a group delivery. If the direct request cannot be bound, fall back to the ordinary live path without cache admission. Missing AUTH telemetry is not evidence. A relay-only search result must also match the locally checkable predicates of the same filter; unknown extensions cannot establish admission. Store each observation under the active identity at the start of the read and its observed relay. A replay still requires its own approved read, matching filters and an observed relay in its current plan. Do not warm the cache from query results unless a future kehto router supplies actual per-event source attribution. Queries still wait for their relays and merge eligible matches. Applet operations and the read limits from D-069 are unchanged.

**Consequences.** An identity cannot replay another identity’s observations, even on the same approved relay. Gift wraps, private group messages, off-list relay events and observations on connections that have attempted authentication stay live-only. Anonymous sessions skip this cache. An identity change retires pending and open subscriptions. Browser records are keyed by tab, identity and event ID; unscoped records are discarded on upgrade. A custom backing that omits the identity still works as a host but those records never replay. Neither cache replay nor a cached source hint proves that a relay still serves an event today.

**Reversal cost.** Low. The cache is optional and its records are not authoritative. Removing the acceleration leaves normal network reads, relay authorization and application wire messages unchanged. Restoring sharing across identities would require re-establishing the access boundary, not just changing a storage key.

## D-092 · Every write is put to the person, and a routine one may be allowed for a while

**Context.** The signing gate asked about destructive kinds only: `createSigningConsent` returned before the ask for anything `isDestructiveKind` did not name, so an applet granted `relay` or `outbox` could publish a note, a reaction or an encrypted message as the person with no prompt at all. The reasoning was prompt fatigue: a chat applet would ask for every message. The result was the wrong default. A routine kind is not a harmless kind: it is signed with the person's key, it cannot be taken back once relays have it, and nothing in the shell's words told them it would happen. A grant of `outbox` is shown as "posting to your network", which is exactly what it then did, silently.

**Decision.**

- **Every signature asks.** The gate no longer has a routine path: a write is put to the person whatever its kind. The ask's `facts.leaseChoicesMs` lists the lengths a timed answer may take, and is present only when a timed answer can cover the write, which is to say when it is not destructive.
- **Three answers.** `SignAnswer` is `'once'`, `{ leaseMs }` or `'deny'`, replacing the boolean. `'once'` signs this write, `'deny'` rejects with `denied:consent`, and `{ leaseMs }` signs it and leases the window's routine writes for that long — one of the lengths the ask offered (`SIGNING_LEASE_CHOICES_MS`: five minutes, ten minutes, an hour or a day; a host may set its own with `KernelOptions.leaseChoicesMs`, or `leaseChoicesMs` on `createSigningConsent`, duplicates and non-positive or non-finite values dropped and sorted shortest first). Only an allow allows: an answer that is neither `'once'` nor a lease the ask offered is a refusal, so a host that answers the old boolean cannot accidentally allow a write.
- **A lease is the window's.** It is kept in memory, keyed by `windowId`, and never persisted. It ends when it expires, when the account changes (`forgetAll`), or when the window is revoked or closed (`forget(windowId)` from `onNappletRevoked`), so an approval is never spent by a window that has gone or on a key that has changed.
- **A lease never covers a destructive write.** Every replaceable, addressable, deletion and vanish kind is asked about every time, with the diff against the current version, and its ask carries no `leaseChoicesMs`. A timed answer to one offers no length to pick and is refused.
- **The shell draws the choices, and says what they cover.** The web shell's consent dialog offers **Allow for 5 minutes**, **Allow for 10 minutes**, **Allow for 1 hour** and **Allow for 1 day** when `facts.leaseChoicesMs` is present, says a timed answer also covers the applet's other routine writes until it runs out, words each length from its milliseconds, and answers per kind: `SignAnswer` for signing, yes or no for the three other consent kinds it shares a queue with.

**Consequences.** An applet that publishes a note now waits for the person, and an applet that publishes many may be allowed for five minutes, ten minutes, an hour or a day at a time; a chat applet that sends through the `dm` domain is unaffected, because the shell's own messaging backends sign for it and never passed this gate. `sign.replace`'s answer is a breaking change for every host that draws it, as is `ASK_REFUSALS['sign.replace']` now being `'deny'`: both are minor on 0.x. The lease is per window rather than per applet, so a second window asks again; that is the conservative side of the trade and can be widened without changing the ask. A relay publish whose authorization the firewall cancels still leaves the applet with no answer at all, because kehto's runtime drops the rejection (`void authorizeRelay`) — unchanged here, and worth an upstream report.

**Reversal cost.** Low. One early return in `createSigningConsent`, the lease map beside it, one ask field and the dialog's choices.
## D-093 · A stack's address opens the stack, from a link or the launcher

**Context.** `/app/?open=<address>` opens an applet from any link, and a stack is addressable in the same way — a NIP-51 app curation set, kind `30267`, at `30267:<pubkey>:<d>` (D-071). Nothing read that address as a stack: `?open=` handed it to `kernl.resolve`, which fetched the set and then failed verifying it as a napplet manifest, so a shared stack link was reported as a broken applet. The list the launcher holds is not enough to fix it there either: `streamStacks` asks each relay for its newest `STACK_LIMIT` sets, so a stack that exists but is not in that window, or is published to relays outside the `apps` and `super` tiers, is missing from it.

**Decision.**

- **The kind says which address it is.** A decoded address whose `eventKind` is `STACK_KIND` is a stack, and the launcher opens the stack's own path with it; every other address keeps the applet review (`isStackPointer`, `apps/web/src/shell/stack-link.ts`). `decodePointer` needs no change: a stack's coordinate and its `naddr` already decode to the right pointer, so both forms work, and the address's relay hints travel with it.
- **One lookup by address, beside the list.** `kernl.stacks.find(pointer)` asks the pointer's relay hints first and then `stackRelays(tiers)` for `{ kinds: [30267], authors: [pubkey], '#d': [d] }`, merges what the cache module already holds, and returns the newest signed set whose id matches, or undefined. Hints that are not relay URLs are dropped, each relay dialled once in one spelling: the pool builds its relay group, URL parsing included, before any operator can catch anything, so one malformed hint would otherwise fail the whole lookup — the cache and the shell's own relays with it. The same guard `fetchManifestEvent` applies.
- **A relay with nothing to say does not decide the lookup.** `STACK_FIND_TIMING` gives the request the two clocks a manifest lookup has: once a set is in, the other relays have `settleMs` (3 s) to offer a newer one; once a relay reports the end of its stored events, the rest have `patienceMs` (8 s) to do better. applesauce's default policy ends the request about three seconds after a relay answers with nothing, which is exactly the case a link's own hint creates, and would have made a stack a slower relay holds read as missing. `STACK_FIND_TIMEOUT_MS` (10 s) still bounds a lookup that settles neither way, so a link never hangs on a relay that never answers.
- **The same review, ticked by the same rule.** A stack from a link lands on `StackReview` with the applets the publisher marked `start` ticked, so the person answers once for the whole stack, as from the Stacks tab (D-072, D-073). `entryPointsOf` is the one rule, called by the tab and by the link, so the two cannot disagree about what opens and what is installed and dormant.
- **A link is not consent to install.** The tab's button says `Open 1 · install 6` before it is pressed; a link was never pressed. So the link's path installs nothing until the person confirms: the review counts the applets that would be installed behind the ones that open (`StackReview`'s `installs`), and Back leaves Yours, and the intent handlers, as they were. Confirming opens the ticked applets and only then installs the rest.
- **Nothing runs on arrival.** A link resolves and shows the review; nothing is planned until the person confirms, exactly as when an address is pasted.
- **The address is consumed.** `?open=` is removed from the URL before the lookup starts, so a reload lands on the shell rather than reopening the stack.

**Consequences.** A URL now causes a stack lookup on the shell's relays and on any relay the link names — the fan-out one link can ask for is bounded by the ones it names, and the stack's members are still resolved and verified one at a time before any review. A stack with no `start` tags ticks every member, so such a link, confirmed as it arrives, opens as many windows as the stack holds; the review says how many are installed behind them before the person answers, and Back installs nothing. The review asks for permissions, not for applets: which applets open is the publisher's `start` tags (D-073), so someone who wants a different set opens the stack from the Stacks tab. The stacks module gains a public method and its timing, which is a minor release: `AppletStacks.find`, `findStack`, `STACK_FIND_TIMING` and the `settleMs`/`patienceMs` options are additive, and a host that never calls them is unaffected.

**Reversal cost.** Low. Drop the `isStackPointer` branch from the launcher's `resolve` and a stack link is an applet lookup again; `findStack` stays behind `kernl.stacks` for a host that still wants it.

## D-095 · The shell starts in Stacked, not Floating

**Context.** `createDefaultLayouts()` lists floating first (D-022) and the shell passed no starting layout when the person had stored none, so a fresh browser opened in Floating: windows cascaded over one another and the desktop looked unfinished until the person clicked the layout control. In the beta shell port Stacked became the natural first view — one applet fills the desktop and the tab strip names the rest — while Floating is a layout a person picks when they want to arrange windows by hand.

**Decision.** `apps/web/src/shell/windows.ts` names `DEFAULT_SHELL_LAYOUT = 'stacked'`. `createShellWindowManager` uses the stored layout when it is one the shell still offers, otherwise `stacked`. `rememberedLayout` resolves the renamed `tiled` id and returns nothing for an id no longer in the registry, so an old unknown value also falls back to stack. The layout registry itself, its order, the control's cycle (`floating`, `dwindle`, `columns`, `master-stack`, `stacked`) and the generic window manager's first-registered default are unchanged.

**Consequences.** A browser with no stored `kernl:layout:v1` starts in Stacked, where one window fills the desktop and the rest sit in the tab strip without being unmounted; clicking the layout control steps to Floating first and then around the unchanged cycle. A stored valid choice still wins, so anyone who chose Floating stays there; a stored unknown id now falls back to Stacked rather than the registry's first layout. Tests that need floating geometry or two visible windows pick Floating or store the layout explicitly.

**Reversal cost.** Low. Change `DEFAULT_SHELL_LAYOUT` or remove the fallback in `createShellWindowManager`.

## D-096 · A `?open=` link says what it is opening while it looks it up

**Context.** Following `/app/?open=<address>` opened the launcher window, resolved the applet or stack and only then showed its review. While the relay lookup ran, the person saw the ordinary launcher tabs with no sign of what the link was doing; a stack also resolves every member before its review, so a slow or silent relay could look like a broken link for several seconds. The launcher's own `busy` flag dimmed buttons but said nothing about the target.

**Decision.**

- **A dedicated loading screen for links.** `Launcher` keeps an `opening` state only for the link's first `resolve(initialAddress, true)` and renders `OpenLoading.svelte` in place of its tabs until a review, stack, or failure is ready. Typing an address in the store is unchanged.
- **Details before and during the lookup.** `open-link.ts` reads the decoded pointer into what the screen can say without asking a server: whether it is an applet or a stack, the manifest or stack `d`, a pinned version or root applet, the publisher the link names (shown through `PersonName`), and the relay hints by host, followed by the shell's own relays. A built-in says it comes with kernl and needs no relay. A stack that has answered adds its title, description, applet count, how many the publisher starts, a progress bar and a member list.
- **Progress as each stack member settles.** `resolveStack` takes an optional `onprogress` callback and reports each member with its index, the verified summary when found and whether it was missed. `OpenLoading` shows each member waiting, checking, checked or not found, with its title once found, its `d` before, or the short publisher for a root applet, and counts the checked and missed ones. Lookups remain one at a time and in the stack's order.
- **Nothing is echoed raw.** The loading screen never shows the encoded address or the search text. Names, publishers and relay hosts are shown the way the rest of the shell shows them, and the same public-vocabulary rule applies.
- **The address is still consumed.** The query is removed before the lookup starts, as in D-093; the loading screen sits in the launcher window that replaced the tabs.

**Consequences.** A link now shows an `Opening from a link` screen with the kind, name, publisher, relay hints and status; a stack also shows its description and member-by-member progress until `StackReview` replaces it. The loading screen lives inside the Applets window, which fills the desktop under Stacked (D-095). Lookups are not cancelled: closing the window or waiting through the relay timeout ends the screen the same way it ends the lookup. The preview's instant in-page relays may finish before the screen is perceived, while live lookups show it for as long as the network takes.

**Reversal cost.** Low. Delete `OpenLoading.svelte`, `open-link.ts` and the `opening` state in `Launcher`, and drop `resolveStack`'s optional callback.
