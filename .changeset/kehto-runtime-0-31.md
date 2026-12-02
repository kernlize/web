---
"@kernlize/kernel": minor
"@kernlize/core": minor
"@kernlize/modules": minor
"@kernlize/guard": patch
"@kernlize/messaging": patch
"@kernlize/preset": patch
---

Move to `@kehto/runtime` 0.31, `@kehto/services` 0.36, `@kehto/shell` 0.36, `@kehto/firewall` 0.11 and `@kehto/nip` 0.8.1, on `@napplet/core` and `@napplet/nap` 0.45. Core, kernel and modules now need `@napplet/core` 0.45; the other packages accept up to 0.45.

Breaking: `FirewallDecision.byRule` and `FirewallRules.allows` are removed. A rule no longer writes an answer, so `firewall.decisions()` lists only answers the person gave. Changing a rule ends the work admitted under the old rules through kehto's `rulesChanged()`. An applet keeps running while it keeps its interfaces, and its next request is decided under the new rules.

A relay or Outbox publish the person refuses is answered with `ok: false` and a reason, never left silent. INC peers are the endpoint ids the runtime assigns, not manifest `d` tags.
