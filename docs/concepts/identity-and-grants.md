# Identity and grants

An applet is not a name. It is a specific set of verified bytes, running in one frame, speaking over one port. Grants attach to that, and die with it.

## Identity

kehto binds an applet's identity to two things, and kernl keeps both:

1. **The verified artifact hash.** `kernl.resolve` fetches the manifest event, verifies its signature, fetches the artifact bytes by SHA-256 and verifies them through kehto's `resolveNapplet` (`applets/resolve.ts`). The identity is `AppletIdentity`, `{ dTag, hash }`: `dTag` names the applet across versions, `hash` is kehto's `aggregateHash` and names this build. Cached bytes are re-hashed on every read. A gateway that serves different bytes produces a different hash, which is a different identity with no grants.
2. **The live message port.** The frame sends exactly one `napplet.hello` with exactly one transferred `MessagePort`. The bridge binds the identity to that port. Everything after the handshake travels over the port, never over `window.postMessage`.

The binding is revoked, the port closed and the iframe removed when the shell observes any of:

| Reason | Observation |
| --- | --- |
| `window-message` | A window-level message other than the one `napplet.hello`. |
| `second-hello` | A second `napplet.hello` from the same frame. |
| `invalid-hello` | A `hello` without exactly one transferred port. |
| `second-load` | The frame loaded a second document, by navigation or reload. |
| `port-closed` | The port closed or a message failed to deserialise. |
| `host` | The shell revoked the binding itself: the user closed the window (`handle.close()`); the guard quarantined it, in which case `host.onRevoked` is told `quarantine`; or the user narrowed the applet's grant below what the window was started with, in which case it is told `grant-narrowed`, or `blocked` for a block ([D-038](../decisions.md#d-038)). |

A revoked window's identity can never be re-bound to the same iframe. Opening the applet again means a new frame, a new handshake and a fresh guard state. Grants, however, outlive the frame: they are keyed by identity, not by window.

## Grants

A grant is something the user gave and can take back. kehto's ACL holds, per `dTag:hash`, a capability set, a blocked flag and a state quota. kernl's `createGrants` (`grants/grants.ts`) keeps its own record per identity, `{ dTag, hash, domains, blocked }`, at `kernl:grants:v1`, and mirrors it into the ACL on every change. Two consequences:

- **A new build is a new grant.** When the applet's author publishes a new artifact, the hash changes and the grants for the old hash do not apply. The user approved specific code, not a name.
- **Grants are per applet, never global.** There is no "allow all applets to publish" switch. The user decides per `(dTag, hash)`, domain by domain.

