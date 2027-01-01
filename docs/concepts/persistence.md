# Persistence

kernl keeps the user's choices in the browser they made them in. There is no kernl server and no kernl account. The one exception is the user's own: with **Keep these choices with your account** on, the applets they chose for each kind of request are published to their account's relays ([The store and intents](./store-and-intents.md#the-user-s-preferred-handlers)). This page lists every key kernl writes, what each holds, and what is deliberately never written.

## Where values go

`@kernlize/core` never touches `localStorage` itself. It writes to `KernlHost.storage`, a `StorageLike` (`getItem`, `setItem`, `removeItem`) the host supplies. The shell app supplies `pickStorage()` from `apps/web/src/shell/host.ts`: `localStorage` when a probe write succeeds, otherwise a `Map` that lives as long as the page. In a private window that refuses storage, the shell still works and forgets everything on reload.

Inside the core, every key goes through `createNamespacedStore(storage, 'kernl')`, which prefixes each key with `kernl:` and stores JSON:

| Method | Behaviour |
| --- | --- |
| `getJson(key, fallback)` | Reads `kernl:<key>` and parses it. Returns `fallback` when the key is absent or the JSON is corrupt; it never throws, so a damaged value cannot stop the shell from booting. |
| `setJson(key, value)` | Serialises and writes `kernl:<key>`. |
| `remove(key)` | Removes `kernl:<key>`. |

The prefix keeps kernl's keys apart from kehto's and from the host app's in the same storage. Every key carries a `:v1` suffix so a future format can move to `:v2` without reading the old one wrongly.

## Keys the core writes

