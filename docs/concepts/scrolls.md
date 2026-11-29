# Scrolls

A scroll is a small WebAssembly program, published as a kind 1227 event (NIP-5C, nostr-protocol/nips PR #2281). kernl runs one with typed parameters. The scroll builds requests through host imports such as `req_add_kind` and `subscribe`, reads the events that come back through handles, and calls `display` for the ones it keeps. It has no network, clock or randomness of its own. Given the same parameters and the same answers, it makes the same requests and keeps the same events.

The app store is the first thing kernl lists with a scroll ([D-077](../decisions.md#d-077)). Swapping the store's scroll changes what the store shows, and nothing is installed when you do ([D-078](../decisions.md#d-078)).

## The pieces

| Piece | Where | What it does |
| --- | --- | --- |
| Host | `serveScroll` (`@kernlize/modules/scrolls`) | Instantiates the wasm with the `nostr.*` imports over a handle table, encodes the `run` parameters, enforces the limits, reports what the scroll asks for |
| Session | `runScroll` | Drives a host through an engine, answers each request, follows the run as an `Observable<ScrollRun>` |
| Engines | `workerScrollEngine`, `inlineScrollEngine` | A module Worker per run, which the shell can terminate; or this thread, which cannot be interrupted |
| Module | `scrollsModule` → `kernl.scrolls` | Browse, look up, run, and the slots that say which scroll serves each use |
| Store | `kernl.catalog.listing()` | The store as its slot's scroll lists it, with which scroll that is and how the run is going |
| Sources | `scrolls/` in the repository | The built-in store scroll and two samples, in AssemblyScript ([Write a scroll](../how-tos/write-a-scroll.md)) |

## How the store uses one

<!-- sample:skip illustration of the store's flow, not a module -->
```ts
slot('store') → the built-in, or one event id
  → kernl.scrolls.run(scroll, { me, limit: 500, publishers? })
    → each request answered cache first over the pool, ended at EOSE
  → displayed events: applet manifests and withdrawals kept, the rest counted as ignored
  → signature check, withdrawals applied, newest of each applet → the store's list
```

- **The built-in reproduces the old query.** `scrolls/store` asks the apps and super tiers for `{kinds:[35129,15129],limit:500}` and for the withdrawals (`{kinds:[5],"#k":["35129","15129"]}`), as the store did before. A test checks the bytes the shell ships against that.
- **Relays.** A request that names its own relays goes there, at most eight; a name that is not a `ws(s)://` address is dropped. Otherwise it goes to the relays kernl would use for it anyway. Its `authors` add their write relays, and its `#p` keys add their read relays (NIP-65), for at most 20 keys. They add to kernl's relays and never replace them, and kernl waits at most 3 s for those relay lists (`OUTBOX_LOOKUP_MS`) before asking without them.
- **Fit.** A scroll fits the store when every parameter it requires is one the store fills by name: `me` (you), `limit`, and `publishers` (comma-separated hex keys, since NIP-5C has no list type). The Scrolls tab lists scrolls that fit; "Show all" lists the rest and says what each one needs.
- **Swap.** Choosing a scroll runs it once without the network: every request is answered at once and empty. The confirm shows the first requests it makes. Using it saves a pointer to its event id. Kind 1227 is a regular event, so those bytes never change; a publisher's new version is a new choice.
- **Failure.** A scroll that cannot be found, is not a scroll, or stops leaves the store empty with one line saying why, and offers the built-in. kernl does not quietly fall back.

## Limits

| Limit | Default | When it trips |
| --- | --- | --- |
| Work per call | 5 s | the worker is terminated (`unavailable:scroll-timeout`) |
| One request | 15 s | the request ends as if at EOSE (`SCROLL_REQUEST_TIMEOUT_MS`) |
| Whole run | 30 s | the run stops (`unavailable:scroll-deadline`); what it displayed stays listed |
| Memory | 16 MB | checked after each call (`unavailable:scroll-memory`) |
| Open requests | 64 | `subscribe` traps (`unavailable:scroll-subscriptions`) |
| Live handles | 100 000 | traps (`unavailable:scroll-handles`) |
| Events per request | 5000 | the request is closed and the scroll gets its EOSE |
| Binary size | 256 kB | refused before it runs (`invalid:scroll-too-large`) |

`DEFAULT_SCROLL_LIMITS` holds them; `scrollsModule({ limits })` changes them.

## Where scrolls are looked for

Settings → Servers → "Scroll relays" lists the relays the Scrolls tab reads; with none of them holding a scroll, the tab says so and links there. They default to relay.napplet.soy, nos.lol and relay.primal.net. The list belongs to the scrolls module (`kernl:scrolls:lookup:v1`), not to the kernel's [relay tiers](./relay-tiers.md). The switch "Also ask the publisher's outbox" is on by default. When you look a scroll up by address, it also asks that publisher's NIP-65 write relays.

## Gaps found in NIP-5C

| Gap | What kernl does |
| --- | --- |
| A request handle is one filter; the store sent two filters in one REQ | two requests |
| No list parameter type | `publishers` is one comma-separated string |
| `display` means "render a note", not "this is a result" | the store treats displayed events as its listing |
| No completion signal | done when no request is open; plus the run limit |
| No way to say which kinds a scroll outputs | fit is checked by parameters; other kinds are ignored and counted |
| The numbers convention says little-endian; the worked string example and one published scroll read big-endian | little-endian, as the convention says |
| `_initialize` (TinyGo's reactor mode) is not mentioned | called before `run` when exported |
| No live subscriptions in kernl | every request ends at EOSE |
| No NAP lets an applet run or supply scrolls | not offered to applets |

Of the three scrolls published when this was written, one follows the current text: it reads the presence byte and a little-endian handle. The other two predate the presence byte.
