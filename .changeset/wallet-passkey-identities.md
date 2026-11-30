---
"@kernlize/kernel": minor
"@kernlize/ui-model": minor
---

Wallet and passkey identities (D-080). `OneKeyIdentity` and `OkxIdentity` sign through the wallet's injected provider, `SnapIdentity` through a MetaMask Snap (`wallet_invokeSnap`), and `PasskeyIdentity` (`createPasskeyIdentity`, `usePasskeyIdentity`) through a key derived from a passkey's PRF secret. None persists a key; a passkey identity restores locked, and `needsUnlock(account)` says when a password or passkey identity must be unlocked before it signs. `createKernlAccounts` registers all four types. `detectSignIn` reads a page for a signing extension, MetaMask, OneKey, OKX and passkeys without prompting, and `planSignIn` from `@kernlize/ui-model` orders the sign-in options by what it found.