A grant is expressed in domains, not capabilities. `DOMAIN_CAPABILITIES` (`grants/domain-capabilities.ts`) says which kehto capabilities a domain needs (`relay` is `relay:read` and `relay:write`; `shell` and `inc` need none), so the user is asked about `relay`, and the ACL receives both capabilities. The table is on the [core package page](../packages/core.md#grants).

## Restrictive posture

kehto's runtime ACL is permissive unless the host says otherwise: a capability with no entry in the ACL store is allowed. kernl says otherwise. `createShellAdapter` sets `aclDefaultPolicy: 'restrictive'` (`@kehto/shell` 0.32.0, [D-020](../decisions.md#d-020)), so an applet with no entry holds nothing, and a stored policy is replaced by this one on load while stored entries are kept. The posture is built in two places:

1. **ACL writes.** `KernlGrants.ensure(identity)` runs inside `kernl.plan`, before any frame exists. It commits the applet's record: every capability `BASELINE_DOMAINS` or an allowed domain needs is granted, and whatever the applet's stored entry holds beyond that is revoked (a domain the user took back, or an entry kept from the earlier permissive posture). Then the blocked flag is applied and the ACL persisted. An applet kernl never planned has no entry and is denied everything.
2. **Environment narrowing.** `createEnvironmentResolver(grants)` is the `ShellAdapter.capabilities.resolveEnvironment` hook. For each identity it returns the baseline plus the domains the user allowed, intersected with what the shell offers live; a blocked applet gets `shell` alone, enough to finish the handshake and nothing more. kehto intersects the result with its own availability set, so the hook can only remove. The applet's `shell.init` therefore advertises a subset.

Rates are a separate matter: the guard's budgets say how often an applet may act, not whether it may ([Guard](./guard.md#where-enforcement-happens)).

The baseline is `BASELINE_DOMAINS`: `shell`, `inc`, `theme`, `storage` and `keys`. It has no network, and it is not read-only: the handshake, in-shell messaging, the theme, the applet's own scoped storage, which it reads and writes within its state quota, and keyboard shortcuts, which act only in the applet's own focused window ([D-054](../decisions.md#d-054)). Who the user is, is not in it. `identity` is a grant like any other ("your account" in the shell): until the user grants it, the shell does not tell an applet which account is signed in, its public key or its profile (SOUL opinion 2). Other grants can reveal the account indirectly, and the shell does not hide that: an applet granted `relay` that publishes gets the signed event back in `relay.publish.result`, and a signed event carries the author's public key. `grants.revokeDomain` refuses a baseline domain with `denied:baseline-domain`; `grants.allowDomain` refuses a domain the shell does not offer with `invalid:domain`, and is a no-op for a baseline domain.

`torrent`, `nzb` and `soulseek` are grants too, off until the user switches each on for that applet, and each still asks before a download is added, before a window first uses the sharing program and before anything is deleted ([Connected programs](./download-programs.md#what-the-person-controls)). They are not kehto domains and need no capability; kernl narrows them with the same rule as every other domain and adds the granted ones to the environment a window is mounted with ([D-050](../decisions.md#d-050)). The shell offers them only when an applet can call them ([When the domains are offered](./download-programs.md#when-the-domains-are-offered)). An applet that holds the `dm` grant is sealed and holds none of the three, whatever was granted: a search term, a file name or an NZB is a way out ([D-046](../decisions.md#d-046)).

The practical effect for an applet: `requires` in the manifest is a demand the shell meets when it can. `MountPlan.missingRequired` lists the required domains the environment does not include, and the host decides what to do before mounting; the web shell's launcher groups the domains, switches the required ones on and fixes them, leaves the optional ones off for the person to choose, and calls `grants.allowDomain` for them before it calls `kernl.plan` ([D-060](../decisions.md#d-060)). The one required domain it will not switch on by itself is one that sits beside required `dm` and could carry messages away: that is the person's to allow, one domain at a time.

## The firewall inside the grants

Grants decide which domains an applet holds. kehto's firewall decides, inside those, what goes ahead without asking, what asks the user, and what is refused ([D-056](../decisions.md#d-056)). The restrictive ACL is its ceiling: no firewall answer gives an applet a domain its grant does not.

kernl ships rules that allow everything and ask about every link opened outside the shell, so the firewall adds one question to what the grants already settled. `kernl.plan` has each start admitted by the firewall after the grants narrowed it: a required domain the firewall refuses fails the plan with `denied:firewall`, and any other refused domain is left out of the environment. The user changes the rules through `kernl.firewall`, and taking back an answer an applet runs under stops its window, as narrowing its grant does. Grants are tied to the exact code; firewall rules follow an applet across versions, and stored firewall answers are tied to the exact code again.

[Guard](./guard.md#the-firewall) describes the rules, the questions and the answers; [Change the firewall rules](../how-tos/change-firewall-rules.md) shows how to change them.

## Consent for destructive writes

Most writes an applet asks the shell to sign are additive: a note, a reaction, a comment. Some replace or erase the account's public record, and kernl asks before signing those. The check is kernl's, not kehto's: kehto's runtime has no consent step for destructive signing. `createKernl` builds one gate with `createSigningConsent` (`consent/handler.ts`) and puts both routes an applet's write can take through it:

- **`relay.publish`.** kehto signs through `ShellAdapter.auth.getSigner(windowId)`; the signer kernl returns for a window awaits the gate in `signEvent` before the account signs.
- **`outbox.publish`.** kehto's outbox service signs without naming the window, so kernl gates `outbox.publish` in the service wrapper (`kernl-services.ts`) before the message reaches the service; a refusal is answered as `outbox.publish.result` with `ok: false`.

`isDestructiveKind` accepts every replaceable kind (0, 3, 10000–19999), because signing one overwrites the version before it; every addressable kind (30000–39999), for the same reason; kind 5, a deletion; and kind 62, a request to vanish. For those, the gate first looks up the current version: `lookupReplaceable` reads the `EventStore` and, on a miss, asks the user's outbox and discovery relays through the applesauce address loader, waiting at most `CURRENT_VERSION_TIMEOUT_MS` (4000 ms). It then runs `describeChange(draft, before, applet)` (`consent/describe-change.ts`):

| Kind | Severity | What the user sees |
| --- | --- | --- |
| `0` | `destructive` | "Update your profile": one line per changed field, with the value before and after. |
| `3` | `destructive` | "Change who you follow": follows added and removed, counted, the first three named by abbreviated key. |
| `5` | `destructive` | "Delete N items", or "Delete N posts" when the `k` tags say every target is a post: one line per event id (`e` tag), and one "Delete every version of" line per address (`a` tag), named in plain words such as `record (type 30001) "books" by person 3bf0c63f…`. |
| `62` | `destructive` | "Ask relays to erase your identity": everything the identity published, and which relays are asked. |
| `10002` | `destructive` | "Change your inbox and outbox": a line saying what the two are, then relays added to and removed from each. An unmarked relay is both and appears in each (NIP-65). |
| 10000–10099, 30000–30099 | `destructive` | "Change the list …": entries added and removed, each named as a person, item, topic, type, server or key rather than as a raw tag. |
| any other replaceable or addressable kind | `destructive` | "Replace one of your records (type N)": tags added and removed, and "Content: Replaced" when the content changes, without copying it. |
| everything else | `routine` | One "Content" line with a preview, and timed answers of 5 minutes, 10 minutes, 1 hour or 1 day on offer (D-092). |

When no current version is found, in the store or on the network within the timeout, a replaceable or addressable summary starts with "Current version: could not be loaded; this replaces it entirely" (`UNKNOWN_CURRENT_VERSION`), so the user is not shown a first version that seems to remove nothing.

The gate puts a `sign.replace` ask to the host, its facts the draft, the version it replaces and, when a timed answer is offered, `leaseChoicesMs`, and its `defaultText` the summary, and waits ([Asks](./asks.md)). Every write is asked about, routine ones included: no kind is signed because it looks harmless (D-092). The answer is one of three: **Allow** signs this one write, **Deny** or a dismissal rejects with `denied:consent` so nothing is signed and nothing is published, and, for a routine write, one of **Allow for 5 minutes**, **Allow for 10 minutes**, **Allow for 1 hour** or **Allow for 1 day** signs this one and lets the applet's other routine writes in that window through until it runs out (`SIGNING_LEASE_CHOICES_MS`; a host may set its own lengths with `KernelOptions.leaseChoicesMs` or `createSigningConsent`'s `leaseChoicesMs`). The shell's dialog says a timed answer covers the applet's other routine writes. An answer naming a lease the ask did not offer is a refusal.

A timed answer is a lease the gate keeps in memory, not a stored grant:

- **It is the window's.** Another window of the same applet asks again, and the lease ends with the window: closing it, or any revocation, forgets the lease.
- **It never covers a destructive write.** A replacing or erasing write is asked about every time, and its ask carries no `leaseChoicesMs`.
- **It ends when the account changes.** Signing in as someone else drops every lease, so an approval is never spent on a different key.

The core never times a prompt out. A write from a window kernl did not mount is refused with `denied:unknown-applet`, one while nobody is signed in with `denied:signed-out`, and a write whose kind is not a number with `invalid:event-kind`.

Two limits are deliberate:

- **Only applet windows are gated.** The shell's own signing, which has no window id, goes through the account's signer directly.
- **The user never approves raw JSON.** The unsigned draft (empty `id` and `sig`) is on `ConsentSummary.event` for an "advanced" disclosure.

kehto's own `ConsentRequest` is a different thing: the runtime's former rate gate raised it, without an event, for a `prompt` policy. kernl no longer runs that gate ([D-056](../decisions.md#d-056)), so the request is not expected. `createConsentHandler` stays registered for it and refuses one without an event; a request that carries an event, from a window the shell can name, would be described and put to the user. A firewall question is separate again: it reaches the host as a `firewall.approve` ask, not through consent ([Guard](./guard.md#the-firewall)).

Deletions have their own, tighter budget only in kernl's rate limiter, which drops a deletion over it before dispatch with a `rate:relay:publish:delete` guard event. In kehto's runtime, kind 5 shares the `relay:publish` budget with other publishes ([Guard](./guard.md#where-enforcement-happens)). The rate is not what stops an unwanted deletion; consent is.

## What the applet learns

The applet learns its own narrowed environment through `shell.init`. Without the `identity` grant it is not told who is signed in. It does not learn why a domain is missing, whether other applets have it, or what the user's other grants are. The shell never gives it `window.nostr`, a key, the `EventStore`, or plaintext the user did not ask the shell to show it.

## Related

- [Guard](./guard.md): the behavioural limits that apply once a grant exists.
- [Change the firewall rules](../how-tos/change-firewall-rules.md): what goes ahead without asking, inside a grant.
- [Grant and revoke](../how-tos/grant-and-revoke.md): the shell-side calls.
- [Security posture](../policies/security-posture.md): the mount rules this page relies on.
- [Connected programs](./download-programs.md): the three download grants and what each asks.
