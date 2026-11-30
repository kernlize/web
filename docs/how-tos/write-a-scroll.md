# Write a scroll

kernl's scrolls live in `scrolls/` in the repository, one directory each, in AssemblyScript. `pnpm build` builds every one of them. Publishing is one command, and it does nothing without `--yes`. [Scrolls](../concepts/scrolls.md) explains how the shell runs them.

## The tree

<!-- sample:skip a directory listing -->
```ts
scrolls/
  lib/nostr.ts        the nostr.* host imports, addTag, bufferEquals
  lib/params.ts       reads the run() buffer: presence byte, then the value
  lib/memory.ts       alloc(), the bump allocator the host writes into
  store/              the built-in store scroll
  follows/            sample: applets from people you follow
  writing/            sample: applets tagged writing
  scripts/build.mjs   compile every scroll, write dist/
  scripts/publish.mjs sign and send
  scripts/ship.mjs    sign the samples with a throwaway key for the preview
```

## 1. Add a directory

A scroll is a directory with `scroll.json` and `index.ts`. `scroll.json` becomes the event's tags:

<!-- sample:skip JSON metadata -->
```ts
{
  "name": "Games",
  "description": "Applets tagged game.",
  "params": [["limit", "how many applets to ask for", "number", ""]]
}
```

A parameter is `[name, description, type, "required" | ""]`, with a type of `public_key`, `event`, `string`, `number`, `timestamp` or `relay`. To fit the store, a scroll may require only `me` (public_key), `limit` (number) or `publishers` (string).

## 2. Write `run`, `on_event` and `on_eose`

<!-- sample:skip AssemblyScript, compiled by asc -->
```ts
import { addTag, display, drop, req_add_kind, req_close_on_eose, req_new, req_set_limit, subscribe } from '../lib/nostr';
import { Params } from '../lib/params';
export { alloc } from '../lib/memory';

export function run(params: usize): void {
  const req = req_new();
  req_add_kind(req, 35129);
  req_add_kind(req, 15129);
  addTag(req, 't', 'game');
  req_set_limit(req, <u32>new Params(params).number(500));
  req_close_on_eose(req);
  subscribe(req);
}

export function on_event(sub: i32, event: i32, eosed: i32): void {
  display(event);
  drop(event);
}

export function on_eose(sub: i32): void {}
```

Read parameters in tag order: `Params` skips each presence byte for you. Drop every event handle when you are done with it. A scroll that requests in more than one step subscribes again from `on_eose`, as `follows/` does.

## 3. Build and test

<!-- sample:skip shell commands -->
```ts
pnpm scrolls:build        # dist/<name>.wasm, dist/index.json; regenerates the built-in in modules
pnpm test:applets         # includes scrolls/tests
```

A scroll compiles with `--runtime stub`: no garbage collector, about 2 kB. It must import only `nostr.*`; the tests fail otherwise. Changing `store/` regenerates `packages/modules/src/scrolls/built-in.ts`. Commit it, because the shell ships those bytes.

## 4. Publish

<!-- sample:skip shell commands -->
```ts
SCROLL_SECRET_KEY=nsec1… pnpm scrolls:publish games --relay relay.napplet.soy          # dry run
SCROLL_SECRET_KEY=nsec1… pnpm scrolls:publish games --relay relay.napplet.soy --yes    # sends it
```

The key is read from the environment only, never from a flag, and is wiped once the event is signed. The command prints each relay's answer. Once one relay accepts the event, it is published ([D-028](../decisions.md#d-028)), and the command prints the `nevent` to paste into the Scrolls tab.
