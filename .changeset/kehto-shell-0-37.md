---
"@kernlize/kernel": patch
"@kernlize/core": patch
"@kernlize/modules": patch
---

Move to `@kehto/shell` 0.37.1, `@kehto/runtime` 0.32, `@kehto/services` 0.36.1 and `@kehto/firewall` 0.11.1. An applet whose framework registers a Trusted Types policy of its own, as Svelte 5 does at load, no longer throws under the frame lock and mounts; frame markup returned through such a policy is still refused. The `@napplet/core` and `@napplet/nap` windows are unchanged.
