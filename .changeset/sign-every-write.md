---
"@kernlize/kernel": minor
"@kernlize/core": minor
---

Every write is put to the person before it is signed, not only a destructive one (D-092). `createSigningConsent` no longer resolves for a routine kind: it asks, and the answer is a `SignAnswer` — `'once'`, `'timed'` or `'deny'` — instead of a boolean. `'timed'` signs the write and lets that window's routine writes through for `SIGNING_LEASE_MS` (five minutes), a lease that is kept in memory, ends when the account changes or the window is revoked (`forget`, `forgetAll`), and never covers a destructive write. The ask's `facts.leaseMs` is present only when a timed answer is offered, and `ASK_REFUSALS['sign.replace']` is now `'deny'`. Breaking for hosts that draw `sign.replace`: minor on 0.x.
