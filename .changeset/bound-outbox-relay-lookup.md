---
"@kernlize/kernel": patch
---

Plan an Outbox read without waiting on a relay list. `loadRelayLists` asks every author at once and gives the lookup `OUTBOX_RELAY_LOOKUP_MS` (1.5 s) before falling back to the shell's write relays, so a cold or unreachable NIP-65 list no longer keeps a subscription from opening. A planned subscription starts no timer of its own, so an applet's read deadline was the only bound on that wait.
