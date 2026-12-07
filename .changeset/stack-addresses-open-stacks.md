---
'@kernlize/modules': minor
---

`kernl.stacks.find({ pubkey, identifier, relays })` looks one stack up by its address, asking the relay hints its link carried before the shell's `apps` and `super` tiers, and returning the newest signed set that matches — or nothing when no relay holds it. The list the launcher streams is bounded to each relay's newest `STACK_LIMIT` sets, so this is the only way to reach a stack that is older than that window or lives on relays the shell does not read. Additive: `AppletStacks` gains `find`, and `findStack`, `STACK_FIND_TIMEOUT_MS`, `StackPointer` and `FindStackOptions` are exported from the package and from `@kernlize/modules/stacks`.

The shell uses it for `/app/?open=<address>`: a `30267:<pubkey>:<d>` address, or the same set as an `naddr`, now opens that stack's own review instead of failing as a malformed applet manifest (D-090).
