---
"@kernlize/modules": minor
"@kernlize/preset": minor
---

Run NIP-5C scrolls: `@kernlize/modules/scrolls` hosts kind 1227 wasm programs (the `nostr.*` imports, parameter encoding, limits, a Worker or on-thread engine), and `scrollsModule` gives `kernl.scrolls` to browse, look up, run and choose them per slot. The catalog lists whatever the `store` slot's scroll displays through the new `kernl.catalog.listing()`; the built-in scroll makes the store's previous requests. Both presets load the scrolls module before the catalog, and take a `scrolls` option for its engine.
