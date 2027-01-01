---
"@kernlize/ui-model": minor
---

`planSignIn` lists the ways to sign in in one order whatever the page holds: the remote signer first, then the signing extension (shown disabled when the page has none), then any wallet that is ready, a passkey when the device has one, a new local identity, looking around and a read-only identity. A wallet that cannot be used here, and a passkey on a device that cannot use one, stay behind "Other sign-in options" with their download or info links. The wallet rows themselves are unchanged (D-098).
