---
"@kernlize/kernel": minor
---

Scope Outbox cache observations to the active identity and the approved source relay. Live subscriptions can now cache public profiles, notes and follows on the existing public relay allowlist; one-shot queries can read but cannot populate the cache. The backing's existing two-argument methods remain type-compatible, but persistent backings must round-trip the observing `identity` (and key writes by identity and event ID) to retain replay. The stricter replay behavior is a breaking change and takes a minor bump while the package is on 0.x.
