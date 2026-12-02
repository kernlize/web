---
"@kernlize/kernel": minor
---

Cache verified non-ephemeral events from both Outbox queries and subscriptions, across relay plans. The host backing now stores `event` records without relay provenance and takes `observe(event)` instead of `observe(event, relay)`.