| Key | Written by | Holds |
| --- | --- | --- |
| `kernl:accounts:v1` | `createKernlAccounts` | applesauce's `AccountManager.toJSON(true)`: the serialised accounts, minus any that cannot be serialised. Rewritten whenever the account list changes. |
| `kernl:active-account:v1` | `createKernlAccounts` | The active account's id. Removed when no account is active. |
| `kernl:grants:v1` | `createGrants` | One record per verified applet build, keyed `<dTag>:<hash>`: `{ dTag, hash, domains, blocked }`. See [Identity and grants](./identity-and-grants.md). |
| `kernl:relays:v1` | `createRelayTiers` | The four relay tiers, each a list of URLs. See [Relay tiers](./relay-tiers.md). |
| `kernl:multiplayer:v1` | `createMultiplayerSettings` | The person's own relays for meeting people and finding tools, connection helpers (`{ urls, username?, credential? }`, the credential stored as typed), and trusted tool families. Absent fields leave the host's choices ([D-043](../decisions.md#d-043)). |
| `kernl:messaging:v1` | `createDefaultMessaging` | `MessagingPreferences`: the provider ids the user wants on, their `order`, the `reply` rule and the per-person `replyChoices` (public keys of people the user settled the reply question for). See [Messaging](./messaging.md). |
| `kernl:installed:v1` | `createInstalledApplets` | The installed applets: `{ catalogId, address, title, publisher, contracts, installedAt }` each, where `contracts` are the roles and requests from the verified manifest. See [The store and intents](./store-and-intents.md#installing). |
| `kernl:intent-defaults:v1` | `createHandlerDefaults` | The user's default applet per role, `{ <role>: <catalogId> }`, on this device. |
| `kernl:intent-sync:v1` | `createHandlerDefaults` | `true` when the user chose to publish their choices with their account; absent or `false` otherwise. |
| `kernl:event-cache:v1` | `createSqliteOpfsCacheAdapter` | The event cache's current database filename, written only after a damaged database could not be wiped and the cache moved to a new file. Absent means `/kernl-events.sqlite3`. See [Events kept between visits](#events-kept-between-visits). |
| `kernl:guard:v1` | `createGuardFacade` | The person's guard setting, `{"profile":"<id>"}`, where `<id>` is a profile the host offers or `off`. Written on every change; the next boot starts there. A value that cannot be read, or names a profile the host no longer offers, is ignored and the shell starts where the host says ([D-086](../decisions.md#d-086)). Absent for a shell built with `guard: false`. |
| `kernl:firewall-rules:v1` | `createFirewallRules` | The user's firewall rules, in kehto's serialised form: `allow`, `ask` or `deny` for everything, per domain and per request, for every applet and per catalogue id. Absent until the user changes a rule; a damaged value reads as the shipped rules. The string is kehto's format and is written as is, not through `createNamespacedStore`. See [Guard](./guard.md#the-firewall). |
| `kernl:firewall-decisions:v1` | `createFirewallPermissions`, as kehto's `permissions.persistence` | The firewall answers the user asked to keep ("always"), in kehto's serialised form, each tied to an applet's catalogue id and the hash of the exact code. Answers for one opening or one session are never stored. A damaged value refuses every applet start with `unavailable:firewall` until the user clears the answers. Written as is. |
| `kernl:download-programs:v1` | `createDownloadClients` | The person's connections to the programs they run: `{ connections, defaults }`, where each connection is `{ id, program, label, url, username?, hasPassword, hasApiKey, routingKey }` and `defaults` names, by id, where new `torrent` and `soulseek` work goes ([D-053](../decisions.md#d-053)). It never holds a password or a key, only whether one is kept. Each address is checked again when it is read back and dropped when this page may no longer call it. See [Connected programs](./download-programs.md). |
| `kernl:secrets:v1:<name>` | `createStorageSecrets`, the default secrets provider | One key per secret, the value as typed and not JSON, for example `kernl:secrets:v1:download:<connection id>:password`. Readable by anything that can read the storage. Absent when the host passes its own provider. See [Secrets](./secrets.md). |
| `kernl:torrent-jobs:v1` | `createTorrentService` | The persistent torrent jobs applets started: `{ applet, jobId, infoHash, connection, mode, revision, downloadLimit, uploadLimit, paused, title? }` each, `connection` being the id of the connection the torrent went to. Session jobs are held in memory only. An entry that does not pass a field-by-field check is dropped on read. |
| `kernl:nzb-handles:v1` | `createNzbService` | The handles each applet knows downloaders, categories and jobs by, with the downloader's own category name or job id each one stands for, so a handle means the same thing after a reload. |
| `kernl:nzb-replay:v1` | `createNzbService` | One record per `nzb.add` or `nzb.control` operation key, kept until its `replayUntil`, 24 hours after it was last written: `{ applet, digest, replayUntil, dispatched, jobIds, outcome? }`. `digest` is a SHA-256 of the request; the request itself, the NZB document included, is not kept. |

The torrent job, NZB handle and NZB replay keys are written only while the download domains are offered ([Connected programs](./download-programs.md#when-the-domains-are-offered)); the connection list and its secrets are written as soon as the person sets a connection up.

`kernl:firewall:v1`, where earlier builds kept the configuration of kehto's former rate gate, is retired: `createKernl` removes it on boot ([D-056](../decisions.md#d-056)). The rate limiter that replaced it stores nothing.

On boot, `createKernlAccounts` restores the accounts and makes the stored id active if that account still exists. `createGrants` loads its records, and `createRelayTiers` and `createDefaultMessaging` start from the stored value when there is one. The shell app then opens the applet windows the last page had open, once someone is signed in: each is resolved, verified and admitted again, and one that cannot be is left out rather than opening something unverified ([D-094](../decisions.md#d-094)).

## Keys the shell app writes

| Key | Written by | Holds |
| --- | --- | --- |
| `kernl:recent:v1` | `recent.ts`, through the host storage | The recently opened applets: up to eight `{ address, title, publisher, openedAt }`, newest first. Opening an applet moves it to the front; an exact event address stays pinned to that version. The launcher can forget an entry. |
| `kernl:settings:section:v1` | `settings/sections.ts`, through the host storage | The id of the Settings section the person was last in: `general`, `servers`, `messages`, `connections` or `downloads`. Anything else is ignored and Settings opens on General ([D-049](../decisions.md#d-049)). |
| `kernl:windows:v1` | `window-restore.ts`, through the host storage | The applet windows the person has open, in opening order: up to twelve `{ address, title, minimised, focused }`, where `address` is the applet's shareable one, so an exact event address comes back as that same version. Removed when the last window closes, so a refresh opens nothing. A window whose applet was stopped is not written down, and a window that could not be opened again is written out of the session once the person is told about it, so one bad start does not empty the desktop and the notice is not repeated. Signing out removes it. See [D-094](../decisions.md#d-094). |
| `kernl:layout:v1` | `windows.ts`, through the host storage | The id of the layout the person chose, as a plain string: `floating`, `dwindle`, `columns`, `master-stack`, `stacked`, or one a developer registered. An id nobody registered is ignored and the first layout is used; `tiled`, which earlier builds stored, reads as `dwindle`. See [Layouts](./layouts.md). |
| `preview:` before any key the shell or the kernel writes through the host's storage, such as `preview:kernl:grants:v1` | the preview (`?preview=1`), through `scopedStorage` in `host.ts` | The preview's own state, kept apart so that trying the preview never changes the live shell's, and the live shell's applets never show up in the preview. |
| `kernl:outbox-tab:v1` | The web shell's Outbox cache | An opaque tab identifier in `sessionStorage`. Event data lives in the `kernl-outbox-events` IndexedDB database. See [Outbox replay](#outbox-replay). |

The public website also remembers its colour scheme as `kernl-theme` (`light` or `dark`). That key belongs to the site pages, not to the shell.

## Keys kehto writes

Apart from the firewall's stored answers above, kernl passes no persistence hooks of its own to `createShellBridge`, so kehto uses its defaults from `@kehto/shell`, which write to `localStorage` directly rather than to `host.storage`. In `@kehto/shell` 0.32.0 those are `napplet:acl` (the runtime ACL, which `kernl:grants:v1` mirrors per applet build; kernl's `aclDefaultPolicy: 'restrictive'` replaces the policy stored there on load), `napplet:manifest-cache`, `napplet-shell-secret`, `napplet-guid:<windowId>`, and the scoped keys behind the `storage` NAP domain, where an applet's own data lives. kernl does not read or migrate these keys; their format is kehto's.

## Events kept between visits

Settings are small and live in `StorageLike`. Events are many and live in an event cache, `@kernlize/core/cache` ([D-030](../decisions.md#d-030)). One contract, `EventCacheAdapter`, has a backend per context, and `openEventCache` uses the first that opens here. In a browser that is sqlite over the origin-private file system, then IndexedDB, then memory; a server or a native host brings its own database through `fromEventDatabase` ([Add a cache backend](../how-tos/add-a-cache-backend.md)).

The cache is an accelerator, never identity. Nothing in it is the only copy of anything: every event came from a relay and can be fetched again. A loader that asks the cache and gets an error is answered with nothing and asks the relays, and events read from the cache enter the event store marked as from the cache, so they are never written back.

### Outbox replay

The cache module with an opener also enables a separate Outbox cache ([D-069](../decisions.md#d-069)). Under [D-091](../decisions.md#d-091), it stores verified profiles, notes, follows and tree records (kinds 0, 1, 3, 31971, 31969, 31108 and 1111) received on live Outbox subscriptions from `nos.lol`, `relay.routstr.com` and `relay.redsh1ft.com`. An observation is eligible only on a request bound directly to a relay connection that shows no authentication attempt at receipt. If the pool cannot bind the request to a relay instance, the ordinary live path still delivers events but does not warm the cache. Missing authentication telemetry also keeps events live-only. Relay-only search filters must also match their local predicates before a result may populate the cache. Other kinds, including drafts, private messages and group messages, and events from other relays stay out. Deletion requests (kind 5) stay live-only; applets can read them and decide which versions to display. The cache does not remove events based on deletions.

The web shell keeps one copy of each event per identity in a tab, with the relays that supplied it. It budgets **100 MiB** across all tab namespaces in IndexedDB, measured as the UTF-8 size of the serialized records, not the browser's on-disk usage. Events do not expire by age. A write that would exceed the budget evicts the least recently observed events first across those namespaces. A live observation refreshes that order; replaying an event does not.

A reload can reuse the same tab's cache, but independent tabs cannot replay each other's observations. A Web Lock keeps two open tabs from using the same namespace, even when duplicating a tab copies its `sessionStorage`. If the browser cannot provide storage or locking, the shell uses a smaller page-memory cache. Browser quotas or clearing site data can still limit or remove the cache. Unscoped observations from earlier browser versions are not imported, since they do not name the identity that observed them. The cache refills from live subscriptions.

Observations are shared between applets of the same identity in the tab. Signed-out reads do not use the cache. Changing identities closes open Outbox subscriptions. Every new read still requires authorization and matches its filters and an observed relay in the approved plan. Live subscriptions replay up to 128 matching events before opening their relays, and one-shot queries merge cached matches into the relay response without filling the cache: their relay hints describe the whole plan, not actual per-event sources. The shell waits up to 250 ms for the persistent cache before proceeding without it. A merged query takes the newest matches for each filter’s limit, unions them by event ID, then applies the overall query limit. If a limited query includes a filter the cache cannot evaluate, the relay response stands alone. Neither path skips the network. If host storage cannot be used, the shell can still read from relays.

### What the cache keeps

Every backend keeps the same rules, because they live in one layer above the backend: only the newest version of a replaceable or addressable event; nothing a kind 5 deletion by its author named, now or later; no ephemeral events.

### Where the browser keeps it

| Backend | Where | When it is used |
| --- | --- | --- |
| `sqlite-opfs` | `/kernl-events.sqlite3` in the SAH pool of the origin-private file system, run by sqlite-wasm in a dedicated worker | The page can start a worker and has OPFS, and no other tab holds the database. The SAH pool needs no cross-origin isolation. |
| `indexeddb` | The IndexedDB database `kernl-events` | sqlite is unavailable, locked by another tab, or damaged beyond repair. |
| `memory` | The page | Neither of the above opens, as in a private window that refuses storage. Gone on reload. |

A Web Lock named after the database file keeps the sqlite cache to one tab. A second tab does not wait: it uses IndexedDB, so two tabs keep two caches.

### When the database is damaged

A sqlite file can be damaged by a crash during a write, a storage fault, or a browser that cleared part of the origin. The cache never reads a damaged database.

1. **Detect.** Opening runs `PRAGMA quick_check`. Damage is a check that does not answer `ok`, or any error that says `SQLITE_CORRUPT`, `SQLITE_NOTADB`, `database disk image is malformed` or `file is not a database`. A busy or full database is not damage and is reported as it is.
2. **Wipe.** The cache closes the file, removes it and its journal from the SAH pool, and opens it fresh. `onRecover` hears `wiped`.
3. **Rotate.** When the pool cannot remove the file, or the fresh file is damaged too, the cache opens the next name, `/kernl-events-1.sqlite3`, and keeps that name at `kernl:event-cache:v1` so the next visit opens it directly. `onRecover` hears `rotated`.
4. **Give up.** When the new file is damaged as well, `onRecover` hears `disabled`. During open, the adapter rejects `unavailable:corrupt` and `openEventCache` moves on to IndexedDB. During use, every later call is refused with `unavailable:corrupt`, which a loader reads as an empty answer.

Damage met while the cache is in use goes through the same steps. Calls that meet it at the same moment share one repair, and each is tried once more on the repaired file; a call that fails again reports its error. A repair empties the cache, and the relays fill it again.

## What is never persisted

- **Plaintext private keys.** `KernlAccountManager.addAccount` refuses the account types whose serialised form carries a raw secret (`PLAINTEXT_KEY_ACCOUNT_TYPES`: `nsec` and `seed-words`) with `denied:plaintext-key-persistence`, and restore drops any such entry it finds in storage. The only stored form of a local key is applesauce's `PasswordAccount`, whose `ncryptsec` is NIP-49 encrypted with the user's password. The password itself is never stored.
- **A throwaway identity.** "Just look around" in the live shell and "Try the preview" in the preview sign in with `createThrowawayIdentity()`. `ThrowawayIdentity` refuses to serialise, so the account manager skips it when it persists; it disappears on reload, and the shell removes it on sign-out ([D-044](../decisions.md#d-044)).
- **A download program's password or key in settings.** `kernl:download-programs:v1` records only that one is kept. The secret itself goes to the [secrets provider](./secrets.md), which by default is this same storage under `kernl:secrets:v1:` and says so.

Some stored values are sensitive even though they are not the user's key. A browser-extension account stores only its public key, because the extension holds the secret. A remote-signer account stores what applesauce needs to reconnect: the remote signer's public key, its relays, the pairing secret when there is one, and the client key of the pairing session in hex. That client key is not the user's identity key, but anyone who reads it from this browser's storage can talk to the remote signer as this session until the user revokes the pairing in the signer.

## Clearing it

Signing out clears the active account and keeps the account in the list, so it can be picked again. **Forget** on the sign-in screen removes a stored account. Removing everything kernl stored means clearing the site's storage in the browser. Nothing is held anywhere else, so there is nothing else to delete.

## Related

- [Identity and grants](./identity-and-grants.md)
- [Relay tiers](./relay-tiers.md)
- [Secrets](./secrets.md)
- [Connected programs](./download-programs.md)
- [Alpha status](../alpha-status.md#what-does-not-work-yet)
