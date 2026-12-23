---
"@kernlize/kernel": minor
"@kernlize/core": minor
---

Every write is put to the person before it is signed, not only a destructive one (D-092). `createSigningConsent` no longer resolves for a routine kind: it asks, and the answer is a `SignAnswer` — `'once'`, `{ leaseMs }` or `'deny'` — instead of a boolean. `{ leaseMs }` signs the write and lets that window's routine writes through for one of the lease lengths the ask offers (`facts.leaseChoicesMs`; `SIGNING_LEASE_CHOICES_MS`: 5 minutes, 10 minutes, 1 hour or 1 day, or `KernelOptions.leaseChoicesMs` / `createSigningConsent`'s `leaseChoicesMs`), a lease that is kept in memory, ends when the account changes or the window is revoked (`forget`, `forgetAll`), and never covers a destructive write. The ask's `facts.leaseChoicesMs` is present only when a timed answer is offered, a timed answer must name one of those lengths, and `ASK_REFUSALS['sign.replace']` is now `'deny'`. Breaking for hosts that draw `sign.replace`: minor on 0.x.
